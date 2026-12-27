import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod09InventoryPgService } from '../mod09-postgres.service';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let pool: Pool;
let finance: Mod02FinancePgService;
let invSvc: Mod09InventoryPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  pool = new Pool({ connectionString: TEST_DB_URL, max: 5 });
  finance = new Mod02FinancePgService(pool);
  invSvc = new Mod09InventoryPgService(pool);
  await invSvc.ensureMod09SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedCompany(label: string): Promise<Mod02Context> {
  const c = await finance.createFinanceCompany({
    companyCode: `BLK-${label}-${runTag}`,
    legalName: `Empresa Bulk Inv ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: c.companyId,
    userId: c.adminUserId,
    branchId: c.mainBranchId,
  };
  await finance.seedStandard8DrawerAccounts(ctx);
  await invSvc.ensureSeedData(ctx);
  return ctx;
}

describe('Módulo 09 — Carga Masiva de Artículos y Recepción Multi-Artículo / Multi-Lote / Multi-Depósito', () => {
  it('1. createItemsBulk crea lotes de artículos, maneja skipDuplicates atómicamente y respeta aislamiento RLS', async () => {
    const ctxA = await seedCompany('A');
    const ctxB = await seedCompany('B');

    const res1 = await invSvc.createItemsBulk(ctxA, {
      items: [
        {
          itemCode: `SKU-STD-${runTag}`,
          itemName: 'Yerba Mate Compuesta 500g',
          trackingMethod: 'NONE',
          valuationMethod: 'MOVING_AVERAGE',
          standardCostLc: 12000,
          salesPriceLc: 22000,
        },
        {
          itemCode: `SKU-LOT-${runTag}`,
          itemName: 'Ibuprofeno 600mg x 20',
          trackingMethod: 'BATCH',
          valuationMethod: 'FIFO',
          standardCostLc: 18000,
          salesPriceLc: 35000,
          defaultTaxCode: 'IVA5',
        },
        {
          itemCode: `SKU-SER-${runTag}`,
          itemName: 'Lector Código Barras USB',
          trackingMethod: 'SERIAL',
          valuationMethod: 'FIFO',
          standardCostLc: 250000,
          salesPriceLc: 420000,
        },
      ],
    });
    expect(res1.createdCount).toBe(3);
    expect(res1.skippedCount).toBe(0);

    // Con skipDuplicates: true omite el existente y crea el nuevo
    const res2 = await invSvc.createItemsBulk(ctxA, {
      skipDuplicates: true,
      items: [
        {
          itemCode: `SKU-LOT-${runTag}`,
          itemName: 'Duplicado Omitido',
        },
        {
          itemCode: `SKU-NEW-${runTag}`,
          itemName: 'Café Tostado Molido',
          trackingMethod: 'BATCH',
        },
      ],
    });
    expect(res2.createdCount).toBe(1);
    expect(res2.skippedCount).toBe(1);
    expect(res2.skipped[0].itemCode).toBe(`SKU-LOT-${runTag}`);

    // Con skipDuplicates: false falla con 409 INV_DUPLICATE_ITEM_CODE y hace rollback del artículo nuevo
    await expect(
      invSvc.createItemsBulk(ctxA, {
        skipDuplicates: false,
        items: [
          { itemCode: `SKU-RBK-${runTag}`, itemName: 'No debe persistirse' },
          { itemCode: `SKU-LOT-${runTag}`, itemName: 'Conflicto SKU' },
        ],
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'INV_DUPLICATE_ITEM_CODE' });

    const ovA = await invSvc.getOverview(ctxA);
    expect(ovA.items.some((i) => i.itemCode === `SKU-RBK-${runTag}`)).toBe(false);

    // Tenant B no ve los artículos cargados por Tenant A
    const ovB = await invSvc.getOverview(ctxB);
    expect(ovB.items.some((i) => i.itemCode === `SKU-STD-${runTag}`)).toBe(false);
  });

  it('2. createGoodsReceipt masivo recibe múltiples artículos, depósitos y lotes distintos en una sola transacción', async () => {
    const ctx = await seedCompany('RCP');

    const bulk = await invSvc.createItemsBulk(ctx, {
      items: [
        { itemCode: `LOT-MED-${runTag}`, itemName: 'Vacuna Veterinaria', trackingMethod: 'BATCH', valuationMethod: 'FIFO', standardCostLc: 50000 },
        { itemCode: `STD-ACC-${runTag}`, itemName: 'Jeringa Descartable', trackingMethod: 'NONE', valuationMethod: 'MOVING_AVERAGE', standardCostLc: 3000 },
      ],
    });
    const batchItem = bulk.created.find((i) => i.itemCode === `LOT-MED-${runTag}`)!;
    const stdItem = bulk.created.find((i) => i.itemCode === `STD-ACC-${runTag}`)!;

    const wh1 = await invSvc.createWarehouse(ctx, { warehouseCode: `SUC-01-${runTag}`, name: 'Sucursal Central' });
    const wh2 = await invSvc.createWarehouse(ctx, { warehouseCode: `SUC-02-${runTag}`, name: 'Sucursal Este' });

    const receipt = await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-06-15',
      reasonCode: 'RECEPCION_MERCADERIA',
      remarks: 'Remisión consolidada proveedor #900',
      lines: [
        {
          itemId: batchItem.itemId,
          warehouseId: wh1.warehouseId,
          quantity: '10',
          unitCostLc: '50000',
          allocations: [{ batchNumber: `LOTE-A-${runTag}`, expirationDate: '2027-06-30', quantity: '10' }],
        },
        {
          itemId: batchItem.itemId,
          warehouseId: wh1.warehouseId,
          quantity: '5',
          unitCostLc: '52000',
          allocations: [{ batchNumber: `LOTE-B-${runTag}`, expirationDate: '2027-12-31', quantity: '5' }],
        },
        {
          itemId: batchItem.itemId,
          warehouseId: wh2.warehouseId,
          quantity: '8',
          unitCostLc: '51000',
          allocations: [{ batchNumber: `LOTE-C-${runTag}`, expirationDate: '2028-01-31', quantity: '8' }],
        },
        {
          itemId: stdItem.itemId,
          warehouseId: wh2.warehouseId,
          quantity: '20',
          unitCostLc: '3000',
        },
      ],
    });

    expect(receipt.lineCount).toBe(4);
    // Total: (10*50k) + (5*52k) + (8*51k) + (20*3k) = 500k + 260k + 408k + 60k = 1.228.000
    expect(Number(receipt.totalValueLc)).toBe(1_228_000);
    expect(Number(receipt.journalEntryId)).toBeGreaterThan(0);

    const ov = await invSvc.getOverview(ctx);
    const stkWh1 = ov.warehouseStock.find(
      (s) => s.itemId === batchItem.itemId && s.warehouseId === wh1.warehouseId
    );
    const stkWh2Batch = ov.warehouseStock.find(
      (s) => s.itemId === batchItem.itemId && s.warehouseId === wh2.warehouseId
    );
    const stkWh2Std = ov.warehouseStock.find(
      (s) => s.itemId === stdItem.itemId && s.warehouseId === wh2.warehouseId
    );

    expect(Number(stkWh1?.inStockQty)).toBe(15);
    expect(Number(stkWh2Batch?.inStockQty)).toBe(8);
    expect(Number(stkWh2Std?.inStockQty)).toBe(20);

    const loteA = ov.batches.find((b) => b.batchNumber === `LOTE-A-${runTag}`);
    const loteB = ov.batches.find((b) => b.batchNumber === `LOTE-B-${runTag}`);
    const loteC = ov.batches.find((b) => b.batchNumber === `LOTE-C-${runTag}`);
    expect(Number(loteA?.onHandQty)).toBe(10);
    expect(Number(loteB?.onHandQty)).toBe(5);
    expect(Number(loteC?.onHandQty)).toBe(8);
  });
});
