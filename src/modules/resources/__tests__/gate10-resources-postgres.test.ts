import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod10ResourcesPgService } from '../mod10-postgres.service';
import { Mod10ApiError, type DailyCapacityRuleInput } from '../mod10-shared';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let rsc: Mod10ResourcesPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  rsc = new Mod10ResourcesPgService(pool);
  await rsc.ensureMod10SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedRscCompany(label: string, decimalsAmounts = 2) {
  const c = await finance.createFinanceCompany({
    companyCode: `G10-${label}-${runTag}`,
    legalName: `Resources Gate 10 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts,
    enableBudget: false,
    budgetDeviationAction: 'WARN',
    isMultiBranchEnabled: false,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: c.companyId,
    userId: c.adminUserId,
    branchId: c.mainBranchId,
  };
  await rsc.ensureCompanyResourcesBootstrapped(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-11-01', '7550');
  return { ...c, ctx };
}

async function getAcctBal(ctx: Mod02Context, accountCode: string): Promise<string> {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const r = await client.query(
      `SELECT balance_lc FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
      [ctx.companyId, accountCode]
    );
    return String(r.rows[0]?.balance_lc ?? '0');
  });
}

describe('Gate 09/10 — Módulo 10 Recursos y Capacidad Productiva (PostgreSQL 17 + FORCE RLS)', () => {
  it('Test 1 & 2: Reglas semanales 4 factores (14.40h / 5.40h / 0h), feriado total/medio y preservación de override manual', async () => {
    const { ctx } = await seedRscCompany('T1');
    const rules: DailyCapacityRuleInput[] = [
      { weekdayNum: 1, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 2, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 3, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 4, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 5, isWorkingDay: true, factor1: 2, factor2: 8, factor3: 1, factor4: '0.90', singleRunCap: '7.20' },
      { weekdayNum: 6, isWorkingDay: true, factor1: 1, factor2: 6, factor3: 1, factor4: '0.90', singleRunCap: '5.40' },
      { weekdayNum: 7, isWorkingDay: false, factor1: 0, factor2: 0, factor3: 0, factor4: '0.00', singleRunCap: '0.00' },
    ];
    const created = await rsc.createResource(ctx, {
      resourceCode: 'MAQ-01',
      resourceName: 'Centro Mecanizado Gate',
      resourceType: 'MACHINE',
      dailyCapacityRules: rules,
    });

    // Feriado total lunes 2026-11-09 (mult=0) y media jornada martes 2026-11-10 (mult=0.5)
    await rsc.createHoliday(ctx, {
      warehouseCode: 'ALM-PLANTA-01',
      holidayDate: '2026-11-09',
      description: 'Feriado Total',
      capacityMultiplier: '0',
    });
    await rsc.createHoliday(ctx, {
      warehouseCode: 'ALM-PLANTA-01',
      holidayDate: '2026-11-10',
      description: 'Media Jornada Mantenimiento',
      capacityMultiplier: '0.5',
    });

    const gen = await rsc.setDailyInternalCapacities(ctx, {
      resourceIds: [created.resourceId],
      warehouseCode: 'ALM-PLANTA-01',
      dateFrom: '2026-11-02', // Lunes
      dateTo: '2026-11-15',   // Domingo (14 días)
      overwriteManualOverrides: false,
      applyHolidays: true,
    });
    expect(gen.daysUpdated).toBe(14);

    const caps1 = await rsc.listCapacities(ctx, { resourceCode: 'MAQ-01' });
    const byDate1 = new Map(caps1.map((c) => [String(c.capacity_date), c]));
    expect(Number(byDate1.get('2026-11-02')?.internal_cap)).toBe(14.4); // Lunes
    expect(Number(byDate1.get('2026-11-07')?.internal_cap)).toBe(5.4);  // Sábado
    expect(Number(byDate1.get('2026-11-08')?.internal_cap)).toBe(0);    // Domingo
    expect(Number(byDate1.get('2026-11-09')?.internal_cap)).toBe(0);    // Feriado mult=0
    expect(Number(byDate1.get('2026-11-10')?.internal_cap)).toBe(7.2);  // Media jornada mult=0.5

    // Test 2: Override manual el 2026-11-06 a 4.00h y regenerar preservándolo
    await rsc.adjustInternalCapacity(ctx, {
      resourceCode: 'MAQ-01',
      dateFrom: '2026-11-06',
      adjustmentMode: 'SET_ABSOLUTE',
      newInternalCap: '4.000000',
      markAsManualOverride: true,
      remarks: 'Parada calibración',
    });
    const regen = await rsc.setDailyInternalCapacities(ctx, {
      resourceIds: [created.resourceId],
      dateFrom: '2026-11-02',
      dateTo: '2026-11-15',
      overwriteManualOverrides: false,
      applyHolidays: true,
    });
    expect(regen.daysSkippedOverride).toBe(1);
    const caps2 = await rsc.listCapacities(ctx, { resourceCode: 'MAQ-01' });
    expect(Number(caps2.find((c) => c.capacity_date === '2026-11-06')?.internal_cap)).toBe(4);
    expect(Number(caps2.find((c) => c.capacity_date === '2026-11-05')?.internal_cap)).toBe(14.4);
  });

  it('Test 3: Los 4 Métodos de Asignación de Capacidad (ON_START_DATE, START_DATE_FORWARD, END_DATE_BACKWARD)', async () => {
    const { ctx } = await seedRscCompany('T3');
    const rules = [1, 2, 3, 4, 5, 6, 7].map((wd) => ({
      weekdayNum: wd,
      isWorkingDay: wd <= 5,
      factor1: 1,
      factor2: wd <= 5 ? 10 : 0,
      factor3: 1,
      factor4: 1,
      singleRunCap: wd <= 5 ? 6 : 0,
    }));
    const res = await rsc.createResource(ctx, {
      resourceCode: 'TORNO-01',
      resourceName: 'Torno CNC Cap 10h / Single 6h',
      resourceType: 'MACHINE',
      allowOverloadMode: 'WARN',
      dailyCapacityRules: rules,
    });
    await rsc.setDailyInternalCapacities(ctx, {
      resourceIds: [res.resourceId],
      dateFrom: '2026-11-02', // Lunes .. Viernes 2026-11-06
      dateTo: '2026-11-06',
    });

    const simStart = await rsc.simulateAllocation(ctx, {
      resourceCode: 'TORNO-01',
      requiredQty: '15',
      startDate: '2026-11-02',
      endDate: '2026-11-06',
      allocMethod: 'ON_START_DATE',
    });
    expect(simStart.allocations).toHaveLength(1);
    expect(simStart.allocations[0].capacityDate).toBe('2026-11-02');
    expect(Number(simStart.allocations[0].allocatedQty)).toBe(15);
    expect(Number(simStart.allocations[0].remainingAvailableAfter)).toBe(-5);

    const simFwd = await rsc.simulateAllocation(ctx, {
      resourceCode: 'TORNO-01',
      requiredQty: '15',
      startDate: '2026-11-02',
      endDate: '2026-11-06',
      allocMethod: 'START_DATE_FORWARD',
    });
    expect(simFwd.allocations.map((a) => [a.capacityDate, Number(a.allocatedQty)])).toEqual([
      ['2026-11-02', 6],
      ['2026-11-03', 6],
      ['2026-11-04', 3],
    ]);

    const simBwd = await rsc.simulateAllocation(ctx, {
      resourceCode: 'TORNO-01',
      requiredQty: '15',
      startDate: '2026-11-02',
      endDate: '2026-11-06',
      allocMethod: 'END_DATE_BACKWARD',
    });
    expect(simBwd.allocations.map((a) => [a.capacityDate, Number(a.allocatedQty)])).toEqual([
      ['2026-11-04', 3],
      ['2026-11-05', 6],
      ['2026-11-06', 6],
    ]);
  });

  it('Test 4: Concurrencia con FOR UPDATE y Bloqueo de Sobrecarga (allow_overload_mode = BLOCK)', async () => {
    const { ctx } = await seedRscCompany('T4');
    const rules = [1, 2, 3, 4, 5, 6, 7].map((wd) => ({
      weekdayNum: wd,
      isWorkingDay: true,
      factor1: 1,
      factor2: 10,
      factor3: 1,
      factor4: 1,
      singleRunCap: 10,
    }));
    const res = await rsc.createResource(ctx, {
      resourceCode: 'CONC-M1',
      resourceName: 'Fresadora Bloqueo Sobrecarga',
      resourceType: 'MACHINE',
      allowOverloadMode: 'BLOCK',
      defaultAllocMethod: 'START_DATE_FORWARD',
      dailyCapacityRules: rules,
    });
    await rsc.setDailyInternalCapacities(ctx, {
      resourceIds: [res.resourceId],
      dateFrom: '2026-11-12',
      dateTo: '2026-11-12',
    });

    const [p1, p2] = await Promise.allSettled([
      rsc.commitResourceCapacity(ctx, {
        resourceCode: 'CONC-M1',
        requiredQty: '7',
        startDate: '2026-11-12',
        endDate: '2026-11-12',
        sourceDocEntry: 901,
      }),
      rsc.commitResourceCapacity(ctx, {
        resourceCode: 'CONC-M1',
        requiredQty: '7',
        startDate: '2026-11-12',
        endDate: '2026-11-12',
        sourceDocEntry: 902,
      }),
    ]);

    const okCount = [p1, p2].filter((x) => x.status === 'fulfilled').length;
    const rejCount = [p1, p2].filter((x) => x.status === 'rejected').length;
    expect(okCount).toBe(1);
    expect(rejCount).toBe(1);
    const rejected = ([p1, p2].find((x) => x.status === 'rejected') as PromiseRejectedResult).reason;
    expect(rejected).toBeInstanceOf(Mod10ApiError);
    expect((rejected as Mod10ApiError).code).toBe('RSC_CAPACITY_OVERLOAD');

    const caps = await rsc.listCapacities(ctx, { resourceCode: 'CONC-M1', dateFrom: '2026-11-12', dateTo: '2026-11-12' });
    expect(Number(caps[0].committed_cap)).toBe(7);
    expect(Number(caps[0].available_cap)).toBe(3);
  });

  it('Test 5 & 6: Ciclo Compromiso -> Sobre-Consumo (8h -> 10.5h) + Desglose Contable WIP 4 Componentes Fraccionarios y 0 Inv Audit', async () => {
    const { ctx } = await seedRscCompany('T56', 2);
    const rules = [1, 2, 3, 4, 5, 6, 7].map((wd) => ({
      weekdayNum: wd,
      isWorkingDay: true,
      factor1: 1,
      factor2: 12,
      factor3: 1,
      factor4: 1,
      singleRunCap: 12,
    }));
    const res = await rsc.createResource(ctx, {
      resourceCode: 'CNC-WIP',
      resourceName: 'Célula Robótica WIP 4 Comp',
      resourceType: 'MACHINE',
      allowOverloadMode: 'WARN',
      standardCostsLc: {
        '1': '45.130000',
        '2': '18.270000',
        '3': '22.110000',
        '4': '9.490000',
      }, // Total = 95.00/h
      componentAccountsJson: {
        '1': '5.1.03.001',
        '2': '5.1.03.002',
        '3': '5.1.03.003',
        '4': '5.1.03.004',
      },
      dailyCapacityRules: rules,
    });
    await rsc.setDailyInternalCapacities(ctx, {
      resourceIds: [res.resourceId],
      dateFrom: '2026-11-16',
      dateTo: '2026-11-17',
    });

    // Test 5: Comprometer 8h en Orden 202 y consumir 10.5h (nunca committed < 0)
    await rsc.commitResourceCapacity(ctx, {
      resourceCode: 'CNC-WIP',
      requiredQty: '8',
      startDate: '2026-11-16',
      endDate: '2026-11-16',
      sourceDocEntry: 5001,
    });
    const overConsume = await rsc.consumeResourceCapacity(ctx, {
      resourceCode: 'CNC-WIP',
      postingDate: '2026-11-16',
      consumedQty: '10.5',
      prodOrderEntry: 5001,
    });
    expect(Number(overConsume.releasedCommittedQty)).toBe(8);

    const day16 = (
      await rsc.listCapacities(ctx, { resourceCode: 'CNC-WIP', dateFrom: '2026-11-16', dateTo: '2026-11-16' })
    )[0];
    expect(Number(day16.committed_cap)).toBe(0);
    expect(Number(day16.consumed_cap)).toBe(10.5);
    expect(Number(day16.available_cap)).toBe(1.5); // 12 - 10.5

    // Test 6: Consumir 1.333333h el 2026-11-17 y verificar cuadre exacto en 4 cuentas sin inv_audit_log
    const wipBefore = Number(await getAcctBal(ctx, '1.1.04.002'));
    const fracConsume = await rsc.consumeResourceCapacity(ctx, {
      resourceCode: 'CNC-WIP',
      postingDate: '2026-11-17',
      consumedQty: '1.333333',
      prodOrderEntry: 5002,
    });
    expect(fracConsume.credits).toHaveLength(4);
    expect(fracConsume.journalEntryId).not.toBeNull();

    const sumCredits = fracConsume.credits.reduce((acc, c) => acc + Number(c.amountLc), 0);
    expect(Math.abs(sumCredits - Number(fracConsume.wipDebitLc))).toBeLessThan(0.001);

    const wipAfter = Number(await getAcctBal(ctx, '1.1.04.002'));
    expect(Math.abs(wipAfter - wipBefore - Number(fracConsume.wipDebitLc))).toBeLessThan(0.01);

    // Verificar 0 filas de inventario físico tocadas y asiento cuadrado en fin_journal_entries
    await withMod02CompanyTx(pool, ctx, async (client) => {
      const jeCheck = await client.query(
        `SELECT total_debit_lc, total_credit_lc, total_debit_sc, total_credit_sc
         FROM fin_journal_entries WHERE company_id = $1 AND trans_id = $2`,
        [ctx.companyId, fracConsume.journalEntryId]
      );
      expect(jeCheck.rows[0].total_debit_lc).toBe(jeCheck.rows[0].total_credit_lc);
      expect(jeCheck.rows[0].total_debit_sc).toBe(jeCheck.rows[0].total_credit_sc);

      // Si pur_inventory_audit_log existe, debe tener 0 filas para esta compañía
      const tblExists = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_name = 'pur_inventory_audit_log' LIMIT 1`
      );
      if (tblExists.rows.length) {
        const aud = await client.query(
          `SELECT COUNT(*)::INT AS cnt FROM pur_inventory_audit_log WHERE company_id = $1`,
          [ctx.companyId]
        );
        expect(Number(aud.rows[0].cnt)).toBe(0);
      }
    });
  });

  it('Test 7 & 8: Segregación Tipo-Vínculo (422) y Alerta de Sobrecarga por Avería con Órdenes Afectadas', async () => {
    const { ctx } = await seedRscCompany('T78');

    // Test 7: Rechaza vincular empleado a MACHINE o activo a LABOR
    await expect(
      rsc.createResource(ctx, {
        resourceCode: 'BAD-MAQ',
        resourceName: 'Máquina Inválida con Empleado',
        resourceType: 'MACHINE',
        linkedEmployees: [{ employeeId: 10 }],
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'RSC_INVALID_LINK_FOR_TYPE' });

    await expect(
      rsc.createResource(ctx, {
        resourceCode: 'BAD-MOD',
        resourceName: 'Mano Obra Inválida con Activo',
        resourceType: 'LABOR',
        linkedFixedAssetIds: [99],
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'RSC_INVALID_LINK_FOR_TYPE' });

    // Test 8: Avería cuando hay 12h comprometidas -> reduce interna a 4h, available = -8h y dispara alerta con órdenes
    const rules = [1, 2, 3, 4, 5, 6, 7].map((wd) => ({
      weekdayNum: wd,
      isWorkingDay: true,
      factor1: 2,
      factor2: 8,
      factor3: 1,
      factor4: '0.90', // 14.40h
      singleRunCap: 14,
    }));
    const maq = await rsc.createResource(ctx, {
      resourceCode: 'MAQ-AVERIA',
      resourceName: 'Prensa Sujeta a Avería',
      resourceType: 'MACHINE',
      allowOverloadMode: 'WARN',
      dailyCapacityRules: rules,
    });
    await rsc.setDailyInternalCapacities(ctx, {
      resourceIds: [maq.resourceId],
      dateFrom: '2026-11-25',
      dateTo: '2026-11-25',
    });

    await rsc.commitResourceCapacity(ctx, {
      resourceCode: 'MAQ-AVERIA',
      requiredQty: '12',
      startDate: '2026-11-25',
      endDate: '2026-11-25',
      sourceDocEntry: 777,
    });

    const adj = await rsc.adjustInternalCapacity(ctx, {
      resourceCode: 'MAQ-AVERIA',
      dateFrom: '2026-11-25',
      adjustmentMode: 'SET_ABSOLUTE',
      newInternalCap: '4',
      newSingleRunCap: '4',
      markAsManualOverride: true,
      remarks: 'Avería eje principal',
    });

    expect(adj.overloadAlertsTriggered).toHaveLength(1);
    expect(adj.overloadAlertsTriggered[0].alertCode).toBe('RSC_CAPACITY_OVERLOAD_DETECTED');
    expect(Number(adj.overloadAlertsTriggered[0].deficitQty)).toBe(8);
    expect(adj.overloadAlertsTriggered[0].affectedOrderEntries).toContain(777);

    const bottlenecks = (await rsc.getReport(ctx, 'bottlenecks')) as {
      overloadedSlots: Array<{ available_cap: string }>;
      alerts: Array<{ alert_code: string }>;
    };
    expect(Number(bottlenecks.overloadedSlots[0].available_cap)).toBe(-8);
    expect(bottlenecks.alerts[0].alert_code).toBe('RSC_CAPACITY_OVERLOAD_DETECTED');
  });
});
