import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import { Mod11ProductionPgService } from '@/modules/production/mod11-postgres.service';
import { Mod12MrpPgService } from '@/modules/mrp/mod12-postgres.service';
import { Mod13ServicePgService } from '@/modules/service/mod13-postgres.service';
import { Mod16ReportingPgService } from '@/modules/reporting/reporting-postgres.service';
import { resolveReportingRightsFromRequest } from '@/modules/reporting/reporting-http';
import { resolveSimulatedHrPermissions } from '@/modules/hr/mod14-http';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let bpSvc: Mod07BpPgService;
let salesSvc: Mod05SalesPgService;
let invSvc: Mod09InventoryPgService;
let prodSvc: Mod11ProductionPgService;
let mrpSvc: Mod12MrpPgService;
let svcSvc: Mod13ServicePgService;
let rptSvc: Mod16ReportingPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 12 });
  finance = new Mod02FinancePgService(pool);
  bpSvc = new Mod07BpPgService(pool);
  salesSvc = new Mod05SalesPgService(pool);
  invSvc = new Mod09InventoryPgService(pool);
  prodSvc = new Mod11ProductionPgService(pool);
  mrpSvc = new Mod12MrpPgService(pool);
  svcSvc = new Mod13ServicePgService(pool);
  rptSvc = new Mod16ReportingPgService(pool, finance);

  await bpSvc.ensureMod07SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
  await invSvc.ensureMod09SchemaInitialized();
  await prodSvc.ensureMod11SchemaInitialized();
  await mrpSvc.ensureMod12SchemaInitialized();
  await svcSvc.ensureMod13SchemaInitialized();
  await rptSvc.ensureMod16SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedOptCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `OPT1116-${label}-${runTag}`,
    legalName: `Optimization 11-16 ${label} S.A.`,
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
  await finance.setExchangeRate(ctx, 'USD', '2026-11-20', '7550');
  await invSvc.ensureSeedData(ctx);
  await salesSvc.ensureCompanySalesBootstrapped(ctx);
  await prodSvc.ensureCompanyProductionBootstrapped(ctx);
  await mrpSvc.ensureCompanyMrpBootstrapped(ctx);
  await svcSvc.ensureCompanyServiceBootstrapped(ctx);
  await rptSvc.ensureCompanyReportingBootstrapped(ctx);

  const whCode = await withMod02CompanyTx(pool, ctx, async (client) => {
    const r = await client.query(
      `SELECT warehouse_code FROM inv_warehouses WHERE company_id = $1 AND is_active = TRUE ORDER BY warehouse_id ASC LIMIT 1`,
      [ctx.companyId]
    );
    return String(r.rows[0]?.warehouse_code ?? '01');
  });

  return { ...c, ctx, whCode };
}

