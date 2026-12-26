import { describe, expect, it } from 'vitest';
import { getErpDocumentTypeLabel } from '@/erp/navigation/erp-document-labels';
import {
  buildPosThermalTicket80mmText,
  computeMixedPaymentSettlement,
  computePosCartTotals,
  computePosCashReport,
} from '@/modules/sales/pos-agile-domain';
import {
  matchBankCsvLinesWithLedger,
  parseParaguayBankStatementCsv,
  serializeParsedBankLinesToCanonicalCsv,
} from '@/modules/banking/py-bank-csv-domain';

describe('Sprint E4 — PDV Ágil (ErpDecimal) y Conciliación CSV Paraguay', () => {
  it('calcula IVA incluido paraguayo exacto (10%, 5% y Exenta) sin drift de punto flotante', () => {
    const totals = computePosCartTotals([
      {
        itemId: '1',
        code: 'A',
        name: 'Consultoría',
        unitPriceGrossPyg: 110000,
        quantity: 2,
        vatRate: 10,
      },
      {
        itemId: '2',
        code: 'B',
        name: 'Medialuna',
        unitPriceGrossPyg: 21000,
        quantity: 1,
        vatRate: 5,
      },
      {
        itemId: '3',
        code: 'C',
        name: 'Libro Exento',
        unitPriceGrossPyg: 50000,
        quantity: 1,
        vatRate: 0,
      },
    ]);

    expect(totals.totalGrossPyg).toBe(291000);
    expect(totals.totalGravada10Pyg).toBe(220000);
    expect(totals.iva10Pyg).toBe(20000);
    expect(totals.totalGravada5Pyg).toBe(21000);
    expect(totals.iva5Pyg).toBe(1000);
    expect(totals.totalExentaPyg).toBe(50000);
    expect(totals.totalIvaPyg).toBe(21000);
    expect(totals.itemCount).toBe(4);
  });

  it('resuelve cobro mixto paraguayo (Efectivo + SIPAP/QR + Tarjeta + Cheque) y vuelto', () => {
    const mixed = computeMixedPaymentSettlement(185000, {
      sipapQrPyg: 85000,
      cardPyg: 40000,
      deferredCheckPyg: 10000,
      cashTenderedPyg: 100000,
    });
    expect(mixed.valid).toBe(true);
    expect(mixed.isSettled).toBe(true);
    expect(mixed.nonCashTotalPyg).toBe(135000);
    expect(mixed.cashAppliedPyg).toBe(50000);
    expect(mixed.changePyg).toBe(50000);
    expect(mixed.remainingPyg).toBe(0);

    const overElectronic = computeMixedPaymentSettlement(100000, {
      sipapQrPyg: 70000,
      cardPyg: 40000,
    });
    expect(overElectronic.valid).toBe(false);

    const partial = computeMixedPaymentSettlement(100000, {
      sipapQrPyg: 40000,
      cashTenderedPyg: 20000,
    });
    expect(partial.valid).toBe(true);
    expect(partial.isSettled).toBe(false);
    expect(partial.remainingPyg).toBe(40000);
  });

  it('calcula Corte X y Corte Z (cuadrado, sobrante y faltante) con ingresos y sangrías', () => {
    const movements = [
      { movementType: 'CASH_IN' as const, amountLc: '100000' },
      { movementType: 'CASH_OUT' as const, amountLc: '250000' },
    ];

    const reportX = computePosCashReport({
      openingFloatPyg: 300000,
      cashSalesPyg: 500000,
      sipapQrSalesPyg: 200000,
      cardSalesPyg: 150000,
      checkSalesPyg: 0,
      movements,
    });
    expect(reportX.expectedDrawerCashPyg).toBe(650000);
    expect(reportX.totalSalesPyg).toBe(850000);
    expect(reportX.varianceStatus).toBe('OPEN');

    const exact = computePosCashReport({
      openingFloatPyg: 300000,
      cashSalesPyg: 500000,
      sipapQrSalesPyg: 0,
      cardSalesPyg: 0,
      checkSalesPyg: 0,
      movements,
      countedCashPyg: 650000,
    });
    expect(exact.varianceStatus).toBe('EXACT');
    expect(exact.variancePyg).toBe(0);

    const shortage = computePosCashReport({
      openingFloatPyg: 300000,
      cashSalesPyg: 500000,
      sipapQrSalesPyg: 0,
      cardSalesPyg: 0,
      checkSalesPyg: 0,
      movements,
      countedCashPyg: 640000,
    });
    expect(shortage.varianceStatus).toBe('SHORTAGE');
    expect(shortage.variancePyg).toBe(-10000);
  });

  it('genera ticket térmico 80mm con liquidación IVA y vuelto', () => {
    const lines = [
      {
        itemId: '1',
        code: 'BEB-001',
        name: 'Café Americano',
        unitPriceGrossPyg: 11000,
        quantity: 2,
        vatRate: 10 as const,
      },
    ];
    const totals = computePosCartTotals(lines);
    const settlement = computeMixedPaymentSettlement(totals.totalGrossPyg, {
      cashTenderedPyg: 50000,
    });
    const ticket = buildPosThermalTicket80mmText({
      companyName: 'Sitto Comercio Demo S.A.',
      companyRuc: '80012345-0',
      registerCode: 'CAJA-001',
      voucherNumber: '001-001-0000125',
      issuedAt: new Date('2026-12-21T14:30:00Z'),
      customerLabel: 'Consumidor Final',
      lines,
      totals,
      settlement,
    });
    expect(ticket).toContain('Sitto Comercio Demo S.A.');
    expect(ticket).toContain('80012345-0');
    expect(ticket).toContain('Liquidación IVA 10%');
    expect(ticket).toContain('Vuelto');
  });

  it('parsea CSV bancario paraguayo (; y DD/MM/YYYY y 1.450.000) y empareja contra libro', () => {
    const rawCsv = [
      'Fecha;Comprobante;Concepto;Débito;Crédito',
      '20/12/2026;SIP-1001;Cobro Cliente Chaco;0;1.450.000',
      '21/12/2026;COM-02;Comisión mantenimiento cuenta;25.000;0',
    ].join('\n');

    const lines = parseParaguayBankStatementCsv(rawCsv);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      date: '2026-12-20',
      reference: 'SIP-1001',
      debit: 0,
      credit: 1450000,
      opCode: 'SIPAP_IN',
    });
    expect(lines[1]).toMatchObject({
      date: '2026-12-21',
      reference: 'COM-02',
      debit: 25000,
      credit: 0,
      opCode: 'BANK_FEE',
    });

    const canonical = serializeParsedBankLinesToCanonicalCsv(lines);
    expect(canonical.startsWith('date,reference,memo,debit,credit,opCode')).toBe(true);

    const match = matchBankCsvLinesWithLedger(lines, [
      {
        id: 'L1',
        date: '2026-12-20',
        reference: 'SIP-1001',
        netAmount: 1450000,
        label: 'Recibo #1001',
      },
    ]);
    expect(match.matchedCount).toBe(1);
    expect(match.unmatchedCount).toBe(1);
    expect(match.results[0].matchReason).toBe('EXACT_REF_AND_AMOUNT');
  });

  it('mapea etiquetas funcionales de documentos ERP sin códigos técnicos crudos e incluye timbrado/recibo en ticket', () => {
    expect(getErpDocumentTypeLabel(13)).toBe('Factura de clientes');
    expect(getErpDocumentTypeLabel('13R')).toBe('Factura de reserva de clientes');
    expect(getErpDocumentTypeLabel(15)).toBe('Entrega / Remisión');
    expect(getErpDocumentTypeLabel(23)).toBe('Oferta de venta');
    expect(getErpDocumentTypeLabel(64)).toBe('Almacenes');
    expect(getErpDocumentTypeLabel(null)).toBe('Documento ERP');
    expect(getErpDocumentTypeLabel(13).toLowerCase()).not.toContain('objtype');

    const lines = [
      {
        itemId: '2',
        code: 'PRD-200',
        name: 'Resma A4 75g',
        unitPriceGrossPyg: 35000,
        quantity: 2,
        vatRate: 10 as const,
      },
    ];
    const totals = computePosCartTotals(lines);
    const settlement = computeMixedPaymentSettlement(totals.totalGrossPyg, {
      cardPyg: 70000,
    });
    const ticket = buildPosThermalTicket80mmText({
      companyName: 'Papelera Guaraní S.R.L.',
      companyRuc: '80055443-1',
      timbradoNumber: '16987654',
      receiptNumber: 'REC-00000012',
      registerCode: 'CAJA-001',
      voucherNumber: '001-001-0000042',
      issuedAt: new Date('2026-12-26T15:00:00Z'),
      customerLabel: 'Juan Pérez',
      customerDoc: '4123456-7',
      lines,
      totals,
      settlement,
      cardPyg: 70000,
    });
    expect(ticket).toContain('Timbrado: 16987654');
    expect(ticket).toContain('Recibo: REC-00000012');
    expect(ticket).toContain('Tarjeta:');
  });
});
