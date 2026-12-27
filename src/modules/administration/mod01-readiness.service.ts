import type { Pool } from 'pg';
import { getMod02Pool, withMod02CompanyTx } from '@/modules/finance/mod02-db';
import { getMod01Pool, type Mod01Context } from './mod01-postgres.service';

export interface Mod01ReadinessStep {
  key: 'fiscal_profile' | 'active_timbrado' | 'open_period' | 'active_warehouse' | 'team_users';
  label: string;
  description: string;
  completed: boolean;
  href: string;
  metricLabel: string;
}

export interface Mod01ReadinessReport {
  companyId: number;
  completedSteps: number;
  totalSteps: number;
  progressPct: number;
  steps: Mod01ReadinessStep[];
}

export async function getMod01CompanyReadiness(
  ctx: Mod01Context,
  pools?: { mod01Pool?: Pool; mod02Pool?: Pool }
): Promise<Mod01ReadinessReport> {
  const m1Pool = pools?.mod01Pool ?? getMod01Pool();
  const m2Pool = pools?.mod02Pool ?? getMod02Pool();

  let legalName = '';
  let taxId = '';
  let hasLogo = false;
  let activeTimbradosCount = 0;
  let openPeriodsCount = 0;
  let activeUsersCount = 0;

  const client1 = await m1Pool.connect();
  try {
    await client1.query('BEGIN');
    await client1.query('SET TRANSACTION READ ONLY');
    await client1.query('SET LOCAL ROLE erp_app_user');
    await client1.query("SELECT set_config('app.current_company_id', $1, true)", [
      String(ctx.companyId),
    ]);
    await client1.query("SELECT set_config('app.current_user_id', $1, true)", [
      String(ctx.userId),
    ]);

    const reg = await client1.query(
      `SELECT
         to_regclass('public.adm_companies') IS NOT NULL AS has_comp,
         to_regclass('public.adm_py_timbrados') IS NOT NULL AS has_timb,
         to_regclass('public.adm_posting_periods') IS NOT NULL AS has_per,
         to_regclass('public.adm_users') IS NOT NULL AS has_usr`
    );
    const t = reg.rows[0] ?? {};

    if (t.has_comp) {
      const logoColRes = await client1.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'adm_companies' AND column_name = 'logo_url'
         LIMIT 1`
      );
      const hasLogoCol = logoColRes.rows.length > 0;
      const compRes = await client1.query(
        hasLogoCol
          ? `SELECT legal_name, tax_id, logo_url FROM adm_companies WHERE company_id = $1 LIMIT 1`
          : `SELECT legal_name, tax_id, NULL::TEXT AS logo_url FROM adm_companies WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      if (compRes.rows.length) {
        legalName = String(compRes.rows[0].legal_name ?? '').trim();
        taxId = String(compRes.rows[0].tax_id ?? '').trim();
        hasLogo = Boolean(compRes.rows[0].logo_url);
      }
    }

    if (t.has_timb) {
      const timbRes = await client1.query(
        `SELECT COUNT(*)::INT AS cnt
         FROM adm_py_timbrados
         WHERE company_id = $1 AND is_active = TRUE AND valid_to >= CURRENT_DATE`,
        [ctx.companyId]
      );
      activeTimbradosCount = Number(timbRes.rows[0]?.cnt ?? 0);
    }

    if (t.has_per) {
      const perRes = await client1.query(
        `SELECT COUNT(*)::INT AS cnt
         FROM adm_posting_periods
         WHERE company_id = $1 AND period_status = 'UNLOCKED'`,
        [ctx.companyId]
      );
      openPeriodsCount = Number(perRes.rows[0]?.cnt ?? 0);
    }

    if (t.has_usr) {
      const usrRes = await client1.query(
        `SELECT COUNT(*)::INT AS cnt
         FROM adm_users
         WHERE company_id = $1 AND is_active = TRUE`,
        [ctx.companyId]
      );
      activeUsersCount = Number(usrRes.rows[0]?.cnt ?? 0);
    }

    await client1.query('COMMIT');
  } catch (err) {
    await client1.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client1.release();
  }

  let activeWarehousesCount = 0;
  try {
    await withMod02CompanyTx(
      m2Pool,
      { companyId: ctx.companyId, userId: ctx.userId },
      async (client2) => {
        await client2.query('SET TRANSACTION READ ONLY');
        const reg2 = await client2.query(
          `SELECT
             to_regclass('public.inv_warehouses') IS NOT NULL AS has_wh,
             to_regclass('public.adm_posting_periods') IS NOT NULL AS has_per`
        );
        const t2 = reg2.rows[0] ?? {};
        if (t2.has_wh) {
          const whRes = await client2.query(
            `SELECT COUNT(*)::INT AS cnt
             FROM inv_warehouses
             WHERE company_id = $1 AND is_active = TRUE`,
            [ctx.companyId]
          );
          activeWarehousesCount = Number(whRes.rows[0]?.cnt ?? 0);
        }
        if (openPeriodsCount === 0 && t2.has_per) {
          const per2Res = await client2.query(
            `SELECT COUNT(*)::INT AS cnt
             FROM adm_posting_periods
             WHERE company_id = $1 AND period_status = 'UNLOCKED'`,
            [ctx.companyId]
          );
          openPeriodsCount = Number(per2Res.rows[0]?.cnt ?? 0);
        }
      }
    );
  } catch {
    // Tolerar entornos aislados donde la BD Mod 02 no esté provisionada para esta empresa
  }

  const hasFiscalProfile = Boolean(legalName && taxId);
  const steps: Mod01ReadinessStep[] = [
    {
      key: 'fiscal_profile',
      label: 'Datos fiscales, RUC y logotipo',
      description: 'Identificación tributaria de la sociedad para encabezados, facturas y documentos.',
      completed: hasFiscalProfile,
      href: '/erp/admin/init/company-details',
      metricLabel: hasFiscalProfile
        ? `RUC ${taxId}${hasLogo ? ' · Con logo' : ''}`
        : 'Pendiente RUC',
    },
    {
      key: 'active_timbrado',
      label: 'Timbrado DNIT vigente',
      description: 'Habilitá al menos un timbrado activo para facturación y comprobantes legales.',
      completed: activeTimbradosCount > 0,
      href: '/erp/admin/localization',
      metricLabel: `${activeTimbradosCount} vigente(s)`,
    },
    {
      key: 'open_period',
      label: 'Período contable abierto',
      description: 'Subperíodos mensuales desbloqueados para contabilizar ventas, compras y caja.',
      completed: openPeriodsCount > 0,
      href: '/erp/admin/init/posting-periods',
      metricLabel: `${openPeriodsCount} abierto(s)`,
    },
    {
      key: 'active_warehouse',
      label: 'Almacén / depósito activo',
      description: 'Depósito inicial para recibir compras, controlar stock y operar el PDV.',
      completed: activeWarehousesCount > 0,
      href: '/erp/inventory/warehouses',
      metricLabel: `${activeWarehousesCount} activo(s)`,
    },
    {
      key: 'team_users',
      label: 'Usuarios y permisos RBAC',
      description: 'Equipo operativo asignado por sucursal y rol con acceso 1 a 1.',
      completed: activeUsersCount >= 1,
      href: '/erp/admin/init/users',
      metricLabel: `${activeUsersCount} usuario(s)`,
    },
  ];

  const completedSteps = steps.filter((s) => s.completed).length;
  const totalSteps = steps.length;
  const progressPct = Math.round((completedSteps / totalSteps) * 100);

  return {
    companyId: ctx.companyId,
    completedSteps,
    totalSteps,
    progressPct,
    steps,
  };
}
