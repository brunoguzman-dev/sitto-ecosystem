import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as getDemoO2cDocument } from '@/app/api/v1/finance/demo-o2c/document/route';
import { GET as getDemoO2cRg90 } from '@/app/api/v1/finance/demo-o2c/rg90/route';
import { POST as postDemoSeed } from '@/app/api/v1/finance/demo-seed/route';
import {
  GET as getLegacyAuthPolicy,
  PUT as putLegacyAuthPolicy,
} from '@/app/api/v1/admin/security/auth-policy/route';
import {
  DELETE as deleteLegacyInvite,
  GET as getLegacyInvites,
  POST as postLegacyInvite,
} from '@/app/api/v1/admin/users/invitations/route';
import { ERP_ROLE_MATRIX } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { resolveDefaultMod01Permissions } from '@/modules/administration/mod01-http';
import { resolveDefaultMod08Permissions } from '@/modules/banking/mod08-http';
import { resolveDefaultMod03Permissions } from '@/modules/crm/mod03-http';
import { resolveDefaultMod02Permissions } from '@/modules/finance/mod02-http';
import { resolveDefaultMod14Permissions } from '@/modules/hr/mod14-http';
import { resolveDefaultMod07Permissions } from '@/modules/mdm/mod07-http';
import { resolveDefaultMod12Permissions } from '@/modules/mrp/mod12-http';
import { resolveDefaultMod11Permissions } from '@/modules/production/mod11-http';
import { resolveDefaultMod15Permissions } from '@/modules/projects/mod15-http';
import { resolveDefaultMod06Permissions } from '@/modules/purchasing/mod06-http';
import { resolveDefaultMod16Permissions } from '@/modules/reporting/reporting-http';
import { resolveDefaultMod10Permissions } from '@/modules/resources/mod10-http';
import { resolveDefaultMod05Permissions } from '@/modules/sales/mod05-http';
import { resolveDefaultMod13Permissions } from '@/modules/service/mod13-http';
import { resolveDefaultSifenPermissions } from '@/modules/sifen/sifen-http';

