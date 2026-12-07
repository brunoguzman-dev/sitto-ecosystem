import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod10ResourcesPgService } from '@/modules/resources/mod10-postgres.service';
import { Mod11ProductionPgService } from '@/modules/production/mod11-postgres.service';
import { Mod12MrpPgService } from '../mod12-postgres.service';
import { Mod12ApiError } from '../mod12-shared';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let rsc: Mod10ResourcesPgService;
let prod: Mod11ProductionPgService;
let mrp: Mod12MrpPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  rsc = new Mod10ResourcesPgService(pool);
  prod = new Mod11ProductionPgService(pool);
  mrp = new Mod12MrpPgService(pool);
  await mrp.ensureMod12SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedMrpCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `G12-${label}-${runTag}`,
    legalName: `MRP Gate 12 ${label} S.A.`,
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
  await mrp.ensureCompanyMrpBootstrapped(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-11-01', '7550');
  return { ...c, ctx };
}

interface SeedMrpItemDef {
  code: string;
  name: string;
  procurement?: 'MAKE' | 'BUY';
  qty?: number;
  minStock?: number;
  maxStock?: number;
  minOrderQty?: number;
  orderMultiple?: number;
  leadTimeDays?: number;
  toleranceDays?: number;
  isPhantom?: boolean;
  preferredVendorCode?: string | null;
  avgCost?: number;
}

