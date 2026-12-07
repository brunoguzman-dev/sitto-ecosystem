import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Pool } from 'pg';
import { computeParaguayRucDv } from '@/lib/paraguay-catalog-2026';
import {
  getMod01Pool,
  Mod01AdministrationPgService,
} from '@/modules/administration/mod01-postgres.service';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod06PurchasingPgService } from '@/modules/purchasing/mod06-postgres.service';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import {
  buildPkzipSingleFileBuffer,
  decryptVaultSecret,
  encryptVaultSecret,
  extractPkcs12ToPem,
  generateOfflineSelfSignedCert,
  verifySifenXmlSignature,
} from '@/modules/sifen/sifen-crypto-vault';
import { SifenPgService } from '@/modules/sifen/sifen-postgres.service';
import {
  buildSifenQrUrlV150,
  computeSifenCdc44,
  computeSifenMod11Dv,
  signAndFinalizeSifenDeV150,
  verifySifenQrUrlV150,
} from '@/modules/sifen/sifen-xmlgen-v150';

const MOD02_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let mod02Pool: Pool;
let finance: Mod02FinancePgService;
let bpSvc: Mod07BpPgService;
let salesSvc: Mod05SalesPgService;
let purSvc: Mod06PurchasingPgService;
let invSvc: Mod09InventoryPgService;
let sifenSvc: SifenPgService;
let mod01Svc: Mod01AdministrationPgService;

const tag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  mod02Pool = new Pool({ connectionString: MOD02_URL, max: 3 });
  finance = new Mod02FinancePgService(mod02Pool);
  bpSvc = new Mod07BpPgService(mod02Pool);
  salesSvc = new Mod05SalesPgService(mod02Pool);
  purSvc = new Mod06PurchasingPgService(mod02Pool);
  invSvc = new Mod09InventoryPgService(mod02Pool);
  sifenSvc = new SifenPgService(mod02Pool);
  mod01Svc = new Mod01AdministrationPgService(getMod01Pool());

  await bpSvc.ensureMod07SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
  await purSvc.ensureMod06SchemaInitialized();
  await invSvc.ensureMod09SchemaInitialized();
  await sifenSvc.ensureSifenSchemaInitialized();
});

afterAll(async () => {
  await mod02Pool.end();
});

function makeValidPyRuc(seedNum: number): string {
  const base = `800${String(10000 + (seedNum % 89000))}`;
  return `${base}-${computeParaguayRucDv(base)}`;
}

