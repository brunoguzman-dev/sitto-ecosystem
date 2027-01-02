import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import { resolveDefaultWarehouseCodeInTx } from '@/modules/inventory/mod09-operational-sync';
import {
  getCompanyFinanceSettingsInTx,
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import {
  computeDailyInternalCapacity,
  computeResourceWipCostBreakdown,
  enumerateDateRangeUtc,
  getIsoWeekdayUtc,
  Mod10ApiError,
  simulateCapacityAllocation,
  type CapacityAllocMethod,
  type DailyCapacityRuleInput,
  type OverloadMode,
  type ResourceIssueMethod,
  type ResourceType,
} from './mod10-shared';

let mod10SchemaInitPromise: Promise<void> | null = null;

export class Mod10ResourcesPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
  }

  async ensureMod10SchemaInitialized(): Promise<void> {
    if (!mod10SchemaInitPromise) {
      mod10SchemaInitPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'rsc_system_alerts'
           LIMIT 1`
        );
        if (chk.rows.length > 0) return;
        const ddl = readBootstrapSqlOrThrow(
          'prisma/erp_mod10_resources.sql',
          'tablas Recursos (Mod 10)'
        );
        await this.pool.query(ddl);
      })().catch((err) => {
        mod10SchemaInitPromise = null;
        throw err;
      });
    }
    await mod10SchemaInitPromise;
  }

  async ensureCompanyResourcesBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod10SchemaInitialized();

    const needDemo = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hasCoa = await client.query(
        `SELECT 1 FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.0.00.000' LIMIT 1`,
        [ctx.companyId]
      );
      if (hasCoa.rows.length === 0) {
        await this.finance.seedStandard8DrawerAccountsInTx(client, ctx);
      }

      const grpCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM rsc_groups WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(grpCnt.rows[0]?.cnt ?? 0) === 0) {
        const findParent = async (code: string) => {
          const r = await client.query(
            `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2 LIMIT 1`,
            [ctx.companyId, code]
          );
          return r.rows.length ? Number(r.rows[0].account_id) : null;
        };
        const pAssets = await findParent('1.0.00.000');
        const pCogs = await findParent('5.0.00.000');

        const accts: Array<{
          code: string;
          name: string;
          parentId: number | null;
          drawer: string;
          type: 'OTHER' | 'EXPENSE';
        }> = [
          { code: '1.1.04.002', name: 'Inventario en Proceso (WIP Producción)', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER' },
          { code: '5.1.03.001', name: 'Absorción Mano de Obra Directa', parentId: pCogs, drawer: 'COST_OF_SALES', type: 'EXPENSE' },
          { code: '5.1.03.002', name: 'Absorción Energía y Fuerza Motriz', parentId: pCogs, drawer: 'COST_OF_SALES', type: 'EXPENSE' },
          { code: '5.1.03.003', name: 'Absorción Depreciación Maquinaria', parentId: pCogs, drawer: 'COST_OF_SALES', type: 'EXPENSE' },
          { code: '5.1.03.004', name: 'Absorción Mantenimiento y Herramental', parentId: pCogs, drawer: 'COST_OF_SALES', type: 'EXPENSE' },
          { code: '5.1.03.005', name: 'Gastos Generales Planta Absorbidos', parentId: pCogs, drawer: 'COST_OF_SALES', type: 'EXPENSE' },
        ];

        for (const a of accts) {
          await client.query(
            `INSERT INTO fin_chart_of_accounts (
               company_id, account_code, format_code, name, parent_account_id,
               drawer_code, level_num, is_postable, account_type, currency_code
             ) VALUES ($1, $2::erp_code, $3::varchar, $4, $5, $6, 2, TRUE, $7, 'ALL')
             ON CONFLICT (company_id, account_code) DO UPDATE SET currency_code = 'ALL'`,
            [ctx.companyId, a.code, a.code, a.name, a.parentId, a.drawer, a.type]
          );
        }

        // 10 Componentes de Costo Estándar por defecto
        const compDefs: Array<[number, string, string]> = [
          [1, '1: Mano de Obra Directa', '5.1.03.001'],
          [2, '2: Energía Eléctrica y Fuerza Motriz', '5.1.03.002'],
          [3, '3: Depreciación Técnica Maquinaria', '5.1.03.003'],
          [4, '4: Mantenimiento y Consumibles', '5.1.03.004'],
          [5, '5: Supervisión de Planta', '5.1.03.005'],
          [6, '6: Refrigeración / Aire Comprimido', '5.1.03.005'],
          [7, '7: Herramental y Calibración', '5.1.03.004'],
          [8, '8: Seguridad Industrial y EPP', '5.1.03.005'],
          [9, '9: Control de Calidad en Línea', '5.1.03.005'],
          [10, '10: Overhead General de Celda', '5.1.03.005'],
        ];
        for (const [num, name, acct] of compDefs) {
          await client.query(
            `INSERT INTO rsc_cost_component_defs (company_id, component_num, name, default_gl_account_code)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (company_id, component_num) DO NOTHING`,
            [ctx.companyId, num, name, acct]
          );
        }

        // Grupos base
        for (const g of [
          { code: 'MAQ-IND', name: 'Maquinaria Industrial CNC / Prensas', type: 'MACHINE', uom: 'HORA', issue: 'BACKFLUSH' },
          { code: 'MOD-ESP', name: 'Mano de Obra Especializada', type: 'LABOR', uom: 'HORA', issue: 'MANUAL' },
          { code: 'SRV-PLANTA', name: 'Estaciones de Ensayo y Secado', type: 'OTHER', uom: 'CICLO', issue: 'BACKFLUSH' },
        ]) {
          await client.query(
            `INSERT INTO rsc_groups (company_id, code, name, resource_type, default_uom_text, default_issue_method)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (company_id, code) DO NOTHING`,
            [ctx.companyId, g.code, g.name, g.type, g.uom, g.issue]
          );
        }
      }

      const cr = await client.query(
        `SELECT company_code FROM adm_companies WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (String(cr.rows[0]?.company_code ?? '') !== 'GRUPO-IND-SUR-PY') return false;
      const rc = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM rsc_master WHERE company_id = $1`,
        [ctx.companyId]
      );
      return Number(rc.rows[0]?.cnt ?? 0) === 0;
    });

    if (needDemo) {
      await this.seedGrupoIndustrialSurResourcesDemo(ctx);
    }
  }

  private async seedGrupoIndustrialSurResourcesDemo(ctx: Mod02Context): Promise<void> {
    const groups = await this.listResourceGroups(ctx);
    const maqGrp = groups.find((g) => String(g.code) === 'MAQ-IND')!;
    const modGrp = groups.find((g) => String(g.code) === 'MOD-ESP')!;
    const srvGrp = groups.find((g) => String(g.code) === 'SRV-PLANTA')!;

    await this.createHoliday(ctx, {
      warehouseCode: 'ALM-PLANTA-01',
      holidayDate: '2026-12-08',
      description: 'Feriado Virgen de Caacupé (Planta Cerrada)',
      capacityMultiplier: '0',
    });

    const stdRules: DailyCapacityRuleInput[] = [
      { weekdayNum: 1, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 2, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 3, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 4, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 5, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 6, isWorkingDay: true, factor1: 1, factor2: 6, factor3: 1, factor4: '0.90', singleRunCap: '5.40' },
      { weekdayNum: 7, isWorkingDay: false, factor1: 0, factor2: 0, factor3: 0, factor4: '0.00', singleRunCap: '0.00' },
    ];

    const r1 = await this.createResource(ctx, {
      resourceCode: 'MAQ-CNC-01',
      resourceName: 'Centro de Mecanizado CNC 5 Ejes #1',
      resourceType: 'MACHINE',
      resGroupId: Number(maqGrp.res_group_id),
      uomText: 'HORA',
      issueMethod: 'BACKFLUSH',
      defaultWarehouseCode: 'ALM-PLANTA-01',
      allowOverloadMode: 'WARN',
      defaultAllocMethod: 'START_DATE_FORWARD',
      standardCostsLc: { '1': '45000', '2': '18500', '3': '22000', '4': '9500' },
      dailyCapacityRules: stdRules,
    });

    const r2 = await this.createResource(ctx, {
      resourceCode: 'MOD-SOLD-01',
      resourceName: 'Cuadrilla Soldadura TIG / MIG Industrial',
      resourceType: 'LABOR',
      resGroupId: Number(modGrp.res_group_id),
      uomText: 'HORA',
      issueMethod: 'MANUAL',
      defaultWarehouseCode: 'ALM-PLANTA-01',
      allowOverloadMode: 'WARN',
      defaultAllocMethod: 'ON_START_DATE',
      standardCostsLc: { '1': '65000', '4': '5000' },
      linkedEmployees: [{ employeeId: 101, employeeName: 'Equipo Soldadura Villeta', skillLevel: 'SENIOR', efficiencyFactor: '1.00000000' }],
      dailyCapacityRules: stdRules,
    });

    const r3 = await this.createResource(ctx, {
      resourceCode: 'EST-PRUEBA-01',
      resourceName: 'Banco de Pruebas Hidráulicas y Certificación',
      resourceType: 'OTHER',
      resGroupId: Number(srvGrp.res_group_id),
      uomText: 'CICLO',
      issueMethod: 'BACKFLUSH',
      defaultWarehouseCode: 'ALM-PLANTA-01',
      allowOverloadMode: 'WARN',
      defaultAllocMethod: 'END_DATE_BACKWARD',
      standardCostsLc: { '2': '25000', '9': '40000' },
      dailyCapacityRules: stdRules,
    });

    await this.setDailyInternalCapacities(ctx, {
      resourceIds: [r1.resourceId, r2.resourceId, r3.resourceId],
      warehouseCode: 'ALM-PLANTA-01',
      dateFrom: '2026-11-20',
      dateTo: '2026-11-30',
      overwriteManualOverrides: false,
      applyHolidays: true,
    });
  }

  // --------------------------------------------------------------------------
  // Utilidad Asiento Contable WIP Cuadrado (LC y SC)
  // --------------------------------------------------------------------------

  private async postResourceJeInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      postingDate: string;
      memo: string;
      sourceObjType: number;
      sourceDocEntry: number;
      lines: Array<{ accountCode: string; debitLc: string; creditLc: string; lineMemo: string; dim1Code?: string | null }>;
    }
  ): Promise<number | null> {
    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
    const dec = settings.decimalsAmounts;

    const clean = input.lines
      .map((l) => ({
        ...l,
        d: ErpDecimal.from(l.debitLc || '0', dec),
        c: ErpDecimal.from(l.creditLc || '0', dec),
      }))
      .filter((l) => l.d.gt(0) || l.c.gt(0));
    if (clean.length === 0) return null;

    const rateRes = await client.query(
      `SELECT rate FROM adm_exchange_rates
       WHERE company_id = $1 AND currency_code = $2::erp_currency AND rate_date <= $3::DATE
       ORDER BY rate_date DESC LIMIT 1`,
      [ctx.companyId, settings.systemCurrency, input.postingDate]
    );
    const scRate = rateRes.rows.length ? ErpDecimal.from(String(rateRes.rows[0].rate), 8) : ErpDecimal.from(7550, 8);
    const toSc = (amt: ErpDecimal) => {
      if (amt.isZero()) return ErpDecimal.zero(2);
      if (settings.systemCurrency === settings.localCurrency) return amt.round(2, 'HALF_UP');
      return settings.exchangeRateDisplayMode === 'DIRECT'
        ? amt.div(scRate, 2, 'HALF_UP')
        : amt.mul(scRate, 2, 'HALF_UP');
    };

    const withSc = clean.map((l) => ({ ...l, dSc: toSc(l.d), cSc: toSc(l.c) }));
    let sumDSc = ErpDecimal.zero(2);
    let sumCSc = ErpDecimal.zero(2);
    for (const l of withSc) {
      sumDSc = sumDSc.add(l.dSc);
      sumCSc = sumCSc.add(l.cSc);
    }
    const diffSc = sumDSc.sub(sumCSc);
    if (!diffSc.isZero()) {
      const target = withSc.find((l) => (diffSc.gt(0) ? l.cSc.gt(0) : l.dSc.gt(0))) ?? withSc[withSc.length - 1];
      if (diffSc.gt(0)) target.cSc = target.cSc.add(diffSc);
      else target.dSc = target.dSc.add(diffSc.abs());
    }

    const je = await this.finance.postJournalEntryInTx(
      client,
      ctx,
      {
        transType: input.sourceObjType,
        postingDate: input.postingDate,
        dueDate: input.postingDate,
        taxDate: input.postingDate,
        memo: input.memo,
        lines: withSc.map((l) => ({
          accountCode: l.accountCode,
          debitLC: l.d.toFixed(dec),
          creditLC: l.c.toFixed(dec),
          debitSC: l.dSc.toFixed(2),
          creditSC: l.cSc.toFixed(2),
          lineMemo: l.lineMemo,
          dim1Code: l.dim1Code ?? null,
        })),
      },
      { bypassBudgetCheck: true, sourceObjType: input.sourceObjType, sourceDocEntry: input.sourceDocEntry }
    );
    return je.transId;
  }

  // --------------------------------------------------------------------------
  // 1. Setup: Componentes de Costo, Grupos y Feriados
  // --------------------------------------------------------------------------

  async listCostComponents(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM rsc_cost_component_defs WHERE company_id = $1 ORDER BY component_num ASC`,
        [ctx.companyId]
      );
      return r.rows;
    });
  }

  async upsertCostComponents(
    ctx: Mod02Context,
    components: Array<{ componentNum: number; name: string; defaultGlAccountCode?: string | null; isActive?: boolean }>
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      for (const c of components) {
        if (c.componentNum < 1 || c.componentNum > 10) {
          throw new Mod10ApiError(400, 'RSC_INVALID_COMP_NUM', `Componente ${c.componentNum} debe estar entre 1 y 10.`);
        }
        await client.query(
          `INSERT INTO rsc_cost_component_defs (company_id, component_num, name, default_gl_account_code, is_active)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (company_id, component_num) DO UPDATE SET
             name = EXCLUDED.name,
             default_gl_account_code = EXCLUDED.default_gl_account_code,
             is_active = EXCLUDED.is_active`,
          [ctx.companyId, c.componentNum, c.name.trim(), c.defaultGlAccountCode ?? '5.1.03.001', c.isActive !== false]
        );
      }
      const r = await client.query(
        `SELECT * FROM rsc_cost_component_defs WHERE company_id = $1 ORDER BY component_num ASC`,
        [ctx.companyId]
      );
      return r.rows;
    });
  }

  async listResourceGroups(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM rsc_groups WHERE company_id = $1 ORDER BY res_group_id ASC`,
        [ctx.companyId]
      );
      return r.rows;
    });
  }

  async createResourceGroup(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      resourceType: ResourceType;
      defaultUomText?: string;
      defaultIssueMethod?: ResourceIssueMethod;
      defaultWipAccountCode?: string;
      defaultExpAccountCode?: string;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `INSERT INTO rsc_groups (
           company_id, code, name, resource_type, default_uom_text,
           default_issue_method, default_wip_account_code, default_exp_account_code
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING *`,
        [
          ctx.companyId,
          input.code.trim().toUpperCase(),
          input.name.trim(),
          input.resourceType,
          input.defaultUomText ?? 'HORA',
          input.defaultIssueMethod ?? 'BACKFLUSH',
          input.defaultWipAccountCode ?? '1.1.04.002',
          input.defaultExpAccountCode ?? '5.1.03.001',
        ]
      );
      return r.rows[0];
    });
  }

  async listHolidays(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM rsc_plant_holidays WHERE company_id = $1 ORDER BY holiday_date ASC`,
        [ctx.companyId]
      );
      return r.rows.map((h) => ({ ...h, holiday_date: isoDate(h.holiday_date) }));
    });
  }

  async createHoliday(
    ctx: Mod02Context,
    input: { warehouseCode?: string; holidayDate: string; description: string; capacityMultiplier?: string | number }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `INSERT INTO rsc_plant_holidays (company_id, warehouse_code, holiday_date, description, capacity_multiplier)
         VALUES ($1, $2, $3::DATE, $4, $5)
         ON CONFLICT (company_id, warehouse_code, holiday_date) DO UPDATE SET
           description = EXCLUDED.description,
           capacity_multiplier = EXCLUDED.capacity_multiplier
         RETURNING *`,
        [
          ctx.companyId,
          input.warehouseCode?.trim() || 'ALL',
          input.holidayDate,
          input.description.trim(),
          ErpDecimal.from(input.capacityMultiplier ?? '0', 8).toFixed(8),
        ]
      );
      return { ...r.rows[0], holiday_date: isoDate(r.rows[0].holiday_date) };
    });
  }

  // --------------------------------------------------------------------------
  // 2. Datos Maestros de Recursos (ObjType 290) + Segregación Tipo-Vínculo
  // --------------------------------------------------------------------------

  async listResources(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const rRes = await client.query(
        `SELECT r.*, g.code AS group_code, g.name AS group_name
         FROM rsc_master r
         JOIN rsc_groups g ON g.res_group_id = r.res_group_id
         WHERE r.company_id = $1
         ORDER BY r.resource_code ASC`,
        [ctx.companyId]
      );
      const rulesRes = await client.query(
        `SELECT * FROM rsc_daily_capacity_rules WHERE company_id = $1 ORDER BY resource_id ASC, weekday_num ASC`,
        [ctx.companyId]
      );
      const whRes = await client.query(
        `SELECT * FROM rsc_warehouses WHERE company_id = $1 ORDER BY resource_id ASC, warehouse_code ASC`,
        [ctx.companyId]
      );
      const faRes = await client.query(
        `SELECT * FROM rsc_linked_fixed_assets WHERE company_id = $1`,
        [ctx.companyId]
      );
      const empRes = await client.query(
        `SELECT * FROM rsc_linked_employees WHERE company_id = $1`,
        [ctx.companyId]
      );

      const groupBy = (rows: Array<Record<string, unknown>>) => {
        const m = new Map<number, Array<Record<string, unknown>>>();
        for (const row of rows) {
          const rid = Number(row.resource_id);
          const list = m.get(rid) ?? [];
          list.push(row);
          m.set(rid, list);
        }
        return m;
      };
      const rulesMap = groupBy(rulesRes.rows);
      const whMap = groupBy(whRes.rows);
      const faMap = groupBy(faRes.rows);
      const empMap = groupBy(empRes.rows);

      return rRes.rows.map((r) => {
        const rid = Number(r.resource_id);
        return {
          ...r,
          rules: rulesMap.get(rid) ?? [],
          warehouses: whMap.get(rid) ?? [],
          linkedFixedAssets: faMap.get(rid) ?? [],
          linkedEmployees: empMap.get(rid) ?? [],
        };
      });
    });
  }

  private validateLinkSegregation(
    resourceType: ResourceType,
    linkedAssetCount: number,
    linkedEmployeeCount: number
  ) {
    if (resourceType === 'MACHINE' && linkedEmployeeCount > 0) {
      throw new Mod10ApiError(
        422,
        'RSC_INVALID_LINK_FOR_TYPE',
        'Un recurso de tipo MACHINE solo admite vínculos con Activos Fijos, no con Empleados.'
      );
    }
    if (resourceType === 'LABOR' && linkedAssetCount > 0) {
      throw new Mod10ApiError(
        422,
        'RSC_INVALID_LINK_FOR_TYPE',
        'Un recurso de tipo LABOR solo admite vínculos con Empleados, no con Activos Fijos.'
      );
    }
    if (resourceType === 'OTHER' && (linkedAssetCount > 0 || linkedEmployeeCount > 0)) {
      throw new Mod10ApiError(
        422,
        'RSC_INVALID_LINK_FOR_TYPE',
        'Un recurso de tipo OTHER no admite vínculos externos de Activos Fijos ni Empleados.'
      );
    }
  }

  async createResource(
    ctx: Mod02Context,
    input: {
      resourceCode: string;
      resourceName: string;
      foreignName?: string | null;
      resourceType: ResourceType;
      resGroupId?: number | null;
      uomText?: string;
      timePerResUnitSec?: number;
      resUnitsPerTime?: string | number;
      issueMethod?: ResourceIssueMethod;
      defaultWarehouseCode?: string;
      wipAccountCode?: string | null;
      expenseAccountCode?: string | null;
      componentAccountsJson?: Record<string, string>;
      allowOverloadMode?: OverloadMode;
      defaultAllocMethod?: CapacityAllocMethod;
      standardCostsLc?: Record<string, string | number>;
      dim1Code?: string | null;
      dim2Code?: string | null;
      warehouseCodes?: string[];
      linkedFixedAssetIds?: number[];
      linkedEmployees?: Array<{
        employeeId: number;
        employeeName?: string;
        skillLevel?: string;
        efficiencyFactor?: string;
      }>;
      dailyCapacityRules?: DailyCapacityRuleInput[];
      remarks?: string | null;
    }
  ): Promise<{ resourceId: number; resourceCode: string; totalStdCostLc: string }> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    const faIds = input.linkedFixedAssetIds ?? [];
    const emps = input.linkedEmployees ?? [];
    this.validateLinkSegregation(input.resourceType, faIds.length, emps.length);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let groupId = input.resGroupId ?? null;
      if (!groupId) {
        const gRes = await client.query(
          `SELECT res_group_id FROM rsc_groups WHERE company_id = $1 AND resource_type = $2 ORDER BY res_group_id ASC LIMIT 1`,
          [ctx.companyId, input.resourceType]
        );
        if (!gRes.rows.length) {
          throw new Mod10ApiError(404, 'RSC_GROUP_NOT_FOUND', `Grupo de recursos para ${input.resourceType} no encontrado.`);
        }
        groupId = Number(gRes.rows[0].res_group_id);
      }

      const std = input.standardCostsLc ?? {};
      const cVal = (n: number) => ErpDecimal.from(std[String(n)] ?? '0', 6).toFixed(6);
      const defWh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId, input.defaultWarehouseCode);

      const ins = await client.query(
        `INSERT INTO rsc_master (
           company_id, resource_code, resource_name, foreign_name, resource_type, res_group_id,
           uom_text, time_per_res_unit_sec, res_units_per_time, issue_method,
           std_cost_1_lc, std_cost_2_lc, std_cost_3_lc, std_cost_4_lc, std_cost_5_lc,
           std_cost_6_lc, std_cost_7_lc, std_cost_8_lc, std_cost_9_lc, std_cost_10_lc,
           default_warehouse_code, wip_account_code, expense_account_code, component_accounts_json,
           dim1_code, dim2_code, allow_overload_mode, default_alloc_method, remarks,
           created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10,
           $11, $12, $13, $14, $15,
           $16, $17, $18, $19, $20,
           $21, $22, $23, $24::jsonb,
           $25, $26, $27, $28, $29,
           $30, $30
         ) RETURNING resource_id, resource_code, total_std_cost_lc`,
        [
          ctx.companyId,
          input.resourceCode.trim().toUpperCase(),
          input.resourceName.trim(),
          input.foreignName ?? null,
          input.resourceType,
          groupId,
          input.uomText ?? 'HORA',
          input.timePerResUnitSec ?? 3600,
          ErpDecimal.from(input.resUnitsPerTime ?? '1', 6).toFixed(6),
          input.issueMethod ?? 'BACKFLUSH',
          cVal(1), cVal(2), cVal(3), cVal(4), cVal(5),
          cVal(6), cVal(7), cVal(8), cVal(9), cVal(10),
          defWh,
          input.wipAccountCode ?? null,
          input.expenseAccountCode ?? null,
          JSON.stringify(input.componentAccountsJson ?? {}),
          input.dim1Code ?? null,
          input.dim2Code ?? null,
          input.allowOverloadMode ?? 'WARN',
          input.defaultAllocMethod ?? 'ON_START_DATE',
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const resourceId = Number(ins.rows[0].resource_id);

      const whList = Array.from(new Set([defWh, ...(input.warehouseCodes ?? [])]));
      for (const wh of whList) {
        await client.query(
          `INSERT INTO rsc_warehouses (company_id, resource_id, warehouse_code)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [ctx.companyId, resourceId, wh]
        );
      }

      const defaultRules: DailyCapacityRuleInput[] =
        input.dailyCapacityRules?.length
          ? input.dailyCapacityRules
          : [1, 2, 3, 4, 5, 6, 7].map((d) => ({
              weekdayNum: d,
              isWorkingDay: d <= 5,
              factor1: 1,
              factor2: d <= 5 ? 8 : 0,
              factor3: 1,
              factor4: 1,
              singleRunCap: d <= 5 ? 8 : 0,
            }));

      for (const rl of defaultRules) {
        const calc = computeDailyInternalCapacity(rl);
        if (ErpDecimal.from(rl.singleRunCap ?? '0', 6).gt(calc.internalCap)) {
          throw new Mod10ApiError(
            422,
            'RSC_INVALID_SINGLE_RUN_CAP',
            `La capacidad de ejecución única (${rl.singleRunCap}) no puede superar la capacidad interna diaria (${calc.internalCap}).`
          );
        }
        await client.query(
          `INSERT INTO rsc_daily_capacity_rules (
             company_id, resource_id, weekday_num, is_working_day,
             factor_1, factor_2, factor_3, factor_4, single_run_cap, remarks
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (company_id, resource_id, weekday_num) DO UPDATE SET
             is_working_day = EXCLUDED.is_working_day,
             factor_1 = EXCLUDED.factor_1,
             factor_2 = EXCLUDED.factor_2,
             factor_3 = EXCLUDED.factor_3,
             factor_4 = EXCLUDED.factor_4,
             single_run_cap = EXCLUDED.single_run_cap`,
          [
            ctx.companyId,
            resourceId,
            rl.weekdayNum,
            rl.isWorkingDay,
            ErpDecimal.from(rl.factor1, 6).toFixed(6),
            ErpDecimal.from(rl.factor2, 6).toFixed(6),
            ErpDecimal.from(rl.factor3, 6).toFixed(6),
            ErpDecimal.from(rl.factor4, 6).toFixed(6),
            calc.singleRunCap,
            rl.remarks ?? null,
          ]
        );
      }

      for (const aid of faIds) {
        await client.query(
          `INSERT INTO rsc_linked_fixed_assets (company_id, resource_id, asset_id)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [ctx.companyId, resourceId, aid]
        );
      }

      for (const emp of emps) {
        await client.query(
          `INSERT INTO rsc_linked_employees (
             company_id, resource_id, employee_id, employee_name, skill_level, efficiency_factor
           ) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
          [
            ctx.companyId,
            resourceId,
            emp.employeeId,
            emp.employeeName ?? `Colaborador #${emp.employeeId}`,
            emp.skillLevel ?? 'ESTANDAR',
            emp.efficiencyFactor ?? '1.00000000',
          ]
        );
      }

      return {
        resourceId,
        resourceCode: String(ins.rows[0].resource_code),
        totalStdCostLc: String(ins.rows[0].total_std_cost_lc),
      };
    });
  }

  async updateResource(
    ctx: Mod02Context,
    input: {
      resourceId: number;
      resourceCode?: string;
      resourceName?: string;
      isActive?: boolean;
      isFrozen?: boolean;
      allowOverloadMode?: OverloadMode;
      defaultAllocMethod?: CapacityAllocMethod;
      standardCostsLc?: Record<string, string | number>;
      componentAccountsJson?: Record<string, string>;
      linkedFixedAssetIds?: number[];
      linkedEmployees?: Array<{ employeeId: number; employeeName?: string; skillLevel?: string }>;
    }
  ): Promise<{ resourceId: number; updated: boolean }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM rsc_master WHERE company_id = $1 AND resource_id = $2 FOR UPDATE`,
        [ctx.companyId, input.resourceId]
      );
      if (!curRes.rows.length) {
        throw new Mod10ApiError(404, 'RSC_NOT_FOUND', `Recurso #${input.resourceId} no encontrado.`);
      }
      const cur = curRes.rows[0];
      const rType = String(cur.resource_type) as ResourceType;

      if (input.linkedFixedAssetIds !== undefined || input.linkedEmployees !== undefined) {
        this.validateLinkSegregation(
          rType,
          (input.linkedFixedAssetIds ?? []).length,
          (input.linkedEmployees ?? []).length
        );
      }

      if (input.resourceCode && input.resourceCode.trim().toUpperCase() !== String(cur.resource_code)) {
        const hasMovs = await client.query(
          `SELECT 1 FROM rsc_capacity_ledger WHERE company_id = $1 AND resource_id = $2 LIMIT 1`,
          [ctx.companyId, input.resourceId]
        );
        if (hasMovs.rows.length) {
          throw new Mod10ApiError(
            409,
            'RSC_CODE_IMMUTABLE',
            `No se puede cambiar el código del recurso '${cur.resource_code}' porque ya posee movimientos en el ledger de capacidad.`
          );
        }
      }

      const std = input.standardCostsLc ?? {};
      const pickStd = (n: number) =>
        std[String(n)] !== undefined
          ? ErpDecimal.from(std[String(n)], 6).toFixed(6)
          : String(cur[`std_cost_${n}_lc`]);

      await client.query(
        `UPDATE rsc_master
         SET resource_name = $3,
             is_active = $4,
             is_frozen = $5,
             allow_overload_mode = $6,
             default_alloc_method = $7,
             std_cost_1_lc = $8, std_cost_2_lc = $9, std_cost_3_lc = $10, std_cost_4_lc = $11, std_cost_5_lc = $12,
             std_cost_6_lc = $13, std_cost_7_lc = $14, std_cost_8_lc = $15, std_cost_9_lc = $16, std_cost_10_lc = $17,
             component_accounts_json = $18::jsonb,
             updated_at = NOW(),
             updated_by = $19,
             version = version + 1
         WHERE company_id = $1 AND resource_id = $2`,
        [
          ctx.companyId,
          input.resourceId,
          input.resourceName?.trim() ?? String(cur.resource_name),
          input.isActive ?? Boolean(cur.is_active),
          input.isFrozen ?? Boolean(cur.is_frozen),
          input.allowOverloadMode ?? String(cur.allow_overload_mode),
          input.defaultAllocMethod ?? String(cur.default_alloc_method),
          pickStd(1), pickStd(2), pickStd(3), pickStd(4), pickStd(5),
          pickStd(6), pickStd(7), pickStd(8), pickStd(9), pickStd(10),
          JSON.stringify(input.componentAccountsJson ?? cur.component_accounts_json ?? {}),
          ctx.userId,
        ]
      );

      if (input.linkedFixedAssetIds !== undefined) {
        await client.query(
          `DELETE FROM rsc_linked_fixed_assets WHERE company_id = $1 AND resource_id = $2`,
          [ctx.companyId, input.resourceId]
        );
        for (const aid of input.linkedFixedAssetIds) {
          await client.query(
            `INSERT INTO rsc_linked_fixed_assets (company_id, resource_id, asset_id) VALUES ($1, $2, $3)`,
            [ctx.companyId, input.resourceId, aid]
          );
        }
      }

      if (input.linkedEmployees !== undefined) {
        await client.query(
          `DELETE FROM rsc_linked_employees WHERE company_id = $1 AND resource_id = $2`,
          [ctx.companyId, input.resourceId]
        );
        for (const emp of input.linkedEmployees) {
          await client.query(
            `INSERT INTO rsc_linked_employees (company_id, resource_id, employee_id, employee_name, skill_level)
             VALUES ($1, $2, $3, $4, $5)`,
            [ctx.companyId, input.resourceId, emp.employeeId, emp.employeeName ?? `Colaborador #${emp.employeeId}`, emp.skillLevel ?? 'ESTANDAR']
          );
        }
      }

      return { resourceId: input.resourceId, updated: true };
    });
  }

  private async resolveResourceInTx(
    client: PoolClient,
    companyId: number,
    ref: { resourceId?: number | null; resourceCode?: string | null },
    forUpdate = false
  ): Promise<Record<string, unknown>> {
    const lock = forUpdate ? 'FOR UPDATE' : '';
    const r = ref.resourceId
      ? await client.query(
          `SELECT * FROM rsc_master WHERE company_id = $1 AND resource_id = $2 LIMIT 1 ${lock}`,
          [companyId, ref.resourceId]
        )
      : await client.query(
          `SELECT * FROM rsc_master WHERE company_id = $1 AND resource_code = $2 LIMIT 1 ${lock}`,
          [companyId, String(ref.resourceCode ?? '').trim().toUpperCase()]
        );
    if (!r.rows.length) {
      throw new Mod10ApiError(
        404,
        'RSC_NOT_FOUND',
        `Recurso '${ref.resourceCode ?? ref.resourceId}' no encontrado.`
      );
    }
    return r.rows[0];
  }

  // --------------------------------------------------------------------------
  // 3. Capacidad Diaria, Overrides Manuales y Ajustes (Modules/09.md §3.2)
  // --------------------------------------------------------------------------

  async listCapacities(
    ctx: Mod02Context,
    filters?: { resourceCode?: string | null; warehouseCode?: string | null; dateFrom?: string | null; dateTo?: string | null }
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const conds: string[] = ['c.company_id = $1'];
      const vals: unknown[] = [ctx.companyId];
      if (filters?.resourceCode) {
        vals.push(filters.resourceCode.trim().toUpperCase());
        conds.push(`r.resource_code = $${vals.length}`);
      }
      if (filters?.warehouseCode) {
        vals.push(filters.warehouseCode.trim());
        conds.push(`c.warehouse_code = $${vals.length}`);
      }
      if (filters?.dateFrom) {
        vals.push(filters.dateFrom);
        conds.push(`c.capacity_date >= $${vals.length}::DATE`);
      }
      if (filters?.dateTo) {
        vals.push(filters.dateTo);
        conds.push(`c.capacity_date <= $${vals.length}::DATE`);
      }

      const res = await client.query(
        `SELECT c.*, r.resource_code, r.resource_name, r.resource_type, r.uom_text, r.allow_overload_mode
         FROM rsc_capacity_calendar c
         JOIN rsc_master r ON r.resource_id = c.resource_id AND r.company_id = c.company_id
         WHERE ${conds.join(' AND ')}
         ORDER BY c.capacity_date ASC, r.resource_code ASC
         LIMIT 500`,
        vals
      );
      return res.rows.map((row) => ({
        ...row,
        capacity_date: isoDate(row.capacity_date),
      }));
    });
  }

  async setDailyInternalCapacities(
    ctx: Mod02Context,
    input: {
      resourceIds?: number[];
      resourceCodes?: string[];
      warehouseCode?: string;
      dateFrom: string;
      dateTo: string;
      overwriteManualOverrides?: boolean;
      applyHolidays?: boolean;
    }
  ): Promise<{ daysUpdated: number; daysSkippedOverride: number }> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    const dates = enumerateDateRangeUtc(input.dateFrom, input.dateTo);
    const overwriteManual = Boolean(input.overwriteManualOverrides);
    const applyHolidays = input.applyHolidays !== false;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const wh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId, input.warehouseCode);
      const resIds: number[] = [];
      if (input.resourceIds?.length) {
        resIds.push(...input.resourceIds.slice().sort((a, b) => a - b));
      } else if (input.resourceCodes?.length) {
        for (const rc of input.resourceCodes) {
          const r = await this.resolveResourceInTx(client, ctx.companyId, { resourceCode: rc });
          resIds.push(Number(r.resource_id));
        }
        resIds.sort((a, b) => a - b);
      } else {
        const all = await client.query(
          `SELECT resource_id FROM rsc_master WHERE company_id = $1 AND is_active = TRUE ORDER BY resource_id ASC`,
          [ctx.companyId]
        );
        for (const r of all.rows) resIds.push(Number(r.resource_id));
      }

      const holRes = await client.query(
        `SELECT warehouse_code, holiday_date, capacity_multiplier
         FROM rsc_plant_holidays
         WHERE company_id = $1 AND holiday_date BETWEEN $2::DATE AND $3::DATE`,
        [ctx.companyId, input.dateFrom, input.dateTo]
      );
      const holByWhDate = new Map<string, string>();
      for (const h of holRes.rows) {
        holByWhDate.set(`${h.warehouse_code}:${isoDate(h.holiday_date)}`, String(h.capacity_multiplier));
      }

      let daysUpdated = 0;
      let daysSkippedOverride = 0;

      for (const rid of resIds) {
        const rulesRes = await client.query(
          `SELECT * FROM rsc_daily_capacity_rules WHERE company_id = $1 AND resource_id = $2`,
          [ctx.companyId, rid]
        );
        const rulesByDay = new Map<number, Record<string, unknown>>();
        for (const rl of rulesRes.rows) rulesByDay.set(Number(rl.weekday_num), rl);

        for (const d of dates) {
          const curRes = await client.query(
            `SELECT * FROM rsc_capacity_calendar
             WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE
             FOR UPDATE`,
            [ctx.companyId, rid, wh, d]
          );
          const cur = curRes.rows[0];
          if (cur && Boolean(cur.is_manual_override) && !overwriteManual) {
            daysSkippedOverride++;
            continue;
          }

          const wd = getIsoWeekdayUtc(d);
          const rule = rulesByDay.get(wd);
          const holMult =
            applyHolidays
              ? holByWhDate.get(`${wh}:${d}`) ?? holByWhDate.get(`ALL:${d}`) ?? null
              : null;

          const computed = rule
            ? computeDailyInternalCapacity(
                {
                  isWorkingDay: Boolean(rule.is_working_day),
                  factor1: String(rule.factor_1),
                  factor2: String(rule.factor_2),
                  factor3: String(rule.factor_3),
                  factor4: String(rule.factor_4),
                  singleRunCap: String(rule.single_run_cap),
                },
                holMult
              )
            : { internalCap: '0.000000', singleRunCap: '0.000000' };

          const oldInt = cur ? ErpDecimal.from(String(cur.internal_cap), 6) : ErpDecimal.zero(6);
          const newInt = ErpDecimal.from(computed.internalCap, 6);
          const deltaInt = newInt.sub(oldInt);
          const isHol = holMult !== null;

          await client.query(
            `INSERT INTO rsc_capacity_calendar (
               company_id, resource_id, warehouse_code, capacity_date,
               internal_cap, single_run_cap, is_holiday, is_manual_override
             ) VALUES ($1, $2, $3, $4::DATE, $5, $6, $7, FALSE)
             ON CONFLICT (company_id, resource_id, warehouse_code, capacity_date) DO UPDATE SET
               internal_cap = EXCLUDED.internal_cap,
               single_run_cap = EXCLUDED.single_run_cap,
               is_holiday = EXCLUDED.is_holiday,
               is_manual_override = FALSE,
               updated_at = NOW(),
               version = rsc_capacity_calendar.version + 1`,
            [ctx.companyId, rid, wh, d, computed.internalCap, computed.singleRunCap, isHol]
          );

          await client.query(
            `INSERT INTO rsc_capacity_ledger (
               company_id, resource_id, warehouse_code, capacity_date,
               action_type, delta_internal, remarks, created_by
             ) VALUES ($1, $2, $3, $4::DATE, 'SET_INTERNAL', $5, $6, $7)`,
            [
              ctx.companyId,
              rid,
              wh,
              d,
              deltaInt.toFixed(6),
              isHol ? `Fijar capacidad con feriado (mult ${holMult})` : 'Generación calendario diario',
              ctx.userId,
            ]
          );
          daysUpdated++;
        }
      }

      return { daysUpdated, daysSkippedOverride };
    });
  }

  async adjustInternalCapacity(
    ctx: Mod02Context,
    input: {
      resourceId?: number | null;
      resourceCode?: string | null;
      warehouseCode?: string;
      dateFrom: string;
      dateTo?: string;
      adjustmentMode: 'SET_ABSOLUTE' | 'ADD_DELTA';
      newInternalCap?: string | number;
      deltaInternalCap?: string | number;
      newSingleRunCap?: string | number;
      markAsManualOverride?: boolean;
      remarks?: string;
    }
  ): Promise<{
    adjustedDays: number;
    overloadAlertsTriggered: Array<{
      capacityDate: string;
      deficitQty: string;
      affectedOrderEntries: number[];
      alertCode: string;
    }>;
  }> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    const dates = enumerateDateRangeUtc(input.dateFrom, input.dateTo ?? input.dateFrom);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const wh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId, input.warehouseCode);
      const rsc = await this.resolveResourceInTx(client, ctx.companyId, {
        resourceId: input.resourceId,
        resourceCode: input.resourceCode,
      });
      const rid = Number(rsc.resource_id);
      const markManual = input.markAsManualOverride !== false;
      const alerts: Array<{
        capacityDate: string;
        deficitQty: string;
        affectedOrderEntries: number[];
        alertCode: string;
      }> = [];

      for (const d of dates) {
        await client.query(
          `INSERT INTO rsc_capacity_calendar (
             company_id, resource_id, warehouse_code, capacity_date, internal_cap, single_run_cap
           ) VALUES ($1, $2, $3, $4::DATE, 0, 0) ON CONFLICT DO NOTHING`,
          [ctx.companyId, rid, wh, d]
        );
        const curRes = await client.query(
          `SELECT * FROM rsc_capacity_calendar
           WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE
           FOR UPDATE`,
          [ctx.companyId, rid, wh, d]
        );
        const cur = curRes.rows[0];
        const oldInt = ErpDecimal.from(String(cur.internal_cap), 6);
        const committed = ErpDecimal.from(String(cur.committed_cap), 6);
        const consumed = ErpDecimal.from(String(cur.consumed_cap), 6);

        let newInt =
          input.adjustmentMode === 'SET_ABSOLUTE'
            ? ErpDecimal.from(input.newInternalCap ?? '0', 6)
            : oldInt.add(ErpDecimal.from(input.deltaInternalCap ?? '0', 6));
        if (newInt.lt(0)) newInt = ErpDecimal.zero(6);

        let newSingle =
          input.newSingleRunCap !== undefined
            ? ErpDecimal.from(input.newSingleRunCap, 6)
            : ErpDecimal.from(String(cur.single_run_cap), 6);
        if (newSingle.gt(newInt)) newSingle = newInt;

        const deltaInt = newInt.sub(oldInt);

        await client.query(
          `UPDATE rsc_capacity_calendar
           SET internal_cap = $5,
               single_run_cap = $6,
               is_manual_override = $7,
               memo = $8,
               updated_at = NOW(),
               version = version + 1
           WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE`,
          [
            ctx.companyId,
            rid,
            wh,
            d,
            newInt.toFixed(6),
            newSingle.toFixed(6),
            markManual,
            input.remarks ?? 'Ajuste manual de capacidad',
          ]
        );

        await client.query(
          `INSERT INTO rsc_capacity_ledger (
             company_id, resource_id, warehouse_code, capacity_date,
             action_type, source_obj_type, delta_internal, remarks, created_by
           ) VALUES ($1, $2, $3, $4::DATE, 'ADJUST_INTERNAL', 291, $5, $6, $7)`,
          [ctx.companyId, rid, wh, d, deltaInt.toFixed(6), input.remarks ?? 'Ajuste manual', ctx.userId]
        );

        // Edge Case #1 / Gate 09 #8: Detectar sobrecarga causada por reducción cuando ya hay comprometido
        const availAfter = newInt.sub(committed).sub(consumed);
        if (availAfter.lt(0)) {
          const deficit = availAfter.abs();
          const ordRes = await client.query(
            `SELECT DISTINCT source_doc_entry
             FROM rsc_capacity_ledger
             WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE
               AND source_doc_entry IS NOT NULL
             GROUP BY source_doc_entry
             HAVING COALESCE(SUM(delta_committed), 0) > 0`,
            [ctx.companyId, rid, wh, d]
          );
          const affectedOrders = ordRes.rows.map((o) => Number(o.source_doc_entry));
          const msg = `Sobrecarga detectada en ${rsc.resource_code} (${d}): disponible ${availAfter.toFixed(2)}, órdenes afectadas: ${affectedOrders.join(', ') || 'ninguna'}.`;

          await client.query(
            `INSERT INTO rsc_system_alerts (
               company_id, alert_code, resource_id, warehouse_code, capacity_date,
               deficit_qty, affected_orders_json, message
             ) VALUES ($1, 'RSC_CAPACITY_OVERLOAD_DETECTED', $2, $3, $4::DATE, $5, $6::jsonb, $7)`,
            [ctx.companyId, rid, wh, d, deficit.toFixed(6), JSON.stringify(affectedOrders), msg]
          );

          await client.query(
            `INSERT INTO demo_outbox_events (
               company_id, flow_id, topic, target_role, kanban_column, payload_json
             ) VALUES ($1, 0, 'RSC_CAPACITY_OVERLOAD_DETECTED', 'PRODUCCION', 'BLOQUEADA', $2::jsonb)`,
            [
              ctx.companyId,
              JSON.stringify({
                alertCode: 'RSC_CAPACITY_OVERLOAD_DETECTED',
                resourceCode: rsc.resource_code,
                warehouseCode: wh,
                capacityDate: d,
                deficitQty: deficit.toFixed(6),
                affectedOrders,
                message: msg,
              }),
            ]
          );

          alerts.push({
            capacityDate: d,
            deficitQty: deficit.toFixed(6),
            affectedOrderEntries: affectedOrders,
            alertCode: 'RSC_CAPACITY_OVERLOAD_DETECTED',
          });
        }
      }

      return { adjustedDays: dates.length, overloadAlertsTriggered: alerts };
    });
  }

  async setSingleRunCapacities(
    ctx: Mod02Context,
    input: {
      resourceId?: number | null;
      resourceCode?: string | null;
      warehouseCode?: string;
      dateFrom: string;
      dateTo: string;
      singleRunCap: string | number;
    }
  ): Promise<{ updatedDays: number }> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    const dates = enumerateDateRangeUtc(input.dateFrom, input.dateTo);
    const targetSingle = ErpDecimal.from(input.singleRunCap, 6);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const wh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId, input.warehouseCode);
      const rsc = await this.resolveResourceInTx(client, ctx.companyId, {
        resourceId: input.resourceId,
        resourceCode: input.resourceCode,
      });
      const rid = Number(rsc.resource_id);
      for (const d of dates) {
        const curRes = await client.query(
          `SELECT * FROM rsc_capacity_calendar
           WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE
           FOR UPDATE`,
          [ctx.companyId, rid, wh, d]
        );
        if (!curRes.rows.length) continue;
        const internal = ErpDecimal.from(String(curRes.rows[0].internal_cap), 6);
        if (targetSingle.gt(internal)) {
          throw new Mod10ApiError(
            422,
            'RSC_INVALID_SINGLE_RUN_CAP',
            `Single Run Cap (${targetSingle.toFixed(2)}) excede capacidad interna (${internal.toFixed(2)}) en fecha ${d}.`
          );
        }
        const delta = targetSingle.sub(String(curRes.rows[0].single_run_cap));
        await client.query(
          `UPDATE rsc_capacity_calendar SET single_run_cap = $5, updated_at = NOW()
           WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE`,
          [ctx.companyId, rid, wh, d, targetSingle.toFixed(6)]
        );
        await client.query(
          `INSERT INTO rsc_capacity_ledger (
             company_id, resource_id, warehouse_code, capacity_date,
             action_type, source_obj_type, delta_single_run, remarks, created_by
           ) VALUES ($1, $2, $3, $4::DATE, 'SET_SINGLE_RUN', 291, $5, 'Ajuste Single Run Cap', $6)`,
          [ctx.companyId, rid, wh, d, delta.toFixed(6), ctx.userId]
        );
      }
      return { updatedDays: dates.length };
    });
  }

  // --------------------------------------------------------------------------
  // 4. Simulación, Reserva (Commit) y Consumo Real WIP (Modules/09.md §3.3-3.5)
  // --------------------------------------------------------------------------

  async simulateAllocation(
    ctx: Mod02Context,
    input: {
      resourceId?: number | null;
      resourceCode?: string | null;
      warehouseCode?: string;
      requiredQty: string | number;
      startDate: string;
      endDate?: string;
      allocMethod?: CapacityAllocMethod;
    }
  ) {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    const endDate = input.endDate ?? input.startDate;
    const dates = enumerateDateRangeUtc(input.startDate, endDate);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const wh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId, input.warehouseCode);
      const rsc = await this.resolveResourceInTx(client, ctx.companyId, {
        resourceId: input.resourceId,
        resourceCode: input.resourceCode,
      });
      const rid = Number(rsc.resource_id);
      const calRes = await client.query(
        `SELECT * FROM rsc_capacity_calendar
         WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3
           AND capacity_date BETWEEN $4::DATE AND $5::DATE`,
        [ctx.companyId, rid, wh, input.startDate, endDate]
      );
      const byDate = new Map<string, Record<string, unknown>>();
      for (const c of calRes.rows) byDate.set(isoDate(c.capacity_date), c);

      const slots = dates.map((d) => {
        const c = byDate.get(d);
        return {
          capacityDate: d,
          internalCap: c ? String(c.internal_cap) : '0',
          committedCap: c ? String(c.committed_cap) : '0',
          consumedCap: c ? String(c.consumed_cap) : '0',
          availableCap: c ? String(c.available_cap) : '0',
          singleRunCap: c ? String(c.single_run_cap) : '0',
        };
      });

      return simulateCapacityAllocation({
        requiredQty: input.requiredQty,
        startDate: input.startDate,
        endDate,
        allocMethod: input.allocMethod ?? (String(rsc.default_alloc_method) as CapacityAllocMethod),
        allowOverloadMode: String(rsc.allow_overload_mode) as OverloadMode,
        slots,
      });
    });
  }

  async commitResourceCapacity(
    ctx: Mod02Context,
    input: {
      resourceId?: number | null;
      resourceCode?: string | null;
      warehouseCode?: string;
      requiredQty: string | number;
      startDate: string;
      endDate?: string;
      allocMethod?: CapacityAllocMethod;
      sourceObjType?: number;
      sourceDocEntry: number;
      sourceLineNum?: number;
      remarks?: string;
    }
  ) {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.commitResourceCapacityInTx(client, ctx, input)
    );
  }

  async commitResourceCapacityInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      resourceId?: number | null;
      resourceCode?: string | null;
      warehouseCode?: string;
      requiredQty: string | number;
      startDate: string;
      endDate?: string;
      allocMethod?: CapacityAllocMethod;
      sourceObjType?: number;
      sourceDocEntry: number;
      sourceLineNum?: number;
      remarks?: string;
    }
  ) {
    const wh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId, input.warehouseCode);
    const endDate = input.endDate ?? input.startDate;
    const dates = enumerateDateRangeUtc(input.startDate, endDate);
    const srcObj = input.sourceObjType ?? 202;
    const srcLine = input.sourceLineNum ?? 0;

    const rsc = await this.resolveResourceInTx(client, ctx.companyId, {
      resourceId: input.resourceId,
      resourceCode: input.resourceCode,
    });
    const rid = Number(rsc.resource_id);

    // Asegurar existencia física de todas las filas del rango antes del SELECT ... FOR UPDATE (Gate 09 #4)
    for (const d of dates) {
      await client.query(
        `INSERT INTO rsc_capacity_calendar (
           company_id, resource_id, warehouse_code, capacity_date, internal_cap, single_run_cap
         ) VALUES ($1, $2, $3, $4::DATE, 0, 0) ON CONFLICT DO NOTHING`,
        [ctx.companyId, rid, wh, d]
      );
    }

    // Bloqueo pesimista en orden cronológico estricto
    const locked = await client.query(
      `SELECT * FROM rsc_capacity_calendar
       WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3
         AND capacity_date BETWEEN $4::DATE AND $5::DATE
       ORDER BY capacity_date ASC
       FOR UPDATE`,
      [ctx.companyId, rid, wh, input.startDate, endDate]
    );

    const slots = locked.rows.map((c) => ({
      capacityDate: isoDate(c.capacity_date),
      internalCap: String(c.internal_cap),
      committedCap: String(c.committed_cap),
      consumedCap: String(c.consumed_cap),
      availableCap: String(c.available_cap),
      singleRunCap: String(c.single_run_cap),
    }));

    const plan = simulateCapacityAllocation({
      requiredQty: input.requiredQty,
      startDate: input.startDate,
      endDate,
      allocMethod: input.allocMethod ?? (String(rsc.default_alloc_method) as CapacityAllocMethod),
      allowOverloadMode: String(rsc.allow_overload_mode) as OverloadMode,
      slots,
    });

    for (const al of plan.allocations) {
      await client.query(
        `UPDATE rsc_capacity_calendar
         SET committed_cap = committed_cap + $5::NUMERIC,
             updated_at = NOW(),
             version = version + 1
         WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE`,
        [ctx.companyId, rid, wh, al.capacityDate, al.allocatedQty]
      );

      await client.query(
        `INSERT INTO rsc_capacity_ledger (
           company_id, resource_id, warehouse_code, capacity_date,
           action_type, source_obj_type, source_doc_entry, source_line_num,
           delta_committed, remarks, created_by
         ) VALUES ($1, $2, $3, $4::DATE, 'COMMIT', $5, $6, $7, $8, $9, $10)`,
        [
          ctx.companyId,
          rid,
          wh,
          al.capacityDate,
          srcObj,
          input.sourceDocEntry,
          srcLine,
          al.allocatedQty,
          input.remarks ?? `Compromiso Orden #${input.sourceDocEntry}`,
          ctx.userId,
        ]
      );
    }

    return plan;
  }

  async consumeResourceCapacity(
    ctx: Mod02Context,
    input: {
      resourceId?: number | null;
      resourceCode?: string | null;
      warehouseCode?: string;
      postingDate: string;
      consumedQty: string | number;
      prodOrderEntry?: number | null;
      prodLineNum?: number;
      sourceObjType?: number; // 60 Emisión manual / 59 Backflush
      wipAccountCode?: string | null;
      remarks?: string;
      skipJournal?: boolean;
    }
  ): Promise<{
    consumedQty: string;
    releasedCommittedQty: string;
    wipDebitLc: string;
    journalEntryId: number | null;
    credits: Array<{ componentNum: number; name: string; glAccountCode: string; amountLc: string }>;
  }> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.consumeResourceCapacityInTx(client, ctx, input)
    );
  }

  async consumeResourceCapacityInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      resourceId?: number | null;
      resourceCode?: string | null;
      warehouseCode?: string;
      postingDate: string;
      consumedQty: string | number;
      prodOrderEntry?: number | null;
      prodLineNum?: number;
      sourceObjType?: number;
      wipAccountCode?: string | null;
      remarks?: string;
      skipJournal?: boolean;
    }
  ): Promise<{
    consumedQty: string;
    releasedCommittedQty: string;
    wipDebitLc: string;
    journalEntryId: number | null;
    credits: Array<{ componentNum: number; name: string; glAccountCode: string; amountLc: string }>;
  }> {
    const wh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId, input.warehouseCode);
    const qty = ErpDecimal.from(input.consumedQty, 6);
    if (qty.lte(0)) {
      throw new Mod10ApiError(400, 'RSC_INVALID_QTY', 'La cantidad a consumir debe ser > 0.');
    }

    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
    const dec = settings.decimalsAmounts;
    const rsc = await this.resolveResourceInTx(client, ctx.companyId, {
      resourceId: input.resourceId,
      resourceCode: input.resourceCode,
    });
    const rid = Number(rsc.resource_id);
    const lineNum = input.prodLineNum ?? 0;

    // 1) Liberar compromiso FIFO si viene ligado a una Orden de Fabricación (Gate 09 #5)
    let releasedTotal = ErpDecimal.zero(6);
    if (input.prodOrderEntry) {
      const commRows = await client.query(
        `SELECT capacity_date, COALESCE(SUM(delta_committed), 0) AS net_comm
         FROM rsc_capacity_ledger
         WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3
           AND source_doc_entry = $4 AND source_line_num = $5
         GROUP BY capacity_date
         HAVING COALESCE(SUM(delta_committed), 0) > 0
         ORDER BY capacity_date ASC`,
        [ctx.companyId, rid, wh, input.prodOrderEntry, lineNum]
      );

      let remToRelease = qty;
      for (const cr of commRows.rows) {
        if (remToRelease.lte(0)) break;
        const capDate = isoDate(cr.capacity_date);
        const calRowRes = await client.query(
          `SELECT committed_cap FROM rsc_capacity_calendar
           WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE
           FOR UPDATE`,
          [ctx.companyId, rid, wh, capDate]
        );
        if (!calRowRes.rows.length) continue;
        const actualCommitted = ErpDecimal.from(String(calRowRes.rows[0].committed_cap), 6);
        const lineCommitted = ErpDecimal.from(String(cr.net_comm), 6);
        const maxCanRel = actualCommitted.lt(lineCommitted) ? actualCommitted : lineCommitted;
        const takeRel = remToRelease.lt(maxCanRel) ? remToRelease : maxCanRel;
        if (takeRel.lte(0)) continue;

        await client.query(
          `UPDATE rsc_capacity_calendar
           SET committed_cap = GREATEST(0, committed_cap - $5::NUMERIC), updated_at = NOW()
           WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE`,
          [ctx.companyId, rid, wh, capDate, takeRel.toFixed(6)]
        );
        await client.query(
          `INSERT INTO rsc_capacity_ledger (
             company_id, resource_id, warehouse_code, capacity_date,
             action_type, source_obj_type, source_doc_entry, source_line_num,
             delta_committed, remarks, created_by
           ) VALUES ($1, $2, $3, $4::DATE, 'RELEASE_COMMIT', 202, $5, $6, $7, $8, $9)`,
          [
            ctx.companyId,
            rid,
            wh,
            capDate,
            input.prodOrderEntry,
            lineNum,
            takeRel.negate().toFixed(6),
            `Liberación FIFO por consumo Orden #${input.prodOrderEntry}`,
            ctx.userId,
          ]
        );
        releasedTotal = releasedTotal.add(takeRel);
        remToRelease = remToRelease.sub(takeRel);
      }
    }

    // 2) Incrementar consumed_cap en postingDate (creando la fila si es feriado/domingo Edge Case #7)
    await client.query(
      `INSERT INTO rsc_capacity_calendar (
         company_id, resource_id, warehouse_code, capacity_date, internal_cap, single_run_cap
       ) VALUES ($1, $2, $3, $4::DATE, 0, 0) ON CONFLICT DO NOTHING`,
      [ctx.companyId, rid, wh, input.postingDate]
    );
    await client.query(
      `UPDATE rsc_capacity_calendar
       SET consumed_cap = consumed_cap + $5::NUMERIC,
           updated_at = NOW(),
           version = version + 1
       WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE`,
      [ctx.companyId, rid, wh, input.postingDate, qty.toFixed(6)]
    );

    // 3) Calcular desglose contable de los 10 componentes de costo estándar
    const compDefsRes = await client.query(
      `SELECT component_num, name, default_gl_account_code FROM rsc_cost_component_defs WHERE company_id = $1 ORDER BY component_num ASC`,
      [ctx.companyId]
    );
    const grpRes = await client.query(
      `SELECT default_wip_account_code, default_exp_account_code FROM rsc_groups WHERE res_group_id = $1`,
      [Number(rsc.res_group_id)]
    );
    const whRes = await client.query(
      `SELECT override_wip_acct_code, override_exp_acct_code FROM rsc_warehouses
       WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3`,
      [ctx.companyId, rid, wh]
    );

    const wipAccount =
      input.wipAccountCode ||
      (whRes.rows[0]?.override_wip_acct_code ? String(whRes.rows[0].override_wip_acct_code) : null) ||
      (rsc.wip_account_code ? String(rsc.wip_account_code) : null) ||
      (grpRes.rows[0]?.default_wip_account_code ? String(grpRes.rows[0].default_wip_account_code) : null) ||
      '1.1.04.002';

    const fallbackExpAcct =
      (whRes.rows[0]?.override_exp_acct_code ? String(whRes.rows[0].override_exp_acct_code) : null) ||
      (rsc.expense_account_code ? String(rsc.expense_account_code) : null) ||
      (grpRes.rows[0]?.default_exp_account_code ? String(grpRes.rows[0].default_exp_account_code) : null) ||
      '5.1.03.001';

    const compOverrides = (rsc.component_accounts_json ?? {}) as Record<string, string>;
    const compDefMap = new Map<number, { name: string; gl: string }>();
    for (const cd of compDefsRes.rows) {
      compDefMap.set(Number(cd.component_num), {
        name: String(cd.name),
        gl: cd.default_gl_account_code ? String(cd.default_gl_account_code) : fallbackExpAcct,
      });
    }

    const compInputs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => {
      const def = compDefMap.get(num);
      return {
        componentNum: num,
        name: def?.name ?? `Componente ${num}`,
        unitCostLc: String(rsc[`std_cost_${num}_lc`] ?? '0'),
        glAccountCode: compOverrides[String(num)] || def?.gl || fallbackExpAcct,
      };
    });

    const breakdown = computeResourceWipCostBreakdown({
      consumedQty: qty.toFixed(6),
      components: compInputs,
      decimals: dec,
    });

    let jeId: number | null = null;
    const wipDebit = ErpDecimal.from(breakdown.wipDebitLc, dec);
    if (!input.skipJournal && wipDebit.gt(0) && breakdown.credits.length > 0) {
      const srcObj = input.sourceObjType ?? 60;
      const jeLines = [
        {
          accountCode: wipAccount,
          debitLc: breakdown.wipDebitLc,
          creditLc: '0',
          lineMemo: `Absorción WIP Recurso ${rsc.resource_code} (${qty.toFixed(2)} ${rsc.uom_text})`,
          dim1Code: rsc.dim1_code ? String(rsc.dim1_code) : null,
        },
        ...breakdown.credits.map((c) => ({
          accountCode: c.glAccountCode,
          debitLc: '0',
          creditLc: c.amountLc,
          lineMemo: `${c.name} — ${rsc.resource_code}`,
          dim1Code: rsc.dim1_code ? String(rsc.dim1_code) : null,
        })),
      ];

      jeId = await this.postResourceJeInTx(client, ctx, {
        postingDate: input.postingDate,
        memo: input.remarks ?? `Consumo Recurso ${rsc.resource_code} -> WIP`,
        sourceObjType: srcObj,
        sourceDocEntry: input.prodOrderEntry ?? rid,
        lines: jeLines,
      });
    }

    await client.query(
      `INSERT INTO rsc_capacity_ledger (
         company_id, resource_id, warehouse_code, capacity_date,
         action_type, source_obj_type, source_doc_entry, source_line_num,
         delta_consumed, unit_cost_lc, total_cost_lc, journal_entry_id, remarks, created_by
       ) VALUES ($1, $2, $3, $4::DATE, 'CONSUME', $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        ctx.companyId,
        rid,
        wh,
        input.postingDate,
        input.sourceObjType ?? 60,
        input.prodOrderEntry ?? null,
        lineNum,
        qty.toFixed(6),
        breakdown.unitTotalCostLc,
        breakdown.wipDebitLc,
        jeId,
        input.remarks ?? `Consumo real recurso ${rsc.resource_code}`,
        ctx.userId,
      ]
    );

    return {
      consumedQty: qty.toFixed(6),
      releasedCommittedQty: releasedTotal.toFixed(6),
      wipDebitLc: breakdown.wipDebitLc,
      journalEntryId: jeId,
      credits: breakdown.credits,
    };
  }

  async releaseRemainingResourceCommitments(
    ctx: Mod02Context,
    prodOrderEntry: number
  ): Promise<{ releasedQty: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.releaseRemainingResourceCommitmentsInTx(client, ctx, prodOrderEntry)
    );
  }

  async releaseRemainingResourceCommitmentsInTx(
    client: PoolClient,
    ctx: Mod02Context,
    prodOrderEntry: number
  ): Promise<{ releasedQty: string }> {
    const openRows = await client.query(
      `SELECT resource_id, warehouse_code, capacity_date, source_line_num,
              COALESCE(SUM(delta_committed), 0) AS net_comm
       FROM rsc_capacity_ledger
       WHERE company_id = $1 AND source_doc_entry = $2
       GROUP BY resource_id, warehouse_code, capacity_date, source_line_num
       HAVING COALESCE(SUM(delta_committed), 0) > 0
       ORDER BY capacity_date ASC`,
      [ctx.companyId, prodOrderEntry]
    );

    let totalRel = ErpDecimal.zero(6);
    for (const r of openRows.rows) {
      const capDate = isoDate(r.capacity_date);
      const rel = ErpDecimal.from(String(r.net_comm), 6);
      await client.query(
        `UPDATE rsc_capacity_calendar
         SET committed_cap = GREATEST(0, committed_cap - $5::NUMERIC), updated_at = NOW()
         WHERE company_id = $1 AND resource_id = $2 AND warehouse_code = $3 AND capacity_date = $4::DATE`,
        [ctx.companyId, Number(r.resource_id), String(r.warehouse_code), capDate, rel.toFixed(6)]
      );
      await client.query(
        `INSERT INTO rsc_capacity_ledger (
           company_id, resource_id, warehouse_code, capacity_date,
           action_type, source_obj_type, source_doc_entry, source_line_num,
           delta_committed, remarks, created_by
         ) VALUES ($1, $2, $3, $4::DATE, 'RELEASE_COMMIT', 202, $5, $6, $7, 'Cierre Orden Fabricación', $8)`,
        [
          ctx.companyId,
          Number(r.resource_id),
          String(r.warehouse_code),
          capDate,
          prodOrderEntry,
          Number(r.source_line_num ?? 0),
          rel.negate().toFixed(6),
          ctx.userId,
        ]
      );
      totalRel = totalRel.add(rel);
    }
    return { releasedQty: totalRel.toFixed(6) };
  }

  // --------------------------------------------------------------------------
  // 5. Overview, Ledger & 4 Informes de Recursos
  // --------------------------------------------------------------------------

  async getOverview(ctx: Mod02Context): Promise<{
    companyId: number;
    kpis: {
      activeResourcesCount: number;
      totalInternalCap: string;
      totalCommittedCap: string;
      totalConsumedCap: string;
      totalAvailableCap: string;
      overloadDaysCount: number;
      totalWipAbsorbedLc: string;
    };
    costComponents: Array<Record<string, unknown>>;
    groups: Array<Record<string, unknown>>;
    holidays: Array<Record<string, unknown>>;
    resources: Array<Record<string, unknown>>;
    alerts: Array<Record<string, unknown>>;
    warehouses: Array<{ warehouseCode: string; name: string }>;
    openOrders: Array<{ docEntry: number; docNum: number; parentItemCode: string; warehouseCode: string; status: string }>;
  }> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    const [costComponents, groups, holidays, resources] = await Promise.all([
      this.listCostComponents(ctx),
      this.listResourceGroups(ctx),
      this.listHolidays(ctx),
      this.listResources(ctx),
    ]);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const tblRes = await client.query<{
        has_inv_wh: boolean;
        has_mrp_wh: boolean;
        has_prod_orders: boolean;
      }>(
        `SELECT
           to_regclass('public.inv_warehouses') IS NOT NULL AS has_inv_wh,
           to_regclass('public.mrp_warehouses') IS NOT NULL AS has_mrp_wh,
           to_regclass('public.prod_orders') IS NOT NULL AS has_prod_orders`
      );
      let warehouses: Array<{ warehouseCode: string; name: string }> = [];
      if (tblRes.rows[0]?.has_inv_wh) {
        const wRes = await client.query<{ warehouse_code: string; name: string }>(
          `SELECT warehouse_code, name FROM inv_warehouses
           WHERE company_id = $1 AND is_active = TRUE
           ORDER BY warehouse_id ASC LIMIT 100`,
          [ctx.companyId]
        );
        warehouses = wRes.rows.map((w) => ({
          warehouseCode: String(w.warehouse_code),
          name: String(w.name ?? w.warehouse_code),
        }));
      }
      if (warehouses.length === 0 && tblRes.rows[0]?.has_mrp_wh) {
        const mwRes = await client.query<{ warehouse_code: string; warehouse_name: string }>(
          `SELECT warehouse_code, warehouse_name FROM mrp_warehouses
           WHERE company_id = $1 AND is_active = TRUE
           ORDER BY warehouse_code ASC LIMIT 100`,
          [ctx.companyId]
        );
        warehouses = mwRes.rows.map((w) => ({
          warehouseCode: String(w.warehouse_code),
          name: String(w.warehouse_name ?? w.warehouse_code),
        }));
      }

      let openOrders: Array<{
        docEntry: number;
        docNum: number;
        parentItemCode: string;
        warehouseCode: string;
        status: string;
      }> = [];
      if (tblRes.rows[0]?.has_prod_orders) {
        const poRes = await client.query<{
          doc_entry: number;
          doc_num: number;
          parent_item_code: string;
          warehouse_code: string;
          status: string;
        }>(
          `SELECT doc_entry, doc_num, parent_item_code, warehouse_code, status
           FROM prod_orders
           WHERE company_id = $1 AND status IN ('PLANNED', 'RELEASED')
           ORDER BY doc_entry DESC LIMIT 100`,
          [ctx.companyId]
        );
        openOrders = poRes.rows.map((o) => ({
          docEntry: Number(o.doc_entry),
          docNum: Number(o.doc_num),
          parentItemCode: String(o.parent_item_code),
          warehouseCode: String(o.warehouse_code),
          status: String(o.status),
        }));
      }

      const kRes = await client.query(
        `SELECT
           COALESCE(SUM(internal_cap), 0) AS t_int,
           COALESCE(SUM(committed_cap), 0) AS t_com,
           COALESCE(SUM(consumed_cap), 0) AS t_con,
           COALESCE(SUM(available_cap), 0) AS t_av,
           COALESCE(SUM(CASE WHEN available_cap < 0 THEN 1 ELSE 0 END), 0)::INT AS over_days
         FROM rsc_capacity_calendar WHERE company_id = $1`,
        [ctx.companyId]
      );
      const wipRes = await client.query(
        `SELECT COALESCE(SUM(total_cost_lc), 0) AS wip_tot
         FROM rsc_capacity_ledger WHERE company_id = $1 AND action_type = 'CONSUME'`,
        [ctx.companyId]
      );
      const alertRes = await client.query(
        `SELECT a.*, r.resource_code, r.resource_name
         FROM rsc_system_alerts a
         LEFT JOIN rsc_master r ON r.resource_id = a.resource_id AND r.company_id = a.company_id
         WHERE a.company_id = $1 ORDER BY a.alert_id DESC LIMIT 20`,
        [ctx.companyId]
      );

      const k = kRes.rows[0] ?? {};
      return {
        companyId: ctx.companyId,
        kpis: {
          activeResourcesCount: resources.filter((r) => Boolean(r.is_active)).length,
          totalInternalCap: String(k.t_int ?? '0'),
          totalCommittedCap: String(k.t_com ?? '0'),
          totalConsumedCap: String(k.t_con ?? '0'),
          totalAvailableCap: String(k.t_av ?? '0'),
          overloadDaysCount: Number(k.over_days ?? 0),
          totalWipAbsorbedLc: String(wipRes.rows[0]?.wip_tot ?? '0'),
        },
        costComponents,
        groups,
        holidays,
        resources,
        alerts: alertRes.rows.map((a) => ({ ...a, capacity_date: isoDate(a.capacity_date) })),
        warehouses,
        openOrders,
      };
    });
  }

  async listCapacityLedger(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT l.*, res.resource_code, res.resource_name, res.uom_text
         FROM rsc_capacity_ledger l
         JOIN rsc_master res ON res.resource_id = l.resource_id AND res.company_id = l.company_id
         WHERE l.company_id = $1
         ORDER BY l.ledger_id DESC
         LIMIT 200`,
        [ctx.companyId]
      );
      return r.rows.map((row) => ({ ...row, capacity_date: isoDate(row.capacity_date) }));
    });
  }

  async getReport(ctx: Mod02Context, reportType: string): Promise<Record<string, unknown>> {
    await this.ensureCompanyResourcesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      switch (reportType) {
        case 'utilization': {
          const r = await client.query(
            `SELECT res.resource_code, res.resource_name, res.resource_type, res.uom_text,
                    COALESCE(SUM(c.internal_cap), 0) AS internal_cap,
                    COALESCE(SUM(c.committed_cap), 0) AS committed_cap,
                    COALESCE(SUM(c.consumed_cap), 0) AS consumed_cap,
                    COALESCE(SUM(c.available_cap), 0) AS available_cap,
                    CASE WHEN COALESCE(SUM(c.internal_cap), 0) > 0
                      THEN ROUND(((SUM(c.committed_cap) + SUM(c.consumed_cap)) / SUM(c.internal_cap)) * 100, 2)
                      ELSE 0 END AS utilization_pct
             FROM rsc_master res
             LEFT JOIN rsc_capacity_calendar c ON c.resource_id = res.resource_id AND c.company_id = res.company_id
             WHERE res.company_id = $1
             GROUP BY res.resource_id, res.resource_code, res.resource_name, res.resource_type, res.uom_text
             ORDER BY utilization_pct DESC`,
            [ctx.companyId]
          );
          return { reportType, rows: r.rows };
        }
        case 'bottlenecks': {
          const r = await client.query(
            `SELECT c.capacity_date, c.warehouse_code, res.resource_code, res.resource_name,
                    c.internal_cap, c.committed_cap, c.consumed_cap, c.available_cap
             FROM rsc_capacity_calendar c
             JOIN rsc_master res ON res.resource_id = c.resource_id AND res.company_id = c.company_id
             WHERE c.company_id = $1 AND c.available_cap < 0
             ORDER BY c.available_cap ASC, c.capacity_date ASC`,
            [ctx.companyId]
          );
          const alerts = await client.query(
            `SELECT * FROM rsc_system_alerts WHERE company_id = $1 ORDER BY alert_id DESC`,
            [ctx.companyId]
          );
          return {
            reportType,
            overloadedSlots: r.rows.map((x) => ({ ...x, capacity_date: isoDate(x.capacity_date) })),
            alerts: alerts.rows.map((a) => ({ ...a, capacity_date: isoDate(a.capacity_date) })),
          };
        }
        case 'cost-absorption': {
          const r = await client.query(
            `SELECT res.resource_code, res.resource_name,
                    COUNT(*)::INT AS consume_events,
                    COALESCE(SUM(l.delta_consumed), 0) AS total_qty_consumed,
                    COALESCE(SUM(l.total_cost_lc), 0) AS total_wip_absorbed_lc
             FROM rsc_capacity_ledger l
             JOIN rsc_master res ON res.resource_id = l.resource_id AND res.company_id = l.company_id
             WHERE l.company_id = $1 AND l.action_type = 'CONSUME'
             GROUP BY res.resource_code, res.resource_name
             ORDER BY total_wip_absorbed_lc DESC`,
            [ctx.companyId]
          );
          return { reportType, rows: r.rows };
        }
        case 'planned-vs-actual': {
          const r = await client.query(
            `SELECT l.source_doc_entry, res.resource_code, res.resource_name,
                    COALESCE(SUM(CASE WHEN l.action_type = 'COMMIT' THEN l.delta_committed ELSE 0 END), 0) AS planned_qty,
                    COALESCE(SUM(CASE WHEN l.action_type = 'CONSUME' THEN l.delta_consumed ELSE 0 END), 0) AS actual_consumed_qty,
                    COALESCE(SUM(l.delta_committed), 0) AS open_committed_qty,
                    COALESCE(SUM(CASE WHEN l.action_type = 'CONSUME' THEN l.total_cost_lc ELSE 0 END), 0) AS total_cost_lc
             FROM rsc_capacity_ledger l
             JOIN rsc_master res ON res.resource_id = l.resource_id AND res.company_id = l.company_id
             WHERE l.company_id = $1 AND l.source_doc_entry IS NOT NULL
             GROUP BY l.source_doc_entry, res.resource_code, res.resource_name
             ORDER BY l.source_doc_entry DESC`,
            [ctx.companyId]
          );
          return { reportType, rows: r.rows };
        }
        default:
          throw new Mod10ApiError(400, 'RSC_UNKNOWN_REPORT', `Reporte '${reportType}' no soportado.`);
      }
    });
  }
}
