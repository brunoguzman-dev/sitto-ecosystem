import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod06PurchasingPgService } from '@/modules/purchasing/mod06-postgres.service';
import { Mod10ResourcesPgService } from '@/modules/resources/mod10-postgres.service';
import { Mod11ProductionPgService } from '../mod11-postgres.service';
import { Mod11ApiError } from '../mod11-shared';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let pur: Mod06PurchasingPgService;
let rsc: Mod10ResourcesPgService;
let prod: Mod11ProductionPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  pur = new Mod06PurchasingPgService(pool);
  rsc = new Mod10ResourcesPgService(pool);
  prod = new Mod11ProductionPgService(pool);
  await prod.ensureMod11SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedProdCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `G11-${label}-${runTag}`,
    legalName: `Production Gate 11 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 2,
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
  await prod.ensureCompanyProductionBootstrapped(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-11-01', '7550');
  return { ...c, ctx };
}

async function seedProdItem(
  ctx: Mod02Context,
  input: {
    code: string;
    name: string;
    qty?: string;
    avgCost?: string;
    stdCost?: string;
    price?: string;
    valuationMethod?: 'MOVING_AVERAGE' | 'STANDARD' | 'FIFO';
    isPhantom?: boolean;
  }
) {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const qty = Number(input.qty ?? 0);
    const avg = Number(input.avgCost ?? 0);
    const r = await client.query(
      `INSERT INTO demo_items (
         company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
         qty_on_hand, avg_cost_pyg, standard_cost_lc, valuation_method, is_phantom_item,
         default_warehouse_code
       ) VALUES ($1, $2, $3, 'UN', $4, 0, $5, $6, $7, $8, $9, 'ALM-PLANTA-01')
       ON CONFLICT (company_id, item_code) DO UPDATE SET
         qty_on_hand = EXCLUDED.qty_on_hand,
         avg_cost_pyg = EXCLUDED.avg_cost_pyg,
         standard_cost_lc = EXCLUDED.standard_cost_lc,
         unit_price_pyg = EXCLUDED.unit_price_pyg,
         valuation_method = EXCLUDED.valuation_method,
         is_phantom_item = EXCLUDED.is_phantom_item
       RETURNING *`,
      [
        ctx.companyId,
        input.code,
        input.name,
        Number(input.price ?? avg),
        qty,
        avg,
        Number(input.stdCost ?? avg),
        input.valuationMethod ?? 'MOVING_AVERAGE',
        Boolean(input.isPhantom),
      ]
    );
    const item = r.rows[0];
    if (qty > 0 && avg > 0) {
      const val = qty * avg;
      const acctRes = await client.query(
        `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.04.001'`,
        [ctx.companyId]
      );
      if (acctRes.rows.length) {
        const je = await finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 30,
            postingDate: '2026-11-01',
            dueDate: '2026-11-01',
            taxDate: '2026-11-01',
            memo: `Carga inicial stock ${input.code}`,
            lines: [
              {
                accountCode: '1.1.04.001',
                debitLC: val.toFixed(2),
                creditLC: '0.00',
                debitSC: (val / 7550).toFixed(2),
                creditSC: '0.00',
                lineMemo: `Saldo inicial ${input.code}`,
              },
              {
                accountCode: '3.2.01.001',
                debitLC: '0.00',
                creditLC: val.toFixed(2),
                debitSC: '0.00',
                creditSC: (val / 7550).toFixed(2),
                lineMemo: `Contrapartida saldo inicial ${input.code}`,
              },
            ],
          },
          { bypassBudgetCheck: true, sourceObjType: 30, sourceDocEntry: Number(item.item_id) }
        );
        await client.query(
          `INSERT INTO pur_inventory_audit_log (
             company_id, obj_type, doc_entry, doc_num, line_num, item_id, item_code,
             warehouse_code, in_qty, out_qty, unit_cost_lc, trans_value_lc,
             qty_after, value_after_lc, avg_cost_after_lc, je_id, posting_date
           ) VALUES ($1, 30, $2, $2, 0, $2, $3, 'ALM-PLANTA-01', $4, 0, $5, $6, $4, $6, $5, $7, '2026-11-01'::DATE)`,
          [ctx.companyId, Number(item.item_id), input.code, qty, avg, val, je.transId]
        );
      }
    }
    return item;
  });
}