async function createIsolatedPySifenCompany(suffix: string): Promise<{
  ctx: Mod02Context;
  companyCode: string;
  companyTaxId: string;
}> {
  const companyCode = `SP5-${suffix}-${tag}`;
  const taxId = makeValidPyRuc(Math.floor(Math.random() * 80000));

  const mod01Created = await mod01Svc.createCompany({
    companyCode,
    legalName: `Industria SIFEN ${suffix} S.A.`,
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
    legalName: `Industria SIFEN ${suffix} S.A.`,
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

  const mod01Ctx = {
    companyId: mod01Created.company.companyId,
    userId: mod01Created.adminUser.userId,
    branchId: mod01Created.mainBranch.branchId,
  };

  for (const [docTypeCode, timbradoNumber] of [
    ['FE', '18001001'],
    ['AFE', '18001002'],
    ['NCE', '18001003'],
    ['NDE', '18001004'],
    ['NRE', '18001005'],
  ] as const) {
    await mod01Svc.createPyTimbrado(mod01Ctx, {
      timbradoNumber,
      docTypeCode,
      establishmentCode: '001',
      emissionPointCode: '001',
      validFrom: '2026-01-01',
      validTo: '2027-12-31',
      numberFrom: 1,
      numberTo: 9999999,
    });
  }

  await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
    await client.query(
      `INSERT INTO sls_warehouses (company_id, warehouse_code, name, is_drop_ship)
       VALUES ($1, 'WH-01', 'Depósito Central Asunción', FALSE)
       ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
      [ctx.companyId]
    );
    await client.query(
      `INSERT INTO demo_items (
         company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
         revenue_account_code, tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
       ) VALUES
         ($1, 'PROD-10', 'Servidor Rack IVA 10%', 'UN', 100000, 15, '4.1.01.001', 'IVA10', 200, 60000, 10),
         ($1, 'PROD-05', 'Insumo Agro Canasta 5%', 'UN', 200000, 28, '4.1.01.001', 'IVA5', 200, 120000, 5),
         ($1, 'PROD-EX', 'Material Educativo Exento', 'UN', 50000, 7, '4.1.01.001', 'EXENTO', 200, 30000, 0)
       ON CONFLICT (company_id, item_code) DO UPDATE
       SET qty_on_hand = EXCLUDED.qty_on_hand,
           avg_cost_pyg = EXCLUDED.avg_cost_pyg,
           tax_code = EXCLUDED.tax_code,
           tax_rate_pct = EXCLUDED.tax_rate_pct`,
      [ctx.companyId]
    );
  });

  await sifenSvc.provisionOfflineTestCertificate(ctx, {
    idCsc: '0001',
    csc: 'ABCD0000000000000000000000000000',
  });

  return { ctx, companyCode, companyTaxId: taxId };
}

function inflateFirstZipEntry(zipBuf: Buffer): { filename: string; content: string } {
  expect(zipBuf.readUInt32LE(0)).toBe(0x04034b50);
  const compMethod = zipBuf.readUInt16LE(8);
  const compSize = zipBuf.readUInt32LE(18);
  const nameLen = zipBuf.readUInt16LE(26);
  const extraLen = zipBuf.readUInt16LE(28);
  const filename = zipBuf.subarray(30, 30 + nameLen).toString('utf8');
  const dataStart = 30 + nameLen + extraLen;
  const compressedSlice = zipBuf.subarray(dataStart, dataStart + compSize);
  const raw = compMethod === 8 ? zlib.inflateRawSync(compressedSlice) : compressedSlice;
  return { filename, content: raw.toString('utf8') };
}

describe('Sprint 5 — Facturación Electrónica SIFEN v150 (DNIT Paraguay Offline)', () => {
  it('0. Valida matemática CDC (Modulo 11 maxK=11), QR AA002 SHA-256, Bóveda AES-256-GCM, OpenSSL PKCS#12 + XMLDSig y PKZIP', () => {
    // Ejemplo oficial Manual Técnico SIFEN v150 pág. 207
    const officialBase43 = '0144444401700100100145282201701251587326098';
    expect(computeSifenMod11Dv(officialBase43)).toBe(8);

    const cdc = computeSifenCdc44({
      docTypeCode: 'FE',
      issuerRuc: '80045120-1',
      establishmentCode: '001',
      emissionPointCode: '001',
      docNumber: '0000001',
      tipCont: 2,
      issueDateIso: '2026-11-27',
      emissionType: 1,
      securityCode: '123456789',
    });
    expect(cdc.cdc44).toMatch(/^\d{44}$/);
    expect(computeSifenMod11Dv(cdc.base43)).toBe(cdc.dv);

    // QR AA002 + cHashQR
    const csc = 'ABCD0000000000000000000000000000';
    const qr = buildSifenQrUrlV150({
      environment: 'OFFLINE_VALIDATED',
      cdc44: cdc.cdc44,
      issueTimestamp: '2026-11-27T12:00:00',
      recipientParamName: 'dRucRec',
      recipientParamValue: '80012345',
      totalGralOpe: '480000',
      totalIva: '30000',
      itemCount: 3,
      digestValue: 'dGVzdERpZ2VzdFZhbHVlMTIzNDU2Nzg9',
      idCsc: '0001',
      csc,
    });
    expect(verifySifenQrUrlV150(qr.qrUrl, csc).valid).toBe(true);
    expect(verifySifenQrUrlV150(qr.qrUrl.replace('dTotGralOpe=480000', 'dTotGralOpe=999999'), csc).valid).toBe(false);
    expect(verifySifenQrUrlV150(`${qr.qrUrl.slice(0, -4)}0000`, csc).valid).toBe(false);

    // Bóveda AES-256-GCM
    const secretPlain = 'MI-SECRETO-CSC-TEST-2026';
    const encrypted = encryptVaultSecret(secretPlain);
    expect(encrypted).not.toContain(secretPlain);
    expect(decryptVaultSecret(encrypted)).toBe(secretPlain);
    expect(() => decryptVaultSecret(`${encrypted.slice(0, -4)}ffff`)).toThrow();

    // OpenSSL RSA-2048 -> PKCS#12 .p12 -> extractPkcs12ToPem -> XMLDSig -> tamper test
    const generated = generateOfflineSelfSignedCert({
      commonName: 'Sitto Prueba Cripto S.A.',
      ruc: '80045120-1',
    });
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sitto-p12-test-'));
    try {
      const certPath = path.join(tmpDir, 'c.pem');
      const keyPath = path.join(tmpDir, 'k.pem');
      const p12Path = path.join(tmpDir, 'bundle.p12');
      fs.writeFileSync(certPath, generated.certPem);
      fs.writeFileSync(keyPath, generated.keyPem);
      execFileSync(
        'openssl',
        [
          'pkcs12',
          '-export',
          '-out',
          p12Path,
          '-inkey',
          keyPath,
          '-in',
          certPath,
          '-passout',
          'pass:clave123',
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] }
      );
      const p12Buf = fs.readFileSync(p12Path);
      const extracted = extractPkcs12ToPem(p12Buf, 'clave123');
      expect(extracted.certPem).toContain('BEGIN CERTIFICATE');
      expect(extracted.meta.isSelfSigned).toBe(true);

      const signedDe = signAndFinalizeSifenDeV150(
        {
          environment: 'OFFLINE_VALIDATED',
          idCsc: '0001',
          csc,
          header: {
            docTypeCode: 'FE',
            timbradoNumber: '18001001',
            timbradoValidFrom: '2026-01-01',
            establishmentCode: '001',
            emissionPointCode: '001',
            docNumber: '0000001',
            issueTimestamp: '2026-11-27T12:00:00',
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
            ruc: '80045120-1',
            legalName: 'Sitto Prueba Cripto S.A.',
            tipCont: 2,
            tipReg: 8,
            address: 'Avda. Mariscal López 1234',
            departmentCode: 1,
            departmentName: 'CAPITAL',
            districtName: 'ASUNCION',
            cityCode: 1,
            cityName: 'ASUNCION',
            activityCode: '62010',
            activityDesc: 'Desarrollo de software',
          },
          recipient: {
            natRec: 1,
            tiOpe: 1,
            countryCode: 'PRY',
            tiContRec: 2,
            ruc: '80012345-6',
            name: 'Cliente Test S.A.',
          },
          items: [
            {
              lineNum: 1,
              itemCode: 'SRV-1',
              description: 'Licencia anual ERP',
              sifenUomCode: '77',
              uomLabel: 'UNI',
              quantity: '1',
              unitPrice: '100000',
              taxRatePct: 10,
              lineSubtotal: '100000',
              lineTax: '10000',
              lineTotal: '110000',
            },
          ],
        },
        extracted.certPem,
        extracted.keyPem
      );

      expect(signedDe.validationReport.ok).toBe(true);
      expect(signedDe.validationReport.checks.xmllintPassed).toBe(true);
      expect(signedDe.validationReport.checks.xmlDsigValid).toBe(true);
      expect(verifySifenXmlSignature(signedDe.xmlSigned, 'DE').valid).toBe(true);

      // Alterar importe en el XML firmado rompe XMLDSig
      const tampered = signedDe.xmlSigned.replace('Licencia anual ERP', 'Licencia ALTERADA ERP');
      expect(verifySifenXmlSignature(tampered, 'DE').valid).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // PKZIP compress + inflateRawSync
    const xmlSample = '<rLoteDE><rDE><dVerFor>150</dVerFor></rDE></rLoteDE>';
    const zipBuf = buildPkzipSingleFileBuffer('lote_test.xml', Buffer.from(xmlSample, 'utf8'));
    const unzipped = inflateFirstZipEntry(zipBuf);
    expect(unzipped.filename).toBe('lote_test.xml');
    expect(unzipped.content).toBe(xmlSample);
  });

  it('1. Emite Factura Electrónica FE (iTiDE=1) desde Mod 05 mixta IVA 10%/5%/Exenta -> XML v150, xmllint, RG 90 y PDF KuDE A4', async () => {
    const { ctx } = await createIsolatedPySifenCompany('FE');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-FE-01',
      bpType: 'CUSTOMER',
      bpName: 'Distribuidora Guaraní S.A.',
      taxId: makeValidPyRuc(21100),
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-FE-01',
      postingDate: '2026-11-27',
      currencyCode: 'PYG',
      pySaleCondition: 'CONTADO',
      lines: [
        { itemCode: 'PROD-10', quantity: '2', unitPrice: '100000', taxCode: 'IVA10' },
        { itemCode: 'PROD-05', quantity: '1', unitPrice: '200000', taxCode: 'IVA5' },
        { itemCode: 'PROD-EX', quantity: '1', unitPrice: '50000', taxCode: 'EXENTO' },
      ],
    });

    const de = await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD05',
      sourceObjType: 13,
      sourceDocEntry: inv.docEntry,
    });

    expect(de.docTypeCode).toBe('FE');
    expect(de.iTiDE).toBe(1);
    expect(de.cdc44).toMatch(/^\d{44}$/);
    expect(de.status).toBe('SIGNED_OFFLINE');
    expect(de.validationOk).toBe(true);
    expect(de.validationReport.checks.xmllintPassed).toBe(true);
    expect(de.validationReport.checks.cdcValid).toBe(true);
    expect(de.validationReport.checks.xmlDsigValid).toBe(true);
    expect(de.validationReport.checks.qrHashValid).toBe(true);
    expect(de.xmlSigned).toContain('<gCamFE>');
    expect(de.xmlSigned).toContain('<dCarQR>');
    expect(de.rg90Synced).toBe(true);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const sInv = await client.query(
        `SELECT edocument_uuid, edocument_status FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, inv.docEntry]
      );
      expect(sInv.rows[0].edocument_uuid).toBe(de.cdc44);
      expect(sInv.rows[0].edocument_status).toBe('PENDING');

      const rg = await client.query(
        `SELECT cdc_44 FROM fin_py_rg90_ledger WHERE company_id = $1 AND book_type = 'VENTAS' AND source_doc_entry = $2`,
        [ctx.companyId, inv.docEntry]
      );
      expect(rg.rows[0].cdc_44).toBe(de.cdc44);
    });

    const { pdf } = await sifenSvc.renderKudePdf(ctx, de.sifenDocId);
    const pdfText = pdf.toString('latin1');
    const cdcGrouped = de.cdc44.replace(/(.{4})/g, '$1 ').trim();
    expect(pdf.subarray(0, 8).toString('latin1')).toContain('%PDF-1.4');
    expect(pdf.length).toBeGreaterThan(1500);
    expect(pdfText).toContain(cdcGrouped);
    expect(pdfText).toContain('KuDE DE DOCUMENTO ELECTRONICO');
  });

  it('2. Emite NCE (iTiDE=5) y NDE (iTiDE=6) asociadas a FE padre vía <gCamDEAsoc> y sincroniza RG 90', async () => {
    const { ctx } = await createIsolatedPySifenCompany('NCDE');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-NCDE-01',
      bpType: 'CUSTOMER',
      bpName: 'Comercial Ypacaraí S.R.L.',
      taxId: makeValidPyRuc(32200),
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-NCDE-01',
      postingDate: '2026-11-27',
      currencyCode: 'PYG',
      pySaleCondition: 'CREDITO',
      dueDate: '2026-12-27',
      lines: [{ itemCode: 'PROD-10', quantity: '10', unitPrice: '100000', taxCode: 'IVA10' }],
    });
    const feDe = await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD05',
      sourceObjType: 13,
      sourceDocEntry: inv.docEntry,
    });

    const nce = await salesSvc.createCreditMemo(ctx, {
      bpCode: 'CLI-NCDE-01',
      postingDate: '2026-11-27',
      currencyCode: 'PYG',
      creditReason: 'Bonificación comercial',
      lines: [
        {
          baseObjType: 13,
          baseDocEntry: inv.docEntry,
          baseLineNum: 1,
          quantity: '2',
          withoutQtyPosting: true,
        },
      ],
    });
    const nceDe = await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD05',
      sourceObjType: 14,
      sourceDocEntry: nce.docEntry,
    });

    expect(nceDe.docTypeCode).toBe('NCE');
    expect(nceDe.iTiDE).toBe(5);
    expect(nceDe.validationOk).toBe(true);
    expect(nceDe.xmlSigned).toContain('<gCamNCDE>');
    expect(nceDe.xmlSigned).toContain(`<dCdCDERef>${feDe.cdc44}</dCdCDERef>`);
    expect(nceDe.rg90Synced).toBe(true);

    const nde = await salesSvc.createDebitMemo(ctx, {
      baseInvoiceDocEntry: inv.docEntry,
      postingDate: '2026-11-27',
      dueDate: '2026-12-07',
      currencyCode: 'PYG',
      reason: 'Intereses moratorios pactados',
      lines: [
        {
          description: 'Cargo financiero por prórroga',
          quantity: '1',
          unitPrice: '100000',
          taxCode: 'IVA10',
        },
      ],
    });
    const ndeDe = await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD05',
      sourceObjType: 13,
      sourceDocEntry: nde.docEntry,
      docTypeCode: 'NDE',
    });

    expect(ndeDe.docTypeCode).toBe('NDE');
    expect(ndeDe.iTiDE).toBe(6);
    expect(ndeDe.validationOk).toBe(true);
    expect(ndeDe.xmlSigned).toContain('<gCamNCDE>');
    expect(ndeDe.xmlSigned).toContain(`<dCdCDERef>${feDe.cdc44}</dCdCDERef>`);
    expect(ndeDe.rg90Synced).toBe(true);
  });

  it('3. Emite Autofactura Electrónica AFE (iTiDE=4) desde Mod 06 con vendedor CI no contribuyente y sincroniza RG 90 Compras', async () => {
    const { ctx } = await createIsolatedPySifenCompany('AFE');

    const af = await purSvc.createAutofactura(ctx, {
      sellerName: 'Ramón Benítez',
      sellerCi: '3456789',
      sellerDocType: 'CI',
      sellerAddress: 'Itauguá, Central',
      regime: 'PEQUENO_PRODUCTOR_3',
      postingDate: '2026-11-27',
      establishmentCode: '001',
      emissionPointCode: '001',
      lines: [
        {
          description: 'Acopio artesanal de insumos agrícolas locales',
          quantity: '1',
          unitPricePyg: '1000000',
        },
      ],
    });

    const afeDe = await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD06',
      sourceObjType: 18,
      sourceDocEntry: af.docEntry,
    });

    expect(afeDe.docTypeCode).toBe('AFE');
    expect(afeDe.iTiDE).toBe(4);
    expect(afeDe.validationOk).toBe(true);
    expect(afeDe.validationReport.checks.xmllintPassed).toBe(true);
    expect(afeDe.xmlSigned).toContain('<gCamAE>');
    expect(afeDe.xmlSigned).toContain('<dNumIDVen>3456789</dNumIDVen>');
    expect(afeDe.xmlSigned).toContain('Ramón Benítez');
    expect(afeDe.rg90Synced).toBe(true);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const pInv = await client.query(
        `SELECT edocument_uuid FROM pur_invoices WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, af.docEntry]
      );
      expect(pInv.rows[0].edocument_uuid).toBe(afeDe.cdc44);
    });
  });

  it('4. Emite Nota de Remisión Electrónica NRE (iTiDE=7) desde Mod 09 con <gCamNRE>, <gTransp> y totales QR en cero', async () => {
    const { ctx } = await createIsolatedPySifenCompany('NRE');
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
      postingDate: '2026-11-26',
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
      postingDate: '2026-11-27',
      fromWarehouseId: wh1.warehouseId,
      toWarehouseId: wh2.warehouseId,
      remarks: 'Traslado a sucursal Luque',
      lines: [{ itemId: item.itemId, quantity: 8 }],
    });

    const rem = await invSvc.createRemisionNote(ctx, {
      issueDate: '2026-11-27',
      transferStartDate: '2026-11-27',
      transferEndDate: '2026-11-28',
      reasonCode: 'TRASLADO_ENTRE_LOCALES',
      linkedTransferEntry: Number(trf.docEntry),
      driverName: 'Carlos Villalba',
      driverDocNumber: '4123456',
      vehiclePlate: 'AABC-123',
      trailerPlate: 'REM-801',
    });

    const nreDe = await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD09',
      sourceObjType: 67,
      sourceDocEntry: rem.remisionId,
    });

    expect(nreDe.docTypeCode).toBe('NRE');
    expect(nreDe.iTiDE).toBe(7);
    expect(nreDe.validationOk).toBe(true);
    expect(nreDe.validationReport.checks.xmllintPassed).toBe(true);
    expect(nreDe.xmlSigned).toContain('<gCamNRE>');
    expect(nreDe.xmlSigned).toContain('<gTransp>');
    expect(nreDe.xmlSigned).toContain('Carlos Villalba');
    expect(nreDe.xmlSigned).toContain('AABC-123');
    expect(nreDe.qrUrl).toContain('dTotGralOpe=0&dTotIVA=0');

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const rm = await client.query(
        `SELECT edocument_uuid FROM inv_py_remision_notes WHERE company_id = $1 AND remision_id = $2`,
        [ctx.companyId, rem.remisionId]
      );
      expect(rm.rows[0].edocument_uuid).toBe(nreDe.cdc44);
    });
  });

  it('5. Contingencia 72h + Lote ZIP/SOAP rEnviLoteDe + Eventos (Cancelación 48h/Inutilización/Conformidad) + Bloqueo Saliente 403', async () => {
    const { ctx } = await createIsolatedPySifenCompany('BATCH');
    const todayStr = new Date().toISOString().slice(0, 10);

    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-BAT-01',
      bpType: 'CUSTOMER',
      bpName: 'Consorcio Cordillera S.A.',
      taxId: makeValidPyRuc(44888),
    });

    // Activar contingencia (iTipEmi=2, 72hs)
    await sifenSvc.upsertConfig(ctx, {
      contingencyActive: true,
      contingencyReason: 'Corte de enlace ISP local durante emisión en caja',
    });

    const invCont = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-BAT-01',
      postingDate: todayStr,
      currencyCode: 'PYG',
      pySaleCondition: 'CONTADO',
      lines: [{ itemCode: 'PROD-10', quantity: '1', unitPrice: '100000', taxCode: 'IVA10' }],
    });
    const contDe = await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD05',
      sourceObjType: 13,
      sourceDocEntry: invCont.docEntry,
    });
    expect(contDe.emissionType).toBe(2);
    expect(contDe.status).toBe('CONTINGENCY_PENDING');
    expect(contDe.contingencyDeadlineAt).not.toBeNull();
    expect(contDe.xmlSigned).toContain('<iTipEmi>2</iTipEmi>');

    // Desactivar contingencia y emitir FE actual (cancelable en 48h) + FE histórica (expirada > 48h)
    await sifenSvc.upsertConfig(ctx, { contingencyActive: false, contingencyReason: null });

    const invToday = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-BAT-01',
      postingDate: todayStr,
      currencyCode: 'PYG',
      pySaleCondition: 'CONTADO',
      lines: [{ itemCode: 'PROD-10', quantity: '2', unitPrice: '100000', taxCode: 'IVA10' }],
    });
    const todayDe = await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD05',
      sourceObjType: 13,
      sourceDocEntry: invToday.docEntry,
    });

    const invOld = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-BAT-01',
      postingDate: '2026-11-05',
      currencyCode: 'PYG',
      pySaleCondition: 'CONTADO',
      lines: [{ itemCode: 'PROD-10', quantity: '1', unitPrice: '100000', taxCode: 'IVA10' }],
    });
    const oldDe = await sifenSvc.emitDeFromErpDocument(ctx, {
      sourceModule: 'MOD05',
      sourceObjType: 13,
      sourceDocEntry: invOld.docEntry,
    });

    // Empaquetar lote SOAP rEnviLoteDe + PKZIP
    const batch = await sifenSvc.packageBatch(ctx);
    expect(batch.status).toBe('PACKAGED_OFFLINE');
    expect(batch.docCount).toBe(3);
    expect(batch.soapEnvelopeXml).toContain('<rEnviLoteDe');
    expect(batch.soapEnvelopeXml).toContain('<xDE>');

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const bRow = await client.query(
        `SELECT zip_base64_payload FROM sifen_batches WHERE company_id = $1 AND batch_id = $2`,
        [ctx.companyId, batch.batchId]
      );
      const unzipped = inflateFirstZipEntry(
        Buffer.from(String(bRow.rows[0].zip_base64_payload), 'base64')
      );
      expect(unzipped.content).toContain('<rLoteDE>');
      expect(unzipped.content).toContain(contDe.cdc44);
      expect(unzipped.content).toContain(todayDe.cdc44);

      const dStatuses = await client.query(
        `SELECT status FROM sifen_documents WHERE company_id = $1 AND batch_id = $2`,
        [ctx.companyId, batch.batchId]
      );
      expect(dStatuses.rows.every((r) => r.status === 'QUEUED_BATCH')).toBe(true);
    });

    // Evento CONFORMIDAD
    const confEvt = await sifenSvc.registerEvent(ctx, {
      eventType: 'CONFORMIDAD',
      sifenDocId: contDe.sifenDocId,
      reason: 'Recepción conforme de mercaderías y comprobante',
    });
    expect(confEvt.status).toBe('SIGNED_OFFLINE');
    expect(confEvt.eventXmlSigned).toContain('<rGesEve');
    expect(confEvt.eventXmlSigned).toContain('<rGeVeConf>');
    expect(confEvt.eventXmlSigned).toContain('<Signature');

    // Evento INUTILIZACION
    const inuEvt = await sifenSvc.registerEvent(ctx, {
      eventType: 'INUTILIZACION',
      docTypeCode: 'FE',
      timbradoNumber: '18001001',
      establishmentCode: '001',
      emissionPointCode: '001',
      docNumberFrom: '0000900',
      docNumberTo: '0000905',
      reason: 'Salto de secuencia en pre-impresión de respaldo',
    });
    expect(inuEvt.eventXmlSigned).toContain('<rGeVeInu>');
    expect(inuEvt.eventXmlSigned).toContain('<dNumIn>0000900</dNumIn>');
    expect(inuEvt.eventXmlSigned).toContain('<dNumFin>0000905</dNumFin>');

    // Rechazo CANCELACION fuera de 48h en FE histórica
    await expect(
      sifenSvc.registerEvent(ctx, {
        eventType: 'CANCELACION',
        sifenDocId: oldDe.sifenDocId,
        reason: 'Intento tardío fuera de 48 horas',
      })
    ).rejects.toMatchObject({ code: 'SIFEN_CANCEL_WINDOW_EXPIRED', statusCode: 422 });

    // Cancelación FE válida dentro de 48h -> propaga a sls_invoices y RG 90 ANULADO
    const canEvt = await sifenSvc.registerEvent(ctx, {
      eventType: 'CANCELACION',
      sifenDocId: todayDe.sifenDocId,
      reason: 'Error de digitación detectado en el día de emisión',
    });
    expect(canEvt.eventXmlSigned).toContain('<rGeVeCan>');

    const todayAfter = await sifenSvc.getDocument(ctx, todayDe.sifenDocId);
    expect(todayAfter.status).toBe('CANCELLED');

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const sInv = await client.query(
        `SELECT edocument_status FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, invToday.docEntry]
      );
      expect(sInv.rows[0].edocument_status).toBe('CANCELLED');

      const rg = await client.query(
        `SELECT status FROM fin_py_rg90_ledger WHERE company_id = $1 AND cdc_44 = $2`,
        [ctx.companyId, todayDe.cdc44]
      );
      expect(rg.rows[0].status).toBe('ANULADO');
    });

    // Bloqueo estricto saliente hacia DNIT (403 SIFEN_OUTBOUND_DISABLED)
    await expect(sifenSvc.transmitBatchToDnit(ctx, batch.batchId)).rejects.toMatchObject({
      code: 'SIFEN_OUTBOUND_DISABLED',
      statusCode: 403,
    });
    await expect(sifenSvc.queryDnitStatus(ctx, contDe.cdc44)).rejects.toMatchObject({
      code: 'SIFEN_OUTBOUND_DISABLED',
      statusCode: 403,
    });
  });
});
