import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPosThermalTicket80mmText,
  computeMixedPaymentSettlement,
  computePosCartTotals,
} from '@/modules/sales/pos-agile-domain';
import { resolveDefaultMod05Permissions } from '@/modules/sales/mod05-http';
import {
  buildSifenKudePdf,
  renderSifenKudeThermal80mmText,
  type SifenKudePdfInput,
} from '@/modules/sifen/sifen-kude-pdf';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeSampleKude(lineCount: number): SifenKudePdfInput {
  return {
    docTypeCode: 'FE',
    environment: 'OFFLINE_VALIDATED',
    timbradoNumber: '16849201',
    timbradoValidFrom: '2026-01-01',
    voucherNumber: '001-001-0000125',
    issueTimestamp: '2026-12-01T14:30:00',
    cdc44: '01800123456001001000012512026120111234567890',
    qrUrl: 'https://ekuatia.set.gov.py/consultas/qr?nVersion=150&Id=01800123456001001000012512026120111234567890',
    digestValue: 'abc123digestvalue0123456789abcdef',
    status: 'OFFLINE_VALIDATED',
    issuerName: 'Sitto Comercial S.A.',
    issuerRuc: '80012345-6',
    issuerAddress: 'Av. Mariscal Lopez 1234, Asuncion',
    recipientTaxId: '4500123-1',
    recipientName: 'Cliente Corporativo S.R.L.',
    currencyCode: 'PYG',
    saleCondition: 'CONTADO',
    gravado10Lc: '1100000',
    iva10Lc: '100000',
    gravado5Lc: '0',
    iva5Lc: '0',
    exentoLc: '0',
    totalOpeLc: '1100000',
    totalIvaLc: '100000',
    lines: Array.from({ length: lineCount }, (_, idx) => ({
      itemCode: `SKU-${String(idx + 1).padStart(3, '0')}`,
      description: `Producto de prueba numero ${idx + 1}`,
      uomLabel: 'UN',
      quantity: '2',
      unitPrice: '55000',
      taxRatePct: 10,
      lineTotal: '110000',
    })),
  };
}

