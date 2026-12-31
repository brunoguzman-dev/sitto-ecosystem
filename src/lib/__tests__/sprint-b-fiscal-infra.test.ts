import { describe, expect, it, vi, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  clearSharedPgPoolRegistryForTests,
  getSharedPgPool,
  getSharedPgPoolRegistryStats,
  normalizePoolCacheKey,
} from '@/lib/pg-pool-registry';
import {
  computeRequestPayloadHash,
  extractIdempotencyKey,
} from '@/modules/shared/erp-idempotency';
import { normalizePosInvoiceBuyer } from '@/modules/sales/pos-agile-domain';
import { computePosCashReport } from '@/modules/sales/pos-agile-domain';
import {
  assertSifenEnvironmentAllowed,
  resolveConfiguredFiscalMode,
} from '@/modules/sifen/sifen-shared';
import { encryptVaultSecret } from '@/modules/sifen/sifen-crypto-vault';
import {
  computeParaguayAutofactura2026,
  computeParaguayImportClearance2026,
  computeParaguayPayrollSlip2026,
  computeParaguayRucDv,
} from '@/lib/paraguay-catalog-2026';
import {
  matchBankCsvLinesWithLedger,
  parseParaguayBankStatementCsv,
} from '@/modules/banking/py-bank-csv-domain';
import {
  buildTopupSupportMailtoUrl,
  getParaguayTopupInstructions,
  SITTO_WALLET_SUPPORT_EMAIL,
} from '@/modules/workspaces/workspaces-wallet-pg.service';
import { resolveMaxErpCompaniesForPlan } from '@/iam/sitto-id-domain';
import {
  SITTO_PRICING_FINANCE_MODEL,
  SITTO_PRICING_PLANS,
  SITTO_PRICING_PLAN_BY_CODE,
} from '@/lib/sitto-pricing-catalog';