describe('Sprint 1 — Cierre de bypass, RBAC fail-closed y compatibilidad Supabase Single-DB', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('bloquea demo-o2c/document y demo-o2c/rg90 fuera de VITEST incluso con Authorization: Bearer falso', async () => {
    vi.stubEnv('VITEST', '');

    const docRes = await getDemoO2cDocument(
      new NextRequest('https://erp.sitto.app/api/v1/finance/demo-o2c/document?flowId=1&type=KUDE', {
        headers: { authorization: 'Bearer forged-token' },
      })
    );
    expect(docRes.status).toBe(410);
    expect((await docRes.json()).code).toBe('ERP_DEMO_RETIRED');

    const rg90Res = await getDemoO2cRg90(
      new NextRequest('https://erp.sitto.app/api/v1/finance/demo-o2c/rg90', {
        headers: { authorization: 'Bearer forged-token' },
      })
    );
    expect(rg90Res.status).toBe(410);
    expect((await rg90Res.json()).code).toBe('ERP_DEMO_RETIRED');
  });

  it('bloquea endpoints legacy de Auth Gate in-memory (auth-policy e invitations) fuera de VITEST', async () => {
    vi.stubEnv('VITEST', '');

    const res1 = await getLegacyAuthPolicy(
      new NextRequest('https://erp.sitto.app/api/v1/admin/security/auth-policy')
    );
    const res2 = await putLegacyAuthPolicy(
      new NextRequest('https://erp.sitto.app/api/v1/admin/security/auth-policy', {
        method: 'PUT',
        body: '{}',
      })
    );
    const res3 = await getLegacyInvites(
      new NextRequest('https://erp.sitto.app/api/v1/admin/users/invitations')
    );
    const res4 = await postLegacyInvite(
      new NextRequest('https://erp.sitto.app/api/v1/admin/users/invitations', {
        method: 'POST',
        body: '{}',
      })
    );
    const res5 = await deleteLegacyInvite(
      new NextRequest('https://erp.sitto.app/api/v1/admin/users/invitations?inviteId=x', {
        method: 'DELETE',
      })
    );

    for (const r of [res1, res2, res3, res4, res5]) {
      expect(r.status).toBe(410);
    }
  });

  it('aplica RBAC fail-closed por defecto para CASHIER_POS vs EXTERNAL_ACCOUNTANT y OWNER_ADMIN', () => {
    const cashierCtx = {
      roleCode: 'CASHIER_POS' as const,
      effectivePermissions: ERP_ROLE_MATRIX.CASHIER_POS.basePermissions,
    };
    const accountantCtx = {
      roleCode: 'EXTERNAL_ACCOUNTANT' as const,
      effectivePermissions: ERP_ROLE_MATRIX.EXTERNAL_ACCOUNTANT.basePermissions,
    };
    const ownerCtx = {
      roleCode: 'OWNER_ADMIN' as const,
      effectivePermissions: ERP_ROLE_MATRIX.OWNER_ADMIN.basePermissions,
    };

    // CASHIER_POS bloqueado en administración sensible, finanzas, bancos, RRHH, BI, CRM setup y SIFEN config
    expect(() =>
      assertErpPermissions(cashierCtx, resolveDefaultMod01Permissions('GET', '/api/v1/admin/members'))
    ).toThrow(/permisos/i);
    expect(() =>
      assertErpPermissions(
        cashierCtx,
        resolveDefaultMod01Permissions('POST', '/api/v1/admin/posting-periods')
      )
    ).toThrow(/permisos/i);
    expect(() =>
      assertErpPermissions(
        cashierCtx,
        resolveDefaultMod02Permissions('GET', '/api/v1/finance/journal-entries')
      )
    ).toThrow(/permisos/i);
    expect(() =>
      assertErpPermissions(
        cashierCtx,
        resolveDefaultMod02Permissions('POST', '/api/v1/finance/period-end-closing')
      )
    ).toThrow(/permisos/i);
    expect(() =>
      assertErpPermissions(cashierCtx, resolveDefaultMod08Permissions('GET'))
    ).toThrow(/permisos/i);
    expect(() =>
      assertErpPermissions(cashierCtx, resolveDefaultMod14Permissions('GET'))
    ).toThrow(/permisos/i);
    expect(() =>
      assertErpPermissions(
        cashierCtx,
        resolveDefaultMod03Permissions('POST', '/api/v1/crm/setup/reasons')
      )
    ).toThrow(/permisos/i);
    expect(() =>
      assertErpPermissions(
        cashierCtx,
        resolveDefaultSifenPermissions('POST', '/api/v1/sifen/config')
      )
    ).toThrow(/permisos/i);

    // CASHIER_POS sí puede operar PDV, ventas e inventario lectura
    expect(() =>
      assertErpPermissions(cashierCtx, resolveDefaultMod05Permissions('POST', 'POS.OPERATE'))
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(cashierCtx, resolveDefaultMod05Permissions('GET'))
    ).not.toThrow();

    // EXTERNAL_ACCOUNTANT puede leer finanzas/RG90/BI estándar pero NO postear asientos ni gestionar usuarios
    expect(() =>
      assertErpPermissions(
        accountantCtx,
        resolveDefaultMod02Permissions('GET', '/api/v1/finance/tax-py/rg90')
      )
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(
        accountantCtx,
        resolveDefaultMod16Permissions('GET', '/api/v1/reporting/executive-py')
      )
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(
        accountantCtx,
        resolveDefaultMod02Permissions('POST', '/api/v1/finance/journal-entries')
      )
    ).toThrow(/permisos/i);
    expect(() =>
      assertErpPermissions(accountantCtx, resolveDefaultMod01Permissions('GET', '/api/v1/admin/members'))
    ).toThrow(/permisos/i);

    // OWNER_ADMIN pasa todas las guardas
    expect(() =>
      assertErpPermissions(
        ownerCtx,
        resolveDefaultMod01Permissions('PUT', '/api/v1/admin/auth-policy')
      )
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(
        ownerCtx,
        resolveDefaultMod02Permissions('POST', '/api/v1/finance/period-end-closing')
      )
    ).not.toThrow();
  });

  it('corrige bootstrap Supabase Single-DB, orden de compatibilidad SQL y hardening de erp_readonly_role', async () => {
    const root = process.cwd();
    const initScript = fs.readFileSync(
      path.join(root, 'scripts/supabase-workspaces-init.mjs'),
      'utf8'
    );
    const manifest = (await import(
      path.join(root, 'scripts/sql-manifest.mjs')
    )) as {
      SUPABASE_SINGLE_DB_SQL_FILES: string[];
    };
    const singleDbFiles = manifest.SUPABASE_SINGLE_DB_SQL_FILES;
    const hardeningSql = fs.readFileSync(
      path.join(root, 'prisma/erp_security_hardening_2026.sql'),
      'utf8'
    );
    const compatSql = fs.readFileSync(
      path.join(root, 'prisma/erp_single_db_compat.sql'),
      'utf8'
    );
    const postCompatSql = fs.readFileSync(
      path.join(root, 'prisma/erp_single_db_post_compat.sql'),
      'utf8'
    );
    const mod21Sql = fs.readFileSync(
      path.join(root, 'prisma/erp_mod21_pos_commercial_v2.sql'),
      'utf8'
    );

    expect(initScript).toContain('./sql-manifest.mjs');
    // No debe mezclar erp_core_gate00.sql (UUID) en bootstrap Single-DB
    expect(singleDbFiles).not.toContain('prisma/erp_core_gate00.sql');

    // Orden correcto: erp_single_db_compat antes de mod02; erp_single_db_post_compat después de mod21; hardening al final
    const idxCompat = singleDbFiles.indexOf('prisma/erp_single_db_compat.sql');
    const idxMod02 = singleDbFiles.indexOf('prisma/erp_mod02_finance.sql');
    const idxMod21 = singleDbFiles.indexOf('prisma/erp_mod21_pos_commercial_v2.sql');
    const idxPostCompat = singleDbFiles.indexOf('prisma/erp_single_db_post_compat.sql');
    const idxHardening = singleDbFiles.indexOf('prisma/erp_security_hardening_2026.sql');
    expect(idxCompat).toBeGreaterThan(-1);
    expect(idxCompat).toBeLessThan(idxMod02);
    expect(idxMod21).toBeLessThan(idxPostCompat);
    expect(idxPostCompat).toBeLessThan(idxHardening);

    // Prefijos reales GRANT para erp_app_user
    expect(initScript).toContain(String.raw`tablename LIKE 'rsc\\_%'`);
    expect(initScript).toContain(String.raw`tablename LIKE 'prod\\_%'`);
    expect(initScript).toContain(String.raw`tablename LIKE 'sec\\_%'`);
    expect(initScript).toContain(String.raw`tablename LIKE 'tax\\_%'`);

    // Nombres reales de tablas sensibles en hardening SQL
    expect(hardeningSql).toContain("'sifen_company_configs'");
    expect(hardeningSql).toContain("'sls_pos_operators'");
    expect(hardeningSql).toContain("'adm_company_access_invites'");
    expect(hardeningSql).toContain("'hr_py_payroll_slips'");
    expect(hardeningSql).toContain("'hr_py_final_settlements'");

    // compatSql pre-Mod02 ya no referencia inv_items ni sls_pos_* ni res_resources
    expect(compatSql).not.toContain('inv_items');
    expect(compatSql).not.toContain('sls_pos_');
    expect(compatSql).not.toContain('res_resources');

    // postCompatSql corrige res_resources -> rsc_master e incluye movimientos/sesiones PDV
    expect(postCompatSql).toContain('ALTER TABLE IF EXISTS rsc_master');
    expect(postCompatSql).not.toContain('res_resources');
    expect(postCompatSql).toContain('sls_pos_cash_movements');
    expect(mod21Sql).toContain('journal_entry_id BIGINT');
  });

  it('permite POST de solo lectura a EXTERNAL_ACCOUNTANT y bloquea escalada de privilegios en Reporting/Security', () => {
    const accountantCtx = {
      roleCode: 'EXTERNAL_ACCOUNTANT' as const,
      effectivePermissions: ERP_ROLE_MATRIX.EXTERNAL_ACCOUNTANT.basePermissions,
    };
    const salesLeadCtx = {
      roleCode: 'SALES_LEAD' as const,
      effectivePermissions: ERP_ROLE_MATRIX.SALES_LEAD.basePermissions,
    };
    const inventoryOpsCtx = {
      roleCode: 'INVENTORY_OPS' as const,
      effectivePermissions: ERP_ROLE_MATRIX.INVENTORY_OPS.basePermissions,
    };
    const cashierCtx = {
      roleCode: 'CASHIER_POS' as const,
      effectivePermissions: ERP_ROLE_MATRIX.CASHIER_POS.basePermissions,
    };
    const gmCtx = {
      roleCode: 'GENERAL_MANAGER' as const,
      effectivePermissions: ERP_ROLE_MATRIX.GENERAL_MANAGER.basePermissions,
    };
    const ownerCtx = {
      roleCode: 'OWNER_ADMIN' as const,
      effectivePermissions: ERP_ROLE_MATRIX.OWNER_ADMIN.basePermissions,
    };

    // 1. EXTERNAL_ACCOUNTANT permitido en POST de solo lectura (reportes, simulaciones, validación SIFEN offline, BI render/execute/export/pivot)
    const readOnlyPostChecks = [
      resolveDefaultMod02Permissions('POST', '/api/v1/finance/reports/BALANCE_SHEET'),
      resolveDefaultMod02Permissions('POST', '/api/v1/finance/journal-entries/simulate'),
      resolveDefaultMod05Permissions('POST', undefined, '/api/v1/sales/reports/SALES_ANALYSIS'),
      resolveDefaultMod06Permissions('POST', '/api/v1/purchasing/reports/PURCH_ANALYSIS'),
      resolveDefaultMod07Permissions('POST', '/api/v1/business-partners/reports/AGING'),
      resolveDefaultSifenPermissions('POST', '/api/v1/sifen/validate'),
      resolveDefaultMod16Permissions('POST', '/api/v1/reporting/dashboards/1/render'),
      resolveDefaultMod16Permissions('POST', '/api/v1/reporting/queries/1/execute'),
      resolveDefaultMod16Permissions('POST', '/api/v1/reporting/queries/1/export'),
      resolveDefaultMod16Permissions('POST', '/api/v1/reporting/semantic-models/SALES/pivot'),
    ];
    for (const perms of readOnlyPostChecks) {
      expect(() => assertErpPermissions(accountantCtx, perms)).not.toThrow();
    }

    // Otros módulos también reconocen POST /reports y simulaciones como lectura
    expect(() =>
      assertErpPermissions(salesLeadCtx, resolveDefaultMod03Permissions('POST', '/api/v1/crm/reports/PIPELINE'))
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(
        inventoryOpsCtx,
        resolveDefaultMod10Permissions('POST', '/api/v1/resources/capacities/simulate-allocation')
      )
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(inventoryOpsCtx, resolveDefaultMod11Permissions('POST', '/api/v1/production/reports/WIP'))
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(inventoryOpsCtx, resolveDefaultMod12Permissions('POST', '/api/v1/mrp/reports/SHORTAGES'))
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(salesLeadCtx, resolveDefaultMod13Permissions('POST', '/api/v1/service/reports/SLA'))
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(ownerCtx, resolveDefaultMod14Permissions('POST', '/api/v1/hr/reports/IPS'))
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(accountantCtx, resolveDefaultMod15Permissions('POST', '/api/v1/projects/reports/PROFITABILITY'))
    ).not.toThrow();

    // 2. Anti-escalada en Reporting: SALES_LEAD / INVENTORY_OPS bloqueados en mutaciones; OWNER_ADMIN / GENERAL_MANAGER permitidos
    for (const caller of [salesLeadCtx, inventoryOpsCtx]) {
      expect(() =>
        assertErpPermissions(caller, resolveDefaultMod16Permissions('POST', '/api/v1/reporting/dashboards'))
      ).toThrow(/permisos/i);
      expect(() =>
        assertErpPermissions(caller, resolveDefaultMod16Permissions('POST', '/api/v1/reporting/schedules'))
      ).toThrow(/permisos/i);
      expect(() =>
        assertErpPermissions(caller, resolveDefaultMod16Permissions('DELETE', '/api/v1/reporting/queries/1'))
      ).toThrow(/permisos/i);
    }
    for (const manager of [ownerCtx, gmCtx]) {
      expect(() =>
        assertErpPermissions(manager, resolveDefaultMod16Permissions('POST', '/api/v1/reporting/dashboards'))
      ).not.toThrow();
      expect(() =>
        assertErpPermissions(manager, resolveDefaultMod16Permissions('DELETE', '/api/v1/reporting/queries/1'))
      ).not.toThrow();
    }

    // 3. CASHIER_POS puede imprimir/renderizar documentos pero no mutar dashboards
    expect(() =>
      assertErpPermissions(cashierCtx, resolveDefaultMod16Permissions('POST', '/api/v1/reporting/documents/13/100/render'))
    ).not.toThrow();
    expect(() =>
      assertErpPermissions(cashierCtx, resolveDefaultMod16Permissions('POST', '/api/v1/reporting/dashboards'))
    ).toThrow(/permisos/i);

    // 4. GENERAL_MANAGER bloqueado en políticas críticas de seguridad; OWNER_ADMIN permitido
    expect(() =>
      assertErpPermissions(gmCtx, resolveDefaultMod01Permissions('PUT', '/api/v1/admin/security/auth-policy'))
    ).toThrow(/permisos/i);
    expect(() =>
      assertErpPermissions(ownerCtx, resolveDefaultMod01Permissions('PUT', '/api/v1/admin/security/auth-policy'))
    ).not.toThrow();
  });

  it('bloquea POST /api/v1/finance/demo-seed fuera de VITEST con 410 ERP_DEMO_RETIRED', async () => {
    vi.stubEnv('VITEST', '');

    const res = await postDemoSeed(
      new NextRequest('https://erp.sitto.app/api/v1/finance/demo-seed', {
        method: 'POST',
        body: '{}',
      })
    );
    expect(res.status).toBe(410);
    expect((await res.json()).code).toBe('ERP_DEMO_RETIRED');
  });

  it('garantiza orden COA -> almacén en Mod 01, guard autoSeedCurrentYearPeriods y listado scoped en /api/v1/admin/companies', () => {
    const root = process.cwd();
    const mod01ServiceSrc = fs.readFileSync(
      path.join(root, 'src/modules/administration/mod01-postgres.service.ts'),
      'utf8'
    );
    const companiesRouteSrc = fs.readFileSync(
      path.join(root, 'src/app/api/v1/admin/companies/route.ts'),
      'utf8'
    );

    // COA se siembra antes de inv_warehouses y se resuelve inventory_account_id
    const idxCoaSeed = mod01ServiceSrc.indexOf('seedStandard8DrawerAccountsInTx');
    const idxWarehouseInsert = mod01ServiceSrc.indexOf('INSERT INTO inv_warehouses');
    expect(idxCoaSeed).toBeGreaterThan(-1);
    expect(idxWarehouseInsert).toBeGreaterThan(idxCoaSeed);
    expect(mod01ServiceSrc).toContain("whCols.has('inventory_account_id')");
    expect(mod01ServiceSrc).toContain('autoSeedCurrentYearPeriods');

    // GET /api/v1/admin/companies solo invoca listCompaniesUnscoped dentro de isUnauthenticatedAccessAllowed()
    const idxGet = companiesRouteSrc.indexOf('export async function GET');
    const idxPost = companiesRouteSrc.indexOf('export async function POST');
    const getBody = companiesRouteSrc.slice(idxGet, idxPost);
    expect(getBody).toContain('if (isUnauthenticatedAccessAllowed())');
    expect(getBody).toContain('const overview = await service.getOverviewSnapshot(ctx);');
    expect(getBody).not.toContain('allCompanies.filter');
  });
});