async function getItemRow(ctx: Mod02Context, code: string) {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const r = await client.query(
      `SELECT * FROM demo_items WHERE company_id = $1 AND item_code = $2`,
      [ctx.companyId, code]
    );
    return r.rows[0];
  });
}

async function getAcctBalance(ctx: Mod02Context, accountCode: string): Promise<number> {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const r = await client.query(
      `SELECT balance_lc FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
      [ctx.companyId, accountCode]
    );
    return Number(r.rows[0]?.balance_lc ?? 0);
  });
}

async function seedTestResource(
  ctx: Mod02Context,
  resourceCode: string,
  resourceName: string,
  unitCost: number
) {
  await rsc.createResource(ctx, {
    resourceCode,
    resourceName,
    resourceType: 'MACHINE',
    standardCostsLc: { '1': unitCost },
    dailyCapacityRules: [1, 2, 3, 4, 5, 6, 7].map((weekdayNum) => ({
      weekdayNum,
      isWorkingDay: true,
      factor1: 3,
      factor2: 8,
      factor3: 1,
      factor4: '1.00',
      singleRunCap: '8',
    })),
  });
  await rsc.setDailyInternalCapacities(ctx, {
    resourceCodes: [resourceCode],
    warehouseCode: 'ALM-PLANTA-01',
    dateFrom: '2026-11-23',
    dateTo: '2026-11-23',
  });
}

describe('Gate 10/11 — Módulo 11 Producción & Manufactura (PostgreSQL 17 + FORCE RLS)', () => {
  it('Test 1: E2E Orden Estándar con Backflush (Materiales + Recursos) + Subproducto + Cierre WIP y Cuadre Contable', async () => {
    const { ctx } = await seedProdCompany('T1');
    await seedProdItem(ctx, { code: 'MP-01', name: 'Materia Prima Base', qty: '100', avgCost: '50' });
    await seedProdItem(ctx, { code: 'SUB-01', name: 'Recorte Recuperado', qty: '0', stdCost: '20' });
    await seedProdItem(ctx, { code: 'PT-01', name: 'Producto Terminado 01', qty: '0', avgCost: '0' });

    await seedTestResource(ctx, 'MAQ-01', 'Torneado CNC 01', 100);

    await prod.createOrUpdateBom(ctx, {
      parentItemCode: 'PT-01',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [
        { lineType: 'ITEM', itemCode: 'MP-01', quantity: '2', issueMethod: 'BACKFLUSH' },
        { lineType: 'RESOURCE', resourceCode: 'MAQ-01', quantity: '1', issueMethod: 'BACKFLUSH' },
        { lineType: 'ITEM', itemCode: 'SUB-01', quantity: '-0.5', issueMethod: 'BACKFLUSH' },
      ],
    });

    const ord = await prod.createOrder(ctx, {
      orderType: 'STANDARD',
      parentItemCode: 'PT-01',
      plannedQty: '10',
      postingDate: '2026-11-20',
      startDate: '2026-11-23',
      dueDate: '2026-11-23',
      autoRelease: true,
    });
    const docEntry = Number(ord.doc_entry);

    expect(Number((await getItemRow(ctx, 'PT-01')).qty_ordered)).toBeCloseTo(10, 4);
    expect(Number((await getItemRow(ctx, 'MP-01')).qty_committed)).toBeCloseTo(20, 4);
    const capAfterRel = await rsc.listCapacities(ctx, {
      resourceCode: 'MAQ-01',
      dateFrom: '2026-11-23',
      dateTo: '2026-11-23',
    });
    expect(Number(capAfterRel[0].committed_cap)).toBeCloseTo(10, 4);

    const rec = await prod.receiptFromProduction(ctx, docEntry, {
      postingDate: '2026-11-23',
      qtyReceived: '10',
    });
    expect(Number(rec.backflushItemCostLc)).toBeCloseTo(1000, 2);
    expect(Number(rec.backflushResourceCostLc)).toBeCloseTo(1000, 2);
    expect(Number(rec.byproductsValueLc)).toBeCloseTo(100, 2);
    expect(Number(rec.receivedTotalValueLc)).toBeCloseTo(1900, 2);

    const ptAfter = await getItemRow(ctx, 'PT-01');
    const mpAfter = await getItemRow(ctx, 'MP-01');
    const subAfter = await getItemRow(ctx, 'SUB-01');
    expect(Number(ptAfter.qty_on_hand)).toBeCloseTo(10, 4);
    expect(Number(ptAfter.avg_cost_pyg)).toBeCloseTo(190, 2);
    expect(Number(ptAfter.qty_ordered)).toBeCloseTo(0, 4);
    expect(Number(mpAfter.qty_on_hand)).toBeCloseTo(80, 4);
    expect(Number(mpAfter.qty_committed)).toBeCloseTo(0, 4);
    expect(Number(subAfter.qty_on_hand)).toBeCloseTo(5, 4);

    const closed = await prod.closeOrder(ctx, docEntry, { closingDate: '2026-11-24' });
    expect(closed.status).toBe('CLOSED');
    expect(Number(closed.wip_balance_lc)).toBeCloseTo(0, 4);
    expect(Number(closed.total_variance_lc)).toBeCloseTo(0, 4);

    // Verificar cuadre estricto GL 1.1.04.001 === SUM(pur_inventory_audit_log.trans_value_lc)
    const invGlBal = await getAcctBalance(ctx, '1.1.04.001');
    const auditTotal = await withMod02CompanyTx(pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT COALESCE(SUM(trans_value_lc), 0) AS s FROM pur_inventory_audit_log WHERE company_id = $1`,
        [ctx.companyId]
      );
      return Number(r.rows[0].s);
    });
    expect(invGlBal).toBeCloseTo(auditTotal, 2);
    expect(await getAcctBalance(ctx, '1.1.04.002')).toBeCloseTo(0, 2);
  });

  it('Test 2: Liquidación de Varianzas WIP (Costo Estándar vs. Promedio Móvil Parcialmente Vendido)', async () => {
    const { ctx } = await seedProdCompany('T2');
    // Caso A: Costo Estándar
    await seedProdItem(ctx, { code: 'MP-STD', name: 'Insumo Estándar', qty: '100', avgCost: '50' });
    await seedProdItem(ctx, {
      code: 'PT-STD',
      name: 'Producto Costo Estándar',
      qty: '0',
      stdCost: '100',
      valuationMethod: 'STANDARD',
    });

    const ordStd = await prod.createOrder(ctx, {
      orderType: 'SPECIAL',
      parentItemCode: 'PT-STD',
      plannedQty: '10',
      postingDate: '2026-11-20',
      startDate: '2026-11-21',
      dueDate: '2026-11-22',
      autoRelease: true,
      lines: [{ lineType: 'ITEM', itemCode: 'MP-STD', baseQty: '2', issueMethod: 'MANUAL' }],
    });
    await prod.issueForProduction(ctx, Number(ordStd.doc_entry), {
      postingDate: '2026-11-21',
      lines: [{ lineType: 'ITEM', itemCode: 'MP-STD', quantity: '23' }], // 23 * 50 = 1,150
    });
    await prod.receiptFromProduction(ctx, Number(ordStd.doc_entry), {
      postingDate: '2026-11-22',
      qtyReceived: '10', // 10 * 100 = 1,000
    });
    const closedStd = await prod.closeOrder(ctx, Number(ordStd.doc_entry), { closingDate: '2026-11-22' });
    expect(Number(closedStd.total_variance_lc)).toBeCloseTo(150, 2);
    expect(Number(closedStd.wip_balance_lc)).toBeCloseTo(0, 2);
    expect(await getAcctBalance(ctx, '5.1.04.001')).toBeCloseTo(150, 2);

    // Caso B: Promedio Móvil parcialmente vendido (60% Inventario / 40% Varianza WIP)
    await seedProdItem(ctx, { code: 'MP-AVG', name: 'Insumo Promedio', qty: '100', avgCost: '100' });
    await seedProdItem(ctx, {
      code: 'PT-AVG',
      name: 'Producto Promedio Móvil',
      qty: '0',
      avgCost: '0',
      valuationMethod: 'MOVING_AVERAGE',
    });
    const ordAvg = await prod.createOrder(ctx, {
      orderType: 'SPECIAL',
      parentItemCode: 'PT-AVG',
      plannedQty: '10',
      postingDate: '2026-11-22',
      startDate: '2026-11-22',
      dueDate: '2026-11-24',
      autoRelease: true,
      lines: [{ lineType: 'ITEM', itemCode: 'MP-AVG', baseQty: '1', issueMethod: 'MANUAL' }],
    });
    await prod.issueForProduction(ctx, Number(ordAvg.doc_entry), {
      postingDate: '2026-11-22',
      lines: [{ lineType: 'ITEM', itemCode: 'MP-AVG', quantity: '10' }], // 1,000
    });
    await prod.receiptFromProduction(ctx, Number(ordAvg.doc_entry), {
      postingDate: '2026-11-23',
      qtyReceived: '10', // 10u @ 100 = 1,000
    });
    // Vender 4 unidades (quedan 6 en stock)
    await pur.simulateInventoryOutbound(ctx, {
      itemCode: 'PT-AVG',
      quantity: '4',
      postingDate: '2026-11-24',
      memo: 'Venta parcial antes del cierre de orden',
    });
    // Emitir 200 adicionales de retrabajo (2 x 100)
    await prod.issueForProduction(ctx, Number(ordAvg.doc_entry), {
      postingDate: '2026-11-24',
      lines: [{ lineType: 'ITEM', itemCode: 'MP-AVG', quantity: '2' }],
    });
    const closedAvg = await prod.closeOrder(ctx, Number(ordAvg.doc_entry), { closingDate: '2026-11-25' });
    expect(Number(closedAvg.wip_balance_lc)).toBeCloseTo(0, 2);
    expect(Number(closedAvg.total_variance_lc)).toBeCloseTo(200, 2);
    // 60% de 200 (120) revaloriza las 6 unidades en stock -> costo promedio pasa de 100 a 120
    const ptAvgAfter = await getItemRow(ctx, 'PT-AVG');
    expect(Number(ptAvgAfter.qty_on_hand)).toBeCloseTo(6, 4);
    expect(Number(ptAvgAfter.avg_cost_pyg)).toBeCloseTo(120, 2);
    // 40% de 200 (80) sumado al 150 previo de Caso A = 230 en 5.1.04.001
    expect(await getAcctBalance(ctx, '5.1.04.001')).toBeCloseTo(230, 2);
  });

  it('Test 3: Artículo Fantasma, Detección de Ciclos en BOM (422), Gestión Masiva y Roll-Up de Precios', async () => {
    const { ctx } = await seedProdCompany('T3');
    await seedProdItem(ctx, { code: 'COMP-A', name: 'Componente A', qty: '50', price: '100', avgCost: '100' });
    await seedProdItem(ctx, { code: 'COMP-B', name: 'Componente B', qty: '50', price: '200', avgCost: '200' });
    await seedProdItem(ctx, { code: 'COMP-C', name: 'Componente C', qty: '50', price: '300', avgCost: '300' });
    await seedProdItem(ctx, {
      code: 'FANTASMA',
      name: 'Subensamble Fantasma',
      isPhantom: true,
      price: '0',
    });
    await seedProdItem(ctx, { code: 'PT-FAN', name: 'Producto con Fantasma', price: '0' });

    await prod.createOrUpdateBom(ctx, {
      parentItemCode: 'FANTASMA',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [
        { lineType: 'ITEM', itemCode: 'COMP-A', quantity: '2' },
        { lineType: 'ITEM', itemCode: 'COMP-B', quantity: '3' },
      ],
    });
    await prod.createOrUpdateBom(ctx, {
      parentItemCode: 'PT-FAN',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [{ lineType: 'ITEM', itemCode: 'FANTASMA', quantity: '1' }],
    });

    // Price Roll-Up topológico: FANTASMA = 2*100 + 3*200 = 800 -> PT-FAN = 800
    const rollup = await prod.rollupParentItemPrices(ctx, { dryRun: false });
    const ptFanRow = rollup.items.find((r) => r.parentItemCode === 'PT-FAN');
    expect(Number(ptFanRow?.newPriceLc)).toBeCloseTo(800, 2);
    expect(Number((await getItemRow(ctx, 'PT-FAN')).unit_price_pyg)).toBeCloseTo(800, 2);

    // Crear Orden STANDARD -> explota FANTASMA directamente en COMP-A (10) y COMP-B (15), sin FANTASMA
    const ordFan = await prod.createOrder(ctx, {
      orderType: 'STANDARD',
      parentItemCode: 'PT-FAN',
      plannedQty: '5',
    });
    const orderLines = (ordFan as unknown as { lines: Array<{ item_code: string; planned_qty: string }> }).lines;
    expect(orderLines.some((l) => l.item_code === 'FANTASMA')).toBe(false);
    expect(Number(orderLines.find((l) => l.item_code === 'COMP-A')?.planned_qty)).toBeCloseTo(10, 4);
    expect(Number(orderLines.find((l) => l.item_code === 'COMP-B')?.planned_qty)).toBeCloseTo(15, 4);

    // Ciclo circular: COMP-A -> PT-FAN debe abortar con 422 PROD_CIRCULAR_BOM_DETECTED
    await expect(
      prod.createOrUpdateBom(ctx, {
        parentItemCode: 'COMP-A',
        bomType: 'PRODUCTION',
        baseQuantity: '1',
        lines: [{ lineType: 'ITEM', itemCode: 'PT-FAN', quantity: '1' }],
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'PROD_CIRCULAR_BOM_DETECTED' });

    // Gestión masiva de componentes BOM
    const bulk = await prod.bulkManageBomComponents(ctx, {
      action: 'REPLACE',
      targetItemCode: 'COMP-B',
      replacementItemCode: 'COMP-C',
    });
    expect(bulk.affectedParents).toContain('FANTASMA');
  });

  it('Test 4: Orden de Desmontaje (DISASSEMBLY) con Liquidación Exacta de Varianza WIP', async () => {
    const { ctx } = await seedProdCompany('T4');
    await seedProdItem(ctx, { code: 'KIT-01', name: 'Kit Comercial 01', qty: '1', avgCost: '500' });
    await seedProdItem(ctx, { code: 'COMP-1', name: 'Componente Recuperable 1', qty: '0', stdCost: '200', valuationMethod: 'STANDARD' });
    await seedProdItem(ctx, { code: 'COMP-2', name: 'Componente Recuperable 2', qty: '0', stdCost: '80', valuationMethod: 'STANDARD' });

    const disOrd = await prod.createOrder(ctx, {
      orderType: 'DISASSEMBLY',
      parentItemCode: 'KIT-01',
      plannedQty: '1',
      autoRelease: true,
      lines: [
        { lineType: 'ITEM', itemCode: 'COMP-1', baseQty: '2' },
        { lineType: 'ITEM', itemCode: 'COMP-2', baseQty: '1' },
      ],
    });
    const docEntry = Number(disOrd.doc_entry);
    expect(Number((await getItemRow(ctx, 'KIT-01')).qty_committed)).toBeCloseTo(1, 4);
    expect(Number((await getItemRow(ctx, 'COMP-1')).qty_ordered)).toBeCloseTo(2, 4);

    await prod.issueForProduction(ctx, docEntry, { issueParentQty: '1' });
    expect(Number((await getItemRow(ctx, 'KIT-01')).qty_on_hand)).toBeCloseTo(0, 4);

    await prod.receiptFromProduction(ctx, docEntry, { qtyReceived: '1' });
    expect(Number((await getItemRow(ctx, 'COMP-1')).qty_on_hand)).toBeCloseTo(2, 4);
    expect(Number((await getItemRow(ctx, 'COMP-2')).qty_on_hand)).toBeCloseTo(1, 4);

    const closed = await prod.closeOrder(ctx, docEntry, { closingDate: '2026-11-26' });
    expect(Number(closed.total_variance_lc)).toBeCloseTo(20, 2);
    expect(Number(closed.wip_balance_lc)).toBeCloseTo(0, 2);
    expect(await getAcctBalance(ctx, '5.1.04.001')).toBeCloseTo(20, 2);
    expect(await getAcctBalance(ctx, '1.1.04.002')).toBeCloseTo(0, 2);
  });

  it('Test 5: Rollback Atómico en Fallo de Backflush por Stock Insuficiente', async () => {
    const { ctx } = await seedProdCompany('T5');
    await seedProdItem(ctx, { code: 'MP-RB1', name: 'MP Suficiente 1', qty: '100', avgCost: '10' });
    await seedProdItem(ctx, { code: 'MP-RB2', name: 'MP Suficiente 2', qty: '100', avgCost: '20' });
    await seedProdItem(ctx, { code: 'MP-RB3', name: 'MP Escasa (Solo 2)', qty: '2', avgCost: '30' });
    await seedProdItem(ctx, { code: 'PT-RB', name: 'PT Rollback', qty: '0' });

    await seedTestResource(ctx, 'MAQ-RB', 'Prensa Rollback', 50);

    await prod.createOrUpdateBom(ctx, {
      parentItemCode: 'PT-RB',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [
        { lineType: 'ITEM', itemCode: 'MP-RB1', quantity: '1', issueMethod: 'BACKFLUSH' },
        { lineType: 'ITEM', itemCode: 'MP-RB2', quantity: '1', issueMethod: 'BACKFLUSH' },
        { lineType: 'ITEM', itemCode: 'MP-RB3', quantity: '1', issueMethod: 'BACKFLUSH' },
        { lineType: 'RESOURCE', resourceCode: 'MAQ-RB', quantity: '1', issueMethod: 'BACKFLUSH' },
      ],
    });

    const ord = await prod.createOrder(ctx, {
      orderType: 'STANDARD',
      parentItemCode: 'PT-RB',
      plannedQty: '10',
      startDate: '2026-11-23',
      dueDate: '2026-11-23',
      autoRelease: true,
    });
    const docEntry = Number(ord.doc_entry);

    let errCaught: unknown;
    try {
      await prod.receiptFromProduction(ctx, docEntry, {
        postingDate: '2026-11-23',
        qtyReceived: '10',
      });
    } catch (e) {
      errCaught = e;
    }
    expect(errCaught).toBeInstanceOf(Mod11ApiError);
    expect((errCaught as Mod11ApiError).statusCode).toBe(422);
    expect((errCaught as Mod11ApiError).code).toBe('PROD_INSUFFICIENT_STOCK');

    // Confirmar Rollback completo en MP-RB1, MP-RB2, MAQ-RB y orden
    expect(Number((await getItemRow(ctx, 'MP-RB1')).qty_on_hand)).toBeCloseTo(100, 4);
    expect(Number((await getItemRow(ctx, 'MP-RB2')).qty_on_hand)).toBeCloseTo(100, 4);
    expect(Number((await getItemRow(ctx, 'PT-RB')).qty_on_hand)).toBeCloseTo(0, 4);
    const ordAfter = await prod.getOrderDetail(ctx, docEntry);
    expect(Number(ordAfter.completed_qty)).toBeCloseTo(0, 4);
    const caps = await rsc.listCapacities(ctx, {
      resourceCode: 'MAQ-RB',
      dateFrom: '2026-11-23',
      dateTo: '2026-11-23',
    });
    expect(Number(caps[0].consumed_cap)).toBeCloseTo(0, 4);
  });

  it('Test 6: Bloqueo Cancelación con Transacciones (409) y Cierre Scrap Total (0 recibos sin división por cero)', async () => {
    const { ctx } = await seedProdCompany('T6');
    await seedProdItem(ctx, { code: 'MP-SCRAP', name: 'Resina Scrap', qty: '50', avgCost: '100' });
    await seedProdItem(ctx, { code: 'PT-SCRAP', name: 'Envase Scrap', qty: '0' });

    await seedTestResource(ctx, 'MAQ-SCRAP', 'Inyectora Scrap Test', 500);

    const scrapOrd = await prod.createOrder(ctx, {
      orderType: 'SPECIAL',
      parentItemCode: 'PT-SCRAP',
      plannedQty: '10',
      startDate: '2026-11-23',
      dueDate: '2026-11-23',
      autoRelease: true,
      lines: [
        { lineType: 'ITEM', itemCode: 'MP-SCRAP', baseQty: '1', issueMethod: 'MANUAL' },
        { lineType: 'RESOURCE', resourceCode: 'MAQ-SCRAP', baseQty: '0.1', issueMethod: 'MANUAL' },
      ],
    });
    await prod.issueForProduction(ctx, Number(scrapOrd.doc_entry), {
      postingDate: '2026-11-23',
      lines: [
        { lineType: 'ITEM', itemCode: 'MP-SCRAP', quantity: '10' }, // 1,000
        { lineType: 'RESOURCE', resourceCode: 'MAQ-SCRAP', quantity: '1' }, // 500
      ],
    });

    await expect(prod.cancelOrder(ctx, Number(scrapOrd.doc_entry))).rejects.toMatchObject({
      statusCode: 409,
      code: 'PROD_CANNOT_CANCEL_WITH_TRANSACTIONS',
    });

    const closedScrap = await prod.closeOrder(ctx, Number(scrapOrd.doc_entry), { closingDate: '2026-11-24' });
    expect(Number(closedScrap.completed_qty)).toBeCloseTo(0, 4);
    expect(Number(closedScrap.total_variance_lc)).toBeCloseTo(1500, 2);
    expect(Number(closedScrap.wip_balance_lc)).toBeCloseTo(0, 2);
  });

  it('Test 7: Trazabilidad Bidireccional Proveedor -> MP-LOT-9 -> Orden 202 -> PT-LOT-1 -> Cliente C-001', async () => {
    const { ctx } = await seedProdCompany('T7');
    await seedProdItem(ctx, { code: 'MP-LOT', name: 'Resina Loteada', qty: '50', avgCost: '100' });
    await seedProdItem(ctx, { code: 'PT-LOT', name: 'Envase Industrial', qty: '0' });

    await prod.recordBatchMovement(ctx, {
      batchNumber: 'MP-LOT-9',
      itemCode: 'MP-LOT',
      direction: 'IN',
      quantity: '10',
      sourceObjType: 20, // GRPO Compra Proveedor
      sourceDocEntry: 901,
      bpCode: 'P-SUR-01',
      bpName: 'Proveedor Resinas del Sur S.A.',
      postingDate: '2026-11-20',
    });

    const lotOrd = await prod.createOrder(ctx, {
      orderType: 'SPECIAL',
      parentItemCode: 'PT-LOT',
      plannedQty: '5',
      startDate: '2026-11-23',
      dueDate: '2026-11-24',
      autoRelease: true,
      lines: [{ lineType: 'ITEM', itemCode: 'MP-LOT', baseQty: '2', issueMethod: 'MANUAL' }],
    });
    await prod.issueForProduction(ctx, Number(lotOrd.doc_entry), {
      postingDate: '2026-11-23',
      lines: [{ lineType: 'ITEM', itemCode: 'MP-LOT', quantity: '10', batchNumber: 'MP-LOT-9' }],
    });
    await prod.receiptFromProduction(ctx, Number(lotOrd.doc_entry), {
      postingDate: '2026-11-24',
      qtyReceived: '5',
      allocations: [{ batchNumber: 'PT-LOT-1', quantity: '5', binCode: 'ALM-PT-01-A01' }],
      autoCloseIfFullyReceived: true,
    });
    await prod.recordBatchMovement(ctx, {
      batchNumber: 'PT-LOT-1',
      itemCode: 'PT-LOT',
      direction: 'OUT',
      quantity: '5',
      sourceObjType: 15, // Entrega de Ventas
      sourceDocEntry: 950,
      bpCode: 'C-001',
      bpName: 'Agroindustrial Chaco S.A.',
      postingDate: '2026-11-25',
      adjustStock: true,
    });

    const genealogy = await prod.getBatchGenealogy(ctx, 'MP-LOT-9');
    expect(genealogy.suppliers.some((s) => s.includes('P-SUR-01'))).toBe(true);
    expect(genealogy.relatedBatches).toContain('MP-LOT-9');
    expect(genealogy.relatedBatches).toContain('PT-LOT-1');
    expect(genealogy.productionOrders.length).toBeGreaterThanOrEqual(1);
    expect(genealogy.customers.some((c) => c.includes('C-001'))).toBe(true);
  });
});
