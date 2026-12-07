import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  evaluateTimbradoHealth,
  PARAGUAY_NORMATIVE_2026,
  validateEntityTypeAndRegime,
  validateParaguayPartnerIdentity,
  validateParaguayRuc,
} from '@/lib/paraguay-catalog-2026';
import { Mod01AdministrationPgService, type Mod01Context } from '@/modules/administration/mod01-postgres.service';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';

const MOD01_URL =
  process.env.MOD01_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_test';
const MOD02_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let mod01Pool: Pool;
let mod02Pool: Pool;
let mod01: Mod01AdministrationPgService;
let finance: Mod02FinancePgService;
let mod07: Mod07BpPgService;

const tag = Date.now().toString(36).toUpperCase();

beforeAll(() => {
  mod01Pool = new Pool({ connectionString: MOD01_URL, max: 3 });
  mod02Pool = new Pool({ connectionString: MOD02_URL, max: 3 });
  mod01 = new Mod01AdministrationPgService(mod01Pool);
  finance = new Mod02FinancePgService(mod02Pool);
  mod07 = new Mod07BpPgService(mod02Pool);
});

afterAll(async () => {
  await Promise.all([mod01Pool.end(), mod02Pool.end()]);
});

describe('Sprint 1 — Normativa Paraguay Noviembre 2026, Sociedad y Socios Comerciales', () => {
  it('expone parámetros legales y tributarios vigentes de Paraguay a noviembre de 2026', () => {
    expect(PARAGUAY_NORMATIVE_2026.minWageMonthlyPyg).toBe(3_044_000);
    expect(PARAGUAY_NORMATIVE_2026.minWageDailyPyg).toBe(117_077);
    expect(PARAGUAY_NORMATIVE_2026.familyBonusPerChildPyg).toBe(152_200);
    expect(PARAGUAY_NORMATIVE_2026.ipsEmployeePct).toBe(9);
    expect(PARAGUAY_NORMATIVE_2026.ipsEmployerPct).toBe(16.5);
    expect(PARAGUAY_NORMATIVE_2026.ireSimpleMaxAnnualRevenuePyg).toBe(2_000_000_000);
    expect(PARAGUAY_NORMATIVE_2026.ireResimpleMaxAnnualRevenuePyg).toBe(80_000_000);
    expect(PARAGUAY_NORMATIVE_2026.iduResidentRatePct).toBe(8);
    expect(PARAGUAY_NORMATIVE_2026.iduForeignRatePct).toBe(15);
  });

  it('valida RUC Módulo 11, CI, Innominado y coherencia Tipo Societario vs Régimen IRE', () => {
    expect(validateParaguayRuc('80098765-9').valid).toBe(true);
    const badRuc = validateParaguayRuc('80098765-4');
    expect(badRuc.valid).toBe(false);
    expect(badRuc.dvComputed).toBe(9);
    expect(badRuc.formatted).toBe('80098765-9');

    expect(validateParaguayPartnerIdentity('CI', '4512980').valid).toBe(true);
    expect(validateParaguayPartnerIdentity('CI', '123').valid).toBe(false);
    expect(validateParaguayPartnerIdentity('INNOMINADO', '').formatted).toBe('0');

    expect(validateEntityTypeAndRegime('SA', 'IRE_SIMPLE').valid).toBe(false);
    expect(validateEntityTypeAndRegime('SRL', 'IRE_RESIMPLE').valid).toBe(false);
    expect(validateEntityTypeAndRegime('UNIPERSONAL', 'IRE_SIMPLE').valid).toBe(true);
  });

  it('Mod 01 PostgreSQL: crea sociedad paraguaya real, rechaza RUC/régimen inválidos y gestiona Timbrados DNIT con bloqueo', async () => {
    // Rechazo por RUC Módulo 11 inválido
    await expect(
      mod01.createCompany({
        companyCode: `S1-BADRUC-${tag}`,
        legalName: 'Prueba Inválida S.A.',
        taxId: '80098765-4',
        countryCode: 'PY',
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'ADM_INVALID_PARAGUAY_RUC' });

    // Rechazo por S.A. con IRE_SIMPLE (Ley 6.380/2019)
    await expect(
      mod01.createCompany({
        companyCode: `S1-BADREG-${tag}`,
        legalName: 'Prueba Régimen Inválido S.A.',
        taxId: '80098765-9',
        countryCode: 'PY',
        legalEntityType: 'SA',
        taxRegime: 'IRE_SIMPLE',
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'ADM_INVALID_PY_TAX_REGIME' });

    // Alta válida completa
    const created = await mod01.createCompany({
      companyCode: `S1-PY-${tag}`,
      legalName: 'Industria Guaraní S.A.',
      tradeName: 'Guaraní Industrial',
      taxId: '80098765-9',
      countryCode: 'PY',
      legalEntityType: 'SA',
      taxRegime: 'IRE_GENERAL',
      economicActivityCode: '46900',
      economicActivityDesc: 'Comercio al por mayor de productos industriales',
      pyDepartmentCode: 12,
      pyDistrictName: 'San Lorenzo',
      pyCityName: 'San Lorenzo',
      legalRepresentativeName: 'Carlos Mendoza',
      legalRepresentativeDoc: '3214567',
      accountantName: 'Lic. Ana Benítez',
      accountantRuc: '4512980-0',
      accountantLicense: 'CCP-4410',
      isWithholdingAgentIva: true,
      isWithholdingAgentIre: false,
      isSifenObligated: true,
      isRg90Obligated: true,
      adminUserCode: `adm_${tag.toLowerCase()}`,
      adminEmail: `adm.${tag.toLowerCase()}@guarani.test.py`,
    });

    const ctx: Mod01Context = {
      companyId: created.company.companyId,
      userId: created.adminUser.userId,
      branchId: created.mainBranch.branchId,
    };

    expect(created.company.legalEntityType).toBe('SA');
    expect(created.company.taxRegime).toBe('IRE_GENERAL');
    expect(created.company.pyDepartmentCode).toBe(12);
    expect(created.company.accountantRuc).toBe('4512980-0');
    expect(created.company.isWithholdingAgentIva).toBe(true);
    expect(created.company.isSifenObligated).toBe(true);

    // Registro de Timbrado DNIT y asignación correlativa FOR UPDATE
    const timb = await mod01.createPyTimbrado(ctx, {
      timbradoNumber: '16842519',
      timbradoType: 'ELECTRONICO_SIFEN',
      docTypeCode: 'FE',
      establishmentCode: '001',
      emissionPointCode: '001',
      validFrom: '2026-01-01',
      validTo: '2027-12-31',
      numberFrom: 1,
      numberTo: 100,
      cscId: '0001',
    });
    expect(timb.healthStatus).toBe('ACTIVE');

    const num1 = await mod01.allocateNextTimbradoNumber(ctx, {
      docTypeCode: 'FE',
      establishmentCode: '001',
      emissionPointCode: '001',
      asOfDateIso: '2026-11-15',
    });
    expect(num1.formattedNumber).toBe('001-001-0000001');

    // Aviso preventivo (<= 30 días antes del 2027-12-31)
    const expSoonHealth = evaluateTimbradoHealth(
      {
        validFrom: '2026-01-01',
        validTo: '2027-12-31',
        numberTo: 100,
        nextNumber: 2,
        isActive: true,
      },
      '2027-12-10'
    );
    expect(expSoonHealth.status).toBe('EXPIRING_SOON');
    expect(expSoonHealth.canIssue).toBe(true);

    // Bloqueo duro por vencimiento
    await expect(
      mod01.allocateNextTimbradoNumber(ctx, {
        docTypeCode: 'FE',
        establishmentCode: '001',
        emissionPointCode: '001',
        asOfDateIso: '2028-01-05',
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'TIMBRADO_EXPIRED' });

    // Segundo timbrado con rango corto (2 folios) para verificar bloqueo por agotamiento
    const shortTimb = await mod01.createPyTimbrado(ctx, {
      timbradoNumber: '16842520',
      timbradoType: 'ELECTRONICO_SIFEN',
      docTypeCode: 'FE',
      establishmentCode: '002',
      emissionPointCode: '001',
      validFrom: '2026-01-01',
      validTo: '2027-12-31',
      numberFrom: 1,
      numberTo: 2,
    });
    expect(shortTimb.healthStatus).toBe('EXPIRING_SOON');

    const num2 = await mod01.allocateNextTimbradoNumber(ctx, {
      docTypeCode: 'FE',
      establishmentCode: '002',
      emissionPointCode: '001',
      asOfDateIso: '2026-11-15',
    });
    expect(num2.formattedNumber).toBe('002-001-0000001');
    const num3 = await mod01.allocateNextTimbradoNumber(ctx, {
      docTypeCode: 'FE',
      establishmentCode: '002',
      emissionPointCode: '001',
      asOfDateIso: '2026-11-15',
    });
    expect(num3.formattedNumber).toBe('002-001-0000002');

    await expect(
      mod01.allocateNextTimbradoNumber(ctx, {
        docTypeCode: 'FE',
        establishmentCode: '002',
        emissionPointCode: '001',
        asOfDateIso: '2026-11-15',
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'TIMBRADO_EXHAUSTED' });
  });

  it('Mod 07 PostgreSQL: valida socios PY, timbrado de proveedor y control de crédito BLOCK/ALLOW', async () => {
    const company = await finance.createFinanceCompany({
      companyCode: `S1-BP-${tag}`,
      legalName: 'Comercial Paraguay S.A.',
      localCurrency: 'PYG',
      systemCurrency: 'USD',
      decimalsAmounts: 0,
      fiscalYear: 2026,
    });
    const ctx = {
      companyId: company.companyId,
      userId: company.adminUserId,
      branchId: company.mainBranchId,
    };

    // Rechaza RUC Mod-11 inválido
    await expect(
      mod07.createBusinessPartner(ctx, {
        bpCode: 'C-BAD-RUC',
        bpType: 'CUSTOMER',
        bpName: 'Cliente RUC Errado',
        taxDocType: 'RUC',
        taxId: '80045120-9',
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'BP_INVALID_TAX_ID' });

    // Rechaza timbrado de proveedor con longitud inválida
    await expect(
      mod07.createBusinessPartner(ctx, {
        bpCode: 'V-BAD-TIMB',
        bpType: 'VENDOR',
        bpName: 'Proveedor Timbrado Corto',
        taxDocType: 'RUC',
        taxId: '80077412-4',
        vendorTimbradoNumber: '1234567',
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'BP_INVALID_VENDOR_TIMBRADO' });

    // Cliente válido con límite de crédito 50.000.000 Gs. y política BLOCK
    const customer = await mod07.createBusinessPartner(ctx, {
      bpCode: `C-PY-${tag}`,
      bpType: 'CUSTOMER',
      bpName: 'Distribuidora Central S.A.',
      taxDocType: 'RUC',
      taxId: '80045120-1',
      pyTaxpayerType: 'CONTRIBUYENTE_IRE_IVA',
      paymentConditionCode: 'CREDITO_30',
      creditLimitLc: '50000000',
      creditLimitEnforcement: 'BLOCK',
      pyDepartmentCode: 1,
      pyCityName: 'Asunción',
    });
    expect(customer.taxId).toBe('80045120-1');
    expect(customer.creditLimitEnforcement).toBe('BLOCK');

    // Proveedor válido con retención RET-IVA-30 y timbrado 8 dígitos
    const vendor = await mod07.createBusinessPartner(ctx, {
      bpCode: `V-PY-${tag}`,
      bpType: 'VENDOR',
      bpName: 'Importadora Este S.A.',
      taxDocType: 'RUC',
      taxId: '80077412-4',
      whtLiable: true,
      defaultWhtCode: 'RET-IVA-30',
      vendorTimbradoNumber: '16842519',
      vendorTimbradoValidTo: '2026-12-31',
      pyDepartmentCode: 11,
      pyCityName: 'Ciudad del Este',
    });
    expect(vendor.defaultWhtCode).toBe('RET-IVA-30');
    expect(vendor.vendorTimbradoNumber).toBe('16842519');

    // Evaluación de crédito en tiempo real
    const okEval = await mod07.evaluatePartnerCreditExposure(ctx, customer.bpId, '10000000');
    expect(okEval.action).toBe('ALLOW');
    expect(okEval.allowed).toBe(true);

    const blockedEval = await mod07.evaluatePartnerCreditExposure(ctx, customer.bpId, '60000000');
    expect(blockedEval.action).toBe('BLOCK');
    expect(blockedEval.allowed).toBe(false);
    expect(blockedEval.reason).toContain('supera el límite');
  });
});
