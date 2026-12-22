import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateOfflineSelfSignedCert } from '../sifen-crypto-vault';
import {
  generateSifenXmlDeV150,
  signAndFinalizeSifenDeV150,
  validateSifenDeXmlV150,
} from '../sifen-xmlgen-v150';
import { renderSifenKudeThermal80mmText } from '../sifen-kude-pdf';
import { SifenApiError, type SifenCanonicalDeInput } from '../sifen-shared';
import {
  buildRg90MarangatuCsv,
  canErpRolePerform,
  computeRg90PeriodSummary,
  evaluatePreMarangatuChecklist,
  verifyJournalEntryBalance,
} from '@/modules/finance/py-accountant-portal-domain';

function createBaseFeInput(overrides?: Partial<SifenCanonicalDeInput>): SifenCanonicalDeInput {
  return {
    environment: 'OFFLINE_VALIDATED',
    idCsc: '0001',
    csc: 'ABCD0000000000000000000000000000',
    header: {
      docTypeCode: 'FE',
      timbradoNumber: '16984512',
      timbradoValidFrom: '2026-01-01',
      establishmentCode: '001',
      emissionPointCode: '001',
      docNumber: '0000142',
      issueTimestamp: '2026-12-21T10:30:00',
      emissionType: 1,
    },
    operation: {
      tipTra: 1,
      tImp: 1,
      currencyCode: 'PYG',
      saleCondition: 'CONTADO',
      indPres: 1,
      paymentTypeCode: 1,
    },
    issuer: {
      ruc: '80012345-0',
      legalName: 'Sitto Demo Comercial S.A.',
      tradeName: 'Sitto Demo',
      tipCont: 2,
      tipReg: 3,
      address: 'Av. Mariscal López 1234',
      departmentCode: 0,
      departmentName: 'CAPITAL',
      districtName: 'ASUNCION',
      cityName: 'ASUNCION',
      phone: '021555123',
      email: 'facturacion@sittodemo.com.py',
      activityCode: '46900',
      activityDesc: 'Comercio al por mayor no especializado',
    },
    recipient: {
      natRec: 1,
      tiOpe: 1,
      tiContRec: 2,
      ruc: '80012345-0',
      name: 'Cliente MiPyme S.R.L.',
      address: 'Av. España 500',
    },
    items: [
      {
        lineNum: 1,
        itemCode: 'SKU-10',
        description: 'Servicio gravado 10%',
        sifenUomCode: '77',
        uomLabel: 'UNI',
        quantity: '1',
        unitPrice: '110000',
        taxRatePct: 10,
        iAfecIVA: 1,
        lineSubtotal: '100000',
        lineTax: '10000',
        lineTotal: '110000',
      },
    ],
    ...overrides,
  };
}

