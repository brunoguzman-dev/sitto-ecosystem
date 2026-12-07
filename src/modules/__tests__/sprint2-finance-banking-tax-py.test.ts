import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  calculateIreAdvances2026,
  computeIreResimpleTax2026,
  computeIreSimpleTax2026,
  getDnitDueDateForPeriod,
  getDnitPerpetualDueDay,
  getForm120DueDate,
  PY_BANKS_CATALOG_2026,
  PY_FIXED_ASSET_DEPRECIATION_TABLE,
  validateParaguayCheckDates,
} from '@/lib/paraguay-catalog-2026';
import { Mod08BankingPgService } from '@/modules/banking/mod08-postgres.service';
import { Mod02FixedAssetsPgService } from '@/modules/finance/mod02-fixed-assets.service';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod02PyTaxPgService } from '@/modules/finance/mod02-py-tax.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod06PurchasingPgService } from '@/modules/purchasing/mod06-postgres.service';

const MOD02_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let pool: Pool;
let finance: Mod02FinancePgService;
let fa: Mod02FixedAssetsPgService;
let taxPy: Mod02PyTaxPgService;
let banking: Mod08BankingPgService;
let bpSvc: Mod07BpPgService;
let purSvc: Mod06PurchasingPgService;

const tag = Date.now().toString(36).toUpperCase();

beforeAll(() => {
  pool = new Pool({ connectionString: MOD02_URL, max: 3 });
  finance = new Mod02FinancePgService(pool);
  fa = new Mod02FixedAssetsPgService(finance, pool);
  taxPy = new Mod02PyTaxPgService(pool);
  banking = new Mod08BankingPgService(pool);
  bpSvc = new Mod07BpPgService(pool);
  purSvc = new Mod06PurchasingPgService(pool);
});

afterAll(async () => {
  await pool.end();
});