describe('Sprint 6 — Operacion Diaria sin Friccion', () => {
  const prevVercel = process.env.VERCEL;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevVitest = process.env.VITEST;

  afterEach(() => {
    process.env.VERCEL = prevVercel;
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    process.env.VITEST = prevVitest;
    vi.resetModules();
    vi.doUnmock('@/modules/finance/mod02-db');
  });

  it('Step 1: mod09-operational-sync set-based batching & overview decoupling', () => {
    const syncSrc = readSrc('src/modules/inventory/mod09-operational-sync.ts');
    expect(syncSrc).toContain('i.item_id > $2');
    expect(syncSrc).toContain('GREATEST(d.qty_ordered, COALESCE(st.total_ordered, 0))');
    expect(syncSrc).toContain('inv_bin_stock');
    expect(syncSrc).toContain('inv_serials');

    for (const { rel, method } of [
      { rel: 'src/modules/purchasing/mod06-postgres.service.ts', method: 'async getOverview(' },
      { rel: 'src/modules/mdm/mod07-postgres.service.ts', method: 'async listCatalogNumbers(' },
      { rel: 'src/modules/production/mod11-postgres.service.ts', method: 'async getOverview(' },
      { rel: 'src/modules/mrp/mod12-postgres.service.ts', method: 'async getOverview(' },
      { rel: 'src/modules/service/mod13-postgres.service.ts', method: 'async getOverview(' },
    ]) {
      const src = readSrc(rel);
      const start = src.indexOf(method);
      expect(start).toBeGreaterThan(-1);
      const nextMethod = src.indexOf('\n  async ', start + 20);
      const body = nextMethod > start ? src.slice(start, nextMethod) : src.slice(start);
      expect(body).not.toContain('syncMod09CatalogToOperationalInTx');
    }

    const mod09Src = readSrc('src/modules/inventory/mod09-postgres.service.ts');
    expect(mod09Src).toContain('syncMod09CatalogToOperationalInTx(client, ctx.companyId)');
    expect(mod09Src).toContain('ANY($2::BIGINT[])');
    expect(mod09Src).toContain('INV_SAME_BIN_TRANSFER');
    expect(mod09Src).toContain('LOTE-CONTEO-');
  });

  it('Step 2: mod06 Purchasing removes 2026-11-20, checks PUR_VENDOR_INACTIVE & uses in_stock_qty', () => {
    const mod06Files = [
      'src/modules/purchasing/mod06-postgres.service.ts',
      'src/components/erp/mod06/Mod06PrePurchaseAndOrderViews.tsx',
      'src/components/erp/mod06/Mod06LogisticsAndReturnsViews.tsx',
      'src/components/erp/mod06/Mod06ApInvoicesAndReportsViews.tsx',
      'src/components/erp/mod06/Mod06ParaguayPurchasingViews.tsx',
    ];
    for (const rel of mod06Files) {
      expect(readSrc(rel)).not.toContain('2026-11-20');
    }

    const mod06Svc = readSrc('src/modules/purchasing/mod06-postgres.service.ts');
    expect(mod06Svc).toContain('PUR_VENDOR_INACTIVE');
    expect(mod06Svc).toContain('inv_item_warehouse_stock (company_id, item_id, warehouse_id, in_stock_qty');
  });

  it('Step 3: mod05-http authorizes /api/v1/sales/invoices/with-payment & BP guards enforced', () => {
    const perms = resolveDefaultMod05Permissions('POST', undefined, '/api/v1/sales/invoices/with-payment');
    expect(perms).toContain('POS.OPERATE');
    expect(perms).toContain('SALES.DOCS.WRITE');

    expect(readSrc('src/modules/mdm/mod07-postgres.service.ts')).toContain('BP_DUPLICATE_TAX_ID');
    expect(readSrc('src/modules/crm/mod03-postgres.service.ts')).toContain('BP_IMMUTABLE_TYPE');
    expect(readSrc('src/components/erp/mod07/ErpBpModule07Screens.tsx')).toContain("method: 'PATCH'");
  });

  it('Step 4: POS cart discounts, 80mm QR matrix, multi-page KuDE PDF & @media print', () => {
    const lines = [
      {
        itemId: '1',
        code: 'ART-1',
        name: 'Aceite 5L',
        unitPriceGrossPyg: 110000,
        quantity: 2,
        discountPct: 10,
        vatRate: 10 as const,
      },
    ];
    const totals = computePosCartTotals(lines);
    expect(totals.totalGrossPyg).toBe(198000);

    const settlement = computeMixedPaymentSettlement(totals.totalGrossPyg, {
      cashTenderedPyg: 200000,
    });
    const ticket = buildPosThermalTicket80mmText({
      companyName: 'Sitto Comercial S.A.',
      registerCode: 'CAJA-01',
      voucherNumber: '001-001-0000125',
      issuedAt: new Date('2026-12-01T14:30:00Z'),
      customerLabel: 'Consumidor Final',
      lines,
      totals,
      settlement,
    });
    expect(ticket).toContain('Desc. aplicado: 10%');

    const singlePdf = buildSifenKudePdf(makeSampleKude(5)).toString('latin1');
    expect(singlePdf.startsWith('%PDF-1.4')).toBe(true);
    expect(singlePdf).toContain('/Count 1 >>');
    expect(singlePdf.trimEnd().endsWith('%%EOF')).toBe(true);

    const multiPdf = buildSifenKudePdf(makeSampleKude(42)).toString('latin1');
    expect(multiPdf).toContain('/Count 2 >>');
    expect(multiPdf).toContain('Pagina 1/2');
    expect(multiPdf).toContain('Pagina 2/2');
    expect(multiPdf).toContain('Producto de prueba numero 42');
    expect(multiPdf.trimEnd().endsWith('%%EOF')).toBe(true);

    const thermal = renderSifenKudeThermal80mmText(makeSampleKude(3));
    expect(thermal).toContain('CDC:');
    expect(thermal).toContain('[QR KuDE SIFEN]');
    expect(thermal).toMatch(/[\u2580\u2584\u2588]/);
    expect(thermal).toContain('QR URL:');

    const css = readSrc('src/app/globals.css');
    expect(css).toContain('position: static !important;');
  });

  it('Step 5: erp-idempotency fails closed (503) in Vercel/prod & 9 routes use withErpIdempotency', async () => {
    const wrappedRoutes = [
      'src/app/api/v1/finance/period-end-closing/route.ts',
      'src/app/api/v1/finance/journal-vouchers/[batchId]/post/route.ts',
      'src/app/api/v1/finance/fixed-assets/depreciation-run/route.ts',
      'src/app/api/v1/banking/payment-wizard/[runId]/execute/route.ts',
      'src/app/api/v1/banking/deposits/route.ts',
      'src/app/api/v1/hr/payroll-batches/[batchId]/post/route.ts',
      'src/app/api/v1/purchasing/credit-memos/route.ts',
      'src/app/api/v1/crm/opportunities/[oppId]/convert-to-quotation/route.ts',
      'src/app/api/v1/sifen/batches/[batchId]/transmit/route.ts',
    ];
    for (const rel of wrappedRoutes) {
      expect(readSrc(rel)).toContain('withErpIdempotency');
    }

    vi.resetModules();
    vi.doMock('@/modules/finance/mod02-db', () => ({
      getMod02Pool: () => ({}),
      withMod02CompanyTx: async (
        _pool: unknown,
        _ctx: unknown,
        fn: (client: { query: (sql: string) => Promise<{ rows: unknown[] }> }) => Promise<unknown>
      ) =>
        fn({
          query: async (sql: string) => {
            if (/SAVEPOINT/i.test(sql)) {
              return { rows: [] };
            }
            const err = new Error('relation "adm_idempotency_keys" does not exist') as Error & { code?: string };
            err.code = '42P01';
            throw err;
          },
        }),
    }));

    process.env.VERCEL = '1';
    const { withErpIdempotency } = await import('@/modules/shared/erp-idempotency');
    const req = new NextRequest('http://localhost/api/v1/banking/deposits', {
      method: 'POST',
      headers: { 'idempotency-key': 'test-key-123456' },
    });
    let executed = false;
    const res = await withErpIdempotency({
      req,
      ctx: { companyId: 1, userId: 1, role: 'ADMIN' } as never,
      endpoint: 'POST:/api/v1/banking/deposits',
      payload: { amount: 100 },
      execute: async () => {
        executed = true;
        return { status: 201, body: { ok: true } };
      },
    });
    expect(executed).toBe(false);
    expect(res.status).toBe(503);
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe('IDEMPOTENCY_STORE_UNAVAILABLE');
  });

  it('Post-Audit Remediation: SIFEN Guarani/QR bounds, idempotency 400/expiry & commercial invariants', async () => {
    const syncSrc = readSrc('src/modules/inventory/mod09-operational-sync.ts');
    expect(syncSrc).toContain("WHERE inv_serials.status = 'UNAVAILABLE'");
    expect(syncSrc).toContain('remShortfall');

    const mod06Src = readSrc('src/modules/purchasing/mod06-postgres.service.ts');
    expect(mod06Src).toContain('todayPlusDaysIso');
    expect(mod06Src).not.toContain('2026-11-27');
    expect(mod06Src).not.toContain('2026-11-30');
    expect(mod06Src).not.toContain('2026-12-01');

    const mod05Src = readSrc('src/modules/sales/mod05-postgres.service.ts');
    expect(mod05Src).toContain('SLS_INVALID_DISCOUNT_PCT');
    expect(mod05Src).toContain('SLS_ORDER_ALREADY_CLOSED');
    expect(mod05Src).toContain('SLS_DELIVERY_REMISION_EXISTS');

    const withPaySrc = readSrc('src/app/api/v1/sales/invoices/with-payment/route.ts');
    expect(withPaySrc).not.toContain("requirePermission: 'POS.OPERATE'");

    expect(readSrc('src/modules/crm/mod03-postgres.service.ts')).toContain('BP_DUPLICATE_TAX_ID');
    expect(readSrc('src/components/erp/mod07/ErpBpModule07Screens.tsx')).toContain('key={editingBp.bpId}');
    expect(readSrc('src/modules/shared/erp-idempotency.ts')).toContain('is_expired');
    expect(readSrc('src/components/erp/pos/PosReprintModal.tsx')).toContain('reprintNumber: null');
    expect(readSrc('src/components/erp/pos/ErpPosTerminalPage.tsx')).toContain('reprintingLastRef');
    expect(readSrc('src/app/globals.css')).toContain('.sitto-print-portal');

    // Guarani combining diacritics (g̃) must not produce '?' in KuDE PDF
    const baseKude = makeSampleKude(1);
    const guaraniKude: SifenKudePdfInput = {
      ...baseKude,
      issuerName: 'Panadería Jag̃ua & Cía.',
      lines: [{ ...baseKude.lines[0], description: 'Chipa Jag̃ua Artesanal' }],
    };
    const guaraniPdf = buildSifenKudePdf(guaraniKude).toString('latin1');
    expect(guaraniPdf).toContain('JAGUA');
    expect(guaraniPdf).toContain('Chipa Jagua Artesanal');
    expect(guaraniPdf).not.toContain('JAG?UA');
    expect(guaraniPdf).not.toContain('Jag?ua');

    // Empty qrUrl must render fallback without throwing
    const emptyQrPdf = buildSifenKudePdf({ ...makeSampleKude(1), qrUrl: '' }).toString('latin1');
    expect(emptyQrPdf).toContain('[QR no disponible]');

    // Real ~392 char SIFEN URL must not overflow 42 columns on 80mm thermal printer
    const longSifenUrl =
      'https://ekuatia.set.gov.py/consultas/qr?nVersion=150&Id=01800123456001001000012512026120111234567890&dFeEmiDE=2026-12-01T14:30:00&dRucRec=4500123&dTotGralOpe=1100000&dTotIVA=100000&cItems=1&DigestValue=YWJjMTIzZGlnZXN0dmFsdWUwMTIzNDU2Nzg5YWJjZGVm&IdCSC=0001&cHashQR=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const longThermal = renderSifenKudeThermal80mmText({
      ...makeSampleKude(1),
      qrUrl: longSifenUrl,
    });
    expect(longThermal).toContain('[QR KuDE disponible en URL/PDF]');

    // Malformed Idempotency-Key must be rejected with 400 INVALID_IDEMPOTENCY_KEY
    const { withErpIdempotency } = await import('@/modules/shared/erp-idempotency');
    const badReq = new NextRequest('http://localhost/api/v1/banking/deposits', {
      method: 'POST',
      headers: { 'idempotency-key': 'bad' },
    });
    const badRes = await withErpIdempotency({
      req: badReq,
      ctx: { companyId: 1, userId: 1, role: 'ADMIN' } as never,
      endpoint: 'POST:/api/v1/banking/deposits',
      payload: { amount: 100 },
      execute: async () => ({ status: 201, body: { ok: true } }),
    });
    expect(badRes.status).toBe(400);
    const badJson = (await badRes.json()) as { code: string };
    expect(badJson.code).toBe('INVALID_IDEMPOTENCY_KEY');
  });
});