describe('Sprint E5 — SIFEN v150 Determinístico (OFFLINE_VALIDATED)', () => {
  const testCert = generateOfflineSelfSignedCert({
    commonName: '80012345-0 SITTO OFFLINE TEST',
    ruc: '80012345-0',
  });

  it('calcula exactamente iAfecIVA 1, 2, 3 y 4 (gravado parcial 30%) con ErpDecimal sin drift', () => {
    const input = createBaseFeInput({
      issuer: {
        ...createBaseFeInput().issuer,
        economicActivities: [
          { code: '46900', description: 'Comercio al por mayor' },
          { code: '62010', description: 'Desarrollo de software' },
        ],
      },
      items: [
        {
          lineNum: 1,
          itemCode: 'A-10',
          description: 'Producto IVA 10%',
          sifenUomCode: '77',
          uomLabel: 'UNI',
          quantity: '1',
          unitPrice: '110000',
          taxRatePct: 10,
          iAfecIVA: 1,
          lineSubtotal: '100000',
          lineTax: '10000',
          lineTotal: '110000',
        },
        {
          lineNum: 2,
          itemCode: 'A-5',
          description: 'Producto IVA 5%',
          sifenUomCode: '77',
          uomLabel: 'UNI',
          quantity: '1',
          unitPrice: '105000',
          taxRatePct: 5,
          iAfecIVA: 1,
          lineSubtotal: '100000',
          lineTax: '5000',
          lineTotal: '105000',
        },
        {
          lineNum: 3,
          itemCode: 'A-EXO',
          description: 'Bien exonerado Art. 83',
          sifenUomCode: '77',
          uomLabel: 'UNI',
          quantity: '1',
          unitPrice: '50000',
          taxRatePct: 0,
          iAfecIVA: 2,
          lineSubtotal: '50000',
          lineTax: '0',
          lineTotal: '50000',
        },
        {
          lineNum: 4,
          itemCode: 'A-EXE',
          description: 'Servicio exento',
          sifenUomCode: '77',
          uomLabel: 'UNI',
          quantity: '1',
          unitPrice: '40000',
          taxRatePct: 0,
          iAfecIVA: 3,
          lineSubtotal: '40000',
          lineTax: '0',
          lineTotal: '40000',
        },
        {
          lineNum: 5,
          itemCode: 'A-PARC',
          description: 'Operación gravada parcial 30%',
          sifenUomCode: '77',
          uomLabel: 'UNI',
          quantity: '1',
          unitPrice: '100000',
          taxRatePct: 10,
          iAfecIVA: 4,
          propIvaPct: 30,
          lineSubtotal: '0',
          lineTax: '0',
          lineTotal: '100000',
        },
      ],
    });

    const signed = signAndFinalizeSifenDeV150(input, testCert.certPem, testCert.keyPem, {
      runXmllint: false,
    });

    expect(signed.validationReport.ok).toBe(true);
    expect(signed.validationReport.checks.totalsBalanced).toBe(true);
    expect(signed.validationReport.checks.xmlDsigValid).toBe(true);
    expect(signed.validationReport.checks.qrHashValid).toBe(true);
    expect(signed.xmlSigned).toContain('<dSubExo>50000</dSubExo>');
    // Exento = 40000 (afec 3) + 70000 (parte exenta de afec 4) = 110000
    expect(signed.xmlSigned).toContain('<dSubExe>110000</dSubExe>');
    expect(signed.xmlSigned).toContain('<dBasExe>70000</dBasExe>');
    // Grav 10% = 110000 + 30000 = 140000
    expect(signed.xmlSigned).toContain('<dSub10>140000</dSub10>');
    expect(signed.xmlSigned).toContain('<dSub5>105000</dSub5>');
    expect(signed.xmlSigned).toContain('<dTotOpe>405000</dTotOpe>');
    // Múltiples gActEco
    expect(signed.xmlSigned.match(/<gActEco>/g)?.length).toBe(2);
    expect(signed.xmlSigned).toContain('<cActEco>62010</cActEco>');
  });

  it('soporta pagos mixtos gPaConEIni y rechaza descuadre de 1 Gs', () => {
    const okInput = createBaseFeInput({
      operation: {
        tipTra: 1,
        tImp: 1,
        currencyCode: 'PYG',
        saleCondition: 'CONTADO',
        payments: [
          { paymentTypeCode: 1, amount: '50000' }, // Efectivo
          { paymentTypeCode: 5, amount: '40000' }, // Transferencia/SIPAP
          { paymentTypeCode: 3, amount: '20000' }, // Tarjeta crédito
        ],
      },
    });
    const gen = generateSifenXmlDeV150(okInput);
    expect(gen.xmlUnsigned.match(/<gPaConEIni>/g)?.length).toBe(3);

    const badInput = createBaseFeInput({
      operation: {
        tipTra: 1,
        tImp: 1,
        currencyCode: 'PYG',
        saleCondition: 'CONTADO',
        payments: [
          { paymentTypeCode: 1, amount: '50000' },
          { paymentTypeCode: 5, amount: '59999' },
        ],
      },
    });
    expect(() => generateSifenXmlDeV150(badInput)).toThrow(SifenApiError);
    try {
      generateSifenXmlDeV150(badInput);
    } catch (err) {
      expect((err as SifenApiError).code).toBe('SIFEN_PAYMENT_TOTAL_MISMATCH');
    }
  });

  it('soporta crédito en cuotas gCuotas (iCondCred=2) y exige coincidencia exacta', () => {
    const okCredit = createBaseFeInput({
      items: [
        {
          lineNum: 1,
          itemCode: 'CRED-1',
          description: 'Equipo en 3 cuotas',
          sifenUomCode: '77',
          uomLabel: 'UNI',
          quantity: '1',
          unitPrice: '330000',
          taxRatePct: 10,
          iAfecIVA: 1,
          lineSubtotal: '300000',
          lineTax: '30000',
          lineTotal: '330000',
        },
      ],
      operation: {
        tipTra: 1,
        tImp: 1,
        currencyCode: 'PYG',
        saleCondition: 'CREDITO',
        installments: [
          { amount: '110000', dueDate: '2027-01-21' },
          { amount: '110000', dueDate: '2027-02-21' },
          { amount: '110000', dueDate: '2027-03-21' },
        ],
      },
    });
    const gen = generateSifenXmlDeV150(okCredit);
    expect(gen.xmlUnsigned).toContain('<iCondCred>2</iCondCred>');
    expect(gen.xmlUnsigned.match(/<gCuotas>/g)?.length).toBe(3);

    const badCredit = createBaseFeInput({
      operation: {
        tipTra: 1,
        tImp: 1,
        currencyCode: 'PYG',
        saleCondition: 'CREDITO',
        installments: [{ amount: '100000', dueDate: '2027-01-21' }],
      },
    });
    expect(() => generateSifenXmlDeV150(badCredit)).toThrow(/no coincide/i);
  });

  it('exige gCamDEAsoc obligatorio y CDC de 44 dígitos en NCE/NDE', () => {
    const nceMissing = createBaseFeInput({
      header: {
        ...createBaseFeInput().header,
        docTypeCode: 'NCE',
      },
    });
    try {
      generateSifenXmlDeV150(nceMissing);
      throw new Error('Debía lanzar error');
    } catch (err) {
      expect((err as SifenApiError).code).toBe('SIFEN_ASSOCIATED_DE_REQUIRED');
    }

    const nceBadCdc = createBaseFeInput({
      header: {
        ...createBaseFeInput().header,
        docTypeCode: 'NDE',
      },
      associatedDe: {
        iTipDocAso: 1,
        dCdCDERef: '12345',
      },
    });
    try {
      generateSifenXmlDeV150(nceBadCdc);
      throw new Error('Debía lanzar error');
    } catch (err) {
      expect((err as SifenApiError).code).toBe('SIFEN_INVALID_ASSOCIATED_CDC');
    }

    const validCdc = '01800123450001001000014222026122110000000014';
    const nceOk = createBaseFeInput({
      header: {
        ...createBaseFeInput().header,
        docTypeCode: 'NCE',
      },
      associatedDe: {
        iTipDocAso: 1,
        dCdCDERef: validCdc,
      },
    });
    const signed = signAndFinalizeSifenDeV150(nceOk, testCert.certPem, testCert.keyPem, {
      runXmllint: false,
    });
    expect(signed.validationReport.ok).toBe(true);
    expect(signed.xmlSigned).toContain(`<dCdCDERef>${validCdc}</dCdCDERef>`);
  });

  it('rechaza código de departamento emisor fuera de rango DNIT (0..18)', () => {
    const badDept = createBaseFeInput({
      issuer: {
        ...createBaseFeInput().issuer,
        departmentCode: 99,
      },
    });
    try {
      generateSifenXmlDeV150(badDept);
      throw new Error('Debía lanzar error');
    } catch (err) {
      expect((err as SifenApiError).code).toBe('SIFEN_INVALID_DEPARTMENT_CODE');
    }
  });

  it('renderiza KuDE térmico 80mm con aviso OFFLINE_VALIDATED, CDC agrupado y QR', () => {
    const cdc = '01800123450001001000014222026122110000000014';
    const ticket = renderSifenKudeThermal80mmText({
      docTypeCode: 'FE',
      environment: 'OFFLINE_VALIDATED',
      timbradoNumber: '16984512',
      timbradoValidFrom: '2026-01-01',
      voucherNumber: '001-001-0000142',
      issueTimestamp: '2026-12-21T10:30:00',
      cdc44: cdc,
      qrUrl: 'https://ekuatia.set.gov.py/consultas-test/qr?nVersion=150&Id=' + cdc,
      digestValue: 'ABC123',
      status: 'SIGNED_OFFLINE',
      issuerName: 'Sitto Demo Comercial S.A.',
      issuerRuc: '80012345-0',
      issuerAddress: 'Av. Mariscal López 1234',
      recipientTaxId: '80012345-0',
      recipientName: 'Cliente MiPyme S.R.L.',
      currencyCode: 'PYG',
      saleCondition: 'CONTADO',
      gravado10Lc: '100000',
      iva10Lc: '10000',
      gravado5Lc: '0',
      iva5Lc: '0',
      exentoLc: '0',
      totalOpeLc: '110000',
      totalIvaLc: '10000',
      lines: [
        {
          itemCode: 'SKU-10',
          description: 'Servicio gravado',
          uomLabel: 'UNI',
          quantity: '1',
          unitPrice: '110000',
          taxRatePct: 10,
          lineTotal: '110000',
        },
      ],
    });
    expect(ticket).toContain('MODO OFFLINE VALIDADO');
    expect(ticket).toContain('SIN TRANSMISION DNIT');
    expect(ticket).toContain('0180 0123 4500 0100');
    expect(ticket).toContain('ekuatia.set.gov.py/consultas');
    expect(ticket).toContain('TOTAL IVA:');
  });
});

