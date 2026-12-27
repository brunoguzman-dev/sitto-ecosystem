import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  PY_WHT_CODES,
  computeParaguayInrWithholding,
  computeParaguayRucDv,
  formatIsoToParaguayDate,
} from '@/lib/paraguay-catalog-2026';
import {
  getMod01Pool,
  Mod01AdministrationPgService,
} from '@/modules/administration/mod01-postgres.service';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod02PyTaxPgService } from '@/modules/finance/mod02-py-tax.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import {
  generateOfflineSelfSignedCert,
  verifySifenXmlSignature,
} from '@/modules/sifen/sifen-crypto-vault';
import { SifenPgService } from '@/modules/sifen/sifen-postgres.service';
import {
  SIFEN_EVENT_CODES,
  SIFEN_INNOMINADO_MAX_PYG,
  type SifenCanonicalDeInput,
} from '@/modules/sifen/sifen-shared';
import {
  generateSifenEventXmlV150,
  signAndFinalizeSifenDeV150,
  validateSifenDeXmlV150,
} from '@/modules/sifen/sifen-xmlgen-v150';

const MOD02_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let mod02Pool: Pool;
let finance: Mod02FinancePgService;
let taxPy: Mod02PyTaxPgService;
let bpSvc: Mod07BpPgService;
let salesSvc: Mod05SalesPgService;
let sifenSvc: SifenPgService;
let mod01Svc: Mod01AdministrationPgService;

const tag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  mod02Pool = new Pool({ connectionString: MOD02_URL, max: 3 });
  finance = new Mod02FinancePgService(mod02Pool);
  taxPy = new Mod02PyTaxPgService(mod02Pool);
  bpSvc = new Mod07BpPgService(mod02Pool);
  salesSvc = new Mod05SalesPgService(mod02Pool);
  sifenSvc = new SifenPgService(mod02Pool);
  mod01Svc = new Mod01AdministrationPgService(getMod01Pool());

  await taxPy.ensureSchemaInitialized();
  await bpSvc.ensureMod07SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
  await sifenSvc.ensureSifenSchemaInitialized();
});

afterAll(async () => {
  await mod02Pool.end();
});

function makeValidPyRuc(seedNum: number): string {
  const base = `800${String(10000 + (seedNum % 89000))}`;
  return `${base}-${computeParaguayRucDv(base)}`;
}

async function createIsolatedCompany(
  suffix: string,
  options?: { withElectronicTimbrado?: boolean }
): Promise<{ ctx: Mod02Context; ruc: string }> {
  const companyCode = `PF1-${suffix}-${tag}-${Math.floor(Math.random() * 999)}`;
  const ruc = makeValidPyRuc(Math.floor(Math.random() * 80000));

  const m1 = await mod01Svc.createCompany({
    companyCode,
    legalName: `Sitto Paraguay Fiscal ${suffix} S.A.`,
    taxId: ruc,
    countryCode: 'PY',
    localizationCode: 'PY_SIFEN',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    syncToMod02: false,
  });

  const m2 = await finance.createFinanceCompany({
    companyCode,
    legalName: `Sitto Paraguay Fiscal ${suffix} S.A.`,
    taxId: ruc,
    pyLegalEntityType: 'SA',
    pyTaxRegime: 'IRE_GENERAL',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    fiscalYear: 2026,
  });

  const ctx: Mod02Context = {
    companyId: m2.companyId,
    userId: m2.adminUserId,
    branchId: m2.mainBranchId,
  };

  await finance.seedStandard8DrawerAccounts(ctx);
  await salesSvc.ensureCompanySalesBootstrapped(ctx);

  if (options?.withElectronicTimbrado) {
    const m1Ctx = {
      companyId: m1.company.companyId,
      userId: m1.adminUser.userId,
      branchId: m1.mainBranch.branchId,
    };
    await mod01Svc.createPyTimbrado(m1Ctx, {
      timbradoNumber: '19001001',
      docTypeCode: 'FE',
      establishmentCode: '001',
      emissionPointCode: '001',
      validFrom: '2026-01-01',
      validTo: '2027-12-31',
      numberFrom: 1,
      numberTo: 9999999,
    });
    await mod01Svc.createPyTimbrado(m1Ctx, {
      timbradoNumber: '19001002',
      docTypeCode: 'NCE',
      establishmentCode: '001',
      emissionPointCode: '002',
      validFrom: '2026-01-01',
      validTo: '2027-12-31',
      numberFrom: 1,
      numberTo: 9999999,
    });
  }

  return { ctx, ruc };
}

