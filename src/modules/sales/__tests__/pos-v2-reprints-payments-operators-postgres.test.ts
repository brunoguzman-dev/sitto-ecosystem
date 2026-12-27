import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import QRCode from 'qrcode';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { resolveErpLandingRoute } from '@/modules/administration/erp-rbac-domain';
import { Mod05SalesPgService } from '../mod05-postgres.service';
import { Mod05ApiError } from '../mod05-shared';
import {
  buildPosOfflineQrUrl,
  buildPosThermalTicket80mmHtml,
  buildPosThermalTicket80mmText,
  computePosCartTotals,
  computePosMultiPaymentSettlement,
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

async function seedPosV2Company(label: string): Promise<Mod02Context> {
  const c = await finance.createFinanceCompany({
    companyCode: `PV2-${label}-${runTag}`,
    legalName: `Comercial PDV v2 ${label} S.A.`,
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

describe('PDV Comercial v2 — Operadores PIN/ATC, 7 Medios de Pago, Populares, Reimpresiones y KuDE QR', () => {
  it('1. RBAC ATC_SELLER y flujo de operadores con PIN corto (éxito, auditoría y rechazo 401)', async () => {
    expect(resolveErpLandingRoute('ATC_SELLER')).toBe('/erp/pos');
    expect(resolveErpLandingRoute('CASHIER_POS')).toBe('/erp/pos');

    const ctx = await seedPosV2Company('OP');
    const cajero = await salesSvc.upsertPosOperator(ctx, {
      operatorCode: 'CAJ-01',
      displayName: 'Lucía Benítez',
      operatorRole: 'CASHIER',
      pin: '2580',
    });
    const atc = await salesSvc.upsertPosOperator(ctx, {
      operatorCode: 'ATC-01',
      displayName: 'Carlos Acosta',
      operatorRole: 'ATC_SELLER',
      pin: '4321',
    });

    expect(cajero.operatorCode).toBe('CAJ-01');
    expect(atc.operatorRole).toBe('ATC_SELLER');
    expect((cajero as unknown as Record<string, unknown>).pinHash).toBeUndefined();

    const verified = await salesSvc.verifyPosOperatorPin(ctx, {
      operatorId: cajero.operatorId,
      pin: '2580',
    });
    expect(verified.displayName).toBe('Lucía Benítez');

    await expect(
      salesSvc.verifyPosOperatorPin(ctx, {
        operatorId: cajero.operatorId,
        pin: '9999',
      })
    ).rejects.toThrowError(Mod05ApiError);

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const evRes = await client.query(
        `SELECT event_type, actor_name FROM sls_pos_audit_events
         WHERE company_id = $1 AND event_type = 'OPERATOR_SWITCH'`,
        [ctx.companyId]
      );
      expect(evRes.rows.length).toBe(1);
      expect(evRes.rows[0].actor_name).toBe('Lucía Benítez');
    });
  });

  it('2. Cobro mixto 7 medios, trazabilidad dual Cajero/ATC, ranking populares 30d y reimpresión paginada con QR KuDE', async () => {
    const ctx = await seedPosV2Company('FULL');
    const ov = await invSvc.getOverview(ctx);
    const warehouseId = ov.warehouses[0].warehouseId;
    const warehouseCode = ov.warehouses[0].warehouseCode;

    // Crear 2 artículos: ITEM-POP será vendido más veces para liderar ranking de populares 30d
    const itemA = await invSvc.createItem(ctx, {
      itemCode: `AAA-SLOW-${runTag}`,
      itemName: 'Artículo Menos Vendido',
      trackingMethod: 'NONE',
      valuationMethod: 'MOVING_AVERAGE',
      standardCostLc: 10000,
      salesPriceLc: 20000,
      defaultTaxCode: 'IVA10',
    });
    const itemPop = await invSvc.createItem(ctx, {
      itemCode: `ZZZ-POP-${runTag}`,
      itemName: 'Producto Estrella Popular',
      trackingMethod: 'NONE',
      valuationMethod: 'MOVING_AVERAGE',
      standardCostLc: 15000,
      salesPriceLc: 50000,
      defaultTaxCode: 'IVA10',
    });

    await invSvc.createGoodsReceipt(ctx, {
      postingDate: new Date().toISOString().slice(0, 10),
      remarks: 'Stock inicial PDV v2',
      lines: [
        { itemId: itemA.itemId, warehouseId, quantity: 30, unitCostLc: 10000 },
        { itemId: itemPop.itemId, warehouseId, quantity: 50, unitCostLc: 15000 },
      ],
    });

    const mainOp = await salesSvc.upsertPosOperator(ctx, {
      operatorCode: 'CAJ-MAIN',
      displayName: 'Cajera Sofía',
      operatorRole: 'CASHIER',
      pin: '1122',
    });

    const session = await salesSvc.openPosSession(ctx, {
      registerCode: 'CAJA-001',
      operatorId: mainOp.operatorId,
      operatorPin: '1122',
      openingFloatLc: 100000,
    });

    const todayIso = new Date().toISOString().slice(0, 10);

    // Emitir 12 facturas en PDV (para probar paginación de 10 por página y búsqueda exacta)
    // Factura #1..#12 compran ZZZ-POP para darle popularidad 30d superior a AAA-SLOW
    let lastVoucher = '';
    let targetDocEntry = 0;

    for (let idx = 1; idx <= 12; idx += 1) {
      const paymentCalc = computePosMultiPaymentSettlement(100000, [
        { method: 'CASH', amountPyg: 40000 },
        { method: 'QR_DEBIT', amountPyg: 25000, reference: `QR-${idx}` },
        { method: 'CREDIT_CARD', amountPyg: 20000, reference: `TC-${idx}` },
        { method: 'TRANSFER_SIPAP', amountPyg: 15000, reference: `SIP-${idx}` },
      ]);
      expect(paymentCalc.isSettled).toBe(true);

      const sale = await salesSvc.createInvoiceWithPayment(ctx, {
        invoice: {
          bpCode: 'CF-0001',
          docType: 'ITEM',
          isPosInvoicePayment: true,
          pySaleCondition: 'CONTADO',
          posSessionId: session.sessionId,
          cashierUserId: ctx.userId,
          cashierName: 'Cajera Sofía',
          sellerUserId: ctx.userId + 1,
          sellerName: 'ATC Marcos',
          postingDate: todayIso,
          currencyCode: 'PYG',
          lines: [
            {
              itemCode: itemPop.itemCode,
              description: itemPop.itemName,
              warehouseId,
              warehouseCode,
              quantity: '2',
              unitPrice: '50000',
              taxCode: 'IVA10',
            },
          ],
        },
        payment: {
          paymentSplits: paymentCalc.splits,
          posSessionId: session.sessionId,
        },
      });
      lastVoucher = sale.invoice.pyVoucherNumber ?? String(sale.invoice.docNum);
      targetDocEntry = sale.invoice.docEntry;
      expect(sale.invoice.cashierName).toBe('Cajera Sofía');
      expect(sale.invoice.sellerName).toBe('ATC Marcos');
      expect(sale.invoice.paymentSplits?.length).toBe(4);
    }

    // Bootstrap debe ordenar primero ZZZ-POP sobre AAA-SLOW y no exponer pin_hash
    const boot = await salesSvc.getPosBootstrap(ctx);
    expect(boot.items.length).toBe(2);
    expect(boot.items[0].itemCode).toBe(itemPop.itemCode);
    expect(boot.items[0].popularityScore30d).toBe(12);
    expect(Number(boot.paymentTotalsByMethod.QR_DEBIT)).toBe(300000);
    expect(Number(boot.paymentTotalsByMethod.CREDIT_CARD)).toBe(240000);
    expect(Number(boot.paymentTotalsByMethod.TRANSFER_SIPAP)).toBe(180000);
    expect(Number(boot.paymentTotalsByMethod.CASH)).toBe(480000);
    expect((boot.operators[0] as unknown as Record<string, unknown>).pinHash).toBeUndefined();

    // Paginación de Reimpresiones: 10 por página (12 facturas -> página 1 tiene 10, página 2 tiene 2)
    const page1 = await salesSvc.listPosInvoicesForReprint(ctx, { page: 1, pageSize: 10 });
    expect(page1.totalCount).toBe(12);
    expect(page1.totalPages).toBe(2);
    expect(page1.invoices).toHaveLength(10);

    const page2 = await salesSvc.listPosInvoicesForReprint(ctx, { page: 2, pageSize: 10 });
    expect(page2.invoices).toHaveLength(2);

    // Búsqueda por Nro de factura
    const byNum = await salesSvc.listPosInvoicesForReprint(ctx, {
      page: 1,
      pageSize: 10,
      invoiceQuery: lastVoucher,
    });
    expect(byNum.invoices.length).toBeGreaterThanOrEqual(1);
    expect(byNum.invoices[0].docEntry).toBe(targetDocEntry);
    expect(byNum.invoices[0].cashierName).toBe('Cajera Sofía');
    expect(byNum.invoices[0].sellerName).toBe('ATC Marcos');

    // Registrar Reimpresión auditada + generar KuDE 80mm con QR SVG real
    const rep = await salesSvc.recordPosInvoiceReprint(ctx, {
      docEntry: targetDocEntry,
      paperFormat: '80MM',
      printedByUserId: ctx.userId,
      printedByName: 'Cajera Sofía',
    });
    expect(rep.reprintNumber).toBe(1);
    expect(rep.invoice.reprintCount).toBe(1);

    const qrUrl = buildPosOfflineQrUrl({
      ruc: '80012345-7',
      voucherNumber: lastVoucher,
      timbradoNumber: rep.invoice.timbradoNumber,
      totalPyg: 100000,
      issuedAtIso: todayIso,
    });
    const qrSvg = await QRCode.toString(qrUrl, { type: 'svg', margin: 1, width: 140 });
    expect(qrSvg).toContain('<svg');

    const cartTotals = computePosCartTotals([
      {
        itemId: String(itemPop.itemId),
        code: itemPop.itemCode,
        name: itemPop.itemName,
        unitPriceGrossPyg: 50000,
        quantity: 2,
        vatRate: 10,
      },
    ]);
    const txt = buildPosThermalTicket80mmText({
      companyName: 'Comercial PDV v2 S.A.',
      companyRuc: '80012345-7',
      timbradoNumber: rep.invoice.timbradoNumber,
      registerCode: 'CAJA-001',
      voucherNumber: lastVoucher,
      issuedAt: new Date(),
      customerLabel: 'Consumidor Final',
      cashierName: rep.invoice.cashierName,
      sellerName: rep.invoice.sellerName,
      reprintNumber: rep.reprintNumber,
      lines: [
        {
          itemId: String(itemPop.itemId),
          code: itemPop.itemCode,
          name: itemPop.itemName,
          unitPriceGrossPyg: 50000,
          quantity: 2,
          vatRate: 10,
        },
      ],
      totals: cartTotals,
      settlement: computePosMultiPaymentSettlement(100000, [{ method: 'CASH', amountPyg: 100000 }]),
      paymentSplits: [{ method: 'QR_DEBIT', amountPyg: 25000, reference: 'QR-12' }],
    });
    expect(txt).toContain('COPIA / REIMPRESION #1');
    expect(txt).toContain('Cajero: Cajera Sofía');
    expect(txt).toContain('ATC/Vend.: ATC Marcos');
    expect(txt).toContain('QR Débito:');

    const html80 = buildPosThermalTicket80mmHtml(txt, `Copia ${lastVoucher}`, {
      qrSvg,
      cdc44: '01800123457001001000001212026051010000000001',
      reprintNumber: rep.reprintNumber,
    });
    expect(html80).toContain('COPIA / REIMPRESIÓN #1');
    expect(html80).toContain('<svg');
    expect(html80).toContain('CDC:');
  });
});
