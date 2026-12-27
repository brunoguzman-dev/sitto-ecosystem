import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { isDemoSeedingAllowed } from '@/lib/demo-mode';
import { Mod01AdministrationPgService, type Mod01Context } from '@/modules/administration/mod01-postgres.service';
import { getMod01CompanyReadiness } from '@/modules/administration/mod01-readiness.service';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod06PurchasingPgService } from '@/modules/purchasing/mod06-postgres.service';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';

const MOD01_DB_URL =
  process.env.MOD01_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_db';

const MOD02_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let mod01Pool: Pool;
let mod02Pool: Pool;
let mod01Svc: Mod01AdministrationPgService;
let finance: Mod02FinancePgService;
let bpSvc: Mod07BpPgService;
let invSvc: Mod09InventoryPgService;
let purSvc: Mod06PurchasingPgService;
let salesSvc: Mod05SalesPgService;

const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD01_DATABASE_URL = MOD01_DB_URL;
  process.env.MOD02_DATABASE_URL = MOD02_DB_URL;
  mod01Pool = new Pool({ connectionString: MOD01_DB_URL, max: 6 });
  mod02Pool = new Pool({ connectionString: MOD02_DB_URL, max: 12 });

  mod01Svc = new Mod01AdministrationPgService(mod01Pool);
  finance = new Mod02FinancePgService(mod02Pool);
  bpSvc = new Mod07BpPgService(mod02Pool);
  invSvc = new Mod09InventoryPgService(mod02Pool);
  purSvc = new Mod06PurchasingPgService(mod02Pool);
  salesSvc = new Mod05SalesPgService(mod02Pool);

  await bpSvc.ensureMod07SchemaInitialized();
  await invSvc.ensureMod09SchemaInitialized();
  await purSvc.ensureMod06SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
});

afterAll(async () => {
  await mod01Pool.end();
  await mod02Pool.end();
});