describe('Sprint E5 — Core Contable, RBAC Paraguay y RG 90', () => {
  it('verifica partida doble con precisión ErpDecimal y rechaza descuadres mínimos', () => {
    const ok = verifyJournalEntryBalance([
      { accountCode: '1.1.1.01', debit: '110000.00', credit: '0' },
      { accountCode: '4.1.1.01', debit: '0', credit: '100000.00' },
      { accountCode: '2.1.3.01', debit: '0', credit: '10000.00' },
    ]);
    expect(ok.balanced).toBe(true);
    expect(ok.diff).toBe('0.00');

    const bad = verifyJournalEntryBalance([
      { accountCode: '1.1.1.01', debit: '100.00', credit: '0' },
      { accountCode: '4.1.1.01', debit: '0', credit: '99.99' },
    ]);
    expect(bad.balanced).toBe(false);
    expect(bad.diff).toBe('0.01');

    const single = verifyJournalEntryBalance([
      { accountCode: '1.1.1.01', debit: '0', credit: '0' },
    ]);
    expect(single.balanced).toBe(false);
  });

  it('aplica matriz RBAC Paraguay para EXTERNAL_ACCOUNTANT y CASHIER_POS', () => {
    expect(canErpRolePerform('EXTERNAL_ACCOUNTANT', 'erp:accounting:read')).toBe(true);
    expect(canErpRolePerform('EXTERNAL_ACCOUNTANT', 'erp:rg90:export')).toBe(true);
    expect(canErpRolePerform('EXTERNAL_ACCOUNTANT', 'erp:sifen:monitor')).toBe(true);
    expect(canErpRolePerform('EXTERNAL_ACCOUNTANT', 'erp:pos:operate')).toBe(false);
    expect(canErpRolePerform('EXTERNAL_ACCOUNTANT', 'crm:pipeline:write')).toBe(false);
    expect(canErpRolePerform('EXTERNAL_ACCOUNTANT', 'erp:settings:manage')).toBe(false);

    expect(canErpRolePerform('CASHIER_POS', 'erp:pos:operate')).toBe(true);
    expect(canErpRolePerform('CASHIER_POS', 'erp:accounting:close')).toBe(false);
  });

  it('evalúa checklist Pre-Marangatu detectando RUC inválido, timbrado vencido y asiento descuadrado', () => {
    const res = evaluatePreMarangatuChecklist({
      period: '2026-12',
      entries: [
        {
          id: '1',
          bookType: 'VENTAS',
          docType: 'RUC',
          taxId: '80012345-9', // DV inválido
          partnerName: 'Cliente Error',
          voucherType: 'FACTURA',
          issueDate: '2026-12-05',
          timbradoNumber: '16984512',
          voucherNumber: '001-001-0000001',
          exemptAmount: '0',
          taxable5Amount: '0',
          iva5Amount: '0',
          taxable10Amount: '100000',
          iva10Amount: '10000',
          condition: 'CONTADO',
        },
      ],
      timbrados: [
        {
          timbradoNumber: '16984512',
          validFrom: '2025-01-01',
          validTo: '2026-11-30',
          active: true,
        },
      ],
      journalEntries: [
        {
          entryCode: 'AST-BAD',
          lines: [
            { accountCode: '1.1.1', debit: '100', credit: '0' },
            { accountCode: '4.1.1', debit: '0', credit: '90' },
          ],
        },
      ],
      unpostedPurchasesCount: 2,
    });

    expect(res.readyForMarangatu).toBe(false);
    expect(res.blockersCount).toBe(3);
    expect(res.warningsCount).toBe(1);
    expect(res.invalidTaxIds.length).toBe(1);
    expect(res.expiredTimbrados.length).toBe(1);
    expect(res.unbalancedJournals.length).toBe(1);
  });

  it('valida un cierre fiscal sano con RUCs Módulo 11 válidos y asientos balanceados', () => {
    const check = evaluatePreMarangatuChecklist({
      period: '2026-12',
      entries: [
        {
          id: 't1',
          bookType: 'VENTAS',
          docType: 'RUC',
          taxId: '80012345-0',
          partnerName: 'Distribuidora Guaraní S.A.',
          voucherType: 'FACTURA',
          issueDate: '2026-12-03',
          timbradoNumber: '16984512',
          voucherNumber: '001-001-0000142',
          exemptAmount: '0',
          taxable5Amount: '0',
          iva5Amount: '0',
          taxable10Amount: '15000000',
          iva10Amount: '1500000',
          condition: 'CONTADO',
        },
        {
          id: 't2',
          bookType: 'COMPRAS',
          docType: 'RUC',
          taxId: '80098765-9',
          partnerName: 'Comercial del Este S.R.L.',
          voucherType: 'FACTURA',
          issueDate: '2026-12-07',
          timbradoNumber: '15887766',
          voucherNumber: '001-002-0000920',
          exemptAmount: '0',
          taxable5Amount: '6000000',
          iva5Amount: '300000',
          taxable10Amount: '0',
          iva10Amount: '0',
          condition: 'CONTADO',
        },
      ],
      timbrados: [
        {
          timbradoNumber: '16984512',
          validFrom: '2026-01-01',
          validTo: '2027-12-31',
          active: true,
        },
      ],
      journalEntries: [
        {
          entryCode: 'AST-001',
          lines: [
            { accountCode: '1.1.1.01', debit: '16500000', credit: '0' },
            { accountCode: '4.1.1.01', debit: '0', credit: '15000000' },
            { accountCode: '2.1.3.01', debit: '0', credit: '1500000' },
          ],
        },
      ],
      unpostedPurchasesCount: 0,
    });
    expect(check.invalidTaxIds).toEqual([]);
    expect(check.expiredTimbrados).toEqual([]);
    expect(check.unbalancedJournals).toEqual([]);
    expect(check.readyForMarangatu).toBe(true);
  });

  it('suma RG 90 y genera CSV Marangatu sanitizado contra formula injection', () => {
    const rows = [
      {
        id: 'v1',
        bookType: 'VENTAS' as const,
        docType: 'RUC' as const,
        taxId: '80012345-0',
        partnerName: '=HYPERLINK("bad")',
        voucherType: 'FACTURA' as const,
        issueDate: '2026-12-10',
        timbradoNumber: '16984512',
        voucherNumber: '001-001-0000100',
        exemptAmount: '0',
        taxable5Amount: '0',
        iva5Amount: '0',
        taxable10Amount: '1000000',
        iva10Amount: '100000',
        condition: 'CONTADO' as const,
      },
      {
        id: 'c1',
        bookType: 'COMPRAS' as const,
        docType: 'RUC' as const,
        taxId: '80012345-0',
        partnerName: 'Proveedor Local',
        voucherType: 'FACTURA' as const,
        issueDate: '2026-12-11',
        timbradoNumber: '15000001',
        voucherNumber: '001-001-0000200',
        exemptAmount: '0',
        taxable5Amount: '200000',
        iva5Amount: '10000',
        taxable10Amount: '0',
        iva10Amount: '0',
        condition: 'CREDITO' as const,
      },
    ];

    const summary = computeRg90PeriodSummary(rows);
    expect(summary.ivaDebitTotal).toBe('100000');
    expect(summary.ivaCreditTotal).toBe('10000');
    expect(summary.netIvaPayable).toBe('90000');
    expect(summary.netPosition).toBe('PAYABLE');

    const csv = buildRg90MarangatuCsv(rows, 'VENTAS');
    expect(csv.split('\n').length).toBe(2);
    expect(csv).toContain("'=HYPERLINK(\"bad\")");
  });

  it('cumple INV-01: sin imports cruzados hacia workspaces ni connect', () => {
    const files = [
      'src/modules/sifen/sifen-xmlgen-v150.ts',
      'src/modules/sifen/sifen-kude-pdf.ts',
      'src/modules/finance/py-accountant-portal-domain.ts',
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      expect(content).not.toMatch(/from\s+['"]@\/(?:modules\/)?(?:workspaces|connect)/);
    }
  });
});