async function seedMrpItems(ctx: Mod02Context, items: SeedMrpItemDef[]) {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const out = new Map<string, number>();
    for (const it of items) {
      const r = await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
           qty_on_hand, avg_cost_pyg, procurement_method, min_stock_qty, max_stock_qty,
           min_order_qty, order_multiple, lead_time_days, tolerance_days,
           is_phantom_item, preferred_vendor_code, default_warehouse_code, planning_system
         ) VALUES (
           $1, $2, $3, 'UN', $4, 0,
           $5, $4, $6, $7, $8,
           $9, $10, $11, $12,
           $13, $14, 'ALM-PLANTA-01', 'MRP'
         )
         ON CONFLICT (company_id, item_code) DO UPDATE SET
           qty_on_hand = EXCLUDED.qty_on_hand,
           avg_cost_pyg = EXCLUDED.avg_cost_pyg,
           procurement_method = EXCLUDED.procurement_method,
           min_stock_qty = EXCLUDED.min_stock_qty,
           max_stock_qty = EXCLUDED.max_stock_qty,
           min_order_qty = EXCLUDED.min_order_qty,
           order_multiple = EXCLUDED.order_multiple,
           lead_time_days = EXCLUDED.lead_time_days,
           tolerance_days = EXCLUDED.tolerance_days,
           is_phantom_item = EXCLUDED.is_phantom_item,
           preferred_vendor_code = EXCLUDED.preferred_vendor_code
         RETURNING item_id`,
        [
          ctx.companyId,
          it.code,
          it.name,
          it.avgCost ?? 1000,
          it.qty ?? 0,
          it.procurement ?? 'BUY',
          it.minStock ?? 0,
          it.maxStock ?? 0,
          it.minOrderQty ?? 0,
          it.orderMultiple ?? 0,
          it.leadTimeDays ?? 0,
          it.toleranceDays ?? 0,
          Boolean(it.isPhantom),
          it.preferredVendorCode ?? null,
        ]
      );
      out.set(it.code, Number(r.rows[0].item_id));
    }
    return out;
  });
}

describe('Gate 11/12 — Módulo 12 MRP Planificación de Requerimientos de Materiales (PostgreSQL 17 + FORCE RLS)', () => {
  it('Test 1: Explosión Multinivel con Low-Level Codes (Diamante), Artículo Fantasma y Pegging', async () => {
    const { ctx } = await seedMrpCompany('T1');
    await seedMrpItems(ctx, [
      { code: 'PROD-FINAL', name: 'Producto Final Diamante', procurement: 'MAKE', qty: 0 },
      { code: 'SUB-ENS', name: 'Subensamble Intermedio', procurement: 'MAKE', qty: 0 },
      { code: 'FANTASMA', name: 'Subensamble Fantasma', procurement: 'MAKE', qty: 0, isPhantom: true },
      { code: 'TORNILLO', name: 'Tornillo M8 Compartido', procurement: 'BUY', qty: 0 },
      { code: 'CHAPA', name: 'Chapa Acero 2mm', procurement: 'BUY', qty: 0 },
      { code: 'ARANDELA', name: 'Arandela Presión M8', procurement: 'BUY', qty: 0 },
    ]);

    await prod.createOrUpdateBom(ctx, {
      parentItemCode: 'SUB-ENS',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [
        { lineType: 'ITEM', itemCode: 'TORNILLO', quantity: '3' },
        { lineType: 'ITEM', itemCode: 'CHAPA', quantity: '1' },
      ],
    });
    await prod.createOrUpdateBom(ctx, {
      parentItemCode: 'FANTASMA',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [{ lineType: 'ITEM', itemCode: 'ARANDELA', quantity: '4' }],
    });
    await prod.createOrUpdateBom(ctx, {
      parentItemCode: 'PROD-FINAL',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [
        { lineType: 'ITEM', itemCode: 'SUB-ENS', quantity: '1' },
        { lineType: 'ITEM', itemCode: 'TORNILLO', quantity: '2' },
        { lineType: 'ITEM', itemCode: 'FANTASMA', quantity: '1' },
      ],
    });

    await mrp.recordDemandSupplyEvent(ctx, {
      itemCode: 'PROD-FINAL',
      eventDate: '2026-12-01',
      flowDirection: 'DEMAND',
      sourceType: 'SALES_ORDER',
      sourceObjType: 17,
      sourceDocEntry: 501,
      quantity: '10',
    });

    const sc = await mrp.createOrUpdateScenario(ctx, {
      name: 'SC-DIAMANTE-T1',
      startDate: '2026-11-20',
      endDate: '2026-12-31',
      inventoryLevelPolicy: 'NONE',
      runScope: 'BY_COMPANY',
    });
    const runOut = await mrp.runScenario(ctx, Number(sc.scenario_id), { referenceDate: '2026-11-22' });

    const recByItem = new Map<string, Array<Record<string, unknown>>>();
    for (const r of runOut.recommendations) {
      const code = String(r.item_code);
      const arr = recByItem.get(code) ?? [];
      arr.push(r);
      recByItem.set(code, arr);
    }

    expect(recByItem.get('PROD-FINAL')).toHaveLength(1);
    expect(recByItem.get('PROD-FINAL')![0].order_type).toBe('PRODUCTION_ORDER');
    expect(Number(recByItem.get('PROD-FINAL')![0].recommended_qty)).toBeCloseTo(10, 4);

    expect(recByItem.get('SUB-ENS')).toHaveLength(1);
    expect(recByItem.get('SUB-ENS')![0].order_type).toBe('PRODUCTION_ORDER');
    expect(Number(recByItem.get('SUB-ENS')![0].recommended_qty)).toBeCloseTo(10, 4);

    // Fantasma genera 0 recomendaciones propias
    expect(recByItem.get('FANTASMA') ?? []).toHaveLength(0);

    // Tornillo en LLC=2 consolida 20 (de PROD-FINAL) + 30 (de SUB-ENS) = 50 en 1 única PO
    expect(recByItem.get('TORNILLO')).toHaveLength(1);
    expect(recByItem.get('TORNILLO')![0].order_type).toBe('PURCHASE_ORDER');
    expect(Number(recByItem.get('TORNILLO')![0].recommended_qty)).toBeCloseTo(50, 4);

    expect(recByItem.get('ARANDELA')).toHaveLength(1);
    expect(Number(recByItem.get('ARANDELA')![0].recommended_qty)).toBeCloseTo(40, 4);

    expect(recByItem.get('CHAPA')).toHaveLength(1);
    expect(Number(recByItem.get('CHAPA')![0].recommended_qty)).toBeCloseTo(10, 4);

    // Verificar Pegging bidireccional con parent_recommendation_id
    const tornilloPegs = runOut.pegging.filter(
      (p) => p.item_code === 'TORNILLO' && p.source_type === 'BOM_DEPENDENT_DEMAND'
    );
    expect(tornilloPegs).toHaveLength(2);
    expect(tornilloPegs.every((p) => Number(p.parent_recommendation_id) > 0)).toBe(true);
  });

  it('Test 2: Reglas de Loteo (MIN_AND_MAX, MinOrderQty, OrderMultiple) y Exclusión Almacén No Neteable', async () => {
    const { ctx } = await seedMrpCompany('T2');
    await seedMrpItems(ctx, [
      {
        code: 'BUY-LOT',
        name: 'Artículo Loteo Estricto',
        procurement: 'BUY',
        qty: 10,
        minStock: 20,
        maxStock: 100,
        minOrderQty: 40,
        orderMultiple: 15,
      },
    ]);

    // 10 en almacén principal neteable + 500 en almacén CUARENTENA no neteable (debe ignorar 500)
    await mrp.upsertItemWarehouseStock(ctx, {
      itemCode: 'BUY-LOT',
      warehouseCode: 'ALM-PLANTA-01',
      inStockQty: '10',
    });
    await mrp.upsertItemWarehouseStock(ctx, {
      itemCode: 'BUY-LOT',
      warehouseCode: 'ALM-CUARENTENA',
      inStockQty: '500',
    });

    await mrp.recordDemandSupplyEvent(ctx, {
      itemCode: 'BUY-LOT',
      eventDate: '2026-12-05',
      flowDirection: 'DEMAND',
      sourceType: 'SALES_ORDER',
      sourceObjType: 17,
      quantity: '5',
    });

    const sc = await mrp.createOrUpdateScenario(ctx, {
      name: 'SC-LOTEO-T2',
      startDate: '2026-11-20',
      endDate: '2026-12-31',
      inventoryLevelPolicy: 'MIN_AND_MAX',
      runScope: 'BY_COMPANY',
    });
    const runOut = await mrp.runScenario(ctx, Number(sc.scenario_id), { referenceDate: '2026-11-22' });

    const resRow = runOut.results.find((r) => r.item_code === 'BUY-LOT')!;
    expect(Number(resRow.opening_stock_qty)).toBeCloseTo(10, 4);
    expect(Number(resRow.recommended_receipt_qty)).toBeCloseTo(105, 4);
    expect(Number(resRow.closing_stock_qty)).toBeCloseTo(110, 4);

    expect(runOut.recommendations).toHaveLength(1);
    expect(Number(runOut.recommendations[0].recommended_qty)).toBeCloseTo(105, 4);
  });

  it('Test 3: Consumo de Previsiones (BACKWARD_THEN_FORWARD sin duplicar demanda)', async () => {
    const { ctx } = await seedMrpCompany('T3');
    await seedMrpItems(ctx, [
      { code: 'ITEM-FCT', name: 'Artículo con Previsión', procurement: 'BUY', qty: 0 },
    ]);

    const fct = await mrp.createOrUpdateForecast(ctx, {
      code: 'FCT-NOV-T3',
      name: 'Previsión Noviembre T3',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      lines: [
        { itemCode: 'ITEM-FCT', forecastDate: '2026-11-10', quantity: '100' },
        { itemCode: 'ITEM-FCT', forecastDate: '2026-11-20', quantity: '100' },
      ],
    });

    await mrp.recordDemandSupplyEvent(ctx, {
      itemCode: 'ITEM-FCT',
      eventDate: '2026-11-15',
      flowDirection: 'DEMAND',
      sourceType: 'SALES_ORDER',
      sourceObjType: 17,
      quantity: '130',
    });

    const sc = await mrp.createOrUpdateScenario(ctx, {
      name: 'SC-CONSUMO-FCT-T3',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      forecastId: Number(fct.forecast_id),
      inventoryLevelPolicy: 'NONE',
      docSources: {
        salesOrders: true,
        consumeForecast: true,
        forecastConsumptionMode: 'BACKWARD_THEN_FORWARD',
        backwardConsumptionDays: 7,
        forwardConsumptionDays: 7,
      },
    });
    const runOut = await mrp.runScenario(ctx, Number(sc.scenario_id), { referenceDate: '2026-11-01' });

    const totalDemand = runOut.results.reduce(
      (acc, r) => acc + Number(r.gross_demand_qty),
      0
    );
    expect(totalDemand).toBeCloseTo(200, 4); // 130 SO + 70 Forecast neto (Nov 20)

    const netFctRow = runOut.pegging.find((p) => p.source_type === 'FORECAST_NET')!;
    expect(Number(netFctRow.quantity)).toBeCloseTo(70, 4);
    expect(Number(netFctRow.consumed_forecast_qty)).toBeCloseTo(30, 4);
  });

  it('Test 4 & 5: Días Hábiles con Feriado + Alerta PAST_DUE_RELEASE + Transferencia entre Almacenes', async () => {
    const { ctx } = await seedMrpCompany('T45');
    // Test 4: Feriado miércoles 2026-12-09 y Lead Time = 5 días hábiles
    await rsc.createHoliday(ctx, {
      warehouseCode: 'ALL',
      holidayDate: '2026-12-09',
      description: 'Feriado Prueba MRP',
      capacityMultiplier: '0',
    });
    await seedMrpItems(ctx, [
      { code: 'ITEM-LT-OK', name: 'Lead Time Futuro', procurement: 'BUY', qty: 0, leadTimeDays: 5 },
      { code: 'ITEM-LT-PAST', name: 'Lead Time Vencido', procurement: 'BUY', qty: 0, leadTimeDays: 5 },
      { code: 'ITEM-TR', name: 'Item Transferible', procurement: 'BUY', qty: 0 },
    ]);

    await mrp.recordDemandSupplyEvent(ctx, {
      itemCode: 'ITEM-LT-OK',
      eventDate: '2026-12-10', // Jueves -> -5 días hábiles saltando Mié 09 feriado y Sáb 05/Dom 06 = Mié 2026-12-02
      flowDirection: 'DEMAND',
      sourceType: 'SALES_ORDER',
      quantity: '12',
    });
    await mrp.recordDemandSupplyEvent(ctx, {
      itemCode: 'ITEM-LT-PAST',
      eventDate: '2026-11-24', // Pasado mañana respecto a 2026-11-22 -> release_date < 2026-11-22 -> PAST_DUE_RELEASE
      flowDirection: 'DEMAND',
      sourceType: 'SALES_ORDER',
      quantity: '8',
    });

    const sc4 = await mrp.createOrUpdateScenario(ctx, {
      name: 'SC-CALENDARIO-T4',
      startDate: '2026-11-20',
      endDate: '2026-12-31',
      considerHolidaysPurch: true,
      explicitItemCodes: ['ITEM-LT-OK', 'ITEM-LT-PAST'],
      itemSelectionMode: 'EXPLICIT_LIST',
      inventoryLevelPolicy: 'NONE',
    });
    const run4 = await mrp.runScenario(ctx, Number(sc4.scenario_id), { referenceDate: '2026-11-22' });
    const recOk = run4.recommendations.find((r) => r.item_code === 'ITEM-LT-OK')!;
    const recPast = run4.recommendations.find((r) => r.item_code === 'ITEM-LT-PAST')!;
    expect(String(recOk.release_date).slice(0, 10)).toBe('2026-12-02');
    expect(recOk.is_past_due_release).toBe(false);
    expect(recPast.is_past_due_release).toBe(true);
    expect(recPast.exception_code).toBe('PAST_DUE_RELEASE');

    // Test 5: Transferencia ALM-02 (stock 80, min 20 -> excedente 60) -> ALM-01 (stock 0, demanda 30)
    await mrp.upsertWarehouse(ctx, { warehouseCode: 'ALM-01', name: 'Almacén 01', isNettable: true });
    await mrp.upsertWarehouse(ctx, { warehouseCode: 'ALM-02', name: 'Almacén 02', isNettable: true });
    await mrp.upsertItemWarehouseStock(ctx, {
      itemCode: 'ITEM-TR',
      warehouseCode: 'ALM-01',
      inStockQty: '0',
      minStockQty: '0',
    });
    await mrp.upsertItemWarehouseStock(ctx, {
      itemCode: 'ITEM-TR',
      warehouseCode: 'ALM-02',
      inStockQty: '80',
      minStockQty: '20',
    });
    await mrp.recordDemandSupplyEvent(ctx, {
      itemCode: 'ITEM-TR',
      warehouseCode: 'ALM-01',
      eventDate: '2026-12-05',
      flowDirection: 'DEMAND',
      sourceType: 'SALES_ORDER',
      quantity: '30',
    });

    const sc5 = await mrp.createOrUpdateScenario(ctx, {
      name: 'SC-TRANSFER-T5',
      startDate: '2026-11-20',
      endDate: '2026-12-31',
      runScope: 'BY_WAREHOUSE',
      selectedWarehouseCodes: ['ALM-01', 'ALM-02'],
      explicitItemCodes: ['ITEM-TR'],
      itemSelectionMode: 'EXPLICIT_LIST',
      inventoryLevelPolicy: 'MIN_LEVEL',
      considerWhseTransferFirst: true,
    });
    const run5 = await mrp.runScenario(ctx, Number(sc5.scenario_id), { referenceDate: '2026-11-22' });
    const trRec = run5.recommendations.filter((r) => r.item_code === 'ITEM-TR');
    expect(trRec).toHaveLength(1);
    expect(trRec[0].order_type).toBe('INVENTORY_TRANSFER_REQ');
    expect(trRec[0].from_warehouse_code).toBe('ALM-02');
    expect(trRec[0].warehouse_code).toBe('ALM-01');
    expect(Number(trRec[0].recommended_qty)).toBeCloseTo(30, 4);
  });

  it('Test 6: Detección de BOM Circular (422 MRP_CIRCULAR_BOM_DETECTED)', async () => {
    const { ctx } = await seedMrpCompany('T6');
    const idMap = await seedMrpItems(ctx, [
      { code: 'CYC-A', name: 'Artículo Ciclo A', procurement: 'MAKE' },
      { code: 'CYC-B', name: 'Artículo Ciclo B', procurement: 'MAKE' },
    ]);

    // Insertar ciclo directo en BD simulando corrupción/importación masiva
    await withMod02CompanyTx(pool, ctx, async (client) => {
      const bA = await client.query(
        `INSERT INTO prod_bom_headers (company_id, parent_item_id, parent_item_code, parent_item_name, bom_type)
         VALUES ($1, $2, 'CYC-A', 'Artículo Ciclo A', 'PRODUCTION') RETURNING bom_id`,
        [ctx.companyId, idMap.get('CYC-A')]
      );
      await client.query(
        `INSERT INTO prod_bom_lines (bom_id, line_num, visual_order, company_id, line_type, item_id, item_code, quantity)
         VALUES ($1, 0, 0, $2, 'ITEM', $3, 'CYC-B', 1)`,
        [Number(bA.rows[0].bom_id), ctx.companyId, idMap.get('CYC-B')]
      );
      const bB = await client.query(
        `INSERT INTO prod_bom_headers (company_id, parent_item_id, parent_item_code, parent_item_name, bom_type)
         VALUES ($1, $2, 'CYC-B', 'Artículo Ciclo B', 'PRODUCTION') RETURNING bom_id`,
        [ctx.companyId, idMap.get('CYC-B')]
      );
      await client.query(
        `INSERT INTO prod_bom_lines (bom_id, line_num, visual_order, company_id, line_type, item_id, item_code, quantity)
         VALUES ($1, 0, 0, $2, 'ITEM', $3, 'CYC-A', 1)`,
        [Number(bB.rows[0].bom_id), ctx.companyId, idMap.get('CYC-A')]
      );
    });

    const sc = await mrp.createOrUpdateScenario(ctx, {
      name: 'SC-CICLO-T6',
      startDate: '2026-11-20',
      endDate: '2026-12-31',
    });

    let caught: unknown;
    try {
      await mrp.runScenario(ctx, Number(sc.scenario_id));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(Mod12ApiError);
    expect((caught as Mod12ApiError).statusCode).toBe(422);
    expect((caught as Mod12ApiError).code).toBe('MRP_CIRCULAR_BOM_DETECTED');
  });

  it('Test 7: Conversión Masiva Consolidada PO (3 líneas), Orden Fabricación PLANNED y Concurrencia 409', async () => {
    const { ctx } = await seedMrpCompany('T7');
    await withMod02CompanyTx(pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, tax_id)
         VALUES ($1, 'P-01', 'Proveedor Industrial P-01 S.A.', 'VENDOR', 'PYG', '80019283-4')
         ON CONFLICT (company_id, bp_code) DO NOTHING`,
        [ctx.companyId]
      );
    });

    await seedMrpItems(ctx, [
      { code: 'BUY-1', name: 'Insumo Compra 1', procurement: 'BUY', preferredVendorCode: 'P-01', avgCost: 10000 },
      { code: 'BUY-2', name: 'Insumo Compra 2', procurement: 'BUY', preferredVendorCode: 'P-01', avgCost: 20000 },
      { code: 'BUY-3', name: 'Insumo Compra 3', procurement: 'BUY', preferredVendorCode: 'P-01', avgCost: 30000 },
      { code: 'MAKE-1', name: 'Producto Armado 1', procurement: 'MAKE', avgCost: 50000 },
    ]);
    await prod.createOrUpdateBom(ctx, {
      parentItemCode: 'MAKE-1',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [{ lineType: 'ITEM', itemCode: 'BUY-1', quantity: '1' }],
    });

    for (const [code, qty] of [
      ['BUY-1', '5'],
      ['BUY-2', '8'],
      ['BUY-3', '4'],
      ['MAKE-1', '2'],
    ] as const) {
      await mrp.recordDemandSupplyEvent(ctx, {
        itemCode: code,
        eventDate: '2026-12-10',
        flowDirection: 'DEMAND',
        sourceType: 'SALES_ORDER',
        quantity: qty,
      });
    }

    const sc = await mrp.createOrUpdateScenario(ctx, {
      name: 'SC-CONVERT-T7',
      startDate: '2026-11-20',
      endDate: '2026-12-31',
      inventoryLevelPolicy: 'NONE',
    });
    const runOut = await mrp.runScenario(ctx, Number(sc.scenario_id), { referenceDate: '2026-11-22' });
    const runId = Number(runOut.run.run_id);

    const buyRecs = runOut.recommendations.filter((r) => r.order_type === 'PURCHASE_ORDER');
    const makeRecs = runOut.recommendations.filter((r) => r.order_type === 'PRODUCTION_ORDER');
    expect(buyRecs).toHaveLength(3);
    expect(makeRecs).toHaveLength(1);

    const convertIds = [...buyRecs, ...makeRecs].map((r) => Number(r.recommendation_id));
    const conv = await mrp.convertRecommendations(ctx, runId, {
      recommendationIds: convertIds,
      poConsolidationMode: 'CONSOLIDATE_PO_BY_VENDOR',
      postingDate: '2026-11-22',
    });

    expect(conv.convertedCount).toBe(4);
    expect(conv.purchaseOrdersCreated).toHaveLength(1);
    expect(conv.purchaseOrdersCreated[0].linesCount).toBe(3);
    expect(conv.productionOrdersCreated).toHaveLength(1);

    // Verificar en BD: PO tiene 3 líneas, Orden Prod está PLANNED, qty_ordered subió
    const dbChecks = await withMod02CompanyTx(pool, ctx, async (client) => {
      const poLines = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM pur_order_lines WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, conv.purchaseOrdersCreated[0].docEntry]
      );
      const prodHdr = await client.query(
        `SELECT status FROM prod_orders WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, conv.productionOrdersCreated[0].docEntry]
      );
      const ordQty = await client.query(
        `SELECT qty_ordered FROM demo_items WHERE company_id = $1 AND item_code = 'BUY-2'`,
        [ctx.companyId]
      );
      return {
        poLinesCount: Number(poLines.rows[0].cnt),
        prodStatus: String(prodHdr.rows[0].status),
        buy2Ordered: Number(ordQty.rows[0].qty_ordered),
      };
    });
    expect(dbChecks.poLinesCount).toBe(3);
    expect(dbChecks.prodStatus).toBe('PLANNED');
    expect(dbChecks.buy2Ordered).toBeCloseTo(8, 4);

    // Re-intento sobre los mismos IDs -> 409 MRP_RECOMMENDATION_ALREADY_CONVERTED
    await expect(
      mrp.convertRecommendations(ctx, runId, { recommendationIds: convertIds })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'MRP_RECOMMENDATION_ALREADY_CONVERTED',
    });

    // Re-ejecutar escenario: los documentos reales entran como SUPPLY -> 0 recomendaciones duplicadas
    const rerun = await mrp.runScenario(ctx, Number(sc.scenario_id), { referenceDate: '2026-11-22' });
    expect(rerun.recommendations).toHaveLength(0);
  });

  it('Test 8: Previsión Inteligente (TESM) con 24 meses históricos, Estacionalidad Diciembre y MAPE', async () => {
    const { ctx } = await seedMrpCompany('T8');
    await seedMrpItems(ctx, [{ code: 'ITEM-AI', name: 'Bomba Estacional AI', procurement: 'MAKE' }]);

    const hist24: Array<{ date: string; qty: number }> = [];
    for (let i = 0; i < 24; i++) {
      const yr = i < 12 ? 2025 : 2026;
      const mo = String((i % 12) + 1).padStart(2, '0');
      const isDec = i % 12 === 11;
      hist24.push({
        date: `${yr}-${mo}-01`,
        qty: 20 + i * 1.5 + (isDec ? 90 : 0),
      });
    }

    const gen = await mrp.generateIntelligentForecast(ctx, {
      code: 'FCT-TESM-T8',
      name: 'Pronóstico Inteligente TESM 24M',
      itemCode: 'ITEM-AI',
      method: 'INTELLIGENT_TESM',
      viewBucket: 'MONTHLY',
      horizonBuckets: 12,
      startDate: '2027-01-01',
      historicalSeries: hist24,
    });

    const stats = gen.stats as {
      predictions: number[];
      accuracyMapePct: number;
      seasonalPeakIndex: number;
    };
    const fct = gen.forecast as { accuracy_mape_pct: string; lines: unknown[] };

    expect(fct.lines).toHaveLength(12);
    expect(stats.predictions.every((v) => v > 0)).toBe(true);
    expect(stats.seasonalPeakIndex).toBe(11); // Diciembre detectado como pico estacional
    expect(Number(fct.accuracy_mape_pct)).toBeGreaterThanOrEqual(0);
  });
});
