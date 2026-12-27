import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod05SalesPgService } from '../mod05-postgres.service';
import { Mod05ApiError } from '../mod05-shared';
import {
  buildPosThermalTicket80mmHtml,
  buildPosThermalTicket80mmText,
  computeMixedPaymentSettlement,
  computePosCartTotals,
} from '../pos-agile-domain';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let pool: Pool;
let finance: Mod02FinancePgService;
let bpSvc: Mod07BpPgService;
let invSvc: Mod09InventoryPgService;
let salesSvc: Mod05SalesPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 6 });
  finance = new Mod02FinancePgService(pool);
  bpSvc = new Mod07BpPgService(pool);
  invSvc = new Mod09InventoryPgService(pool);
  salesSvc = new Mod05SalesPgService(pool);
  await bpSvc.ensureMod07SchemaInitialized();
  await invSvc.ensureMod09SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedPosCommercialCompany(label: string): Promise<Mod02Context> {
  const c = await finance.createFinanceCompany({
    companyCode: `POS-${label}-${runTag}`,
    legalName: `Comercial PDV ${label} S.A.`,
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
  await salesSvc.ensureSeedData(ctx);
  await withMod02CompanyTx(pool, ctx, async (client) => {
    await client.query(
      `INSERT INTO sls_warehouses (company_id, warehouse_code, name, is_drop_ship)
       SELECT $1, warehouse_code, name, is_drop_ship
       FROM inv_warehouses
       WHERE company_id = $1
       ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
      [ctx.companyId]
    );
    const arRes = await client.query(
      `SELECT account_id FROM fin_chart_of_accounts
       WHERE company_id = $1 AND account_code IN ('1.1.02.001', '110300001')
       ORDER BY account_id ASC LIMIT 1`,
      [ctx.companyId]
    );
    const arId = arRes.rows[0]?.account_id ? Number(arRes.rows[0].account_id) : null;
    await client.query(
      `INSERT INTO bp_master (
         company_id, bp_code, bp_name, bp_type, tax_id, control_account_id, is_active
       ) VALUES ($1, 'CF-0001', 'Consumidor Final / Innominado', 'CUSTOMER', '44444401-7', $2, TRUE)
       ON CONFLICT (company_id, bp_code) DO NOTHING`,
      [ctx.companyId, arId]
    );
  });
  return ctx;
}

describe('PDV Comercial — Multi-lote, Formatos UOM e Impresión Térmica 80mm', () => {
  it('1. Genera texto e HTML térmico 80mm con formato UOM y trazabilidad de lote/vencimiento', () => {
    const lines = [
      {
        lineKey: '10::UN::LOT-01',
        itemId: '10',
        code: 'MED-10',
        name: 'Vitamina C Efervescente',
        unitPriceGrossPyg: 22000,
        quantity: 2,
        vatRate: 10 as const,
        uomCode: 'UN',
        uomFactor: 1,
        batchNumber: 'LOT-01',
        batchExpirationDate: '2026-08-15',
      },
      {
        lineKey: '10::CJ::LOT-02',
        itemId: '10',
        code: 'MED-10',
        name: 'Vitamina C Efervescente',
        unitPriceGrossPyg: 240000,
        quantity: 1,
        vatRate: 10 as const,
        uomCode: 'CJ',
        uomFactor: 12,
        batchNumber: 'LOT-02',
        batchExpirationDate: '2027-02-01',
      },
    ];
    const totals = computePosCartTotals(lines);
    const settlement = computeMixedPaymentSettlement(totals.totalGrossPyg, {
      cashTenderedPyg: 300000,
    });

    const txt = buildPosThermalTicket80mmText({
      companyName: 'Farmacia Central <Sitto>',
      companyRuc: '80012345-7',
      timbradoNumber: '12345678',
      receiptNumber: 'REC-0001',
      registerCode: 'CAJA-001',
      voucherNumber: '001-001-0000001',
      issuedAt: new Date('2026-05-10T10:30:00Z'),
      customerLabel: 'Juan Pérez',
      customerDoc: '4123456',
      lines,
      totals,
      settlement,
    });

    expect(txt).toContain('x2 UN');
    expect(txt).toContain('x1 CJ');
    expect(txt).toContain('Lote: LOT-01 (Vto 2026-08-15)');
    expect(txt).toContain('Lote: LOT-02 (Vto 2027-02-01)');

    const html = buildPosThermalTicket80mmHtml(txt, 'Ticket 001');
    expect(html).toContain('@page { size: 80mm auto; margin: 2mm; }');
    expect(html).toContain('&lt;Sitto&gt;');
  });

  it('2. Vende en PDV el mismo artículo en 2 lotes distintos y 2 formatos UOM, aplicando FEFO y bloqueo de sobreventa por lote', async () => {
    const ctx = await seedPosCommercialCompany('A');
    const overviewBefore = await invSvc.getOverview(ctx);
    const warehouseId = overviewBefore.warehouses[0].warehouseId;
    const warehouseCode = overviewBefore.warehouses[0].warehouseCode;

    // Crear UOM CJ = 12 UN y grupo UOM comercial
    const { boxUomId, uomGroupId } = await withMod02CompanyTx(pool, ctx, async (client) => {
      const baseUomRes = await client.query(
        `SELECT uom_id FROM inv_uoms WHERE company_id = $1 ORDER BY uom_id ASC LIMIT 1`,
        [ctx.companyId]
      );
      const baseUomId = Number(baseUomRes.rows[0].uom_id);
      const boxIns = await client.query(
        `INSERT INTO inv_uoms (company_id, uom_code, uom_name, sifen_uom_code, is_active)
         VALUES ($1, 'CJ', 'Caja x 12', '77', TRUE)
         ON CONFLICT (company_id, uom_code) DO UPDATE SET uom_name = EXCLUDED.uom_name
         RETURNING uom_id`,
        [ctx.companyId]
      );
      const boxId = Number(boxIns.rows[0].uom_id);
      const grpIns = await client.query(
        `INSERT INTO inv_uom_groups (company_id, code, name, base_uom_id)
         VALUES ($1, $2, 'Unidades y Cajas x12', $3)
         RETURNING uom_group_id`,
        [ctx.companyId, `GRP-CJ-${runTag}`, baseUomId]
      );
      const grpId = Number(grpIns.rows[0].uom_group_id);
      await client.query(
        `INSERT INTO inv_uom_group_lines (uom_group_id, alt_uom_id, company_id, alt_qty, base_qty)
         VALUES ($1, $2, $3, 1, 12)`,
        [grpId, boxId, ctx.companyId]
      );
      return { boxUomId: boxId, uomGroupId: grpId };
    });

    const itemCode = `POS-LOT-${runTag}`;
    const item = await invSvc.createItem(ctx, {
      itemCode,
      itemName: 'Amoxicilina 500mg',
      trackingMethod: 'BATCH',
      valuationMethod: 'FIFO',
      uomGroupId,
      standardCostLc: 10000,
      salesPriceLc: 22000,
      defaultTaxCode: 'IVA10',
    });
    expect(item.itemId).toBeGreaterThan(0);

    // Recepción multi-lote: LOTE-A (5 UN, vto más cercano) y LOTE-B (24 UN, vto posterior)
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-05-01',
      remarks: 'Ingreso inicial dos lotes',
      lines: [
        {
          itemId: item.itemId,
          warehouseId,
          quantity: 5,
          unitCostLc: 10000,
          allocations: [
            {
              batchNumber: 'LOTE-A',
              expirationDate: '2026-08-01',
              quantity: 5,
            },
          ],
        },
        {
          itemId: item.itemId,
          warehouseId,
          quantity: 24,
          unitCostLc: 10000,
          allocations: [
            {
              batchNumber: 'LOTE-B',
              expirationDate: '2026-12-15',
              quantity: 24,
            },
          ],
        },
      ],
    });

    const ov = await invSvc.getOverview(ctx);
    const batchStockRows = ov.batchStock.filter((b) => b.itemId === item.itemId);
    expect(batchStockRows).toHaveLength(2);
    expect(batchStockRows[0].batchNumber).toBe('LOTE-A');
    expect(Number(batchStockRows[0].onHandQty)).toBe(5);
    expect(batchStockRows[1].batchNumber).toBe('LOTE-B');
    expect(Number(batchStockRows[1].onHandQty)).toBe(24);

    // Abrir caja PDV
    const posSession = await salesSvc.openPosSession(ctx, {
      registerCode: 'CAJA-001',
      cashierName: 'Cajero Test',
      openingFloatLc: 100000,
    });

    // Venta 1: 2 UN de LOTE-A + 1 CJ (=12 UN) de LOTE-B
    const sale1 = await salesSvc.createInvoiceWithPayment(ctx, {
      invoice: {
        bpCode: 'CF-0001',
        docType: 'ITEM',
        isPosInvoicePayment: true,
        pySaleCondition: 'CONTADO',
        posSessionId: posSession.sessionId,
        postingDate: '2026-05-10',
        currencyCode: 'PYG',
        lines: [
          {
            itemCode,
            description: 'Amoxicilina 500mg (UN)',
            warehouseId,
            warehouseCode,
            quantity: '2',
            uomCode: 'UN',
            uomFactor: '1',
            batchNumber: 'LOTE-A',
            unitPrice: '20000',
            taxCode: 'IVA10',
          },
          {
            itemCode,
            description: 'Amoxicilina 500mg (CJ)',
            warehouseId,
            warehouseCode,
            quantity: '1',
            uomId: boxUomId,
            uomCode: 'CJ',
            batchNumber: 'LOTE-B',
            unitPrice: '220000',
            taxCode: 'IVA10',
          },
        ],
      },
      payment: {
        tenderedCashDoc: '300000',
        posSessionId: posSession.sessionId,
      },
    });
    expect(sale1.invoice.docEntry).toBeGreaterThan(0);

    // Verificar remanentes: LOTE-A = 3, LOTE-B = 12, Total depósito = 15
    const ovAfter1 = await invSvc.getOverview(ctx);
    const bs1 = ovAfter1.batchStock.filter((b) => b.itemId === item.itemId);
    const lotA1 = bs1.find((b) => b.batchNumber === 'LOTE-A');
    const lotB1 = bs1.find((b) => b.batchNumber === 'LOTE-B');
    expect(Number(lotA1?.onHandQty ?? 0)).toBe(3);
    expect(Number(lotB1?.onHandQty ?? 0)).toBe(12);
    const wsAfter1 = ovAfter1.warehouseStock.find(
      (s) => s.itemId === item.itemId && s.warehouseId === warehouseId
    );
    expect(Number(wsAfter1?.inStockQty ?? 0)).toBe(15);

    // Venta 2: sin especificar lote -> FEFO automático (4 UN = 3 de LOTE-A + 1 de LOTE-B)
    await salesSvc.createInvoiceWithPayment(ctx, {
      invoice: {
        bpCode: 'CF-0001',
        docType: 'ITEM',
        isPosInvoicePayment: true,
        pySaleCondition: 'CONTADO',
        posSessionId: posSession.sessionId,
        postingDate: '2026-05-10',
        currencyCode: 'PYG',
        lines: [
          {
            itemCode,
            description: 'Amoxicilina 500mg (FEFO)',
            warehouseId,
            warehouseCode,
            quantity: '4',
            uomCode: 'UN',
            unitPrice: '20000',
            taxCode: 'IVA10',
          },
        ],
      },
      payment: {
        tenderedCashDoc: '100000',
        posSessionId: posSession.sessionId,
      },
    });

    const ovAfter2 = await invSvc.getOverview(ctx);
    const bs2 = ovAfter2.batchStock.filter((b) => b.itemId === item.itemId);
    const lotA2 = bs2.find((b) => b.batchNumber === 'LOTE-A');
    const lotB2 = bs2.find((b) => b.batchNumber === 'LOTE-B');
    expect(Number(lotA2?.onHandQty ?? 0)).toBe(0);
    expect(Number(lotB2?.onHandQty ?? 0)).toBe(11);

    // Venta 3: intentar vender de LOTE-A agotado -> 422 SLS_BATCH_INSUFFICIENT_STOCK
    await expect(
      salesSvc.createInvoiceWithPayment(ctx, {
        invoice: {
          bpCode: 'CF-0001',
          docType: 'ITEM',
          isPosInvoicePayment: true,
          pySaleCondition: 'CONTADO',
          posSessionId: posSession.sessionId,
          postingDate: '2026-05-10',
          currencyCode: 'PYG',
          lines: [
            {
              itemCode,
              description: 'Amoxicilina 500mg',
              warehouseId,
              warehouseCode,
              quantity: '1',
              uomCode: 'UN',
              batchNumber: 'LOTE-A',
              unitPrice: '20000',
              taxCode: 'IVA10',
            },
          ],
        },
        payment: {
          tenderedCashDoc: '50000',
          posSessionId: posSession.sessionId,
        },
      })
    ).rejects.toThrowError(Mod05ApiError);

    // Verificar trazabilidad de inv_stock_moves generada por ventas PDV
    await withMod02CompanyTx(pool, ctx, async (client) => {
      const movesRes = await client.query(
        `SELECT move_type, reason_code, batch_number, quantity
         FROM inv_stock_moves
         WHERE company_id = $1 AND item_id = $2 AND move_type = 'DELIVERY'
         ORDER BY move_id ASC`,
        [ctx.companyId, item.itemId]
      );
      expect(movesRes.rows.length).toBeGreaterThanOrEqual(4);
      expect(movesRes.rows[0].reason_code).toBe('POS_SALE');
      expect(movesRes.rows[0].batch_number).toBe('LOTE-A');
      expect(Number(movesRes.rows[0].quantity)).toBe(2);
      expect(movesRes.rows[1].batch_number).toBe('LOTE-B');
      expect(Number(movesRes.rows[1].quantity)).toBe(12);
    });
  });
});