async function createIsolatedPyCompany(
  suffix: string,
  options?: { taxId?: string; entityType?: string; taxRegime?: string }
): Promise<Mod02Context> {
  const created = await finance.createFinanceCompany({
    companyCode: `SP2-${suffix}-${tag}`,
    legalName: `Empresa Sprint 2 ${suffix} S.A.`,
    taxId: options?.taxId ?? '80045120-1',
    pyLegalEntityType: options?.entityType ?? 'SA',
    pyTaxRegime: options?.taxRegime ?? 'IRE_GENERAL',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: created.companyId,
    userId: created.adminUserId,
    branchId: created.mainBranchId,
  };
  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-01-01', '7550');

  // Asegurar año fiscal 2025 abierto para probar aislamiento estricto de fechas
  await withMod02CompanyTx(pool, ctx, async (client) => {
    for (const [m, lastD] of [
      [11, 30],
      [12, 31],
    ] as const) {
      const mm = String(m).padStart(2, '0');
      await client.query(
        `INSERT INTO adm_posting_periods (
           company_id, period_code, fiscal_year, posting_date_from, posting_date_to, period_status
         ) VALUES ($1, $2, 2025, $3::DATE, $4::DATE, 'UNLOCKED')
         ON CONFLICT (company_id, period_code) DO NOTHING`,
        [ctx.companyId, `2025-${mm}`, `2025-${mm}-01`, `2025-${mm}-${lastD}`]
      );
    }
  });
  return ctx;
}

describe('Sprint 2 — Contabilidad, Finanzas, Activos Fijos, Bancos y Tributación Paraguay 2026', () => {
  it('1. Valida normativa DNIT 2026: calendario perpetuo, anticipos IRE, Simple/Resimple, activos y Ley 805 cheques', () => {
    expect(getDnitPerpetualDueDay('80045120-1')).toBe(7);
    expect(getDnitPerpetualDueDay('80000009-9')).toBe(25);
    // 2026-02-07 es sábado -> se traslada al lunes 2026-02-09
    expect(getDnitDueDateForPeriod('80045120-1', 2026, 2)).toBe('2026-02-09');
    expect(getForm120DueDate('80045120-1', 2026, 1)).toBe('2026-02-09');
    expect(getForm120DueDate('80045120-1', 2026, 12)).toBe('2027-01-07');

    // Anticipos IRE: <= 10.000.000 exonerado; > 10.000.000 4 cuotas en may/jul/sep/nov
    const exempt = calculateIreAdvances2026(10_000_000, '80045120-1', 2026);
    expect(exempt.exempt).toBe(true);
    expect(exempt.installments).toHaveLength(0);

    const taxable = calculateIreAdvances2026(20_000_000, '80045120-1', 2026);
    expect(taxable.exempt).toBe(false);
    expect(taxable.installments.map((i) => i.month)).toEqual([5, 7, 9, 11]);
    expect(taxable.installments.reduce((acc, i) => acc + i.amountPyg, 0)).toBe(20_000_000);

    // IRE Simple: menor entre renta neta real vs 30% presunta
    const simplePresumed = computeIreSimpleTax2026(500_000_000, 100_000_000);
    expect(simplePresumed.methodUsed).toBe('PRESUNTA_30');
    expect(simplePresumed.taxableBasePyg).toBe(150_000_000);
    expect(simplePresumed.ireTaxPyg).toBe(15_000_000);

    const simpleReal = computeIreSimpleTax2026(500_000_000, 420_000_000);
    expect(simpleReal.methodUsed).toBe('REAL');
    expect(simpleReal.taxableBasePyg).toBe(80_000_000);
    expect(simpleReal.ireTaxPyg).toBe(8_000_000);

    // IRE Resimple tramos
    expect(computeIreResimpleTax2026(35_000_000).quarterlyFeePyg).toBe(120_000);
    expect(computeIreResimpleTax2026(85_000_000).exceedsLimit).toBe(true);

    // Tabla activos Decreto 3.182/2019 y bancos BCP
    expect(PY_FIXED_ASSET_DEPRECIATION_TABLE.find((c) => c.code === 'EQUIPOS_INF')?.usefulLifeMonths).toBe(24);
    expect(PY_BANKS_CATALOG_2026).toHaveLength(14);

    // Cheques Ley 805/96 & 3.711/09
    const badCheck = validateParaguayCheckDates('2026-01-01', '2027-02-01', '2026-01-01');
    expect(badCheck.valid).toBe(false);
    expect(badCheck.defermentDays).toBeGreaterThan(360);

    const okDeferred = validateParaguayCheckDates('2026-11-01', '2026-11-30', '2026-11-01');
    expect(okDeferred.valid).toBe(true);
    expect(okDeferred.isPostdated).toBe(true);
    expect(okDeferred.presentationDeadline).toBe('2026-12-30');
  });

  it('2. Aísla períodos en informes financieros (Sumas y Saldos, Balance, ER, NIC 7 y Diario Legal) y valida tope 20% VR Activos', async () => {
    const ctx = await createIsolatedPyCompany('REP');

    // Asiento en 2025 NO debe filtrarse a los movimientos del período 2026 en ER ni Debe/Haber 2026
    await finance.postJournalEntry(ctx, {
      postingDate: '2025-12-15',
      memo: 'Aporte Capital Social Inicial 2025',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '50000000' },
        { accountCode: '3.1.01.001', creditLC: '50000000' },
      ],
    });

    // Operaciones 2026: Venta 11.000.000 (10M + 1M IVA), Costo 4.000.000, Compra activo fijo 6.000.000
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-11-10',
      memo: 'Venta Mercaderías IVA 10%',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '11000000' },
        { accountCode: '4.1.01.001', creditLC: '10000000' },
        { accountCode: '2.1.05.001', creditLC: '1000000' },
      ],
    });
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-11-10',
      memo: 'Costo de Venta + Gasto Operativo',
      lines: [
        { accountCode: '5.1.01.001', debitLC: '4000000' },
        { accountCode: '1.1.04.001', creditLC: '4000000' },
      ],
    });
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-11-12',
      memo: 'Compra Contado Equipo Informático',
      lines: [
        { accountCode: '1.2.01.002', debitLC: '6000000' },
        { accountCode: '1.1.01.001', creditLC: '6000000' },
      ],
    });

    // Sumas y Saldos 2026: apertura 50M en Caja/Capital, movimientos 2026 solo sumaron 21M
    const tb = await finance.generateFinancialReport(ctx, {
      reportType: 'TRIAL_BALANCE',
      fromDate: '2026-01-01',
      toDate: '2026-11-30',
    });
    expect(tb.summary.isBalanced).toBe('true');
    expect(Number(tb.summary.totalDebitLc)).toBe(21_000_000);
    expect(Number(tb.summary.totalCreditLc)).toBe(21_000_000);

    // Balance General cuadrado: Activo = Pasivo + Patrimonio + Resultado del ejercicio
    const bs = await finance.generateFinancialReport(ctx, {
      reportType: 'BALANCE_SHEET',
      fromDate: '2026-01-01',
      toDate: '2026-11-30',
    });
    expect(bs.summary.equationBalanced).toBe('true');
    expect(Number(bs.summary.assetsTotalLc)).toBe(Number(bs.summary.liabilitiesPlusEquityLc));
    expect(Number(bs.summary.currentPeriodNetIncomeLc)).toBe(6_000_000);

    // Estado de Resultados 2026: Ingresos 10M - Costo 4M = 6M; IRE estimado 10% = 600k
    const pnl = await finance.generateFinancialReport(ctx, {
      reportType: 'PROFIT_AND_LOSS',
      fromDate: '2026-01-01',
      toDate: '2026-11-30',
    });
    expect(Number(pnl.summary.grossRevenueLc)).toBe(10_000_000);
    expect(Number(pnl.summary.netIncomeBeforeTaxLc)).toBe(6_000_000);
    expect(Number(pnl.summary.estimatedIre10Lc)).toBe(600_000);

    // Flujo de Efectivo NIC 7: Inicio 50M + Oper +11M + Inv -6M = Cierre 55M
    const cf = await finance.generateFinancialReport(ctx, {
      reportType: 'CASH_FLOW_STATEMENT',
      fromDate: '2026-01-01',
      toDate: '2026-11-30',
    });
    expect(cf.summary.reconciled).toBe('true');
    expect(Number(cf.summary.openingCashLc)).toBe(50_000_000);
    expect(Number(cf.summary.operatingNetLc)).toBe(11_000_000);
    expect(Number(cf.summary.investingNetLc)).toBe(-6_000_000);
    expect(Number(cf.summary.endingCashLc)).toBe(55_000_000);

    // Diario Legal Ley 1034/83
    const diario = await finance.generateFinancialReport(ctx, {
      reportType: 'DIARIO_LEGAL',
      fromDate: '2026-01-01',
      toDate: '2026-11-30',
    });
    expect(diario.summary.isBalanced).toBe('true');
    expect(Number(diario.summary.entryCount)).toBe(3);

    // Activos Fijos Paraguay: seeding + tope 20% VR + RG 77
    const seededFa = await fa.seedParaguayFixedAssetClasses(ctx);
    expect(seededFa.seededCount).toBe(PY_FIXED_ASSET_DEPRECIATION_TABLE.length);

    await expect(
      fa.createAssetClass(ctx, {
        code: 'INVALID_VR',
        name: 'VR Ilegal 25%',
        areas: [
          {
            areaCode: 'IFRS_MAIN',
            acctDetCode: 'AF_1201001',
            depTypeCode: 'LINEAL_PY',
            usefulLifeMonths: 60,
            salvageValuePct: '25',
          },
        ],
      })
    ).rejects.toMatchObject({ code: 'FA_SALVAGE_EXCEEDS_PY_LIMIT', statusCode: 422 });

    const rg77 = await fa.getRg77DepreciationSchedule(ctx, 2026);
    expect(rg77.legalReference).toContain('RG N.° 77/2020');
  });

  it('3. Ejecuta Tributación PY 2026 completa (RG 90, Retenciones, Form. 120 IVA + asiento, IRE 500/501/502, IDU 525) con RLS multiempresa', async () => {
    const ctx = await createIsolatedPyCompany('TAX', { taxId: '80045120-1', taxRegime: 'IRE_GENERAL' });
    const ctxOther = await createIsolatedPyCompany('OTHER', { taxId: '80098765-9', taxRegime: 'IRE_GENERAL' });

    // Asiento comercial + IVA en Noviembre 2026 (Débito 1.500.000, Crédito 400.000, Ingreso neto 15M, Gasto 4M)
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-11-10',
      memo: 'Factura Venta Gravada 10%',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '16500000' },
        { accountCode: '4.1.01.001', creditLC: '15000000' },
        { accountCode: '2.1.05.001', creditLC: '1500000' },
      ],
    });
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-11-14',
      memo: 'Compra Servicios IVA 10%',
      lines: [
        { accountCode: '6.1.01.001', debitLC: '4000000' },
        { accountCode: '1.1.05.001', debitLC: '400000' },
        { accountCode: '1.1.01.001', creditLC: '4400000' },
      ],
    });

    // RG 90 registro + sanitización contra inyección de fórmulas en exportación CSV
    await taxPy.registerRg90Entry(ctx, {
      bookType: 'VENTAS',
      idTypeCode: '11',
      counterpartyTaxId: '80012345-0',
      counterpartyName: '=CMD|CALC Cliente Prueba',
      issueDate: '2026-11-10',
      timbradoNumber: '16842519',
      voucherNumber: '001-001-0000001',
      gravado10Lc: '15000000',
      iva10Lc: '1500000',
      totalLc: '16500000',
    });
    const rgCsv = await taxPy.exportRg90(ctx, { year: 2026, month: 11, format: 'CSV' });
    expect(rgCsv.content).toContain('"\'=CMD|CALC Cliente Prueba"');

    // Comprobante de Retención IVA Sufrida 30% de 1.000.000 IVA = 300.000 Gs.
    const whtIva = await taxPy.createWhtCertificate(ctx, {
      direction: 'SUFRIDA',
      certificateNumber: `RET-IVA-${tag}`,
      issueDate: '2026-11-15',
      bpTaxId: '80012345-0',
      bpName: 'Gran Contribuyente Retenedor S.A.',
      taxType: 'IVA',
      whtCode: 'RET-IVA-30',
      baseAmountLc: '1000000',
      ratePct: 30,
      postJournalEntry: true,
    });
    expect(Number(whtIva.retainedAmountLc)).toBe(300_000);

    // Liquidación Form. 120 IVA: Débito 1.500k - Crédito 400k - Retención Sufrida 300k = A pagar 800k
    const f120 = await taxPy.computeForm120Iva(ctx, {
      year: 2026,
      month: 11,
      persist: true,
      postLiquidationJe: true,
    });
    expect(f120.status).toBe('FILED_LOCAL');
    expect(Number(f120.ivaDebit10Lc)).toBe(1_500_000);
    expect(Number(f120.ivaCredit10Lc)).toBe(400_000);
    expect(Number(f120.whtSufferedIvaLc)).toBe(300_000);
    expect(Number(f120.taxPayableLc)).toBe(800_000);
    expect(f120.journalEntryId).toBeGreaterThan(0);

    // Verificar saldos de liquidación IVA en Mayor
    const coaAfterF120 = await finance.listChartOfAccountsTree(ctx);
    const bal = (code: string) => Number(coaAfterF120.find((a) => a.accountCode === code)?.balanceLc ?? 0);
    expect(bal('2.1.05.001')).toBe(0);
    expect(bal('1.1.05.001')).toBe(0);
    expect(bal('1.1.05.003')).toBe(0);
    expect(bal('2.1.05.003')).toBe(-800_000); // Pasivo IVA a Pagar

    // IRE Anual: Utilidad 11.000.000 -> IRE 10% = 1.100.000 (exonerado de anticipos 2027 por <= 10M)
    const ire = await taxPy.computeIreAnnual(ctx, { fiscalYear: 2026, persist: true });
    expect(ire.formCode).toBe('FORM_500_IRE_GENERAL');
    expect(Number(ire.determinedTaxLc)).toBe(1_100_000);
    expect(ire.nextYearAdvances.exempt).toBe(true);

    // IDU 8% residente y 15% extranjero
    const iduRes = await taxPy.computeIduDistribution(ctx, {
      distributionDate: '2026-11-20',
      grossDividendLc: '10000000',
      beneficiaryType: 'RESIDENT',
      beneficiaryName: 'Socio Local',
      beneficiaryTaxId: '4512980',
      certificateNumber: `IDU-${tag}`,
      postJournalEntry: true,
    });
    expect(Number(iduRes.iduTaxWithheldLc)).toBe(800_000);
    expect(Number(iduRes.netDividendPaidLc)).toBe(9_200_000);

    // Aislamiento RLS estricto: otra sociedad no ve declaraciones, RG 90 ni retenciones
    const otherOv = await taxPy.getTaxOverviewAndCalendar(ctxOther, 2026, 11);
    expect(otherOv.declarations).toHaveLength(0);
    expect(otherOv.whtCertificates).toHaveLength(0);
    expect(otherOv.rg90Export.rows).toHaveLength(0);
  });

  it('4. Endurece Bancos Paraguay: 14 bancos BCP/SIPAP, plazos legales Ley 805/96 en cheques y lote SIPAP/SPI CSV', async () => {
    const ctx = await createIsolatedPyCompany('BNK', { taxId: '80045120-1' });
    await purSvc.ensureCompanyPurchasingBootstrapped(ctx);
    const seededBanks = await banking.seedParaguayBanksCatalog(ctx);
    expect(seededBanks.banks.length).toBeGreaterThanOrEqual(14);
    expect(seededBanks.banks.some((b) => b.bankCode === 'BNF-PY' && b.sipapCode === '001')).toBe(true);

    const bnf = seededBanks.banks.find((b) => b.bankCode === 'BNF-PY')!;
    const hb = await banking.createHouseBankAccount(ctx, {
      bankId: bnf.bankId,
      accountNumber: '100-998877',
      accountName: 'Cuenta Corriente BNF PYG',
      accountType: 'CORRIENTE',
      aliasSpi: 'sitto@bnf.py',
      currencyCode: 'PYG',
      glAccountCode: '1.1.01.001',
      glInterimAccountCode: '2.1.01.050',
      nextCheckNum: 5001,
    });
    expect(hb.aliasSpi).toBe('sitto@bnf.py');

    const cust = await bpSvc.createBusinessPartner(ctx, {
      bpCode: `C-CHK-${tag}`,
      bpType: 'CUSTOMER',
      bpName: 'Cliente Cheque Legal',
      taxId: '80077412-4',
    });

    // Cheque diferido > 360 días DEBE ser rechazado (Ley 805/96 & Ley 3.711/09)
    await expect(
      banking.createIncomingPayment(ctx, {
        paymentTargetType: 'CUSTOMER',
        bpId: cust.bpId,
        postingDate: '2026-11-10',
        checks: [
          {
            checkNumber: 'BAD-361',
            bankCode: 'BNF-PY',
            issueDate: '2026-11-10',
            dueDate: '2027-11-12',
            checkSumDoc: '500000',
          },
        ],
      })
    ).rejects.toMatchObject({ code: 'BNK_CHECK_LEGAL_DATE_INVALID', statusCode: 422 });

    // Cheque diferido a 20 días persiste isPostdated=true y presentationDeadline = +30d
    const goodChkPmt = await banking.createIncomingPayment(ctx, {
      paymentTargetType: 'CUSTOMER',
      bpId: cust.bpId,
      postingDate: '2026-11-10',
      checks: [
        {
          checkNumber: 'OK-D20',
          bankCode: 'BNF-PY',
          issueDate: '2026-11-10',
          dueDate: '2026-11-30',
          checkSumDoc: '500000',
        },
      ],
    });
    expect(goodChkPmt.receivedChecks[0].isPostdated).toBe(true);
    expect(goodChkPmt.receivedChecks[0].presentationDeadline).toBe('2026-12-30');

    // Asistente de Pagos: generar XML ISO 20022 y lote CSV SIPAP/SPI
    const vend = await bpSvc.createBusinessPartner(ctx, {
      bpCode: `V-SPI-${tag}`,
      bpType: 'VENDOR',
      bpName: 'Proveedor SIPAP S.A.',
      taxId: '80112233-3',
    });
    await purSvc.createInvoice(ctx, {
      bpId: vend.bpId,
      docType: 'SERVICE',
      postingDate: '2026-11-05',
      dueDate: '2026-11-15',
      lines: [{ description: 'Logística SPI', quantity: '1', unitPriceFc: '750000', taxCode: 'EXENTO' }],
    });

    const rec = await banking.recommendPaymentWizard(ctx, {
      runName: `SPI-${tag}`,
      direction: 'OUTGOING',
      paymentDate: '2026-11-20',
      dueDateTo: '2026-11-30',
      bpIds: [vend.bpId],
    });
    expect(rec.lines.some((l) => l.isIncluded)).toBe(true);
    await banking.executePaymentWizard(ctx, rec.runId);

    const xmlFile = await banking.getPaymentWizardBankFile(ctx, rec.runId, 'ISO20022');
    expect(xmlFile.filename).toContain('.xml');
    expect(xmlFile.content).toContain('pain.001.001.09');

    const sipapCsv = await banking.getPaymentWizardBankFile(ctx, rec.runId, 'SIPAP_CSV');
    expect(sipapCsv.filename).toBe(`sipap-spi-run-${rec.runId}.csv`);
    expect(sipapCsv.content).toContain('BENEFICIARIO_RUC_CI');
    expect(sipapCsv.content).toContain('80112233-3');
    expect(sipapCsv.content).toContain('750000');
  });
});