function makeBaseFe(overrides?: Partial<SifenCanonicalDeInput>): SifenCanonicalDeInput {
  return {
    environment: 'OFFLINE_VALIDATED',
    idCsc: '0001',
    csc: 'ABCD0000000000000000000000000000',
    header: {
      docTypeCode: 'FE',
      timbradoNumber: '19001001',
      timbradoValidFrom: '2026-01-01',
      establishmentCode: '001',
      emissionPointCode: '001',
      docNumber: '0000010',
      issueTimestamp: '2026-11-27T11:00:00',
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
      legalName: 'Empresa Prueba Paraguay S.A.',
      tipCont: 2,
      tipReg: 3,
      address: 'Av. España 123',
      departmentCode: 1,
      departmentName: 'CAPITAL',
      districtName: 'ASUNCION',
      cityName: 'ASUNCION',
      activityCode: '46900',
      activityDesc: 'Comercio al por mayor',
    },
    recipient: {
      natRec: 1,
      tiOpe: 1,
      tiContRec: 2,
      ruc: '80012345-0',
      name: 'Cliente S.R.L.',
      address: 'Av. Mariscal López 999',
      departmentCode: 1,
      departmentName: 'CAPITAL',
      cityCode: 1,
      cityName: 'ASUNCION',
    },
    items: [
      {
        lineNum: 1,
        itemCode: 'SKU-01',
        description: 'Producto prueba',
        sifenUomCode: '77',
        uomLabel: 'UNI',
        quantity: '1',
        unitPrice: '110000',
        taxRatePct: 10,
        lineSubtotal: '100000',
        lineTax: '10000',
        lineTotal: '110000',
      },
    ],
    ...overrides,
  };
}

