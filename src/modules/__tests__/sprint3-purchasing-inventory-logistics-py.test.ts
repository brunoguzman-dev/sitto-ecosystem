import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  computeParaguayAutofactura2026,
  computeParaguayImportClearance2026,
  computeParaguayRucDv,
  PY_REMISION_REASONS_2026,
  PY_SIFEN_UNITS_2026,
  resolveSifenUomCode,
  validateParaguayNcmCode,
  validateParaguayVoucherNumber,
  validateSofiaDispatchNumber,
} from '@/lib/paraguay-catalog-2026';
import {
  getMod01Pool,
  Mod01AdministrationPgService,
} from '@/modules/administration/mod01-postgres.service';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod02PyTaxPgService } from '@/modules/finance/mod02-py-tax.service';
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod06PurchasingPgService } from '@/modules/purchasing/mod06-postgres.service';

const MOD02_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let mod02Pool: Pool;
let finance: Mod02FinancePgService;
let taxPy: Mod02PyTaxPgService;
let bpSvc: Mod07BpPgService;
let purSvc: Mod06PurchasingPgService;
let invSvc: Mod09InventoryPgService;
let mod01Svc: Mod01AdministrationPgService;

const tag = Date.now().toString(36).toUpperCase();

beforeAll(() => {
  mod02Pool = new Pool({ connectionString: MOD02_URL, max: 3 });
  finance = new Mod02FinancePgService(mod02Pool);
  taxPy = new Mod02PyTaxPgService(mod02Pool);
  bpSvc = new Mod07BpPgService(mod02Pool);
  purSvc = new Mod06PurchasingPgService(mod02Pool);
  invSvc = new Mod09InventoryPgService(mod02Pool);
  mod01Svc = new Mod01AdministrationPgService(getMod01Pool());
});

afterAll(async () => {
  await mod02Pool.end();
});