describe('Sprint B — Integridad Fiscal, Idempotencia, Pooling & Precios Estratégicos', () => {
  afterEach(() => {
    clearSharedPgPoolRegistryForTests();
    vi.unstubAllEnvs();
  });

  it('normalizePosInvoiceBuyer valida Consumidor Final, RUC Módulo 11, CI y exige razón social', () => {
    const cf = normalizePosInvoiceBuyer({
      buyerName: 'Consumidor Final / Innominado',
      buyerTaxId: '',
    });
    expect(cf.valid).toBe(true);
    expect(cf.isNamedBuyer).toBe(false);
    expect(cf.buyerTaxId).toBe('44444401-7');

    // RUC válido Módulo 11
    const validRuc = `80012345-${computeParaguayRucDv('80012345')}`;
    const rucOk = normalizePosInvoiceBuyer({
      buyerName: 'Distribuidora Guaraní S.A.',
      buyerTaxId: validRuc,
    });
    expect(rucOk.valid).toBe(true);
    expect(rucOk.isNamedBuyer).toBe(true);
    expect(rucOk.docKind).toBe('RUC');
    expect(rucOk.buyerTaxId).toBe(validRuc);

    // RUC inválido (DV incorrecto)
    const wrongDv = (computeParaguayRucDv('80012345') + 1) % 10;
    const rucBad = normalizePosInvoiceBuyer({
      buyerName: 'Cliente Mal DV',
      buyerTaxId: `80012345-${wrongDv}`,
    });
    expect(rucBad.valid).toBe(false);
    expect(rucBad.code).toBe('SLS_INVALID_BUYER_TAX_ID');

    // CI paraguaya válida con razón social faltante -> error
    const ciNoName = normalizePosInvoiceBuyer({
      buyerName: 'Consumidor Final',
      buyerTaxId: '4123456',
    });
    expect(ciNoName.valid).toBe(false);
    expect(ciNoName.code).toBe('SLS_POS_BUYER_NAME_REQUIRED');

    const ciOk = normalizePosInvoiceBuyer({
      buyerName: 'María Benítez',
      buyerTaxId: '4123456',
    });
    expect(ciOk.valid).toBe(true);
    expect(ciOk.docKind).toBe('CI');
    expect(ciOk.buyerName).toBe('María Benítez');
  });

  it('getSharedPgPool deduplica por DSN normalizada (single-DB) y no inyecta statement_timeout en PgBouncer', () => {
    const p1 = getSharedPgPool(
      'postgresql://postgres:secret@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require',
      { label: 'mod02' }
    );
    const p2 = getSharedPgPool(
      'postgresql://postgres:secret@aws-0-sa-east-1.pooler.supabase.com:6543/postgres',
      { label: 'mod01' }
    );
    const p3 = getSharedPgPool(
      'postgresql://postgres:secret@127.0.0.1:54322/sitto_other_db',
      { label: 'iam' }
    );

    expect(p1).toBe(p2);
    expect(p3).not.toBe(p1);
    expect(
      normalizePoolCacheKey('postgresql://postgres:secret@db.example.com:5432/app?sslmode=require')
    ).toBe(
      normalizePoolCacheKey('postgresql://postgres:secret@db.example.com:5432/app')
    );

    const stats = getSharedPgPoolRegistryStats();
    expect(stats.length).toBe(2);
    expect(stats[0]?.labels).toContain('mod02');
    expect(stats[0]?.labels).toContain('mod01');
    expect(p1.listenerCount('error')).toBeGreaterThanOrEqual(1);
    expect((p1 as unknown as { options?: Record<string, unknown> }).options?.statement_timeout).toBeUndefined();
  });

  it('extractIdempotencyKey y computeRequestPayloadHash son determinísticos ante distinto orden de llaves', () => {
    const reqInvalid = new NextRequest('http://localhost/api/v1/sales/invoices', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'ab' },
    });
    expect(extractIdempotencyKey(reqInvalid)).toBeNull();

    const reqValid = new NextRequest('http://localhost/api/v1/sales/invoices', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'pos-checkout-998811' },
    });
    expect(extractIdempotencyKey(reqValid)).toBe('pos-checkout-998811');

    const h1 = computeRequestPayloadHash({
      total: 150000,
      meta: { b: 2, a: 1 },
      lines: [{ qty: 2, code: 'A1' }],
    });
    const h2 = computeRequestPayloadHash({
      lines: [{ code: 'A1', qty: 2 }],
      meta: { a: 1, b: 2 },
      total: 150000,
    });
    const h3 = computeRequestPayloadHash({
      lines: [{ code: 'A1', qty: 3 }],
      meta: { a: 1, b: 2 },
      total: 150000,
    });
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('SIFEN guardas respetan FISCAL_MODE y bloquean bóveda en producción sin clave aun con SITTO_DEMO_ENABLED', () => {
    expect(resolveConfiguredFiscalMode(undefined)).toBe('OFFLINE_VALIDATED');
    expect(() => assertSifenEnvironmentAllowed('OFFLINE_VALIDATED', 'OFFLINE_VALIDATED')).not.toThrow();
    expect(() => assertSifenEnvironmentAllowed('TEST', 'OFFLINE_VALIDATED')).toThrowError(/OFFLINE_VALIDATED/);
    expect(() => assertSifenEnvironmentAllowed('PRODUCTION', 'OFFLINE_VALIDATED')).toThrowError(/OFFLINE_VALIDATED/);

    expect(() => assertSifenEnvironmentAllowed('TEST', 'SANDBOX')).not.toThrow();
    expect(() => assertSifenEnvironmentAllowed('PRODUCTION', 'SANDBOX')).toThrowError(/SANDBOX/);
    expect(() => assertSifenEnvironmentAllowed('PRODUCTION', 'PRODUCTION')).not.toThrow();

    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VITEST', '');
    vi.stubEnv('SITTO_DEMO_ENABLED', 'true');
    vi.stubEnv('SIFEN_CERT_ENCRYPTION_KEY', '');
    vi.stubEnv('SIFEN_VAULT_MASTER_KEY', '');
    expect(() => encryptVaultSecret('secret-csc')).toThrowError(/SIFEN_CERT_ENCRYPTION_KEY/);
  });

  it('cálculos con ErpDecimal mantienen precisión exacta en Autofactura, SOFIA, Nómina, Arqueo PDV y CSV Bancario', () => {
    const af = computeParaguayAutofactura2026({
      grossAmountPyg: 1_000_000,
      regime: 'PEQUENO_PRODUCTOR_3',
    });
    expect(af.presumedNetBasePyg).toBe(300_000);
    expect(af.ireWithholdingPyg).toBe(30_000);
    expect(af.netPayableToSellerPyg).toBe(970_000);

    const sofia = computeParaguayImportClearance2026({
      fobUsd: 1000.1,
      freightUsd: 200.2,
      insuranceUsd: 50.05,
      customsExchangeRatePyg: 7500,
      tariffRatePct: 10,
      consularFeeUsd: 25,
      localBrokerAndPortPyg: 450_000,
    });
    expect(sofia.cifUsd).toBe(1250.35);
    expect(sofia.cifPyg).toBe(9_377_625);
    expect(sofia.customsDutyPyg).toBe(937_763);

    const slip = computeParaguayPayrollSlip2026({
      baseMonthlySalaryPyg: 3_044_000,
      childrenCount: 2,
      ipsSubject: true,
    });
    expect(slip.ipsEmployee9Pyg).toBe(273_960);
    expect(slip.ipsEmployer165Pyg).toBe(502_260);
    expect(slip.ipsEmployerBreakdown.ipsPrevision14Pyg).toBe(426_160);
    expect(slip.ipsEmployerBreakdown.mspbs15Pyg).toBe(45_660);
    expect(slip.ipsEmployerBreakdown.snppSinafocal1Pyg).toBe(30_440);
    expect(slip.familyBonusPyg).toBe(304_400);

    const cashReport = computePosCashReport({
      openingFloatPyg: 200_000,
      cashSalesPyg: 500_000,
      sipapQrSalesPyg: 150_000,
      cardSalesPyg: 0,
      checkSalesPyg: 0,
      movements: [{ movementType: 'CASH_OUT', amountLc: '50000' }],
      countedCashPyg: 650_000,
    });
    expect(cashReport.expectedDrawerCashPyg).toBe(650_000);
    expect(cashReport.varianceStatus).toBe('EXACT');

    const csv = parseParaguayBankStatementCsv(
      'Fecha;Referencia;Concepto;Debito;Credito\n29/12/2026;SIPAP-77;Cobro cliente;0;1.450.000,25'
    );
    expect(csv[0]?.credit).toBe(1450000.25);
    const match = matchBankCsvLinesWithLedger(csv, [
      { id: 1, date: '2026-12-29', reference: 'SIPAP-77', netAmount: 1450000.25, label: 'Venta' },
    ]);
    expect(match.matchedCount).toBe(1);
    expect(match.results[0]?.matchReason).toBe('EXACT_REF_AND_AMOUNT');
  });

  it('Wallet elimina WhatsApp, redirige a Gmail oficial y exige variables bancarias reales en producción', () => {
    const mailto = buildTopupSupportMailtoUrl({
      topupId: '12345678-aaaa-bbbb-cccc-123456789012',
      walletLabel: 'Wallet Corporativa',
      requesterHandle: 'sitto_admin',
      amountPyg: 500_000,
      bankReference: 'SIPAP-554',
    });
    expect(mailto.startsWith(`mailto:${SITTO_WALLET_SUPPORT_EMAIL}`)).toBe(true);
    expect(mailto).not.toContain('wa.me');

    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VITEST', '');
    vi.stubEnv('SITTO_PY_BANK_ALIAS', '');
    vi.stubEnv('SITTO_PY_BANK_ACCOUNT', '');
    const prodUnconfigured = getParaguayTopupInstructions();
    expect(prodUnconfigured.isBankConfigured).toBe(false);
    expect(prodUnconfigured.accountNumber).toBe('');
    expect(prodUnconfigured.supportEmail).toBe(SITTO_WALLET_SUPPORT_EMAIL);
  });

  it('Catálogo de precios estratégicos 2026 mantiene escalera monotónica y margen sobre costos directos', () => {
    const free = SITTO_PRICING_PLAN_BY_CODE.FREE;
    const core = SITTO_PRICING_PLAN_BY_CODE.CORE;
    const pro = SITTO_PRICING_PLAN_BY_CODE.PRO;
    const ent = SITTO_PRICING_PLAN_BY_CODE.ENTERPRISE;

    expect(free.pricePerSeatPyg).toBe(0);
    expect(core.pricePerSeatPyg).toBe(55_000);
    expect(pro.pricePerSeatPyg).toBe(85_000);
    expect(ent.pricePerSeatPyg).toBe(125_000);

    expect(resolveMaxErpCompaniesForPlan({ canCreateErpCompany: true, effectivePlanCode: 'CORE' })).toBe(1);
    expect(resolveMaxErpCompaniesForPlan({ canCreateErpCompany: true, effectivePlanCode: 'PRO' })).toBe(2);
    expect(resolveMaxErpCompaniesForPlan({ canCreateErpCompany: true, effectivePlanCode: 'ENTERPRISE' })).toBe(3);

    // Base mínima mensual cubre con holgura el costo variable directo por empresa (Gs. 85.000/empresa)
    expect(core.minMonthlyBasePyg).toBeGreaterThan(
      SITTO_PRICING_FINANCE_MODEL.estimatedDirectCogsPerCompanyPyg * core.maxErpCompanies
    );
    expect(pro.minMonthlyBasePyg).toBeGreaterThan(
      SITTO_PRICING_FINANCE_MODEL.estimatedDirectCogsPerCompanyPyg * pro.maxErpCompanies
    );
    expect(SITTO_PRICING_PLANS.map((p) => p.planCode)).toEqual([
      'FREE',
      'CORE',
      'PRO',
      'ENTERPRISE',
    ]);
  });
});