async function seedOpsCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `OPT-${label}-${runTag}`,
    legalName: `Optimización Mod 01-08 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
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
  await finance.seedStandard8DrawerAccounts(ctx);
  await purSvc.ensureCompanyPurchasingBootstrapped(ctx);
  await salesSvc.ensureCompanySalesBootstrapped(ctx);

  const wh = await invSvc.createWarehouse(ctx, {
    warehouseCode: 'WH-OPT',
    name: 'Depósito Central Optimización',
  });

  const batchItem = await invSvc.createItem(ctx, {
    itemCode: 'BATCH-OPT-01',
    itemName: 'Insumo Crítico con Lote',
    trackingMethod: 'BATCH',
    defaultTaxCode: 'IVA10',
  });

  await bpSvc.createBusinessPartner(ctx, {
    bpCode: 'V-OPT-01',
    bpType: 'VENDOR',
    bpName: 'Proveedor Nacional S.A.',
    currencyCode: 'PYG',
  });

  await bpSvc.createBusinessPartner(ctx, {
    bpCode: 'C-OPT-01',
    bpType: 'CUSTOMER',
    bpName: 'Cliente Minorista PY S.R.L.',
    currencyCode: 'PYG',
  });

  return { ctx, wh, batchItem };
}

describe('Optimización Integral Mod 01–08 (Sync Mod 09 + Readiness + Cockpit + Demo Gate)', () => {
  it('1. Mod 06 GRPO y Devolución de Compras sincronizan stock y lotes en Mod 09 (inv_item_warehouse_stock + inv_batch_stock + inv_stock_moves)', async () => {
    const { ctx, wh, batchItem } = await seedOpsCompany('PUR-SYNC');

    const grpo = await purSvc.createGoodsReceipt(ctx, {
      bpCode: 'V-OPT-01',
      postingDate: '2026-11-10',
      warehouseCode: wh.warehouseCode,
      remarks: 'Ingreso con lote real a Mod 09',
      lines: [
        {
          itemCode: batchItem.itemCode,
          quantity: 10,
          unitPriceFc: 50000,
          warehouseCode: wh.warehouseCode,
          batchNumber: 'LOT-2026-A',
          expirationDate: '2027-12-31',
        },
      ],
    });
    expect(grpo.docEntry).toBeGreaterThan(0);

    const afterReceipt = await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const stockRes = await client.query(
        `SELECT in_stock_qty FROM inv_item_warehouse_stock
         WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
        [ctx.companyId, batchItem.itemId, wh.warehouseId]
      );
      const batchRes = await client.query(
        `SELECT bs.on_hand_qty, b.batch_number, b.expiration_date::TEXT AS exp
         FROM inv_batch_stock bs
         JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
         WHERE bs.company_id = $1 AND b.item_id = $2 AND bs.warehouse_id = $3 AND b.batch_number = $4`,
        [ctx.companyId, batchItem.itemId, wh.warehouseId, 'LOT-2026-A']
      );
      const movesRes = await client.query(
        `SELECT quantity, move_type FROM inv_stock_moves
         WHERE company_id = $1 AND item_id = $2 AND batch_number = $3`,
        [ctx.companyId, batchItem.itemId, 'LOT-2026-A']
      );
      return {
        inStockQty: Number(stockRes.rows[0]?.in_stock_qty ?? 0),
        batchQty: Number(batchRes.rows[0]?.on_hand_qty ?? 0),
        batchExp: String(batchRes.rows[0]?.exp ?? ''),
        movesCount: movesRes.rows.length,
      };
    });

    expect(afterReceipt.inStockQty).toBe(10);
    expect(afterReceipt.batchQty).toBe(10);
    expect(afterReceipt.batchExp.slice(0, 10)).toBe('2027-12-31');
    expect(afterReceipt.movesCount).toBeGreaterThanOrEqual(1);

    const ret = await purSvc.createGoodsReturn(ctx, {
      bpCode: 'V-OPT-01',
      postingDate: '2026-11-11',
      warehouseCode: wh.warehouseCode,
      lines: [
        {
          itemCode: batchItem.itemCode,
          quantity: 3,
          warehouseCode: wh.warehouseCode,
          batchNumber: 'LOT-2026-A',
        },
      ],
    });
    expect(ret.docEntry).toBeGreaterThan(0);

    const afterReturn = await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const stockRes = await client.query(
        `SELECT in_stock_qty FROM inv_item_warehouse_stock
         WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
        [ctx.companyId, batchItem.itemId, wh.warehouseId]
      );
      const batchRes = await client.query(
        `SELECT bs.on_hand_qty
         FROM inv_batch_stock bs
         JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
         WHERE bs.company_id = $1 AND b.item_id = $2 AND bs.warehouse_id = $3 AND b.batch_number = $4`,
        [ctx.companyId, batchItem.itemId, wh.warehouseId, 'LOT-2026-A']
      );
      return {
        inStockQty: Number(stockRes.rows[0]?.in_stock_qty ?? 0),
        batchQty: Number(batchRes.rows[0]?.on_hand_qty ?? 0),
      };
    });

    expect(afterReturn.inStockQty).toBe(7);
    expect(afterReturn.batchQty).toBe(7);
  });

  it('2. Mod 05 Devolución de Ventas reingresa stock/lote a Mod 09 e isDemoSeedingAllowed() bloquea fuera de Vitest', async () => {
    const { ctx, wh, batchItem } = await seedOpsCompany('SLS-SYNC');

    await purSvc.createGoodsReceipt(ctx, {
      bpCode: 'V-OPT-01',
      postingDate: '2026-11-10',
      warehouseCode: wh.warehouseCode,
      lines: [
        {
          itemCode: batchItem.itemCode,
          quantity: 12,
          unitPriceFc: 45000,
          warehouseCode: wh.warehouseCode,
          batchNumber: 'LOT-SLS-01',
          expirationDate: '2028-06-30',
        },
      ],
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'C-OPT-01',
      postingDate: '2026-11-12',
      lines: [
        {
          itemCode: batchItem.itemCode,
          warehouseCode: wh.warehouseCode,
          batchNumber: 'LOT-SLS-01',
          quantity: 4,
          unitPrice: 90000,
        },
      ],
    });
    expect(inv.docEntry).toBeGreaterThan(0);

    const beforeReturn = await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const stockRes = await client.query(
        `SELECT in_stock_qty FROM inv_item_warehouse_stock
         WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
        [ctx.companyId, batchItem.itemId, wh.warehouseId]
      );
      const batchRes = await client.query(
        `SELECT bs.on_hand_qty
         FROM inv_batch_stock bs
         JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
         WHERE bs.company_id = $1 AND b.item_id = $2 AND bs.warehouse_id = $3 AND b.batch_number = $4`,
        [ctx.companyId, batchItem.itemId, wh.warehouseId, 'LOT-SLS-01']
      );
      return {
        inStockQty: Number(stockRes.rows[0]?.in_stock_qty ?? 0),
        batchQty: Number(batchRes.rows[0]?.on_hand_qty ?? 0),
      };
    });

    const salesReturn = await salesSvc.createReturn(ctx, {
      bpCode: 'C-OPT-01',
      postingDate: '2026-11-13',
      lines: [
        {
          itemCode: batchItem.itemCode,
          warehouseCode: wh.warehouseCode,
          batchNumber: 'LOT-SLS-01',
          quantity: 2,
          unitPrice: 90000,
        },
      ],
    });
    expect(salesReturn.docEntry).toBeGreaterThan(0);

    const afterReturn = await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const stockRes = await client.query(
        `SELECT in_stock_qty FROM inv_item_warehouse_stock
         WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
        [ctx.companyId, batchItem.itemId, wh.warehouseId]
      );
      const batchRes = await client.query(
        `SELECT bs.on_hand_qty
         FROM inv_batch_stock bs
         JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
         WHERE bs.company_id = $1 AND b.item_id = $2 AND bs.warehouse_id = $3 AND b.batch_number = $4`,
        [ctx.companyId, batchItem.itemId, wh.warehouseId, 'LOT-SLS-01']
      );
      return {
        inStockQty: Number(stockRes.rows[0]?.in_stock_qty ?? 0),
        batchQty: Number(batchRes.rows[0]?.on_hand_qty ?? 0),
      };
    });

    expect(afterReturn.inStockQty - beforeReturn.inStockQty).toBe(2);
    expect(afterReturn.batchQty - beforeReturn.batchQty).toBe(2);

    expect(isDemoSeedingAllowed()).toBe(true);
    const prevVitest = process.env.VITEST;
    try {
      delete process.env.VITEST;
      expect(isDemoSeedingAllowed()).toBe(false);
    } finally {
      if (prevVitest !== undefined) {
        process.env.VITEST = prevVitest;
      }
    }
  });

  it('3. Mod 01 Readiness (Puesta en marcha MiPyME) y Mod 02 Cockpit Financiero PY devuelven métricas reales bajo RLS', async () => {
    const created01 = await mod01Svc.createCompany({
      companyCode: `RDY-${runTag}`,
      legalName: 'Sociedad Puesta en Marcha S.A.',
      taxId: '80000111-7',
      localCurrency: 'PYG',
      systemCurrency: 'USD',
      adminUserCode: `admin_rdy_${runTag.toLowerCase()}`,
      adminEmail: `admin.rdy.${runTag.toLowerCase()}@sitto.test`,
    });
    const ctx01: Mod01Context = {
      companyId: created01.company.companyId,
      userId: created01.adminUser.userId,
      branchId: created01.mainBranch.branchId,
    };

    await mod01Svc.generateFiscalYear(ctx01, {
      fiscalYear: 2026,
      subperiodType: 'MONTH',
      periodIndId: created01.defaultPeriodIndId,
    });
    await mod01Svc.createPyTimbrado(ctx01, {
      timbradoNumber: '12345678',
      timbradoType: 'ELECTRONICO_SIFEN',
      docTypeCode: 'FE',
      establishmentCode: '001',
      emissionPointCode: '001',
      validFrom: '2026-01-01',
      validTo: '2029-12-31',
      isActive: true,
    });

    const readiness = await getMod01CompanyReadiness(ctx01, {
      mod01Pool,
      mod02Pool,
    });
    expect(readiness.companyId).toBe(ctx01.companyId);
    expect(readiness.totalSteps).toBe(5);
    expect(readiness.completedSteps).toBeGreaterThanOrEqual(4);
    const byKey = new Map(readiness.steps.map((s) => [s.key, s]));
    expect(byKey.get('fiscal_profile')?.completed).toBe(true);
    expect(byKey.get('active_timbrado')?.completed).toBe(true);
    expect(byKey.get('open_period')?.completed).toBe(true);
    expect(byKey.get('team_users')?.completed).toBe(true);

    const { ctx: ctx02 } = await seedOpsCompany('COCKPIT');
    const cockpit = await finance.getFinanceCockpit(ctx02);
    expect(cockpit.fiscalMode).toBe('OFFLINE_VALIDATED');
    expect(cockpit.openPeriodsCount).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(Number(cockpit.cashAndBanksLc))).toBe(true);
    expect(Number.isFinite(Number(cockpit.openReceivablesLc))).toBe(true);
    expect(Number.isFinite(Number(cockpit.openPayablesLc))).toBe(true);
  });
});
