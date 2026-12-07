import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  computeParaguayFinalSettlement2026,
  computeParaguayPayrollSlip2026,
  computeParaguayRucDv,
  computeParaguayVacationQuota2026,
  PARAGUAY_NORMATIVE_2026,
} from '@/lib/paraguay-catalog-2026';
import {
  getMod01Pool,
  Mod01AdministrationPgService,
} from '@/modules/administration/mod01-postgres.service';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod14HrPgService } from '@/modules/hr/mod14-postgres.service';
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod11ProductionPgService } from '@/modules/production/mod11-postgres.service';
import { Mod15ProjectsPgService } from '@/modules/projects/mod15-postgres.service';
import { Mod06PurchasingPgService } from '@/modules/purchasing/mod06-postgres.service';
import { Mod16ReportingPgService } from '@/modules/reporting/reporting-postgres.service';
import { Mod10ResourcesPgService } from '@/modules/resources/mod10-postgres.service';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import { SifenPgService } from '@/modules/sifen/sifen-postgres.service';

const MOD02_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let mod02Pool: Pool;
let finance: Mod02FinancePgService;
let bpSvc: Mod07BpPgService;
let salesSvc: Mod05SalesPgService;
let purSvc: Mod06PurchasingPgService;
let invSvc: Mod09InventoryPgService;
let rscSvc: Mod10ResourcesPgService;
let prodSvc: Mod11ProductionPgService;
let hrSvc: Mod14HrPgService;
let prjSvc: Mod15ProjectsPgService;
let rptSvc: Mod16ReportingPgService;
let sifenSvc: SifenPgService;
let mod01Svc: Mod01AdministrationPgService;

const tag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  mod02Pool = new Pool({ connectionString: MOD02_URL, max: 5 });
  finance = new Mod02FinancePgService(mod02Pool);
  bpSvc = new Mod07BpPgService(mod02Pool);
  salesSvc = new Mod05SalesPgService(mod02Pool);
  purSvc = new Mod06PurchasingPgService(mod02Pool);
  invSvc = new Mod09InventoryPgService(mod02Pool);
  rscSvc = new Mod10ResourcesPgService(mod02Pool);
  prodSvc = new Mod11ProductionPgService(mod02Pool);
  hrSvc = new Mod14HrPgService(mod02Pool);
  prjSvc = new Mod15ProjectsPgService(mod02Pool);
  rptSvc = new Mod16ReportingPgService(mod02Pool);
  sifenSvc = new SifenPgService(mod02Pool);
  mod01Svc = new Mod01AdministrationPgService(getMod01Pool());

  await bpSvc.ensureMod07SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
  await purSvc.ensureMod06SchemaInitialized();
  await invSvc.ensureMod09SchemaInitialized();
  await rscSvc.ensureMod10SchemaInitialized();
  await prodSvc.ensureMod11SchemaInitialized();
  await hrSvc.ensureMod14SchemaInitialized();
  await prjSvc.ensureMod15SchemaInitialized();
  await rptSvc.ensureMod16SchemaInitialized();
  await sifenSvc.ensureSifenSchemaInitialized();
});

afterAll(async () => {
  await mod02Pool.end();
});

function makeValidPyRuc(seedNum: number): string {
  const base = `800${String(10000 + (seedNum % 89000))}`;
  return `${base}-${computeParaguayRucDv(base)}`;
}