describe('Optimización Mod 11–16 integrada con Mod 09/05 y blindaje BI', () => {
  it('1. Mod 11 quickProduceOrder consume insumos reales (FEFO por lote) e ingresa producto terminado en Mod 09', async () => {
    const { ctx, whCode } = await seedOptCompany('M11');

    const comp = await invSvc.createItem(ctx, {
      itemCode: 'MP-REAL-01',
      itemName: 'Resina Industrial Real',
      trackingMethod: 'BATCH',
      standardCostLc: '10000',
    });
    const fg = await invSvc.createItem(ctx, {
      itemCode: 'PT-REAL-01',
      itemName: 'Carcasa Moldeada Real',
      trackingMethod: 'BATCH',
      standardCostLc: '25000',
      salesPriceLc: '60000',
    });

    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-20',
      lines: [
        {
          itemCode: comp.itemCode,
          warehouseCode: whCode,
          quantity: 10,
          unitCostLc: 10000,
          allocations: [
            { batchNumber: 'LOT-MP-A', expirationDate: '2026-12-05', quantity: 6 },
            { batchNumber: 'LOT-MP-B', expirationDate: '2027-03-10', quantity: 4 },
          ],
        },
      ],
    });

    // Sincronizar catálogo Mod 09 hacia Mod 11 antes de definir BOM y orden
    await prodSvc.getOverview(ctx);
    await prodSvc.createOrUpdateBom(ctx, {
      parentItemCode: fg.itemCode,
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [
        {
          lineType: 'ITEM',
          itemCode: comp.itemCode,
          quantity: '2',
          issueMethod: 'BACKFLUSH',
          warehouseCode: whCode,
        },
      ],
    });

    const ord = await prodSvc.createOrder(ctx, {
      orderType: 'STANDARD',
      parentItemCode: fg.itemCode,
      plannedQty: '2',
      warehouseCode: whCode,
      postingDate: '2026-11-21',
      startDate: '2026-11-21',
      dueDate: '2026-11-22',
      autoRelease: false,
    });

    const res = await prodSvc.quickProduceOrder(ctx, Number(ord.doc_entry), {
      postingDate: '2026-11-21',
      warehouseCode: whCode,
      batchNumber: 'LOT-PT-99',
      expirationDate: '2027-11-21',
      closeWhenComplete: true,
    });
    expect(Number(res.receivedTotalValueLc)).toBeGreaterThan(0);

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const mpStock = await client.query(
        `SELECT SUM(s.in_stock_qty) AS qty FROM inv_item_warehouse_stock s
         JOIN inv_warehouses w ON w.warehouse_id = s.warehouse_id
         WHERE s.company_id = $1 AND s.item_id = $2 AND w.warehouse_code = $3`,
        [ctx.companyId, comp.itemId, whCode]
      );
      expect(Number(mpStock.rows[0]?.qty ?? 0)).toBe(6);

      const lotA = await client.query(
        `SELECT SUM(bs.on_hand_qty) AS qty FROM inv_batch_stock bs
         JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
         WHERE bs.company_id = $1 AND bs.item_id = $2 AND b.batch_number = 'LOT-MP-A'`,
        [ctx.companyId, comp.itemId]
      );
      expect(Number(lotA.rows[0]?.qty ?? 0)).toBe(2);

      const fgStock = await client.query(
        `SELECT SUM(s.in_stock_qty) AS qty FROM inv_item_warehouse_stock s
         JOIN inv_warehouses w ON w.warehouse_id = s.warehouse_id
         WHERE s.company_id = $1 AND s.item_id = $2 AND w.warehouse_code = $3`,
        [ctx.companyId, fg.itemId, whCode]
      );
      expect(Number(fgStock.rows[0]?.qty ?? 0)).toBe(2);

      const fgLot = await client.query(
        `SELECT SUM(bs.on_hand_qty) AS qty FROM inv_batch_stock bs
         JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
         WHERE bs.company_id = $1 AND bs.item_id = $2 AND b.batch_number = 'LOT-PT-99'`,
        [ctx.companyId, fg.itemId]
      );
      expect(Number(fgLot.rows[0]?.qty ?? 0)).toBe(2);
    });
  });

  it('2. Mod 12 Reposición rápida lee mínimos reales Mod 09 y genera compras/producción en 1 clic', async () => {
    const { ctx, whCode } = await seedOptCompany('M12');

    await invSvc.createItem(ctx, {
      itemCode: 'REP-BUY-01',
      itemName: 'Filtro Repuesto Importado',
      minStockQty: 20,
      standardCostLc: '15000',
    });
    await invSvc.createItem(ctx, {
      itemCode: 'REP-MAKE-01',
      itemName: 'Subconjunto Armado Local',
      minStockQty: 15,
      standardCostLc: '30000',
    });

    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-20',
      lines: [
        { itemCode: 'REP-BUY-01', warehouseCode: whCode, quantity: 4, unitCostLc: 15000 },
        { itemCode: 'REP-MAKE-01', warehouseCode: whCode, quantity: 2, unitCostLc: 30000 },
      ],
    });

    await prodSvc.getOverview(ctx);
    await prodSvc.createOrUpdateBom(ctx, {
      parentItemCode: 'REP-MAKE-01',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [{ lineType: 'ITEM', itemCode: 'REP-BUY-01', quantity: '1', issueMethod: 'BACKFLUSH', warehouseCode: whCode }],
    });

    const quick = await mrpSvc.getQuickReplenishment(ctx);
    const buyRule = quick.rules.find((r) => r.itemCode === 'REP-BUY-01');
    const makeRule = quick.rules.find((r) => r.itemCode === 'REP-MAKE-01');

    expect(buyRule?.needsReplenishment).toBe(true);
    expect(buyRule?.routeType).toBe('BUY');
    expect(buyRule?.suggestedQty).toBe(16);

    expect(makeRule?.needsReplenishment).toBe(true);
    expect(makeRule?.routeType).toBe('MAKE');
    expect(makeRule?.suggestedQty).toBe(13);

    const exec = await mrpSvc.executeQuickReplenishment(ctx, {
      postingDate: '2026-11-21',
      dueDate: '2026-11-25',
      lines: [
        { itemCode: 'REP-BUY-01', warehouseCode: whCode, quantity: 16, routeType: 'BUY' },
        { itemCode: 'REP-MAKE-01', warehouseCode: whCode, quantity: 13, routeType: 'MAKE' },
      ],
    });

    expect(exec.productionOrdersCreated).toHaveLength(1);
    expect(exec.purchaseOrdersCreated).toHaveLength(1);
    expect(exec.totalCreated).toBe(2);
  });

  it('3. Mod 13 Helpdesk filtra tickets y descuenta repuestos del stock real Mod 09', async () => {
    const { ctx, whCode } = await seedOptCompany('M13');

    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-OPT-01',
      bpName: 'Cliente Mantenimiento Central S.A.',
      bpType: 'CUSTOMER',
      taxId: '80055511-2',
    });
    const spare = await invSvc.createItem(ctx, {
      itemCode: 'REP-SVC-01',
      itemName: 'Válvula Solenoide 24V',
      standardCostLc: '45000',
      salesPriceLc: '95000',
    });
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-20',
      lines: [{ itemCode: spare.itemCode, warehouseCode: whCode, quantity: 10, unitCostLc: 45000 }],
    });

    const created = await svcSvc.createOrUpdateCall(ctx, {
      callCategory: 'SALES',
      bpCode: 'C-OPT-01',
      subject: 'Falla válvula compresor principal',
      priority: 'HIGH',
      autoResolveContract: true,
    });
    const callId = Number(created.call.call_id);

    const highHits = await svcSvc.listCalls(ctx, { priority: 'HIGH', q: 'válvula' });
    expect(highHits.some((c) => Number(c.call_id) === callId)).toBe(true);

    const lowHits = await svcSvc.listCalls(ctx, { priority: 'LOW', q: 'válvula' });
    expect(lowHits).toHaveLength(0);

    await svcSvc.generateCallExpenseDocument(ctx, callId, {
      targetObjType: 15,
      postingDate: '2026-11-21',
      warehouseFrom: whCode,
      lines: [
        {
          itemCode: spare.itemCode,
          warehouseCode: whCode,
          quantity: '2',
          expenseCategory: 'PARTS',
        },
      ],
    });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const st = await client.query(
        `SELECT SUM(in_stock_qty) AS qty FROM inv_item_warehouse_stock
         WHERE company_id = $1 AND item_id = $2`,
        [ctx.companyId, spare.itemId]
      );
      expect(Number(st.rows[0]?.qty ?? 0)).toBe(8);
    });
  });

  it('4. Mod 14 & Mod 16 blindan headers fuera de VITEST, indexan inv_items/sls_invoices reales y entregan pulso operativo', async () => {
    const origVitest = process.env.VITEST;
    try {
      delete process.env.VITEST;
      const forgedReq = new NextRequest('http://localhost:3000/api/v1/reporting/overview', {
        headers: {
          'x-sitto-rpt-superuser': 'true',
          'x-sitto-rpt-confidential': 'true',
          'x-sitto-rpt-hr-salary': 'true',
          'x-hr-simulate-perms': 'HR.EMPLOYEE.FINANCIAL_READ',
        },
      });
      const rptRights = resolveReportingRightsFromRequest(forgedReq, true);
      expect(rptRights.isSuperuser).toBe(false);
      expect(rptRights.hasConfidentialAccess).toBe(false);
      expect(rptRights.hasHrSalaryAccess).toBe(false);
      expect(resolveSimulatedHrPermissions(forgedReq)).toBeUndefined();
    } finally {
      if (origVitest !== undefined) process.env.VITEST = origVitest;
      else delete process.env.VITEST;
    }

    const { ctx, whCode } = await seedOptCompany('M16');

    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-BI-01',
      bpName: 'Comercial Guaraní Real S.R.L.',
      bpType: 'CUSTOMER',
      taxId: '80044123-0',
    });
    const item = await invSvc.createItem(ctx, {
      itemCode: 'ART-BI-01',
      itemName: 'Taladro Percutor Industrial Real',
      minStockQty: 50,
      standardCostLc: '200000',
      salesPriceLc: '350000',
    });
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-20',
      lines: [{ itemCode: item.itemCode, warehouseCode: whCode, quantity: 5, unitCostLc: 200000 }],
    });

    const todayIso = new Date().toISOString().slice(0, 10);
    await salesSvc.createInvoice(ctx, {
      bpCode: 'C-BI-01',
      isReserveInvoice: true,
      postingDate: todayIso,
      currencyCode: 'PYG',
      lines: [{ itemCode: item.itemCode, quantity: '2', unitPrice: '350000', taxCode: 'IVA10' }],
    });

    const indexed = await rptSvc.reindexCompanyEntities(ctx);
    expect(indexed).toBeGreaterThanOrEqual(3);

    const itemHits = await rptSvc.searchGlobal(ctx, { query: 'Percutor', types: [4] });
    expect(itemHits.some((h) => h.entityKey.startsWith('INV:'))).toBe(true);

    const invHits = await rptSvc.searchGlobal(ctx, { query: 'Guaraní', types: [13] });
    expect(invHits.some((h) => h.entityKey.startsWith('SLS:'))).toBe(true);

    const pulse = await rptSvc.getOperationalPulse(ctx);
    expect(pulse.activeItemsCount).toBeGreaterThanOrEqual(1);
    expect(pulse.lowStockItemsCount).toBeGreaterThanOrEqual(1);
    expect(pulse.monthInvoicesCount).toBeGreaterThanOrEqual(1);
    expect(pulse.monthSalesLc).toBeGreaterThan(0);
  });
});
