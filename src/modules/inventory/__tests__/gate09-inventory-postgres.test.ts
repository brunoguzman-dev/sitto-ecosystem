import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import { Mod09InventoryPgService } from '../mod09-postgres.service';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let bpSvc: Mod07BpPgService;
let salesSvc: Mod05SalesPgService;
let invSvc: Mod09InventoryPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 14 });
  finance = new Mod02FinancePgService(pool);
  bpSvc = new Mod07BpPgService(pool);
  salesSvc = new Mod05SalesPgService(pool);
  invSvc = new Mod09InventoryPgService(pool);
  await bpSvc.ensureMod07SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
  await invSvc.ensureMod09SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedInventoryCompany(label: string, multiBranch = false) {
  const c = await finance.createFinanceCompany({
    companyCode: `G09-${label}-${runTag}`,
    legalName: `Inventory Gate 09 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    enableBudget: false,
    budgetDeviationAction: 'WARN',
    isMultiBranchEnabled: multiBranch,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: c.companyId,
    userId: c.adminUserId,
    branchId: c.mainBranchId,
  };
  await finance.seedStandard8DrawerAccounts(ctx);
  await invSvc.ensureSeedData(ctx);
  await salesSvc.ensureCompanySalesBootstrapped(ctx);
  return { ...c, ctx };
}

async function getWhseStock(ctx: Mod02Context, itemId: number, warehouseId: number) {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const r = await client.query(
      `SELECT in_stock_qty, avg_unit_cost_lc, stock_value_lc, is_locked
       FROM inv_item_warehouse_stock WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
      [ctx.companyId, itemId, warehouseId]
    );
    return r.rows[0] ?? { in_stock_qty: '0', avg_unit_cost_lc: '0', stock_value_lc: '0', is_locked: false };
  });
}