async function createIsolatedPySprint6Company(suffix: string): Promise<{
  ctx: Mod02Context;
  companyCode: string;
  companyTaxId: string;
}> {
  const companyCode = `SP6-${suffix}-${tag}`;
  const taxId = makeValidPyRuc(Math.floor(Math.random() * 80000));

  const mod01Created = await mod01Svc.createCompany({
    companyCode,
    legalName: `Industria Sprint 6 ${suffix} S.A.`,
    taxId,
    countryCode: 'PY',
    localizationCode: 'PY_SIFEN',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    syncToMod02: false,
  });

  const mod02Created = await finance.createFinanceCompany({
    companyCode,
    legalName: `Industria Sprint 6 ${suffix} S.A.`,
    taxId,
    pyLegalEntityType: 'SA',
    pyTaxRegime: 'IRE_GENERAL',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    fiscalYear: 2026,
  });

  const ctx: Mod02Context = {
    companyId: mod02Created.companyId,
    userId: mod02Created.adminUserId,
    branchId: mod02Created.mainBranchId,
  };

  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-01-01', '7600');
  await finance.setExchangeRate(ctx, 'USD', '2026-11-01', '7600');
  await purSvc.ensureCompanyPurchasingBootstrapped(ctx);
  await salesSvc.ensureCompanySalesBootstrapped(ctx);
  await invSvc.seedParaguayInventoryCatalogs(ctx);
  await prodSvc.ensureCompanyProductionBootstrapped(ctx);
  await hrSvc.ensureCompanyHrBootstrapped(ctx, { skipDemoSeed: true });
  await prjSvc.ensureCompanyProjectsBootstrapped(ctx, { skipDemoSeed: true });
  await rptSvc.ensureCompanyReportingBootstrapped(ctx);

  const mod01Ctx = {
    companyId: mod01Created.company.companyId,
    userId: mod01Created.adminUser.userId,
    branchId: mod01Created.mainBranch.branchId,
  };
  await mod01Svc.createPyTimbrado(mod01Ctx, {
    timbradoNumber: '19001001',
    docTypeCode: 'FE',
    establishmentCode: '001',
    emissionPointCode: '001',
    validFrom: '2026-01-01',
    validTo: '2027-12-31',
    numberFrom: 1,
    numberTo: 9999999,
  });

  await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
    await client.query(
      `UPDATE adm_company_settings
       SET py_ips_employer_number = '99887766', py_mtess_employer_number = 'MTESS-8877'
       WHERE company_id = $1`,
      [ctx.companyId]
    );
    await client.query(
      `INSERT INTO sls_warehouses (company_id, warehouse_code, name, is_drop_ship)
       VALUES ($1, 'WH-01', 'Depósito Central Asunción', FALSE)
       ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
      [ctx.companyId]
    );
  });

  return { ctx, companyCode, companyTaxId: taxId };
}

describe('Sprint 6 — RR. HH. Paraguay 2026 (IPS/MTESS), Proyectos P&L y BI Gerencial Real', () => {
  it('0. Valida cálculos puros Laboral Paraguay Noviembre 2026 (SML 3.044.000, IPS 9%/16,5%, Bonif. Familiar, Art. 218 y Finiquito)', () => {
    expect(PARAGUAY_NORMATIVE_2026.minWageMonthlyPyg).toBe(3_044_000);
    expect(PARAGUAY_NORMATIVE_2026.minWageDailyPyg).toBe(117_077);
    expect(PARAGUAY_NORMATIVE_2026.minWageNightMonthlyPyg).toBe(3_957_200);
    expect(PARAGUAY_NORMATIVE_2026.familyBonusPerChildPyg).toBe(152_200);

    // Operario con SML + 2 hijos + horas extra 50% (8h) y 100% (4h)
    const slipSml = computeParaguayPayrollSlip2026({
      baseMonthlySalaryPyg: 3_044_000,
      salaryUnit: 'MONTHLY',
      workedDays: 30,
      shiftType: 'DIURNO',
      overtime50Hours: 8,
      overtime100Hours: 4,
      childrenCount: 2,
      ipsSubject: true,
      payrollType: 'REGULAR',
    });
    expect(slipSml.hourlyRatePyg).toBe(Math.round(3_044_000 / 240)); // 12.683
    expect(slipSml.familyBonusPyg).toBe(304_400); // 2 x 152.200 (<= 6.088.000)
    expect(slipSml.ipsTaxableBasePyg).toBe(
      3_044_000 + slipSml.overtime50Pyg + slipSml.overtime100Pyg
    );
    expect(slipSml.ipsEmployee9Pyg).toBe(Math.round(slipSml.ipsTaxableBasePyg * 0.09));
    expect(slipSml.ipsEmployer165Pyg).toBe(Math.round(slipSml.ipsTaxableBasePyg * 0.165));
    expect(slipSml.netPayablePyg).toBe(slipSml.totalEarningsPyg - slipSml.ipsEmployee9Pyg);
    expect(slipSml.warnings).toHaveLength(0);

    // Salario > 2x SML (Gs. 6.088.000): sin bonificación familiar
    const slipExec = computeParaguayPayrollSlip2026({
      baseMonthlySalaryPyg: 8_000_000,
      childrenCount: 3,
      ipsSubject: true,
      payrollType: 'REGULAR',
    });
    expect(slipExec.familyBonusPyg).toBe(0);
    expect(slipExec.ipsEmployee9Pyg).toBe(720_000);
    expect(slipExec.ipsEmployer165Pyg).toBe(1_320_000);
    expect(slipExec.warnings.length).toBeGreaterThan(0);

    // Aguinaldo 1/12 exento IPS
    const agui = computeParaguayPayrollSlip2026({
      baseMonthlySalaryPyg: 6_000_000,
      payrollType: 'BONUS_AGUINALDO',
      ytdTaxableEarningsPyg: 72_000_000,
    });
    expect(agui.totalEarningsPyg).toBe(6_000_000);
    expect(agui.ipsEmployee9Pyg).toBe(0);
    expect(agui.netPayablePyg).toBe(6_000_000);

    // Vacaciones escalonadas Art. 218 CT
    expect(computeParaguayVacationQuota2026('2026-06-01', '2026-11-30').causedQuotaDays).toBe(0);
    expect(computeParaguayVacationQuota2026('2023-01-01', '2026-11-30').causedQuotaDays).toBe(12);
    expect(computeParaguayVacationQuota2026('2019-01-01', '2026-11-30').causedQuotaDays).toBe(18);
    expect(computeParaguayVacationQuota2026('2012-01-01', '2026-11-30').causedQuotaDays).toBe(30);

    // Liquidación final por despido injustificado (7 años y 0 meses -> Preaviso 60d + Indem 105d)
    const fin = computeParaguayFinalSettlement2026({
      startDate: '2019-11-30',
      terminationDate: '2026-11-30',
      terminationType: 'DISMISSAL_UNJUSTIFIED',
      monthlySalaryPyg: 4_500_000,
      workedDaysInFinalMonth: 30,
      unusedAccruedVacationDays: 10,
      ytdTaxableEarningsPyg: 45_000_000,
      preavisoGiven: false,
      ipsSubject: true,
    });
    expect(fin.yearsOfService).toBe(7);
    expect(fin.preavisoDays).toBe(60);
    expect(fin.indemnizacionDays).toBe(105);
    expect(fin.ipsDeductionPyg).toBe(Math.round(4_500_000 * 0.09));
    expect(fin.netSettlementPyg).toBe(fin.grossSettlementPyg - fin.ipsDeductionPyg);
  });

  it('1. Genera Nómina PY 2026, Asiento Balanceado 5.1.02/2.1.03, REI IPS, MTESS CSV, Aguinaldo y Finiquito', async () => {
    const { ctx } = await createIsolatedPySprint6Company('HRPY');

    const emp1 = (await hrSvc.createOrUpdateEmployee(ctx, {
      empCode: 'OP-PY-01',
      firstName: 'Arnaldo',
      lastName: 'Giménez',
      jobTitle: 'Operario de Planta',
      startDate: '2020-01-01',
      dim1Code: 'PRD',
      workShiftType: 'DIURNO',
      ipsSubject: true,
      ipsInsuredNumber: 'INS-77001',
      mtessContractType: 'INDEFINIDO',
      personalData: { nationalId: '4123456', numChildren: 2, gender: 'MALE' },
      financialData: {
        salaryAmount: '3044000',
        salaryCurrency: 'PYG',
        salaryUnit: 'MONTHLY',
        employeeCostAmount: '12683',
        employeeCostUnit: 'HOURLY',
        bankCode: 'ITAU',
        bankAccount: '11002233',
      },
    })) as { employeeId: number; annualVacationDaysQuota: string };
    expect(Number(emp1.annualVacationDaysQuota)).toBe(18);

    const emp2 = (await hrSvc.createOrUpdateEmployee(ctx, {
      empCode: 'DIR-PY-01',
      firstName: 'Sofía',
      lastName: 'Paredes',
      jobTitle: 'Gerente Industrial',
      startDate: '2014-01-01',
      dim1Code: 'ADM',
      workShiftType: 'DIURNO',
      ipsSubject: true,
      ipsInsuredNumber: 'INS-77002',
      personalData: { nationalId: '3123456', numChildren: 3, gender: 'FEMALE' },
      financialData: {
        salaryAmount: '10000000',
        salaryCurrency: 'PYG',
        salaryUnit: 'MONTHLY',
        bankCode: 'CONTI',
        bankAccount: '44005566',
      },
    })) as { employeeId: number; annualVacationDaysQuota: string };
    expect(Number(emp2.annualVacationDaysQuota)).toBe(30);

    const bal1 = await hrSvc.getVacationBalance(ctx, emp1.employeeId, 2026);
    expect(bal1.legalQuotaArt218Days).toBe('18.00');

    const gen = await hrSvc.generatePy2026PayrollBatch(ctx, {
      batchCode: `NOM-S6-${tag}`,
      periodYear: 2026,
      periodMonth: 11,
      payrollType: 'REGULAR',
      postingDate: '2026-11-30',
      includeAguinaldoProvision: true,
      employeeOverrides: [
        {
          employeeId: emp1.employeeId,
          overtime50Hours: 4,
          overtime100Hours: 2,
        },
      ],
    });

    expect(gen.slips).toHaveLength(2);
    const slipOp = gen.slips.find((s) => s.employeeId === emp1.employeeId)!;
    const slipDir = gen.slips.find((s) => s.employeeId === emp2.employeeId)!;
    expect(slipOp.familyBonusPyg).toBe(304_400);
    expect(slipOp.overtime50Pyg).toBeGreaterThan(0);
    expect(slipDir.familyBonusPyg).toBe(0);
    expect(slipDir.ipsEmployee9Pyg).toBe(900_000);
    expect(slipDir.ipsEmployer165Pyg).toBe(1_650_000);

    const batchId = Number((gen.batch as { payroll_batch_id: number }).payroll_batch_id);
    const posted = await hrSvc.postPayrollBatch(ctx, batchId);
    expect(posted.status).toBe('POSTED');
    expect(posted.journalEntry.totalDebitLc).toBe(posted.journalEntry.totalCreditLc);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const jeAccts = await client.query(
        `SELECT DISTINCT c.account_code
         FROM fin_journal_entry_lines l
         JOIN fin_chart_of_accounts c ON c.account_id = l.account_id AND c.company_id = l.company_id
         WHERE l.company_id = $1 AND l.trans_id = $2`,
        [ctx.companyId, posted.journalEntry.transId]
      );
      const codes = new Set(jeAccts.rows.map((r) => String(r.account_code)));
      expect(codes.has('5.1.02.001')).toBe(true);
      expect(codes.has('5.1.02.002')).toBe(true);
      expect(codes.has('5.1.02.003')).toBe(true);
      expect(codes.has('5.1.02.004')).toBe(true);
      expect(codes.has('2.1.03.001')).toBe(true);
      expect(codes.has('2.1.03.002')).toBe(true);
      expect(codes.has('2.1.03.004')).toBe(true);
    });

    const rei = await hrSvc.exportPyPayrollRegulatoryFile(ctx, batchId, 'REI_IPS');
    expect(rei.filename).toContain('REI_IPS_202611');
    expect(rei.rowsCount).toBe(2);
    expect(rei.content).toContain('99887766;4123456;INS-77001;');
    expect(rei.content).toContain('99887766;3123456;INS-77002;');
    expect(rei.totalIps255Pyg).toBe(gen.totals.totalIpsCombined255Pyg);

    const mtess = await hrSvc.exportPyPayrollRegulatoryFile(ctx, batchId, 'MTESS_CSV');
    expect(mtess.filename).toContain('MTESS_SUELDOS_202611');
    expect(mtess.content.startsWith('\uFEFFORDEN;')).toBe(true);
    expect(mtess.content).toContain('4123456');
    expect(mtess.content).toContain('INDEFINIDO');

    // Aguinaldo legal (IPS = 0)
    const aguiBatch = await hrSvc.generatePy2026PayrollBatch(ctx, {
      batchCode: `AGUI-S6-${tag}`,
      periodYear: 2026,
      periodMonth: 12,
      payrollType: 'BONUS_AGUINALDO',
      postingDate: '2026-12-20',
    });
    expect(aguiBatch.totals.totalIpsEmployee9Pyg).toBe(0);
    expect(aguiBatch.totals.totalIpsEmployer165Pyg).toBe(0);
    expect(aguiBatch.totals.totalNetPayablePyg).toBe(aguiBatch.totals.totalGrossPyg);

    // Finiquito despido injustificado con creación de lote SEVERANCE
    const settlement = await hrSvc.calculateAndSaveFinalSettlement(ctx, emp1.employeeId, {
      terminationDate: '2026-11-30',
      terminationType: 'DISMISSAL_UNJUSTIFIED',
      workedDaysInFinalMonth: 30,
      unusedAccruedVacationDays: 5,
      createPayrollBatch: true,
      executeOffboard: false,
    });
    expect(settlement.saved).toBe(true);
    expect(settlement.calculation.preavisoDays).toBe(60); // > 5 años (6 años y 10m)
    expect(settlement.calculation.indemnizacionDays).toBe(105); // (6 + 1) * 15 días
    expect(settlement.payrollBatch).not.toBeNull();
  });

  it('2. Consolida Proyectos Mod 15 (Presupuesto vs Costo Real: Compras + Producción + Horas + Ventas = Margen Real)', async () => {
    const { ctx } = await createIsolatedPySprint6Company('PRJ');

    // Proveedor + Cliente
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'PRV-S6-01',
      bpType: 'VENDOR',
      bpName: 'Proveedora Ingeniería S.A.',
      taxId: makeValidPyRuc(33100),
    });
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-S6-01',
      bpType: 'CUSTOMER',
      bpName: 'Industrial Centro S.A.',
      taxId: makeValidPyRuc(33200),
    });

    // Crear Proyecto Financiero y Proyecto Operativo PRJ-S6-01
    await prjSvc.upsertSetupCatalog(ctx, 'financial-projects', {
      projectCode: 'PRJ-S6-01',
      name: 'Planta Subestación Sprint 6',
      validFrom: '2026-01-01',
      validTo: '2027-12-31',
    });
    await prjSvc.createOrUpdateProject(ctx, {
      name: 'Subestación 66kV Sprint 6',
      financialProjectCode: 'PRJ-S6-01',
      projectType: 'EXTERNAL',
      bpCode: 'CLI-S6-01',
      startDate: '2026-11-01',
      dueDate: '2026-12-31',
      plannedRevenueLc: '20000000',
      plannedCostLc: '10000000',
      autoLinkByFinProject: true,
    });

    // 1. Factura Compra Mod 06 (2.000.000 neto sin IVA) asociada a PRJ-S6-01
    const purInv = await purSvc.createInvoice(ctx, {
      bpCode: 'PRV-S6-01',
      bpRefNum: '001-001-0000401',
      vendorTimbrado: '16004455',
      vendorTimbradoValidTo: '2027-12-31',
      docType: 'SERVICE',
      postingDate: '2026-11-10',
      dueDate: '2026-12-10',
      lines: [
        {
          description: 'Ingeniería civil subestación PRJ-S6-01',
          quantity: '1',
          unitPriceFc: '2000000',
          taxCode: 'IVA10',
        },
      ],
    });
    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      await client.query(
        `UPDATE pur_invoices SET project_code = 'PRJ-S6-01' WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, purInv.docEntry]
      );
    });

    // 2. Orden de Producción Mod 11 asociada a PRJ-S6-01 (MP 10 x 100.000 + Maq 500.000 = 1.500.000)
    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
           qty_on_hand, avg_cost_pyg, standard_cost_lc, valuation_method, default_warehouse_code
         ) VALUES
           ($1, 'MP-S6', 'Bobina Cobre S6', 'UN', 100000, 14, 50, 100000, 100000, 'MOVING_AVERAGE', 'ALM-PLANTA-01'),
           ($1, 'PT-S6', 'Tablero Industrial S6', 'UN', 300000, 40, 0, 0, 150000, 'MOVING_AVERAGE', 'ALM-PLANTA-01'),
           ($1, 'SRV-S6', 'Servicio Montaje S6', 'HR', 1200000, 160, 0, 0, 0, 'MOVING_AVERAGE', 'WH-01')
         ON CONFLICT (company_id, item_code) DO UPDATE SET
           qty_on_hand = EXCLUDED.qty_on_hand, avg_cost_pyg = EXCLUDED.avg_cost_pyg`,
        [ctx.companyId]
      );
    });
    await rscSvc.createResource(ctx, {
      resourceCode: 'MAQ-S6',
      resourceName: 'Prensa Hidráulica S6',
      resourceType: 'MACHINE',
      standardCostsLc: { '1': 50000 },
      dailyCapacityRules: [1, 2, 3, 4, 5, 6, 7].map((weekdayNum) => ({
        weekdayNum,
        isWorkingDay: true,
        factor1: 2,
        factor2: 8,
        factor3: 1,
        factor4: '1.00',
        singleRunCap: '8',
      })),
    });
    await prodSvc.createOrUpdateBom(ctx, {
      parentItemCode: 'PT-S6',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [
        { lineType: 'ITEM', itemCode: 'MP-S6', quantity: '1', issueMethod: 'BACKFLUSH' },
        { lineType: 'RESOURCE', resourceCode: 'MAQ-S6', quantity: '1', issueMethod: 'BACKFLUSH' },
      ],
    });
    const prodOrd = await prodSvc.createOrder(ctx, {
      orderType: 'STANDARD',
      parentItemCode: 'PT-S6',
      plannedQty: '10',
      postingDate: '2026-11-12',
      startDate: '2026-11-12',
      dueDate: '2026-11-20',
      projectCode: 'PRJ-S6-01',
      autoRelease: true,
    });
    await prodSvc.receiptFromProduction(ctx, Number(prodOrd.doc_entry), {
      postingDate: '2026-11-15',
      qtyReceived: '10',
    });

    // 3. Hoja de Horas Mod 14 aprobada (10 horas * 50.000 = 500.000 Gs.)
    const eng = (await hrSvc.createOrUpdateEmployee(ctx, {
      empCode: 'ENG-S6',
      firstName: 'Diego',
      lastName: 'Morínigo',
      startDate: '2024-01-01',
      financialData: {
        salaryAmount: '8000000',
        employeeCostAmount: '50000',
        employeeCostUnit: 'HOURLY',
      },
    })) as { employeeId: number };
    const ts = await hrSvc.createOrUpdateTimesheet(ctx, {
      employeeId: eng.employeeId,
      dateFrom: '2026-11-16',
      dateTo: '2026-11-20',
      lines: [
        {
          workDate: '2026-11-16',
          startTime: '08:00:00',
          endTime: '18:00:00',
          breakMinutes: 0,
          billableMinutes: 600,
          nonBillableMinutes: 0,
          tsActTypeCode: 'INTERNAL_MEETING',
          projectCode: 'PRJ-S6-01',
        },
      ],
    });
    await hrSvc.transitionTimesheet(ctx, Number((ts.timesheet as { ts_entry: number }).ts_entry), 'approve');

    // 4. Factura de Venta Mod 05 (12.000.000 neto sin IVA) ligada por descripción PRJ-S6-01
    await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-S6-01',
      docType: 'SERVICE',
      postingDate: '2026-11-18',
      currencyCode: 'PYG',
      pySaleCondition: 'CONTADO',
      remarks: 'Certificado avance obra PRJ-S6-01',
      lines: [
        {
          itemCode: 'SRV-S6',
          description: 'Certificado Obra Subestación',
          quantity: '10',
          unitPrice: '1200000',
          taxCode: 'IVA10',
        },
      ],
    });

    const report = await prjSvc.getProjectReport(ctx, 'budget-vs-actual');
    expect(report.rows).toHaveLength(1);
    const row = report.rows[0] as Record<string, unknown>;
    expect(row.financialProjectCode).toBe('PRJ-S6-01');
    expect(Number(row.purchasesCostLc)).toBe(2_000_000);
    expect(Number(row.productionCostLc)).toBe(1_500_000);
    expect(Number(row.laborHoursCostLc)).toBe(500_000);
    expect(Number(row.totalActualCostLc)).toBe(4_000_000);
    expect(Number(row.costVarianceLc)).toBe(6_000_000); // 10M presup - 4M real
    expect(Number(row.invoicedRevenueLc)).toBe(12_000_000);
    expect(Number(row.grossProfitLc)).toBe(8_000_000);
    expect(Number(row.grossMarginPct)).toBeCloseTo(66.67, 1);
    expect(row.healthStatus).toBe('ON_TRACK');
  });

  it('3. Ejecuta BI Gerencial Mod 16 100% SQL real (7 reportes PY 2026 + Libro RG 90 real)', async () => {
    const { ctx } = await createIsolatedPySprint6Company('BI');

    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-BI-01',
      bpType: 'CUSTOMER',
      bpName: 'Comercial Paraguay S.A.',
      taxId: makeValidPyRuc(71000),
    });
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'PRV-BI-01',
      bpType: 'VENDOR',
      bpName: 'Importadora Este S.R.L.',
      taxId: makeValidPyRuc(72000),
    });

    // Empleado para proyección nómina Cashflow
    await hrSvc.createOrUpdateEmployee(ctx, {
      empCode: 'BI-EMP-01',
      firstName: 'Lorena',
      lastName: 'Benítez',
      startDate: '2023-01-01',
      ipsSubject: true,
      financialData: { salaryAmount: '4000000' },
    });

    // Inventario real (Mod 09): 2 artículos con entradas + 1 salida COGS para Pareto ABC
    const ovInv = await invSvc.getOverview(ctx);
    const wh1 = ovInv.warehouses.find((w) => w.warehouseCode === 'WH-01') ?? ovInv.warehouses[0];
    const itemA = await invSvc.createItem(ctx, {
      itemCode: `ABC-A-${tag}`,
      itemName: 'Grupo Electrógeno 100kVA',
      valuationMethod: 'MOVING_AVERAGE',
    });
    const itemB = await invSvc.createItem(ctx, {
      itemCode: `ABC-B-${tag}`,
      itemName: 'Cable Subterráneo 4x16mm',
      valuationMethod: 'MOVING_AVERAGE',
    });
    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-05',
      lines: [
        { itemId: itemA.itemId, warehouseId: wh1.warehouseId, quantity: 10, unitCostLc: 500_000 },
        { itemId: itemB.itemId, warehouseId: wh1.warehouseId, quantity: 20, unitCostLc: 10_000 },
      ],
    });
    await invSvc.createGoodsIssue(ctx, {
      postingDate: '2026-11-10',
      remarks: 'Consumo obra',
      lines: [
        { itemId: itemA.itemId, warehouseId: wh1.warehouseId, quantity: 6 },
        { itemId: itemB.itemId, warehouseId: wh1.warehouseId, quantity: 5 },
      ],
    });

    // Venta mixta en demo_items (para GL, RG 90, Margen Bruto y CxC vigente) + SIFEN offline DE
    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
           revenue_account_code, tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
         ) VALUES ($1, 'SKU-BI-10', 'Equipo Medición Digital', 'UN', 1000000, 130, '4.1.01.001', 'IVA10', 100, 600000, 10)
         ON CONFLICT (company_id, item_code) DO UPDATE SET qty_on_hand = 100, avg_cost_pyg = 600000`,
        [ctx.companyId]
      );
    });
    const arInv = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-BI-01',
      postingDate: '2026-11-15',
      dueDate: '2026-12-10',
      currencyCode: 'PYG',
      pySaleCondition: 'CREDITO',
      lines: [{ itemCode: 'SKU-BI-10', quantity: '5', unitPrice: '1000000', taxCode: 'IVA10' }],
    });

    await sifenSvc.provisionOfflineTestCertificate(ctx, {
      idCsc: '0001',
      csc: 'ABCD0000000000000000000000000000',
    });
    await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD05',
      sourceObjType: 13,
      sourceDocEntry: arInv.docEntry,
    });

    // Compra vencida (dueDate 2026-10-15) para Aging CxP y Cashflow vencido
    await purSvc.createInvoice(ctx, {
      bpCode: 'PRV-BI-01',
      bpRefNum: '001-001-0000881',
      vendorTimbrado: '16009988',
      vendorTimbradoValidTo: '2027-12-31',
      docType: 'SERVICE',
      postingDate: '2026-10-01',
      dueDate: '2026-10-15',
      lines: [{ description: 'Flete internacional', quantity: '1', unitPriceFc: '1000000', taxCode: 'IVA10' }],
    });

    // Orden de Producción real Mod 11 para Variación de Producción y Yield
    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
           qty_on_hand, avg_cost_pyg, standard_cost_lc, valuation_method, default_warehouse_code
         ) VALUES
           ($1, 'MP-BI', 'Insumo Base BI', 'UN', 10000, 2, 20, 10000, 10000, 'MOVING_AVERAGE', 'ALM-PLANTA-01'),
           ($1, 'PT-BI', 'Producto Ensamblado BI', 'UN', 50000, 7, 0, 0, 10000, 'MOVING_AVERAGE', 'ALM-PLANTA-01')
         ON CONFLICT (company_id, item_code) DO UPDATE SET
           qty_on_hand = EXCLUDED.qty_on_hand, avg_cost_pyg = EXCLUDED.avg_cost_pyg`,
        [ctx.companyId]
      );
    });
    await prodSvc.createOrUpdateBom(ctx, {
      parentItemCode: 'PT-BI',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      lines: [{ lineType: 'ITEM', itemCode: 'MP-BI', quantity: '1', issueMethod: 'BACKFLUSH' }],
    });
    const biProdOrder = await prodSvc.createOrder(ctx, {
      orderType: 'STANDARD',
      parentItemCode: 'PT-BI',
      plannedQty: '5',
      postingDate: '2026-11-18',
      startDate: '2026-11-18',
      dueDate: '2026-11-22',
      autoRelease: true,
    });
    await prodSvc.receiptFromProduction(ctx, Number(biProdOrder.doc_entry), {
      postingDate: '2026-11-19',
      qtyReceived: '5',
    });

    const suite = await rptSvc.getExecutivePyAnalyticsSuite(ctx, {
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      asOfDate: '2026-11-27',
    });

    // 1. P&G Comparativo (CMV Venta Mod 05 = 3.000.000 + Salida Inventario Mod 09 = 3.050.000)
    expect(suite.pnlComparative.summary.revenueCurrentLc).toBe(5_000_000);
    expect(suite.pnlComparative.summary.cogsCurrentLc).toBe(6_050_000);
    expect(suite.pnlComparative.summary.grossProfitCurrentLc).toBe(-1_050_000);

    // 2. Cashflow 30/60/90d
    expect(suite.cashflowForecast.monthlyPayrollOutflowLc).toBe(Math.round(4_000_000 * 1.165));
    expect(suite.cashflowForecast.buckets).toHaveLength(5);
    const vencidoBucket = suite.cashflowForecast.buckets.find((b) => b.bucketCode === 'VENCIDO')!;
    const d030Bucket = suite.cashflowForecast.buckets.find((b) => b.bucketCode === 'D0_30')!;
    expect(vencidoBucket.apOutflowLc).toBe(1_100_000);
    expect(d030Bucket.arInflowLc).toBe(5_500_000);

    // 3. Margen Bruto Real
    expect(suite.grossMargin.summary.netSalesLc).toBe(5_000_000);
    expect(suite.grossMargin.summary.cogsLc).toBe(3_000_000);
    expect(suite.grossMargin.summary.marginPct).toBe(40);
    expect(suite.grossMargin.byProduct[0].itemCode).toBe('SKU-BI-10');
    expect(suite.grossMargin.byCustomer[0].bpCode).toBe('CLI-BI-01');

    // 4. Aging CxC/CxP
    expect(suite.aging.summary.totalReceivablesLc).toBe(5_500_000);
    expect(suite.aging.summary.overduePayablesLc).toBe(1_100_000);

    // 5. Inventario ABC
    expect(suite.inventoryAbc.rows.length).toBeGreaterThanOrEqual(2);
    expect(suite.inventoryAbc.rows[0].itemCode).toBe(`ABC-A-${tag}`);
    expect(suite.inventoryAbc.rows[0].abcClass).toBe('A');
    expect(suite.inventoryAbc.rows[0].cogsOutLc).toBe(3_000_000);
    expect(suite.inventoryAbc.rows[0].turnoverRatio).toBeGreaterThan(10);

    // 5b. Variación de Producción & Yield (Mod 11)
    expect(suite.productionVariance.summary.ordersCount).toBeGreaterThanOrEqual(1);
    expect(suite.productionVariance.rows[0].yieldPct).toBe(100);
    expect(suite.productionVariance.rows[0].inputCostLc).toBe(50_000);

    // 6. Semáforo Fiscal DNIT / SIFEN / IPS
    expect(suite.fiscalSemaphore.metrics.timbradosTotal).toBe(1);
    expect(suite.fiscalSemaphore.metrics.sifenPendingBatchCount).toBe(1);
    expect(suite.fiscalSemaphore.metrics.rg90VentasCount).toBe(1);
    expect(suite.fiscalSemaphore.metrics.rg90MissingCdcCount).toBe(0);
    expect(suite.fiscalSemaphore.ipsDueDate).toBe('2026-12-15');
    expect(suite.fiscalSemaphore.overallStatus).toBe('AMARILLO');

    // 7. Libro RG 90 Estándar conectado a fin_py_rg90_ledger (no demo_o2c_flows)
    const rg90Rpt = await rptSvc.runStandardReport(ctx, {
      reportCode: 'SLS_IVA_RG90',
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
    });
    expect(rg90Rpt.summary.source).toBe('fin_py_rg90_ledger');
    expect(rg90Rpt.rows).toHaveLength(1);
    expect(String((rg90Rpt.rows[0] as { cdc_44: string }).cdc_44)).toMatch(/^\d{44}$/);
  });
});
