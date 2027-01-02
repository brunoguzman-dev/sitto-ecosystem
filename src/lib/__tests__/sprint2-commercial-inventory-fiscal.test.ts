import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  buildTesakaOfficialPayload,
  formatRg90MarangatuRow,
} from '@/modules/finance/mod02-py-tax.service';
import {
  computeRg90PeriodSummary,
  evaluatePreMarangatuChecklist,
  mapApiRg90RowToPortalInput,
} from '@/modules/finance/py-accountant-portal-domain';
import { computeSalesLineAmounts } from '@/modules/sales/pos-agile-domain';

describe('Sprint 2 — Cuadre comercial diario: IVA incluido PDV, Inventario Mod 09 y Fiscal PY', () => {
  it('calcula IVA incluido exacto en PDV (10%, 5%, Exenta, descuento) y modo B2B agregado', () => {
    // 10% IVA incluido: 110.000 -> neto 100.000 + IVA 10.000 = 110.000
    const iva10Exact = computeSalesLineAmounts({
      quantity: ErpDecimal.from('1', 6),
      unitPrice: ErpDecimal.from('110000', 6),
      discountPct: ErpDecimal.zero(4),
      taxRatePct: ErpDecimal.from('10', 2),
      decimals: 0,
      priceIncludesTax: true,
    });
    expect(iva10Exact.netDoc.toFixed(0)).toBe('100000');
    expect(iva10Exact.taxDoc.toFixed(0)).toBe('10000');
    expect(iva10Exact.grossDoc.toFixed(0)).toBe('110000');

    // 10% IVA incluido con redondeo PYG: 100.000 -> 90.909 + 9.091 = 100.000
    const iva10Round = computeSalesLineAmounts({
      quantity: ErpDecimal.from('2', 6),
      unitPrice: ErpDecimal.from('50000', 6),
      discountPct: ErpDecimal.zero(4),
      taxRatePct: ErpDecimal.from('10', 2),
      decimals: 0,
      priceIncludesTax: true,
    });
    expect(iva10Round.netDoc.toFixed(0)).toBe('90909');
    expect(iva10Round.taxDoc.toFixed(0)).toBe('9091');
    expect(iva10Round.grossDoc.toFixed(0)).toBe('100000');
    expect(iva10Round.netDoc.add(iva10Round.taxDoc).toFixed(0)).toBe(iva10Round.grossDoc.toFixed(0));

    // 5% IVA incluido: 105.000 -> neto 100.000 + IVA 5.000 = 105.000
    const iva5 = computeSalesLineAmounts({
      quantity: ErpDecimal.from('1', 6),
      unitPrice: ErpDecimal.from('105000', 6),
      discountPct: ErpDecimal.zero(4),
      taxRatePct: ErpDecimal.from('5', 2),
      decimals: 0,
      priceIncludesTax: true,
    });
    expect(iva5.netDoc.toFixed(0)).toBe('100000');
    expect(iva5.taxDoc.toFixed(0)).toBe('5000');
    expect(iva5.grossDoc.toFixed(0)).toBe('105000');

    // Exenta (0%): 50.000 -> neto 50.000 + IVA 0
    const exenta = computeSalesLineAmounts({
      quantity: ErpDecimal.from('1', 6),
      unitPrice: ErpDecimal.from('50000', 6),
      discountPct: ErpDecimal.zero(4),
      taxRatePct: ErpDecimal.zero(2),
      decimals: 0,
      priceIncludesTax: true,
    });
    expect(exenta.netDoc.toFixed(0)).toBe('50000');
    expect(exenta.taxDoc.toFixed(0)).toBe('0');
    expect(exenta.grossDoc.toFixed(0)).toBe('50000');

    // Descuento 10% sobre precio IVA incluido (110.000 * 0.90 = 99.000 -> 90.000 + 9.000)
    const discounted = computeSalesLineAmounts({
      quantity: ErpDecimal.from('1', 6),
      unitPrice: ErpDecimal.from('110000', 6),
      discountPct: ErpDecimal.from('10', 4),
      taxRatePct: ErpDecimal.from('10', 2),
      decimals: 0,
      priceIncludesTax: true,
    });
    expect(discounted.grossDoc.toFixed(0)).toBe('99000');
    expect(discounted.netDoc.toFixed(0)).toBe('90000');
    expect(discounted.taxDoc.toFixed(0)).toBe('9000');

    // Modo B2B neto + IVA agregado: 100.000 -> neto 100.000 + IVA 10.000 = 110.000
    const b2b = computeSalesLineAmounts({
      quantity: ErpDecimal.from('1', 6),
      unitPrice: ErpDecimal.from('100000', 6),
      discountPct: ErpDecimal.zero(4),
      taxRatePct: ErpDecimal.from('10', 2),
      decimals: 0,
      priceIncludesTax: false,
    });
    expect(b2b.netDoc.toFixed(0)).toBe('100000');
    expect(b2b.taxDoc.toFixed(0)).toBe('10000');
    expect(b2b.grossDoc.toFixed(0)).toBe('110000');
  });

  it('adapta filas reales de /api/v1/finance/tax-py/rg90 para Portal Cierre Fiscal sin totales en cero ni falsos BLOCKER', () => {
    const apiRows: Array<Record<string, unknown>> = [
      {
        rg90Id: 101,
        bookType: 'VENTAS',
        idTypeCode: '11',
        counterpartyTaxId: '80012345-0',
        counterpartyName: 'Comercial Guaraní S.A.',
        voucherTypeCode: '109',
        issueDate: '2026-11-15',
        timbradoNumber: '16984512',
        voucherNumber: '001-001-0000042',
        gravado10Lc: '1000000',
        iva10Lc: '100000',
        gravado5Lc: '0',
        iva5Lc: '0',
        exentoLc: '200000',
        totalLc: '1300000',
        saleCondition: 'CONTADO',
        cdc44: '01800123450001001000004212026111510000000001',
      },
      {
        rg90Id: 102,
        bookType: 'COMPRAS',
        idTypeCode: '11',
        counterpartyTaxId: '80012345-0',
        counterpartyName: 'Proveedor Paraguay S.R.L.',
        voucherTypeCode: '109',
        issueDate: '2026-11-18',
        timbradoNumber: '17001122',
        voucherNumber: '001-002-0000105',
        gravado10Lc: '400000',
        iva10Lc: '40000',
        gravado5Lc: '0',
        iva5Lc: '0',
        exentoLc: '0',
        totalLc: '440000',
        saleCondition: 'CREDITO',
      },
    ];

    const mapped = apiRows.map(mapApiRg90RowToPortalInput);
    const summary = computeRg90PeriodSummary(mapped);
    expect(summary.sales.count).toBe(1);
    expect(summary.sales.taxable10).toBe('1000000');
    expect(summary.sales.iva10).toBe('100000');
    expect(summary.sales.total).toBe('1300000');
    expect(summary.purchases.iva10).toBe('40000');
    expect(summary.netIvaPayable).toBe('60000');
    expect(summary.netPosition).toBe('PAYABLE');

    const checklist = evaluatePreMarangatuChecklist({
      period: '2026-11',
      entries: mapped,
      timbrados: [
        { timbradoNumber: '16984512', validFrom: '2026-01-01', validTo: '2026-12-31', active: true },
      ],
      journalEntries: [],
      unpostedPurchasesCount: 0,
    });
    expect(checklist.readyForMarangatu).toBe(true);
    expect(checklist.blockersCount).toBe(0);
    expect(checklist.invalidTaxIds).toHaveLength(0);
  });

  it('formatea RG 90 Marangatú TXT con 20 columnas exactas y construye payload oficial Tesakã', () => {
    const line = formatRg90MarangatuRow({
      bookType: 'VENTAS',
      idTypeCode: '11',
      counterpartyTaxId: '80012345-0',
      counterpartyName: 'Cliente\tDemo S.A.',
      voucherTypeCode: '109',
      issueDate: '2026-11-10',
      timbradoNumber: '16984512',
      voucherNumber: '001-001-0000011',
      gravado10Lc: '5000000',
      iva10Lc: '500000',
      gravado5Lc: '1000000',
      iva5Lc: '50000',
      exentoLc: '500000',
      saleCondition: 'CREDITO',
      currencyCode: 'PYG',
      imputaIva: true,
      imputaIre: true,
      imputaIrp: false,
      cdc44: '01800123450001001000001112026111010000000001',
    });

    const cols = line.split('\t');
    expect(cols).toHaveLength(20);
    expect(cols[0]).toBe('1'); // VENTAS
    expect(cols[1]).toBe('11'); // RUC
    expect(cols[2]).toBe('80012345'); // RUC sin DV
    expect(cols[5]).toBe('10/11/2026'); // DD/MM/YYYY
    expect(cols[8]).toBe('5500000'); // Gravado 10 IVA incluido
    expect(cols[9]).toBe('1050000'); // Gravado 5 IVA incluido
    expect(cols[10]).toBe('500000'); // Exento
    expect(cols[11]).toBe('7050000'); // Total = col8 + col9 + col10
    expect(cols[12]).toBe('2'); // CREDITO
    expect(cols[13]).toBe('N'); // PYG -> no moneda extranjera
    expect(cols[14]).toBe('S'); // imputaIva
    expect(cols[15]).toBe('S'); // imputaIre
    expect(cols[16]).toBe('N'); // imputaIrp
    expect(cols[17]).toBe('N'); // noImputa

    const tesaka = buildTesakaOfficialPayload([
      {
        certificateNumber: '001-001-0000005',
        issueDate: '2026-11-16',
        taxType: 'IVA',
        whtCode: 'RET-IVA-30',
        bpTaxId: '80054321-1',
        bpName: 'Servicios Técnicos S.R.L.',
        invoiceRef: '001-002-0000900',
        timbradoNumber: '17009988',
        baseAmountLc: '1000000',
        ratePct: '30',
        retainedAmountLc: '300000',
        currencyCode: 'PYG',
      },
    ]);
    expect(tesaka).toHaveLength(1);
    expect(tesaka[0]).toMatchObject({
      atributos: {
        fechaCreacion: '2026-11-16',
        fechaHoraCreacion: '2026-11-16T12:00:00',
      },
      informado: {
        situacion: 'CONTRIBUYENTE',
        tipoIdentificacion: 'RUC',
        ruc: '80054321',
        dv: '1',
        nombre: 'Servicios Técnicos S.R.L.',
      },
      transaccion: {
        numeroComprobanteVenta: '001-002-0000900',
        numeroTimbrado: '17009988',
      },
      retencion: {
        retencionIva: true,
        retencionRenta: false,
        ivaPorcentaje: 30,
        montoRetenido: 300000,
      },
    });
    expect(Array.isArray(tesaka[0].detalle)).toBe(true);
  });

  it('verifica invariantes estructurales Sprint 2: SQL registrado, paginación keyset Mod 09, Mod 05 ACID y catálogo PDV', () => {
    const root = process.cwd();
    const sqlSprint2 = fs.readFileSync(
      path.join(root, 'prisma/erp_sprint2_commercial_integrity_2026.sql'),
      'utf8'
    );
    const supabaseInit = fs.readFileSync(
      path.join(root, 'scripts/supabase-workspaces-init.mjs'),
      'utf8'
    );
    const cliUtils = fs.readFileSync(
      path.join(root, 'scripts/_db-cli-utils.mjs'),
      'utf8'
    );
    const sqlManifest = fs.readFileSync(
      path.join(root, 'scripts/sql-manifest.mjs'),
      'utf8'
    );
    const mod09Sync = fs.readFileSync(
      path.join(root, 'src/modules/inventory/mod09-operational-sync.ts'),
      'utf8'
    );
    const mod06Svc = fs.readFileSync(
      path.join(root, 'src/modules/purchasing/mod06-postgres.service.ts'),
      'utf8'
    );
    const mod05Svc = fs.readFileSync(
      path.join(root, 'src/modules/sales/mod05-postgres.service.ts'),
      'utf8'
    );
    const posCatalogRoute = fs.readFileSync(
      path.join(root, 'src/app/api/v1/sales/pos-catalog/route.ts'),
      'utf8'
    );
    const posBootstrapRoute = fs.readFileSync(
      path.join(root, 'src/app/api/v1/sales/pos-bootstrap/route.ts'),
      'utf8'
    );

    expect(sqlSprint2).toContain('idx_inv_items_company_barcode_lower');
    expect(sqlSprint2).toContain('ALTER TABLE IF EXISTS sls_invoice_lines');
    expect(supabaseInit).toContain('./sql-manifest.mjs');
    expect(cliUtils).toContain('./sql-manifest.mjs');
    expect(sqlManifest).toContain('prisma/erp_sprint2_commercial_integrity_2026.sql');

    expect(mod09Sync).toContain('i.item_id > $2');
    expect(mod09Sync).toContain('export async function recordMod09AuditAndFifoInTx');
    expect(mod09Sync).toContain('export async function mirrorValueRevaluationToMod09InTx');
    expect(mod06Svc).toContain('mirrorValueRevaluationToMod09InTx');

    expect(mod05Svc).toContain('computeSalesLineAmounts');
    expect(mod05Svc).toContain('recordMod09AuditAndFifoInTx');
    expect(mod05Svc).toContain('SLS_RETURN_HAS_CREDIT_MEMO');
    expect(mod05Svc).toContain('SLS_INVOICE_HAS_PAYMENTS');
    expect(mod05Svc).toContain('async searchPosCatalog(');

    expect(posCatalogRoute).toContain("requirePermission: 'POS.OPERATE'");
    expect(posBootstrapRoute).toContain("requiredPermissions: ['POS.OPERATE']");
  });

  it('sanitiza Innominado 44444401-7 sin DV en RG 90 TXT y verifica correcciones post-auditoría Sprint 2', () => {
    const lineInnominado = formatRg90MarangatuRow({
      bookType: 'VENTAS',
      idTypeCode: '15',
      counterpartyTaxId: '44444401-7',
      counterpartyName: 'Consumidor Final',
      voucherTypeCode: '109',
      issueDate: '2026-11-20',
      timbradoNumber: '16984512',
      voucherNumber: '001-001-0000099',
      gravado10Lc: '100000',
      iva10Lc: '10000',
      gravado5Lc: '0',
      iva5Lc: '0',
      exentoLc: '0',
    });
    expect(lineInnominado.split('\t')[2]).toBe('44444401');

    const root = process.cwd();
    const mod05Svc = fs.readFileSync(
      path.join(root, 'src/modules/sales/mod05-postgres.service.ts'),
      'utf8'
    );
    const posReprintModal = fs.readFileSync(
      path.join(root, 'src/components/erp/pos/PosReprintModal.tsx'),
      'utf8'
    );
    const mod09Sync = fs.readFileSync(
      path.join(root, 'src/modules/inventory/mod09-operational-sync.ts'),
      'utf8'
    );

    const cancelCmStart = mod05Svc.indexOf('async cancelCreditMemo(');
    const cancelCmEnd = mod05Svc.indexOf('async getRelationshipMap(', cancelCmStart);
    const cancelCmBody = mod05Svc.slice(cancelCmStart, cancelCmEnd);
    expect(cancelCmBody).toContain('open_credit_lc = 0, applied_to_inv_lc = 0');
    expect(cancelCmBody).not.toContain('UPDATE sls_credit_memos\n         SET doc_status = \'CANCELLED\', cancel_status = \'CANCELLED_ORIG\', open_amount_lc = 0');
    expect(cancelCmBody).toContain('jeId: revCmJeId');

    const cancelRetStart = mod05Svc.indexOf('async cancelReturn(');
    const cancelRetEnd = mod05Svc.indexOf('async listDownPayments(', cancelRetStart);
    const cancelRetBody = mod05Svc.slice(cancelRetStart, cancelRetEnd);
    expect(cancelRetBody).toContain('jeId: revJeId');

    const cancelInvStart = mod05Svc.indexOf('async cancelInvoice(');
    const cancelInvEnd = mod05Svc.indexOf('async listCreditMemos(', cancelInvStart);
    const cancelInvBody = mod05Svc.slice(cancelInvStart, cancelInvEnd);
    expect(cancelInvBody).toContain('jeId: revInvJeId');
    expect(cancelInvBody).toContain('paid_to_date_lc = CASE WHEN $3::BOOLEAN THEN 0 ELSE paid_to_date_lc END');

    expect(mod05Svc).toContain(
      'priceIncludesTax:\n          input.invoice.priceIncludesTax ?? Boolean(input.invoice.isPosInvoicePayment),'
    );

    expect(posReprintModal).toContain('Number(l.lineTotalDoc) + Number(l.taxAmountDoc)');

    expect(mod09Sync).toContain("params.reasonCode.startsWith('PUR_')");
    expect(mod09Sync).toContain("? 'SUPPLIER'");
    expect(mod09Sync).toContain("? 'CUSTOMER'");
  });
});