describe('Fase 1 — Normativa Paraguay & SIFEN v150 (DNIT + Tesakã + RG 90 + Form. 120 Art. 89)', () => {
  const cert = generateOfflineSelfSignedCert({
    commonName: '80045120-1 SITTO FASE1 TEST',
    ruc: '80045120-1',
  });

  it('1. Cumple XMLDSig sin X509IssuerSerial, schemaLocation http://, eventos 10..14 en rEnviEventoDe, SEDECO 50 Gs. y USD dTotalGs', () => {
    expect(SIFEN_EVENT_CODES.NOTIFICACION_RECEPCION.code).toBe(10);
    expect(SIFEN_EVENT_CODES.CONFORMIDAD.code).toBe(11);
    expect(SIFEN_EVENT_CODES.DISCONFORMIDAD.code).toBe(12);
    expect(SIFEN_EVENT_CODES.DESCONOCIMIENTO.code).toBe(13);
    expect(SIFEN_EVENT_CODES.NOMINACION.code).toBe(14);
    expect(SIFEN_INNOMINADO_MAX_PYG).toBe(7_000_000);

    // FE con monto no múltiplo de 50 Gs. -> SEDECO dRedon = 35, dTotGralOpe = 110000
    const sedecoDe = signAndFinalizeSifenDeV150(
      makeBaseFe({
        header: { ...makeBaseFe().header, serieNum: 'AB' },
        items: [
          {
            lineNum: 1,
            itemCode: 'SEDECO-1',
            description: 'Artículo con redondeo SEDECO 50 Gs.',
            sifenUomCode: '77',
            uomLabel: 'UNI',
            quantity: '1',
            unitPrice: '110035',
            taxRatePct: 10,
            lineSubtotal: '100032',
            lineTax: '10003',
            lineTotal: '110035',
          },
        ],
      }),
      cert.certPem,
      cert.keyPem,
      { runXmllint: false }
    );

    expect(sedecoDe.validationReport.ok).toBe(true);
    expect(sedecoDe.xmlSigned).toContain('xsi:schemaLocation="http://ekuatia.set.gov.py/sifen/xsd siRecepDE_v150.xsd"');
    expect(sedecoDe.xmlSigned).not.toContain('<X509IssuerSerial>');
    expect(sedecoDe.xmlSigned).not.toContain('<X509IssuerName>');
    expect(sedecoDe.xmlSigned).not.toContain('<X509SerialNumber>');
    expect(sedecoDe.xmlSigned).toContain('<dSerieNum>AB</dSerieNum>');
    expect(sedecoDe.xmlSigned).toContain('<dRedon>35</dRedon>');
    expect(sedecoDe.xmlSigned).toContain('<dTotOpe>110035</dTotOpe>');
    expect(sedecoDe.xmlSigned).toContain('<dTotGralOpe>110000</dTotGralOpe>');
    expect(sedecoDe.xmlSigned).toContain('<dLiqTotIVA10>32</dLiqTotIVA10>');
    expect(sedecoDe.xmlSigned).toContain('<dTotIVA>9971</dTotIVA>');
    expect(sedecoDe.xmlSigned).toContain('<cDepRec>1</cDepRec>');
    expect(sedecoDe.xmlSigned).toContain('<cCiuRec>1</cCiuRec>');

    // Moneda extranjera USD -> dTotOpeGs y dTotalGs en ErpDecimal
    const usdDe = signAndFinalizeSifenDeV150(
      makeBaseFe({
        operation: {
          tipTra: 2,
          tImp: 1,
          currencyCode: 'USD',
          exchangeRate: '7600',
          saleCondition: 'CONTADO',
        },
        items: [
          {
            lineNum: 1,
            itemCode: 'USD-1',
            description: 'Servicio exportación local USD',
            sifenUomCode: '77',
            uomLabel: 'UNI',
            quantity: '1',
            unitPrice: '110',
            taxRatePct: 10,
            lineSubtotal: '100',
            lineTax: '10',
            lineTotal: '110',
          },
        ],
      }),
      cert.certPem,
      cert.keyPem,
      { runXmllint: false }
    );
    expect(usdDe.validationReport.ok).toBe(true);
    expect(usdDe.xmlSigned).toContain('<dTotOpeGs>836000</dTotOpeGs>');
    expect(usdDe.xmlSigned).toContain('<dTotalGs>836000</dTotalGs>');

    // Evento Notificación Recepción (10) + Nominación (14) con wrapper rEnviEventoDe e Id numérico
    const evtNotRec = generateSifenEventXmlV150(
      {
        eventIdNum: 42,
        eventType: 'NOTIFICACION_RECEPCION',
        cdc44: sedecoDe.cdc44,
        reason: 'Acuse de recibo en recepción',
        issueTimestamp: '2026-11-27T12:00:00',
        receptorName: 'Receptor S.A.',
        receptorRuc: '80012345-0',
        totalGs: '110000',
      },
      cert.certPem,
      cert.keyPem
    );
    expect(evtNotRec.xmlSigned).toContain('<rEnviEventoDe');
    expect(evtNotRec.xmlSigned).toContain('<gGroupGesEve>');
    expect(evtNotRec.xmlSigned).toContain('<rEve Id="42">');
    expect(evtNotRec.xmlSigned).toContain('<dTiGDE>10</dTiGDE>');
    expect(evtNotRec.xmlSigned).toContain('<dTotalGs>110000</dTotalGs>');
    expect(verifySifenXmlSignature(evtNotRec.xmlSigned, 'rEve').valid).toBe(true);

    const evtNom = generateSifenEventXmlV150(
      {
        eventIdNum: 43,
        eventType: 'NOMINACION',
        cdc44: sedecoDe.cdc44,
        reason: 'Identificación posterior de receptor innominado (NT 27)',
        issueTimestamp: '2026-11-27T12:30:00',
        receptorName: 'Comprador Nominado S.A.',
        receptorRuc: '80099999-1',
      },
      cert.certPem,
      cert.keyPem
    );
    expect(evtNom.xmlSigned).toContain('<dTiGDE>14</dTiGDE>');
    expect(evtNom.xmlSigned).toContain('<rGeVeNom>');
    expect(verifySifenXmlSignature(evtNom.xmlSigned, 'rEve').valid).toBe(true);
  });

  it('2. Aplica NT 24 (tope Gs. 7.000.000 Innominado), NT 23 (prohibido Innominado en NCE/NDE/NRE) y reglas estrictas AFE', () => {
    // NT 24: FE Innominado >= 7.000.000 Gs. falla validación
    const overCap = signAndFinalizeSifenDeV150(
      makeBaseFe({
        recipient: {
          natRec: 2,
          tiOpe: 2,
          tipIdRec: 5,
          numIdRec: '0',
          name: 'Consumidor Final',
        },
        items: [
          {
            lineNum: 1,
            itemCode: 'BIG-1',
            description: 'Equipo industrial sin identificar',
            sifenUomCode: '77',
            uomLabel: 'UNI',
            quantity: '1',
            unitPrice: '7000000',
            taxRatePct: 10,
            lineSubtotal: '6363636',
            lineTax: '636364',
            lineTotal: '7000000',
          },
        ],
      }),
      cert.certPem,
      cert.keyPem,
      { runXmllint: false }
    );
    expect(overCap.validationReport.ok).toBe(false);
    expect(overCap.validationReport.errors.some((e) => e.includes('NT24_INNOMINADO_CAP'))).toBe(true);

    // NT 23: NCE a Innominado falla validación
    const nceInnom = signAndFinalizeSifenDeV150(
      makeBaseFe({
        header: { ...makeBaseFe().header, docTypeCode: 'NCE' },
        recipient: {
          natRec: 2,
          tiOpe: 2,
          tipIdRec: 5,
          numIdRec: '0',
          name: 'Consumidor Final',
        },
        ncde: { iMotEmi: 2, dDesMotEmi: 'Devolución' },
        associatedDe: { iTipDocAso: 1, dCdCDERef: overCap.cdc44 },
      }),
      cert.certPem,
      cert.keyPem,
      { runXmllint: false }
    );
    expect(nceInnom.validationReport.ok).toBe(false);
    expect(nceInnom.validationReport.errors.some((e) => e.includes('NT23_INNOMINADO_FORBIDDEN'))).toBe(true);

    // Si alguien inyecta X509IssuerSerial manualmente en un XML firmado, el validador lo rechaza
    const forbiddenSigXml = overCap.xmlSigned.replace(
      '</X509Certificate>',
      '</X509Certificate><X509IssuerSerial><X509IssuerName>CN=bad</X509IssuerName><X509SerialNumber>1</X509SerialNumber></X509IssuerSerial>'
    );
    const repForbidden = validateSifenDeXmlV150(forbiddenSigXml, { runXmllint: false });
    expect(repForbidden.ok).toBe(false);
    expect(repForbidden.errors.some((e) => e.includes('Secc. 7.6'))).toBe(true);

    // AFE: sin gCamIVA, iTiOpe=2, iTipDocAso=3 (Constancia Electrónica)
    const afeDe = signAndFinalizeSifenDeV150(
      makeBaseFe({
        header: { ...makeBaseFe().header, docTypeCode: 'AFE' },
        afe: {
          iNatVen: 1,
          dDesNatVen: 'No contribuyente',
          iTipIDVen: 1,
          dNumIDVen: '4512980',
          dNomVen: 'Productor Local',
          dDirVen: 'San Lorenzo',
          cDepVen: 12,
          dDesDepVen: 'CENTRAL',
        },
        associatedDe: {
          iTipDocAso: 3,
          iTipCons: 1,
          dNumCons: '10000000123',
          dNumControl: '88776655',
        },
        items: [
          {
            lineNum: 1,
            itemCode: 'AF-1',
            description: 'Servicio agrícola no contribuyente',
            sifenUomCode: '77',
            uomLabel: 'UNI',
            quantity: '1',
            unitPrice: '500000',
            taxRatePct: 0,
            lineSubtotal: '500000',
            lineTax: '0',
            lineTotal: '500000',
          },
        ],
      }),
      cert.certPem,
      cert.keyPem,
      { runXmllint: false }
    );
    expect(afeDe.validationReport.ok).toBe(true);
    expect(afeDe.xmlSigned).toContain('<iTiOpe>2</iTiOpe>');
    expect(afeDe.xmlSigned).toContain('<iTipDocAso>3</iTipDocAso>');
    expect(afeDe.xmlSigned).not.toContain('<gCamIVA>');
    expect(afeDe.xmlSigned).not.toContain('<dTotIVA>');
  });

  it('3. Auto-emite DE offline al facturar en Mod 05 y POS con timbrado ELECTRONICO_SIFEN y bloquea salida DNIT 403', async () => {
    const { ctx } = await createIsolatedCompany('AUTO', { withElectronicTimbrado: true });

    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-AUTO',
      bpType: 'CUSTOMER',
      bpName: 'Comercio Auto SIFEN S.A.',
      taxId: makeValidPyRuc(33445),
    });

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO sls_warehouses (company_id, warehouse_code, name, is_drop_ship)
         VALUES ($1, 'WH-01', 'Casa Matriz', FALSE) ON CONFLICT DO NOTHING`,
        [ctx.companyId]
      );
      await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure, unit_price_pyg, revenue_account_code, tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
         ) VALUES ($1, 'POS-ITEM', 'Producto POS Electrónico', 'UN', 100000, '4.1.01.001', 'IVA10', 100, 60000, 10)
         ON CONFLICT (company_id, item_code) DO NOTHING`,
        [ctx.companyId]
      );
    });

    // Factura normal (sin configurar certificado manual previo -> auto-aprovisiona offline)
    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-AUTO',
      postingDate: '2026-11-27',
      currencyCode: 'PYG',
      requirePyTimbrado: true,
      lines: [{ itemCode: 'POS-ITEM', quantity: '1', unitPrice: '100000', taxCode: 'IVA10' }],
    });
    expect(inv.sifenDocument).toBeDefined();
    expect(inv.sifenDocument?.cdc44).toMatch(/^\d{44}$/);
    expect(inv.sifenDocument?.status).toBe('SIGNED_OFFLINE');

    // Venta POS (createInvoiceWithPayment)
    const posRes = await salesSvc.createInvoiceWithPayment(ctx, {
      invoice: {
        bpCode: 'CLI-AUTO',
        postingDate: '2026-11-27',
        currencyCode: 'PYG',
        requirePyTimbrado: true,
        lines: [{ itemCode: 'POS-ITEM', quantity: '2', unitPrice: '100000', taxCode: 'IVA10' }],
      },
      payment: {
        cashAccountCode: '1.1.01.001',
        cashSumDoc: '220000',
      },
    });
    expect(posRes.invoice.sifenDocument?.cdc44).toMatch(/^\d{44}$/);

    const docs = await sifenSvc.listDocuments(ctx);
    expect(docs.length).toBe(2);
    expect(docs.every((d) => d.autoEmitted === true)).toBe(true);

    // Bloqueo estricto saliente DNIT
    await expect(sifenSvc.queryDnitStatus(ctx, docs[0].cdc44)).rejects.toMatchObject({
      code: 'SIFEN_OUTBOUND_DISABLED',
      statusCode: 403,
    });
  });

  it('4. Recepciona XML de proveedor en Inbox con aislamiento RLS, firma CONFORMIDAD (11) y concilia RG 90 sin duplicar', async () => {
    const { ctx: ctxA } = await createIsolatedCompany('INB-A');
    const { ctx: ctxB } = await createIsolatedCompany('INB-B');

    await sifenSvc.provisionOfflineTestCertificate(ctxA, {
      idCsc: '0001',
      csc: 'ABCD0000000000000000000000000000',
    });

    const supplierDe = signAndFinalizeSifenDeV150(
      makeBaseFe({
        issuer: {
          ...makeBaseFe().issuer,
          ruc: makeValidPyRuc(77111),
          legalName: 'Proveedor Electrónico S.A.',
        },
        items: [
          {
            lineNum: 1,
            itemCode: 'SUP-1',
            description: 'Servicio nube local',
            sifenUomCode: '77',
            uomLabel: 'UNI',
            quantity: '1',
            unitPrice: '550000',
            taxRatePct: 10,
            lineSubtotal: '500000',
            lineTax: '50000',
            lineTotal: '550000',
          },
        ],
      }),
      cert.certPem,
      cert.keyPem,
      { runXmllint: false }
    );

    const imported = await sifenSvc.importSupplierDeXml(ctxA, {
      xmlRaw: supplierDe.xmlSigned,
      syncToRg90: true,
      creditIvaAllocation: 'PROPORTIONAL',
    });
    expect(imported.cdc44).toBe(supplierDe.cdc44);
    expect(imported.rg90EntryId).toBeGreaterThan(0);

    // Empresa B NO ve el documento recibido de Empresa A (FORCE RLS)
    const listB = await sifenSvc.listInboxDocuments(ctxB);
    expect(listB).toHaveLength(0);

    // Evento receptor CONFORMIDAD (11) sobre Inbox
    const evtRes = await sifenSvc.registerReceptorEventOnInbox(ctxA, {
      inboxDocId: imported.inboxDocId,
      eventType: 'CONFORMIDAD',
      reason: 'Factura electrónica conforme a servicio contratado',
    });
    expect(evtRes.inboxDoc.status).toBe('CONFIRMED');
    expect(evtRes.inboxDoc.lastEventType).toBe('CONFORMIDAD');
    expect(evtRes.event.eventXmlSigned).toContain('<dTiGDE>11</dTiGDE>');
    expect(verifySifenXmlSignature(evtRes.event.eventXmlSigned ?? '', 'rEve').valid).toBe(true);

    // Re-sincronizar RG 90 NO duplica por cdc_44
    await taxPy.syncRg90FromOperations(ctxA, { year: 2026, month: 11 });
    const rgOut = await taxPy.exportRg90(ctxA, { year: 2026, month: 11, bookType: 'COMPRAS' });
    expect(rgOut.rows.filter((r) => r.cdc44 === supplierDe.cdc44)).toHaveLength(1);
  });

  it('5. Contabiliza Retenciones (EMITIDA->2.1.01.001, SUFRIDA->1.1.02.001, INR->2.1.05.007), exporta Tesakã, RG 90 DD/MM/YYYY y Form. 120 Art. 89', async () => {
    const { ctx } = await createIsolatedCompany('TAX1');

    expect(PY_WHT_CODES.some((c) => c.code === 'RET-INR-30')).toBe(true);
    expect(formatIsoToParaguayDate('2026-11-27')).toBe('27/11/2026');
    const inrPreview = computeParaguayInrWithholding({ grossAmountLc: '10000000', presumedBasePct: 30 });
    expect(inrPreview.taxableBaseLc).toBe('3000000');
    expect(inrPreview.effectiveRatePct).toBe('4.50');
    expect(inrPreview.withheldAmountLc).toBe('450000');

    const vendorTaxId = makeValidPyRuc(55100);
    const custTaxId = makeValidPyRuc(55200);
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'PROV-WHT',
      bpType: 'VENDOR',
      bpName: 'Proveedor Nacional S.A.',
      taxId: vendorTaxId,
    });
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-WHT',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Retenedor S.A.',
      taxId: custTaxId,
    });

    // 1. Retención EMITIDA IVA 30% -> Debita 2.1.01.001 (nunca 6.1.01.001), Acredita 2.1.05.004
    const emitIva = await taxPy.createWhtCertificate(ctx, {
      direction: 'EMITIDA',
      certificateNumber: `RET-EM-${tag}`,
      issueDate: '2026-11-15',
      bpTaxId: vendorTaxId,
      bpName: 'Proveedor Nacional S.A.',
      taxType: 'IVA',
      whtCode: 'RET-IVA-30',
      baseAmountLc: '1000000',
      ratePct: 30,
      postJournalEntry: true,
    });
    expect(Number(emitIva.retainedAmountLc)).toBe(300_000);

    // 2. Retención EMITIDA INR Base Presunta 30% -> 4,5% = 450.000 -> Acredita 2.1.05.007
    const emitInr = await taxPy.createWhtCertificate(ctx, {
      direction: 'EMITIDA',
      certificateNumber: `RET-INR-${tag}`,
      issueDate: '2026-11-16',
      bpTaxId: vendorTaxId,
      bpName: 'Cloud Foreign Corp',
      taxType: 'INR',
      whtCode: 'RET-INR-30',
      presumedBasePct: 30,
      baseAmountLc: '10000000',
      postJournalEntry: true,
    });
    expect(Number(emitInr.retainedAmountLc)).toBe(450_000);

    // 3. Retención SUFRIDA IVA -> Debita 1.1.05.003, Acredita 1.1.02.001 (nunca 1.1.01.001)
    const sufIva = await taxPy.createWhtCertificate(ctx, {
      direction: 'SUFRIDA',
      certificateNumber: `RET-SUF-${tag}`,
      issueDate: '2026-11-18',
      bpTaxId: custTaxId,
      bpName: 'Cliente Retenedor S.A.',
      taxType: 'IVA',
      whtCode: 'RET-IVA-30',
      baseAmountLc: '1000000',
      ratePct: 30,
      postJournalEntry: true,
    });
    expect(Number(sufIva.retainedAmountLc)).toBe(300_000);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const jeEmit = await client.query(
        `SELECT a.account_code, jl.debit_lc, jl.credit_lc
         FROM fin_journal_entry_lines jl
         JOIN fin_chart_of_accounts a ON a.account_id = jl.account_id AND a.company_id = jl.company_id
         WHERE jl.company_id = $1 AND jl.trans_id = $2`,
        [ctx.companyId, emitIva.journalEntryId]
      );
      expect(jeEmit.rows.some((r) => r.account_code === '2.1.01.001' && Number(r.debit_lc) === 300_000)).toBe(true);
      expect(jeEmit.rows.some((r) => r.account_code === '2.1.05.004' && Number(r.credit_lc) === 300_000)).toBe(true);
      expect(jeEmit.rows.some((r) => r.account_code === '6.1.01.001')).toBe(false);

      const jeInr = await client.query(
        `SELECT a.account_code, jl.credit_lc
         FROM fin_journal_entry_lines jl
         JOIN fin_chart_of_accounts a ON a.account_id = jl.account_id AND a.company_id = jl.company_id
         WHERE jl.company_id = $1 AND jl.trans_id = $2`,
        [ctx.companyId, emitInr.journalEntryId]
      );
      expect(jeInr.rows.some((r) => r.account_code === '2.1.05.007' && Number(r.credit_lc) === 450_000)).toBe(true);

      const jeSuf = await client.query(
        `SELECT a.account_code, jl.debit_lc, jl.credit_lc
         FROM fin_journal_entry_lines jl
         JOIN fin_chart_of_accounts a ON a.account_id = jl.account_id AND a.company_id = jl.company_id
         WHERE jl.company_id = $1 AND jl.trans_id = $2`,
        [ctx.companyId, sufIva.journalEntryId]
      );
      expect(jeSuf.rows.some((r) => r.account_code === '1.1.05.003' && Number(r.debit_lc) === 300_000)).toBe(true);
      expect(jeSuf.rows.some((r) => r.account_code === '1.1.02.001' && Number(r.credit_lc) === 300_000)).toBe(true);
      expect(jeSuf.rows.some((r) => r.account_code === '1.1.01.001')).toBe(false);
    });

    // Exportación Tesakã JSON/CSV
    const tesaka = await taxPy.exportTesakaWithholdings(ctx, {
      year: 2026,
      month: 11,
      format: 'CSV',
      markExported: true,
    });
    expect(tesaka.count).toBe(2);
    expect(tesaka.totalRetainedLc).toBe('750000');
    expect(tesaka.content).toContain('16/11/2026');

    // Prorrateo Art. 89 Ley 6380 en Form. 120 + RG 90 DD/MM/YYYY
    // Ventas Nov 2026: Gravado 10% = 5.000.000 (IVA 500k), Exento = 5.000.000 -> Proporción = 50% (0.500000)
    await taxPy.registerRg90Entry(ctx, {
      bookType: 'VENTAS',
      idTypeCode: '11',
      counterpartyTaxId: custTaxId,
      counterpartyName: 'Venta Mixta S.A.',
      issueDate: '2026-11-10',
      timbradoNumber: '16984512',
      voucherNumber: '001-001-0000011',
      gravado10Lc: '5000000',
      iva10Lc: '500000',
      exentoLc: '5000000',
      totalLc: '10500000',
    });
    // Compra indistinta (PROPORTIONAL): IVA 10% = 400.000 -> Deducible 50% = 200.000, No Deducible = 200.000
    await taxPy.registerRg90Entry(ctx, {
      bookType: 'COMPRAS',
      idTypeCode: '11',
      counterpartyTaxId: vendorTaxId,
      counterpartyName: 'Gasto Administrativo Común',
      issueDate: '2026-11-12',
      timbradoNumber: '17000111',
      voucherNumber: '001-001-0000022',
      gravado10Lc: '4000000',
      iva10Lc: '400000',
      totalLc: '4400000',
      creditIvaAllocation: 'PROPORTIONAL',
    });

    const rgTxt = await taxPy.exportRg90(ctx, {
      year: 2026,
      month: 11,
      format: 'MARANGATU_TXT',
    });
    expect(rgTxt.content).toContain('10/11/2026');
    expect(rgTxt.content).toContain('12/11/2026');

    const f120 = await taxPy.computeForm120Iva(ctx, {
      year: 2026,
      month: 11,
      persist: true,
    });
    expect(f120.ivaProrationRatio).toBe('0.500000');
    expect(f120.ivaCreditIndistinctRawLc).toBe('400000');
    expect(f120.ivaCreditProratedDeductibleLc).toBe('200000');
    expect(f120.ivaCreditNonDeductibleLc).toBe('200000');
    // Débito 500k - Crédito deducible 200k - Retención sufrida 300k = 0 a pagar
    expect(f120.taxPayableLc).toBe('0');
  });
});