async function createIsolatedPyCompanyWithMod01Timbrados(
  suffix: string
): Promise<{
  ctx: Mod02Context;
  mod01CompanyId: number;
  mod01UserId: number;
  companyCode: string;
}> {
  const companyCode = `SP3-${suffix}-${tag}`;
  const rucBase = `800${String(Math.floor(10000 + Math.random() * 89000))}`;
  const taxId = `${rucBase}-${computeParaguayRucDv(rucBase)}`;

  const mod01Created = await mod01Svc.createCompany({
    companyCode,
    legalName: `Industria Sprint 3 ${suffix} S.A.`,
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
    legalName: `Industria Sprint 3 ${suffix} S.A.`,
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
  await finance.setExchangeRate(ctx, 'USD', '2026-01-01', '7850');
  await purSvc.ensureCompanyPurchasingBootstrapped(ctx);
  await invSvc.seedParaguayInventoryCatalogs(ctx);

  const mod01Ctx = {
    companyId: mod01Created.company.companyId,
    userId: mod01Created.adminUser.userId,
    branchId: mod01Created.mainBranch.branchId,
  };

  await mod01Svc.createPyTimbrado(mod01Ctx, {
    timbradoNumber: '17001122',
    docTypeCode: 'AFE',
    establishmentCode: '001',
    emissionPointCode: '001',
    validFrom: '2026-01-01',
    validTo: '2027-12-31',
    numberFrom: 1,
    numberTo: 9999999,
  });

  await mod01Svc.createPyTimbrado(mod01Ctx, {
    timbradoNumber: '17003344',
    docTypeCode: 'NRE',
    establishmentCode: '001',
    emissionPointCode: '001',
    validFrom: '2026-01-01',
    validTo: '2027-12-31',
    numberFrom: 1,
    numberTo: 9999999,
  });

  return {
    ctx,
    mod01CompanyId: mod01Created.company.companyId,
    mod01UserId: mod01Created.adminUser.userId,
    companyCode,
  };
}

describe('Sprint 3 — Compras P2P, Importaciones SOFIA/DNA, Inventario NCM/SIFEN y Remisiones PY 2026', () => {
  it('1. Valida catálogos Paraguay 2026 (NCM, SIFEN UoM, Autofactura, SOFIA y NRE) + bootstrap Mod 09 y sync demo_items', async () => {
    expect(PY_SIFEN_UNITS_2026.some((u) => u.sifenCode === '77' && u.erpCode === 'UN')).toBe(true);
    expect(resolveSifenUomCode('KG')).toBe('83');
    expect(PY_REMISION_REASONS_2026.some((r) => r.code === 'TRASLADO_ENTRE_LOCALES')).toBe(true);

    expect(validateParaguayNcmCode('84713').valid).toBe(false);
    expect(validateParaguayNcmCode('84713019')).toMatchObject({ valid: true, formatted: '8471.30.19' });
    expect(validateParaguayVoucherNumber('001-001-0000125').valid).toBe(true);
    expect(validateSofiaDispatchNumber('26001IC04000125A').valid).toBe(true);

    const afCalc = computeParaguayAutofactura2026({ grossAmountPyg: 1_000_000, regime: 'PEQUENO_PRODUCTOR_3' });
    expect(afCalc.ireWithholdingPyg).toBe(30_000);
    expect(afCalc.netPayableToSellerPyg).toBe(970_000);

    const impCalc = computeParaguayImportClearance2026({
      fobUsd: 5000,
      freightUsd: 450,
      insuranceUsd: 75,
      customsExchangeRatePyg: 7850,
      tariffRatePct: 10,
      valuationFeePct: 0.5,
      consularFeeUsd: 40,
      localBrokerAndPortPyg: 1_000_000,
      vatRatePct: 10,
      applyIreAdvance: true,
    });
    expect(impCalc.cifUsd).toBe(5525);
    expect(impCalc.importVatPyg).toBeGreaterThan(0);
    expect(impCalc.ireAdvancePyg).toBeGreaterThan(0);

    const { ctx } = await createIsolatedPyCompanyWithMod01Timbrados('CAT');
    const ov = await invSvc.getOverview(ctx);
    expect(ov.uoms.some((u) => u.uomCode === 'UN' && u.sifenUomCode === '77')).toBe(true);
    expect(ov.uoms.some((u) => u.uomCode === 'KG' && u.sifenUomCode === '83')).toBe(true);
    expect(ov.warehouses.some((w) => w.warehouseCode === 'WH-01' && w.departmentCode === 1)).toBe(true);
    expect(ov.warehouses.some((w) => w.warehouseCode === 'WH-02' && w.departmentCode === 12)).toBe(true);

    // NCM inválido debe rechazarse con 422
    await expect(
      invSvc.createItem(ctx, {
        itemCode: `BAD-${tag}`,
        itemName: 'Artículo NCM Inválido',
        ncmCode: '1234',
      })
    ).rejects.toMatchObject({ code: 'INV_INVALID_NCM_CODE', statusCode: 422 });

    // NCM válido de 8 dígitos se formatea y se espeja en demo_items
    const item = await invSvc.createItem(ctx, {
      itemCode: `NB-${tag}`,
      itemName: 'Notebook Empresarial 16"',
      ncmCode: '84713019',
      sifenUomCode: '77',
      defaultTaxCode: 'IVA10',
      countryOfOrigin: 'PRY',
      valuationMethod: 'MOVING_AVERAGE',
    });
    expect(item.ncmCode).toBe('8471.30.19');
    expect(item.sifenUomCode).toBe('77');

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const dm = await client.query(
        `SELECT item_code, name, tax_code, tax_rate_pct FROM demo_items WHERE company_id = $1 AND item_code = $2`,
        [ctx.companyId, item.itemCode]
      );
      expect(dm.rows).toHaveLength(1);
      expect(dm.rows[0].tax_code).toBe('IVA10');
      expect(Number(dm.rows[0].tax_rate_pct)).toBe(10);
    });
  });

  it('2. Exige timbrado/vigencia DNIT en Factura Proveedor, sincroniza RG 90 COMPRAS y reconcilia Form. 120 IVA (delta = 0)', async () => {
    const { ctx } = await createIsolatedPyCompanyWithMod01Timbrados('AP');
    const vendTaxId = `80044110-${computeParaguayRucDv('80044110')}`;
    const vend = await bpSvc.createBusinessPartner(ctx, {
      bpCode: `PROV-${tag}`,
      bpType: 'VENDOR',
      bpName: 'Distribuidora Nacional S.R.L.',
      taxId: vendTaxId,
    });

    await expect(
      purSvc.createInvoice(ctx, {
        bpId: vend.bpId,
        bpRefNum: '001-001-0000101',
        vendorTimbrado: '1234',
        docType: 'SERVICE',
        postingDate: '2026-11-20',
        lines: [{ description: 'Flete Local', quantity: '1', unitPriceFc: '500000', taxCode: 'IVA10' }],
      })
    ).rejects.toMatchObject({ code: 'PUR_INVALID_VENDOR_TIMBRADO', statusCode: 422 });

    await expect(
      purSvc.createInvoice(ctx, {
        bpId: vend.bpId,
        bpRefNum: '001-001-0000102',
        vendorTimbrado: '16849201',
        vendorTimbradoValidTo: '2026-10-31',
        docType: 'SERVICE',
        postingDate: '2026-11-20',
        lines: [{ description: 'Flete Local', quantity: '1', unitPriceFc: '500000', taxCode: 'IVA10' }],
      })
    ).rejects.toMatchObject({ code: 'PUR_VENDOR_TIMBRADO_EXPIRED', statusCode: 422 });

    const inv = await purSvc.createInvoice(ctx, {
      bpId: vend.bpId,
      bpRefNum: '001-001-0000125',
      vendorTimbrado: '16849201',
      vendorTimbradoValidTo: '2027-12-31',
      docType: 'SERVICE',
      postingDate: '2026-11-20',
      dueDate: '2026-12-20',
      taxDate: '2026-11-20',
      lines: [
        { description: 'Servicio Logístico Gravado 10%', quantity: '1', unitPriceFc: '1000000', taxCode: 'IVA10' },
      ],
    });
    expect(Number(inv.netPayableLc)).toBe(1_100_000);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const rg = await client.query(
        `SELECT * FROM fin_py_rg90_ledger
         WHERE company_id = $1 AND book_type = 'COMPRAS' AND voucher_number = '001-001-0000125'`,
        [ctx.companyId]
      );
      expect(rg.rows).toHaveLength(1);
      expect(rg.rows[0].voucher_type_code).toBe('109');
      expect(Number(rg.rows[0].iva_10_lc)).toBe(100_000);
    });

    const f120 = await taxPy.computeForm120Iva(ctx, {
      year: 2026,
      month: 11,
      persist: false,
      postLiquidationJe: false,
    });
    expect(Number(f120.ivaCredit10Lc)).toBe(100_000);
    expect(Number(f120.reconciliationDeltaLc)).toBe(0);
  });

  it('3. Emite Autofactura DNIT (AFE) con timbrado Mod 01, retención IRE 3% y RG 90 código 101', async () => {
    const { ctx } = await createIsolatedPyCompanyWithMod01Timbrados('AFE');

    // Prohibido emitir Autofactura a RUC
    await expect(
      purSvc.createAutofactura(ctx, {
        sellerName: 'Empresa Con Ruc',
        sellerCi: '80045120-1',
        sellerDocType: 'CI',
        regime: 'PEQUENO_PRODUCTOR_3',
        postingDate: '2026-11-20',
        lines: [{ description: 'Compra gravada', quantity: '1', unitPricePyg: '500000' }],
      })
    ).rejects.toMatchObject({ code: 'PUR_AUTOFACTURA_RUC_FORBIDDEN', statusCode: 422 });

    const af = await purSvc.createAutofactura(ctx, {
      sellerName: 'Ramón Benítez',
      sellerCi: '3456789',
      sellerDocType: 'CI',
      sellerAddress: 'Itauguá, Central',
      regime: 'PEQUENO_PRODUCTOR_3',
      postingDate: '2026-11-20',
      establishmentCode: '001',
      emissionPointCode: '001',
      lines: [
        { description: 'Acopio artesanal de insumos locales', quantity: '1', unitPricePyg: '1000000' },
      ],
    });
    expect(af.timbradoNumber).toBe('17001122');
    expect(af.voucherNumber).toBe('001-001-0000001');
    expect(Number(af.grossAmountLc)).toBe(1_000_000);
    expect(Number(af.ireWithholdingLc)).toBe(30_000);
    expect(Number(af.netPayableLc)).toBe(970_000);
    expect(af.journalEntryId).toBeGreaterThan(0);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const rg = await client.query(
        `SELECT voucher_type_code, timbrado_number, exento_lc FROM fin_py_rg90_ledger
         WHERE company_id = $1 AND voucher_number = '001-001-0000001'`,
        [ctx.companyId]
      );
      expect(rg.rows).toHaveLength(1);
      expect(rg.rows[0].voucher_type_code).toBe('101');
      expect(Number(rg.rows[0].exento_lc)).toBe(1_000_000);

      const wht = await client.query(
        `SELECT tax_type, wht_code, retained_amount_lc FROM fin_py_wht_certificates
         WHERE company_id = $1 AND invoice_ref = '001-001-0000001'`,
        [ctx.companyId]
      );
      expect(wht.rows).toHaveLength(1);
      expect(wht.rows[0].tax_type).toBe('IRE');
      expect(wht.rows[0].wht_code).toBe('RET-IRE-3-AF');
      expect(Number(wht.rows[0].retained_amount_lc)).toBe(30_000);

      const retJe = await client.query(
        `SELECT SUM(jl.credit_lc)::NUMERIC(19,0) AS ret_cr
         FROM fin_journal_entry_lines jl
         JOIN fin_chart_of_accounts a ON a.account_id = jl.account_id AND a.company_id = jl.company_id
         WHERE jl.company_id = $1 AND jl.trans_id = $2 AND a.account_code = '2.1.06.002'`,
        [ctx.companyId, af.journalEntryId]
      );
      expect(Number(retJe.rows[0].ret_cr)).toBe(30_000);
    });
  });

  it('4. Liquida Despacho SOFIA/DNA (GRPO + Landed Cost capitalizado + Asiento IVA Importación/IRE 0,4% + RG 90 tipo 103)', async () => {
    const { ctx } = await createIsolatedPyCompanyWithMod01Timbrados('IMP');
    const brokerTaxId = `80077215-${computeParaguayRucDv('80077215')}`;
    const impVendor = await bpSvc.createBusinessPartner(ctx, {
      bpCode: `EXT-${tag}`,
      bpType: 'VENDOR',
      bpName: 'Global Pumps Miami Corp.',
      taxId: brokerTaxId,
      currencyCode: 'ALL',
    });

    await invSvc.createItem(ctx, {
      itemCode: `PUMP-${tag}`,
      itemName: 'Bomba Centrífuga Industrial',
      ncmCode: '84137090',
      valuationMethod: 'MOVING_AVERAGE',
      defaultTaxCode: 'EXENTA',
    });

    const grpo = await purSvc.createGoodsReceipt(ctx, {
      bpId: impVendor.bpId,
      postingDate: '2026-11-20',
      currencyCode: 'USD',
      exchangeRate: '7850',
      lines: [
        {
          itemCode: `PUMP-${tag}`,
          quantity: '10',
          unitPriceFc: '500',
          taxCode: 'EXENTA',
          weightTotal: '200',
          volumeTotal: '3',
        },
      ],
    });
    expect(Number(grpo.totalInventoryLc)).toBe(39_250_000);

    await expect(
      purSvc.createCustomsImportClearance(ctx, {
        bpId: impVendor.bpId,
        sofiaDispatchNumber: 'BAD',
        postingDate: '2026-11-20',
        customsExchangeRatePyg: '7850',
        fobUsd: 5000,
        freightUsd: 450,
        insuranceUsd: 75,
        tariffRatePct: 10,
        baseLines: [{ baseDocEntry: grpo.docEntry, baseLineNum: 0 }],
      })
    ).rejects.toMatchObject({ code: 'PUR_INVALID_SOFIA_DISPATCH', statusCode: 422 });

    const clr = await purSvc.createCustomsImportClearance(ctx, {
      bpId: impVendor.bpId,
      sofiaDispatchNumber: '26001IC04000125A',
      customsOffice: 'Aduana Asunción',
      postingDate: '2026-11-20',
      customsExchangeRatePyg: '7850',
      fobUsd: 5000,
      freightUsd: 450,
      insuranceUsd: 75,
      tariffRatePct: 10,
      valuationFeePct: 0.5,
      consularFeeUsd: 40,
      localBrokerAndPortPyg: 1_000_000,
      vatRatePct: 10,
      applyIreAdvance: true,
      simulate: false,
      baseLines: [
        { baseObjType: 20, baseDocEntry: grpo.docEntry, baseLineNum: 0, weightTotal: '200', volumeTotal: '3' },
      ],
    });
    expect(Number(clr.customsTaxJeId)).toBeGreaterThan(0);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const dm = await client.query(
        `SELECT avg_cost_pyg FROM demo_items WHERE company_id = $1 AND item_code = $2`,
        [ctx.companyId, `PUMP-${tag}`]
      );
      expect(Number(dm.rows[0].avg_cost_pyg)).toBeGreaterThan(3_925_000);

      const jeCheck = await client.query(
        `SELECT a.account_code, jl.debit_lc
         FROM fin_journal_entry_lines jl
         JOIN fin_chart_of_accounts a ON a.account_id = jl.account_id AND a.company_id = jl.company_id
         WHERE jl.company_id = $1 AND jl.trans_id = $2`,
        [ctx.companyId, Number(clr.customsTaxJeId)]
      );
      const acctSet = new Set(jeCheck.rows.map((r) => String(r.account_code)));
      expect(acctSet.has('1.1.05.001')).toBe(true);
      expect(acctSet.has('1.1.05.004')).toBe(true);

      const rg = await client.query(
        `SELECT voucher_type_code, source_type FROM fin_py_rg90_ledger
         WHERE company_id = $1 AND voucher_number = '26001IC04000125A'`,
        [ctx.companyId]
      );
      expect(rg.rows).toHaveLength(1);
      expect(rg.rows[0].voucher_type_code).toBe('103');
      expect(rg.rows[0].source_type).toBe('SOFIA_IMPORT');
    });
  });

  it('5 y 6. Traslada stock con Nota de Remisión NRE vinculada a Mod 01 y cuadra Libro de Inventario Ley 1.034/83 con GL 1.1.04.%', async () => {
    const { ctx } = await createIsolatedPyCompanyWithMod01Timbrados('REM');
    const ov = await invSvc.getOverview(ctx);
    const wh1 = ov.warehouses.find((w) => w.warehouseCode === 'WH-01')!;
    const wh2 = ov.warehouses.find((w) => w.warehouseCode === 'WH-02')!;

    const item = await invSvc.createItem(ctx, {
      itemCode: `TRK-${tag}`,
      itemName: 'Transformador Eléctrico 50kVA',
      ncmCode: '85042100',
      sifenUomCode: '77',
      valuationMethod: 'MOVING_AVERAGE',
    });

    await invSvc.createGoodsReceipt(ctx, {
      postingDate: '2026-11-18',
      lines: [
        {
          itemId: item.itemId,
          warehouseId: wh1.warehouseId,
          quantity: 20,
          unitCostLc: 150000,
        },
      ],
    });

    const trf = await invSvc.createStockTransferOrRequest(ctx, 67, {
      postingDate: '2026-11-20',
      fromWarehouseId: wh1.warehouseId,
      toWarehouseId: wh2.warehouseId,
      remarks: 'Reposición Sucursal Luque',
      lines: [{ itemId: item.itemId, quantity: 8 }],
    });

    // Rechaza chapa inválida
    await expect(
      invSvc.createRemisionNote(ctx, {
        issueDate: '2026-11-20',
        transferStartDate: '2026-11-20',
        transferEndDate: '2026-11-21',
        reasonCode: 'TRASLADO_ENTRE_LOCALES',
        linkedTransferEntry: Number(trf.docEntry),
        driverName: 'Carlos Villalba',
        driverDocNumber: '4123456',
        vehiclePlate: '!!',
      })
    ).rejects.toMatchObject({ code: 'INV_INVALID_REMISION', statusCode: 422 });

    // Remisión NRE ligada a Transferencia y Timbrado Mod 01 NRE
    const rem = await invSvc.createRemisionNote(ctx, {
      issueDate: '2026-11-20',
      transferStartDate: '2026-11-20',
      transferEndDate: '2026-11-21',
      reasonCode: 'TRASLADO_ENTRE_LOCALES',
      linkedTransferEntry: Number(trf.docEntry),
      driverName: 'Carlos Villalba',
      driverDocNumber: '4123456',
      vehiclePlate: 'AABC-123',
      trailerPlate: 'REM-801',
    });
    expect(rem.timbradoNumber).toBe('17003344');
    expect(rem.remisionNumber).toBe('001-001-0000001');
    expect(rem.originDepartmentCode).toBe(1);
    expect(rem.destDepartmentCode).toBe(12);
    expect(rem.lines).toHaveLength(1);
    expect(rem.lines[0].ncmCode).toBe('8504.21.00');
    expect(Number(rem.lines[0].quantity)).toBe(8);

    const transit = await invSvc.updateRemisionStatus(ctx, rem.remisionId, 'EN_TRANSITO');
    expect(transit.status).toBe('EN_TRANSITO');
    const delivered = await invSvc.updateRemisionStatus(ctx, rem.remisionId, 'ENTREGADA');
    expect(delivered.status).toBe('ENTREGADA');

    // Escenario 6: Libro de Inventario Ley N.° 1.034/83 100% cuadrado con GL 1.1.04.%
    const libro = await invSvc.runInventoryReport(ctx, 'libro-inventario-ley1034', {
      asOfDate: '2026-11-30',
    });
    expect(String(libro.legalBasis)).toContain('Ley N.° 1.034/83');
    expect(Number(libro.bookTotalValueLc)).toBe(3_000_000);
    expect(Number(libro.glInventoryBalanceLc)).toBe(3_000_000);
    expect(libro.reconciliationDiffLc).toBe('0.00');
  });
});