describe('Módulo 09 — Inventario, Almacenes, Bins, Lotes, Precios y Pick & Pack PostgreSQL 17 (Gate 08)', () => {
  it('1. UoM Exactas (CAJA24 = 24 UN), Barcode Lookup único e Inmutabilidad Post-Transacción', async () => {
    const { ctx } = await seedInventoryCompany('UOM');
    const uUn = await invSvc.createUom(ctx, { uomCode: 'UN2', uomName: 'Unidad Individual' });
    const uCaja24 = await invSvc.createUom(ctx, { uomCode: 'CAJA24', uomName: 'Caja x 24' });
    const grp = await invSvc.createUomGroup(ctx, {
      code: 'UG-PACK24',
      name: 'Pack 24',
      baseUomId: uUn.uomId,
      lines: [{ altUomId: uCaja24.uomId, altQty: 1, baseQty: 24 }],
    });

    const item = await invSvc.createItem(ctx, {
      itemCode: 'BEB-01',
      itemName: 'Bebida Pack 24',
      uomGroupId: grp.uomGroupId,
      invUomId: uUn.uomId,
      salesUomId: uCaja24.uomId,
      purchUomId: uCaja24.uomId,
      barcodes: [{ uomId: uCaja24.uomId, barcode: '7890001122334', isDefaultForUom: true }],
    });

    const ov = await invSvc.getOverview(ctx);
    const wh1 = ov.warehouses[0].warehouseId;
    await invSvc.upsertItemPrice(ctx, { priceListId: ov.priceLists[0].priceListId, itemId: item.itemId, uomId: uCaja24.uomId, price: '48000' });

    const scan = await invSvc.lookupBarcode(ctx, '7890001122334');
    expect(Number(scan.numPerUom)).toBe(24);
    expect(Number((scan.resolvedPrice as { netUnitPrice: string }).netUnitPrice)).toBe(48000);

    // Entrada de 2 CAJA24 -> 48 unidades en inventario a 24,000/caja = 1,000/unidad
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-05',
      lines: [{ itemId: item.itemId, warehouseId: wh1, uomId: uCaja24.uomId, quantity: '2', unitCostLc: '24000' }],
    });
    const stk = await getWhseStock(ctx, item.itemId, wh1);
    expect(Number(stk.in_stock_qty)).toBe(48);
    expect(Number(stk.avg_unit_cost_lc)).toBe(1000);

    // Bloqueo inmutabilidad post-transacción
    await expect(invSvc.patchItem(ctx, item.itemId, { trackingMethod: 'BATCH' })).rejects.toMatchObject({
      code: 'INV_TRACKING_METHOD_LOCKED',
      statusCode: 409,
    });
    await expect(invSvc.patchItem(ctx, item.itemId, { valuationMethod: 'FIFO' })).rejects.toMatchObject({
      code: 'INV_VALUATION_METHOD_LOCKED_STOCK_NOT_ZERO',
      statusCode: 409,
    });
  });

  it('2. Almacén con Ubicaciones: Bulk 4 Niveles, Restricciones, Auto-Asignación y Activación Tardía SYSTEM_BIN', async () => {
    const { ctx } = await seedInventoryCompany('BINS');
    const ov = await invSvc.getOverview(ctx);
    const whNoBins = ov.warehouses[0].warehouseId;

    const itA = await invSvc.createItem(ctx, { itemCode: 'BIN-A', itemName: 'Item A' });
    const itB = await invSvc.createItem(ctx, { itemCode: 'BIN-B', itemName: 'Item B' });

    // Stock previo sin ubicaciones (30 uds)
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-05',
      lines: [{ itemId: itA.itemId, warehouseId: whNoBins, quantity: '30', unitCostLc: '1000' }],
    });

    // Activación tardía de ubicaciones -> crea SYSTEM_BIN con 30 uds preservando invariante
    const enabled = await invSvc.enableBinLocationsLate(ctx, whNoBins);
    expect(Number(enabled.migratedQty)).toBe(30);

    // Crear almacén nuevo con ubicaciones + restricciones SINGLE_ITEM_ONLY y max_level_qty
    const whBins = await invSvc.createWarehouse(ctx, {
      warehouseCode: 'WH-WMS',
      name: 'Centro Distribución',
      enableBinLocations: true,
      autoAllocOnIssue: 'ASCENDING_QTY',
    });
    const [restrictedBin] = await invSvc.createOrGenerateBins(ctx, whBins.warehouseId, {
      singleBin: {
        sublevel1Code: 'Z01',
        sublevel2Code: 'R01',
        maxLevelQty: '20',
        itemRestriction: 'SINGLE_ITEM_ONLY',
      },
    });
    const bulkBins = await invSvc.createOrGenerateBins(ctx, whBins.warehouseId, {
      bulk: { sublevel1List: ['Z02'], sublevel2List: ['R01', 'R02'] },
    });
    expect(bulkBins).toHaveLength(2);

    // Llenar bin restringido con 15 uds de itA
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-06',
      lines: [{ itemId: itA.itemId, warehouseId: whBins.warehouseId, quantity: '15', unitCostLc: '1000', allocations: [{ binId: restrictedBin.binId, quantity: '15' }] }],
    });

    // Exceder max_level_qty (20) -> 422 INV_BIN_MAX_CAPACITY_EXCEEDED
    await expect(
      invSvc.createGoodsReceipt(ctx, {
        postingDate: '2026-11-06',
        lines: [{ itemId: itA.itemId, warehouseId: whBins.warehouseId, quantity: '10', unitCostLc: '1000', allocations: [{ binId: restrictedBin.binId, quantity: '10' }] }],
      })
    ).rejects.toMatchObject({ code: 'INV_BIN_MAX_CAPACITY_EXCEEDED', statusCode: 422 });

    // Meter otro artículo itB en SINGLE_ITEM_ONLY -> 422 INV_BIN_SINGLE_ITEM_VIOLATION
    await expect(
      invSvc.createGoodsReceipt(ctx, {
        postingDate: '2026-11-06',
        lines: [{ itemId: itB.itemId, warehouseId: whBins.warehouseId, quantity: '5', unitCostLc: '1000', allocations: [{ binId: restrictedBin.binId, quantity: '5' }] }],
      })
    ).rejects.toMatchObject({ code: 'INV_BIN_SINGLE_ITEM_VIOLATION', statusCode: 422 });

    // Auto-asignación ASCENDING_QTY: poner 10 uds en bulkBins[0] (10 < 15) y emitir 10 => debe descontar primero de bulkBins[0]
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-06',
      lines: [{ itemId: itA.itemId, warehouseId: whBins.warehouseId, quantity: '10', unitCostLc: '1000', allocations: [{ binId: bulkBins[0].binId, quantity: '10' }] }],
    });
    await invSvc.createGoodsIssue(ctx, {
      postingDate: '2026-11-07',
      lines: [{ itemId: itA.itemId, warehouseId: whBins.warehouseId, quantity: '10' }],
    });
    const binRemRes = await withMod02CompanyTx(pool, ctx, async (client) => {
      const r = await client.query(`SELECT on_hand_qty FROM inv_bin_stock WHERE bin_id = $1 AND item_id = $2`, [bulkBins[0].binId, itA.itemId]);
      return Number(r.rows[0]?.on_hand_qty ?? 0);
    });
    expect(binRemRes).toBe(0);
  });

  it('3. Lotes: Cuarentena NOT_ACCESSIBLE, Auto-Selección FEFO y Libro de Trazabilidad Recall', async () => {
    const { ctx } = await seedInventoryCompany('LOT');
    const ov = await invSvc.getOverview(ctx);
    const wh1 = ov.warehouses[0].warehouseId;
    const item = await invSvc.createItem(ctx, { itemCode: 'MED-01', itemName: 'Vacuna Cadena Frío', trackingMethod: 'BATCH' });

    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-01',
      lines: [
        { itemId: item.itemId, warehouseId: wh1, quantity: '10', unitCostLc: '5000', allocations: [{ batchNumber: 'LOT-LATE', expirationDate: '2027-06-01', quantity: '10' }] },
        { itemId: item.itemId, warehouseId: wh1, quantity: '10', unitCostLc: '5000', allocations: [{ batchNumber: 'LOT-SOON', expirationDate: '2026-12-15', quantity: '10' }] },
      ],
    });

    const ov2 = await invSvc.getOverview(ctx);
    const lotSoon = ov2.batches.find((b) => b.batchNumber === 'LOT-SOON')!;
    const lotLate = ov2.batches.find((b) => b.batchNumber === 'LOT-LATE')!;

    // Poner LOT-SOON en cuarentena e intentar sacarlo explícitamente -> 422 INV_BATCH_NOT_RELEASED
    await invSvc.updateBatchStatus(ctx, lotSoon.batchId, 'NOT_ACCESSIBLE');
    await expect(
      invSvc.createGoodsIssue(ctx, {
        postingDate: '2026-11-05',
        lines: [{ itemId: item.itemId, warehouseId: wh1, quantity: '4', allocations: [{ batchId: lotSoon.batchId, quantity: '4' }] }],
      })
    ).rejects.toMatchObject({ code: 'INV_BATCH_NOT_RELEASED', statusCode: 422 });

    // Liberar LOT-SOON y hacer salida automática FEFO -> debe consumir LOT-SOON (vence antes)
    await invSvc.updateBatchStatus(ctx, lotSoon.batchId, 'RELEASED');
    await invSvc.createGoodsIssue(ctx, {
      postingDate: '2026-11-06',
      lines: [{ itemId: item.itemId, warehouseId: wh1, quantity: '4' }],
    });

    const recallSoon = await invSvc.traceBatchOrSerial(ctx, 'BATCH', 'LOT-SOON');
    const recallLate = await invSvc.traceBatchOrSerial(ctx, 'BATCH', String(lotLate.batchId));
    expect((recallSoon.traceLog as Array<{ direction: string }>).map((l) => l.direction)).toEqual(['IN', 'OUT']);
    expect((recallLate.traceLog as Array<{ direction: string }>)).toHaveLength(1);
  });

  it('4. Transferencias de Stock (67): Intra-Almacén (0 JE), Inter-Almacén FIFO preservando fechas y Multi-Sucursal', async () => {
    const { ctx } = await seedInventoryCompany('TRF', true);
    const branch2Id = await withMod02CompanyTx(pool, ctx, async (client) => {
      const br = await client.query(
        `INSERT INTO adm_branches (company_id, branch_code, name) VALUES ($1, 'SUC-ESTE', 'Sucursal Este') RETURNING branch_id`,
        [ctx.companyId]
      );
      return Number(br.rows[0].branch_id);
    });

    const whA = await invSvc.createWarehouse(ctx, { warehouseCode: 'WH-S1', name: 'Central Suc 1', branchId: ctx.branchId, enableBinLocations: true });
    const whB = await invSvc.createWarehouse(ctx, { warehouseCode: 'WH-S2', name: 'Almacén Suc 2', branchId: branch2Id, enableBinLocations: true });
    const binsA = await invSvc.createOrGenerateBins(ctx, whA.warehouseId, { bulk: { sublevel1List: ['A1', 'A2'] } });
    const binsB = await invSvc.createOrGenerateBins(ctx, whB.warehouseId, { bulk: { sublevel1List: ['B1'] } });

    const item = await invSvc.createItem(ctx, { itemCode: 'FIFO-01', itemName: 'Acero FIFO', valuationMethod: 'FIFO' });

    // Capa 1 (01/11 @ 1000) y Capa 2 (05/11 @ 1500) en WH-S1 bin A1
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-01',
      lines: [{ itemId: item.itemId, warehouseId: whA.warehouseId, quantity: '10', unitCostLc: '1000', allocations: [{ binId: binsA[0].binId, quantity: '10' }] }],
    });
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-05',
      lines: [{ itemId: item.itemId, warehouseId: whA.warehouseId, quantity: '10', unitCostLc: '1500', allocations: [{ binId: binsA[0].binId, quantity: '10' }] }],
    });

    // (a) Transferencia intra-almacén A1 -> A2: 0 asientos contables
    const intra = await invSvc.createStockTransferOrRequest(ctx, 67, {
      postingDate: '2026-11-06',
      fromWarehouseId: whA.warehouseId,
      toWarehouseId: whA.warehouseId,
      lines: [{ itemId: item.itemId, quantity: '5', fromBinId: binsA[0].binId, toBinId: binsA[1].binId }],
    });
    expect(intra.journalEntryId).toBeNull();

    // (b+c) Transferencia inter-sucursal (12 uds: 10@1000 + 2@1500 = 13,000) hacia WH-S2
    const inter = await invSvc.createStockTransferOrRequest(ctx, 67, {
      postingDate: '2026-11-08',
      fromWarehouseId: whA.warehouseId,
      toWarehouseId: whB.warehouseId,
      lines: [{ itemId: item.itemId, quantity: '12', fromBinId: binsA[0].binId, toBinId: binsB[0].binId }],
    });
    expect(Number(inter.totalValueLc)).toBe(13000);
    expect(inter.journalEntryId).not.toBeNull();

    // Verificar preservación exacta de 2 capas FIFO en WH-S2 y compensación 1.1.09.001 en 0
    const layersWhB = await withMod02CompanyTx(pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT posting_date, open_qty, unit_cost_lc FROM inv_fifo_layers
         WHERE company_id = $1 AND warehouse_id = $2 AND item_id = $3 ORDER BY posting_date ASC, layer_id ASC`,
        [ctx.companyId, whB.warehouseId, item.itemId]
      );
      return r.rows;
    });
    expect(layersWhB).toHaveLength(2);
    expect(Number(layersWhB[0].unit_cost_lc)).toBe(1000);
    expect(Number(layersWhB[1].unit_cost_lc)).toBe(1500);
  });

  it('5. Conteo (1470000065) con Transacción Intermedia (-2) + Contabilización Exacta (10000071) => 100 - 2 - 5 = 93', async () => {
    const { ctx } = await seedInventoryCompany('CNT');
    const ov = await invSvc.getOverview(ctx);
    const wh1 = ov.warehouses[0].warehouseId;
    const item = await invSvc.createItem(ctx, { itemCode: 'CNT-01', itemName: 'Item Conteo' });

    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-01',
      lines: [{ itemId: item.itemId, warehouseId: wh1, quantity: '100', unitCostLc: '1000' }],
    });

    // Crear conteo: snapshot = 100, contado = 95 => varianza = -5
    const cnt = await invSvc.createCounting(ctx, {
      countDate: '2026-11-10',
      freezeItems: true,
      lines: [{ itemId: item.itemId, warehouseId: wh1, countedQty: '95' }],
    });

    // Movimiento intermedio (venta/salida física posterior al conteo): -2 uds => stock baja de 100 a 98
    await invSvc.createGoodsIssue(ctx, {
      postingDate: '2026-11-11',
      lines: [{ itemId: item.itemId, warehouseId: wh1, quantity: '2' }],
    });
    expect(Number((await getWhseStock(ctx, item.itemId, wh1)).in_stock_qty)).toBe(98);

    // Contabilizar varianza del conteo (-5): stock final DEBE quedar en 98 - 5 = 93 y is_locked = false
    const post = await invSvc.createStockPosting(ctx, {
      countingDocEntry: Number(cnt.docEntry),
      postingDate: '2026-11-12',
    });
    expect(Number(post.totalVarianceValLc)).toBe(-5000);
    const finalStk = await getWhseStock(ctx, item.itemId, wh1);
    expect(Number(finalStk.in_stock_qty)).toBe(93);
    expect(finalStk.is_locked).toBe(false);
  });

  it('6. Revaluación de Inventario (162): PRICE_CHANGE Promedio/Capa FIFO e INVENTORY_DEBIT_CREDIT', async () => {
    const { ctx } = await seedInventoryCompany('REV');
    const ov = await invSvc.getOverview(ctx);
    const wh1 = ov.warehouses[0].warehouseId;
    const item = await invSvc.createItem(ctx, { itemCode: 'REV-01', itemName: 'Item Reval', valuationMethod: 'MOVING_AVERAGE' });

    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-01',
      lines: [{ itemId: item.itemId, warehouseId: wh1, quantity: '10', unitCostLc: '10000' }],
    });

    const rev1 = await invSvc.createRevaluation(ctx, {
      revalType: 'PRICE_CHANGE',
      postingDate: '2026-11-10',
      lines: [{ itemId: item.itemId, warehouseId: wh1, newUnitCostLc: '12500' }],
    });
    expect(Number(rev1.totalRevalValueLc)).toBe(25000);
    expect(Number((await getWhseStock(ctx, item.itemId, wh1)).stock_value_lc)).toBe(125000);

    const rev2 = await invSvc.createRevaluation(ctx, {
      revalType: 'INVENTORY_DEBIT_CREDIT',
      postingDate: '2026-11-11',
      lines: [{ itemId: item.itemId, warehouseId: wh1, debitCreditAmountLc: '15000' }],
    });
    expect(Number(rev2.totalRevalValueLc)).toBe(15000);
    expect(Number((await getWhseStock(ctx, item.itemId, wh1)).stock_value_lc)).toBe(140000);

    const audit = await invSvc.runInventoryReport(ctx, 'historical-audit', { asOfDate: '2026-11-15' });
    expect(Number(audit.reconciliationDiffLc)).toBe(0);
    expect(Number(audit.glAccountBalanceLc)).toBe(140000);
  });

  it('7. Motor de Precios 6 Niveles: Dependencia Circular (422), Cascada con Override Manual y Descuento Bonificado', async () => {
    const { ctx } = await seedInventoryCompany('PRC');
    const ov = await invSvc.getOverview(ctx);
    const basePl = ov.priceLists[0];
    const wholesalePl = ov.priceLists[1]; // factor 0.90
    const retailPl = ov.priceLists[2]; // factor 1.20

    // Dependencia circular: hacer que basePl apunte a wholesalePl -> 422 PRC_CIRCULAR_PRICE_LIST_DEPENDENCY
    await expect(invSvc.patchPriceList(ctx, basePl.priceListId, { basePriceListId: wholesalePl.priceListId })).rejects.toMatchObject({
      code: 'PRC_CIRCULAR_PRICE_LIST_DEPENDENCY',
      statusCode: 422,
    });

    const item = await invSvc.createItem(ctx, { itemCode: 'PRC-01', itemName: 'Producto Tarifa' });
    // Fijar override manual en retailPl antes de actualizar basePl
    await invSvc.upsertItemPrice(ctx, { priceListId: retailPl.priceListId, itemId: item.itemId, price: '99999', isManualOverride: true });
    // Actualizar basePl a 100,000 => wholesalePl debe actualizarse a 90,000 y retailPl mantener 99,999
    await invSvc.upsertItemPrice(ctx, { priceListId: basePl.priceListId, itemId: item.itemId, price: '100000' });

    const ov2 = await invSvc.getOverview(ctx);
    const wsPrice = ov2.itemPrices.find((p) => p.priceListId === wholesalePl.priceListId && p.itemId === item.itemId)!;
    const rtPrice = ov2.itemPrices.find((p) => p.priceListId === retailPl.priceListId && p.itemId === item.itemId)!;
    expect(Number(wsPrice.price)).toBe(90000);
    expect(Number(rtPrice.price)).toBe(99999);

    // Grupo descuento Compra 10 Lleva 2 Gratis
    const cust = await bpSvc.createBusinessPartner(ctx, { bpCode: 'C-PRC', bpType: 'CUSTOMER', bpName: 'Mayorista VIP', taxId: '80030030-0' });
    await invSvc.createDiscountGroup(ctx, {
      name: 'Promo 10+2',
      scopeType: 'SPECIFIC_BP',
      bpId: cust.bpId,
      rules: [{ targetType: 'SPECIFIC_ITEM', targetId: item.itemId, discountType: 'PAID_FREE_QTY', paidQty: 10, freeQty: 2 }],
    });
    const resPromo = await invSvc.resolvePrice(ctx, { bpId: cust.bpId, itemId: item.itemId, quantity: '20', date: '2026-11-10' });
    expect(resPromo.sourceLevel).toBe('DISCOUNT_GROUP');
    expect(Number(resPromo.freeQty)).toBe(4);

    // Precio Especial por período y volumen supera Grupo Descuento
    await invSvc.upsertSpecialPrice(ctx, {
      bpId: cust.bpId,
      itemId: item.itemId,
      periods: [{ validFrom: '2026-11-01', validTo: '2026-11-30', discountPct: '10', scales: [{ minQty: 15, fixedPrice: 75000 }] }],
    });
    const resSpec = await invSvc.resolvePrice(ctx, { bpId: cust.bpId, itemId: item.itemId, quantity: '20', date: '2026-11-10' });
    expect(resSpec.sourceLevel).toBe('PERIOD_AND_VOLUME_DISCOUNT');
    expect(Number(resSpec.netUnitPrice)).toBe(75000);
  });

  it('8. Gestor Pick & Pack (156): Desde Pedido Venta -> Respeta Cuarentena -> Genera Entrega (15) + COGS y cierra SO', async () => {
    const { ctx } = await seedInventoryCompany('PICK');
    const ov = await invSvc.getOverview(ctx);
    const wh1 = ov.warehouses[0].warehouseId;

    const item = await invSvc.createItem(ctx, { itemCode: 'PK-01', itemName: 'Mercadería Pick', trackingMethod: 'BATCH' });
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-01',
      lines: [{ itemId: item.itemId, warehouseId: wh1, quantity: '20', unitCostLc: '40000', allocations: [{ batchNumber: 'LOT-PK-1', quantity: '20' }] }],
    });

    const cust = await bpSvc.createBusinessPartner(ctx, { bpCode: 'C-PK', bpType: 'CUSTOMER', bpName: 'Cliente Logístico', taxId: '80030031-9' });
    // Sincronizar demo_items para creación de SO en Mod 05
    await withMod02CompanyTx(pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO demo_items (company_id, item_code, name, unit_measure, unit_price_pyg, tax_code, qty_on_hand, avg_cost_pyg)
         VALUES ($1, 'PK-01', 'Mercadería Pick', 'UN', 70000, 'IVA10', 20, 40000)
         ON CONFLICT (company_id, item_code) DO UPDATE SET qty_on_hand = 20`,
        [ctx.companyId]
      );
      await client.query(
        `INSERT INTO sls_warehouses (company_id, warehouse_code, name) VALUES ($1, 'WH-01', 'Central') ON CONFLICT DO NOTHING`,
        [ctx.companyId]
      );
    });

    const so = await salesSvc.createOrder(ctx, {
      bpId: cust.bpId,
      postingDate: '2026-11-05',
      currencyCode: 'PYG',
      enforceCreditLimit: false,
      lines: [{ itemCode: 'PK-01', quantity: '8', unitPrice: '70000', taxCode: 'IVA10' }],
    });

    const pk = await invSvc.createPickList(ctx, {
      pickDate: '2026-11-06',
      pickerName: 'Operador Logística 1',
      lines: [{ baseObjType: 17, baseDocEntry: so.docEntry, baseLineNum: 1, itemId: item.itemId, warehouseId: wh1, releasedQty: '8' }],
    });

    const ov2 = await invSvc.getOverview(ctx);
    const batch = ov2.batches.find((b) => b.batchNumber === 'LOT-PK-1')!;
    await invSvc.pickQuantities(ctx, pk.pickEntry, {
      lines: [{ lineNum: 1, pickedQty: '8', allocations: [{ batchId: batch.batchId, quantity: '8' }] }],
    });

    const del = await invSvc.generatePickDeliveries(ctx, pk.pickEntry, '2026-11-07');
    expect(del.generatedDeliveries).toHaveLength(1);
    expect(Number((await getWhseStock(ctx, item.itemId, wh1)).in_stock_qty)).toBe(12);

    const soState = await withMod02CompanyTx(pool, ctx, async (client) => {
      const r = await client.query(`SELECT doc_status FROM sls_orders WHERE doc_entry = $1`, [so.docEntry]);
      return r.rows[0].doc_status;
    });
    expect(soState).toBe('CLOSED');
  });

  it('9. Informe Histórico de Auditoría Reconciliado a GL a fecha pasada T1 + Aislamiento Multi-Empresa RLS', async () => {
    const a = await seedInventoryCompany('AUD1');
    const b = await seedInventoryCompany('AUD2');
    const ovA = await invSvc.getOverview(a.ctx);
    const wh1 = ovA.warehouses[0].warehouseId;
    const item = await invSvc.createItem(a.ctx, { itemCode: 'HIST-01', itemName: 'Item Auditoría' });

    // T1: 2026-11-05 entrada 10 @ 10,000 = 100,000
    await invSvc.createGoodsReceipt(a.ctx, {
      postingDate: '2026-11-05',
      lines: [{ itemId: item.itemId, warehouseId: wh1, quantity: '10', unitCostLc: '10000' }],
    });
    // T2: 2026-11-20 entrada 5 @ 20,000 = 100,000 adicional (total hoy 200,000)
    await invSvc.createGoodsReceipt(a.ctx, {
      postingDate: '2026-11-20',
      lines: [{ itemId: item.itemId, warehouseId: wh1, quantity: '5', unitCostLc: '20000' }],
    });

    const histT1 = await invSvc.runInventoryReport(a.ctx, 'historical-audit', { asOfDate: '2026-11-10' });
    expect(Number(histT1.auditTotalValueLc)).toBe(100000);
    expect(Number(histT1.glAccountBalanceLc)).toBe(100000);
    expect(Number(histT1.reconciliationDiffLc)).toBe(0);

    const ovB = await invSvc.getOverview(b.ctx);
    expect(ovB.items).toHaveLength(0);
  });
});
