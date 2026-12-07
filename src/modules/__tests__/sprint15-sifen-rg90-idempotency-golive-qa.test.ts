import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import {
  InMemoryErpDriver,
  collectGrantsForRoleCodes,
  type ErpActorContext,
} from '@/erp/kernel';
import { createSittoErpRuntime } from '@/erp/runtime-services';
import { computeParaguayRucDv } from '@/modules/localization';
import { GET as localizationGet } from '@/app/api/v1/localization/route';

function makeActor(
  tenantId: string,
  userId: string,
  roleCode: ErpActorContext['roleCodes'][number]
): ErpActorContext {
  return {
    tenantId,
    userId,
    roleCodes: [roleCode],
    grants: collectGrantsForRoleCodes([roleCode]),
    branchIds: [],
    teamIds: [],
  };
}

function createSeededPrng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Sprints 6 & 7 — Localización Fiscal PY_SIFEN, Idempotencia, $batch ACID, DLQ, DTW y QA Gate Go-Live v1.0.0-GA', () => {
  it('Sprint 6: RUC Mod-11, Timbrados DNIT, DE v150 (CDC 44 + KuDE), Cancelación 48h, Inutilización, Contingencia, RG 90 y Tesaka', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Corporación Guaraní S.A.',
      planTier: 'COMERCIAL',
      fullName: 'Andrea Báez',
      username: 'andrea.tax',
      email: 'andrea@guarani.py',
      password: 'Password#Tax26',
    });
    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'SITTO_WALLET_INTERNAL',
      enabled: false,
    });
    for (const mod of ['INVENTORY_LOGISTICS', 'SALES_CRM_O2C', 'PURCHASING_P2P', 'ACCOUNTING_INTERNAL'] as const) {
      await erp.kernel.modules.toggleModule({ actor: admin, moduleKey: mod, enabled: true });
    }
    await erp.finance.ensureExtendedChartAccounts(admin);

    // 1. Validación RUC Paraguay Módulo 11
    const dv = computeParaguayRucDv('80012345');
    const validRuc = `80012345-${dv}`;
    expect(erp.localization.validateRuc(validRuc).valid).toBe(true);
    expect(erp.localization.validateRuc(`80012345-${(dv + 1) % 10}`).valid).toBe(false);

    // Endpoint HTTP /api/v1/localization
    const apiOk = await localizationGet(new NextRequest(`http://localhost/api/v1/localization?ruc=${validRuc}`));
    expect(apiOk.status).toBe(200);
    const apiBad = await localizationGet(
      new NextRequest(`http://localhost/api/v1/localization?ruc=80012345-${(dv + 1) % 10}`)
    );
    expect(apiBad.status).toBe(422);

    // 2. Registro de Timbrado DNIT rechazando RUC o Timbrado inválido
    await expect(
      erp.localization.createFiscalAuthorization({
        actor: admin,
        timbradoNumber: '123',
        issuerRuc: validRuc,
        issuerLegalName: 'Corporación Guaraní S.A.',
        validFromIso: '2026-01-01',
        validToIso: '2026-12-31',
      })
    ).rejects.toThrow(/LOC_INVALID_TIMBRADO/);

    const auth = await erp.localization.createFiscalAuthorization({
      actor: admin,
      timbradoNumber: '16984512',
      issuerRuc: validRuc,
      issuerLegalName: 'Corporación Guaraní S.A.',
      establishmentCode: '001',
      emissionPointCode: '002',
      validFromIso: '2026-01-01',
      validToIso: '2026-12-31',
      initialNumber: 1,
      lastNumber: 3,
    });

    // 3. Emisión Factura A/R -> DE SIFEN v150 (CDC 44 + KuDE HTML)
    const customer = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Distribuidora Sur S.R.L.',
      taxIdOpt: `80055511-${computeParaguayRucDv('80055511')}`,
      roles: ['CUSTOMER'],
    });
    const supplier = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Proveedor Litoral S.A.',
      taxIdOpt: `80044422-${computeParaguayRucDv('80044422')}`,
      roles: ['SUPPLIER'],
    });
    const item = await erp.mdm.createItem({
      actor: admin,
      name: 'Servicio Consultoría Corporativa',
      itemType: 'SERVICE',
      listPriceMinor: 1_000_000,
      standardCostMinor: 0,
    });

    const inv1 = await erp.salesAr.createArInvoice({
      actor: admin,
      partnerId: customer.id,
      postingDateIso: '2026-06-01',
      skipStockIssue: true,
      lines: [{ itemId: item.id, quantity: 1, unitPriceMinor: 1_000_000, taxPreset: 'IVA10' }],
    });

    // Timbrado fuera de vigencia rechazado
    await expect(
      erp.localization.emitElectronicDocument({
        actor: admin,
        authorizationId: auth.id,
        sourceObjType: 13,
        sourceDocId: inv1.id,
        postingDateIso: '2027-01-05',
      })
    ).rejects.toThrow(/LOC_TIMBRADO_EXPIRED_OR_INACTIVE/);

    const edoc1 = await erp.localization.emitElectronicDocument({
      actor: admin,
      authorizationId: auth.id,
      sourceObjType: 13,
      sourceDocId: inv1.id,
      postingDateIso: '2026-06-01',
    });
    expect(edoc1.cdc44).toHaveLength(44);
    expect(edoc1.fiscalNumberFormatted).toBe('001-002-0000001');
    expect(edoc1.status).toBe('AUTHORIZED');
    expect(edoc1.authorityCode).toBe('0260');
    expect(edoc1.xmlSigned).toContain('<dVerFor>150</dVerFor>');
    expect(edoc1.kudeHtml).toContain('16984512');

    // 4. Ventana legal 48h para cancelación de FE vs Cancelación válida dentro de plazo
    await expect(
      erp.localization.cancelElectronicDocument({
        actor: admin,
        edocId: edoc1.id,
        eventTimestampIso: '2026-06-05T14:00:00Z', // > 72h después de 2026-06-01T12:00:00Z
        reason: 'Error fuera de ventana legal',
      })
    ).rejects.toThrow(/SLS_EDOC_CANCELLATION_WINDOW_EXPIRED/);

    // 5. Contingencia automática y regularización
    const edocCont = await erp.localization.emitElectronicDocument({
      actor: admin,
      authorizationId: auth.id,
      sourceObjType: 13,
      sourceDocId: inv1.id,
      postingDateIso: '2026-06-02',
      simulateAuthorityDown: true,
    });
    expect(edocCont.status).toBe('CONTINGENCY_PENDING');
    expect(edocCont.isContingency).toBe(true);

    const regCont = await erp.localization.regularizeContingencyQueue({
      actor: admin,
      nowIso: '2026-06-02T18:00:00Z',
    });
    expect(regCont.regularizedCount).toBe(1);

    // 6. Cancelación dentro de 48h + Agotamiento de rango Timbrado + Inutilización
    const cancOk = await erp.localization.cancelElectronicDocument({
      actor: admin,
      edocId: edocCont.id,
      eventTimestampIso: '2026-06-03T10:00:00Z',
      reason: 'Anulación dentro de ventana de 48h',
    });
    expect(cancOk.edoc.status).toBe('CANCELLED_FISCAL');

    const edoc3 = await erp.localization.emitElectronicDocument({
      actor: admin,
      authorizationId: auth.id,
      sourceObjType: 14,
      sourceDocId: inv1.id,
      postingDateIso: '2026-06-04',
    });
    expect(edoc3.fiscalNumberFormatted).toBe('001-002-0000003');

    await expect(
      erp.localization.emitElectronicDocument({
        actor: admin,
        authorizationId: auth.id,
        sourceObjType: 13,
        sourceDocId: inv1.id,
        postingDateIso: '2026-06-05',
      })
    ).rejects.toThrow(/LOC_TIMBRADO_RANGE_EXHAUSTED/);

    const voidRangeEv = await erp.localization.voidFiscalNumberRange({
      actor: admin,
      authorizationId: auth.id,
      fromNumber: 4,
      toNumber: 5,
      reason: 'Salto por mantenimiento de rango',
    });
    expect(voidRangeEv.eventType).toBe('VOID_RANGE');

    // 7. Libros RG 90 (Ventas/Compras) y Retenciones Tesaka
    await erp.purchasingAp.createApInvoice({
      actor: admin,
      partnerId: supplier.id,
      vendorInvoiceRef: '001-001-0008812',
      postingDateIso: '2026-06-02',
      lines: [{ itemId: item.id, quantity: 1, unitCostMinor: 400_000, taxPreset: 'IVA10' }],
    });
    await erp.banking.createOutgoingPayment({
      actor: admin,
      partnerId: supplier.id,
      postingDateIso: '2026-06-05',
      means: 'BANK_TRANSFER',
      whtRatePercent: 10,
      allocations: [
        {
          docType: 'AP_INV',
          docId: 'ap1',
          docNumber: '001-001-0008812',
          appliedGrossMinor: 440_000,
          cashDiscountMinor: 0,
          netAppliedMinor: 440_000,
        },
      ],
    });

    const rg90V = await erp.localization.generateRg90TaxBookCsv({
      tenantId,
      bookType: 'VENTAS',
      fromDateIso: '2026-06-01',
      toDateIso: '2026-06-30',
    });
    expect(rg90V.rowsCount).toBe(1);
    expect(rg90V.totalIva10Minor).toBe(100_000);
    expect(rg90V.csv).toContain('16984512');

    const rg90C = await erp.localization.generateRg90TaxBookCsv({
      tenantId,
      bookType: 'COMPRAS',
      fromDateIso: '2026-06-01',
      toDateIso: '2026-06-30',
    });
    expect(rg90C.rowsCount).toBe(1);
    expect(rg90C.totalIva10Minor).toBe(40_000);

    const tesaka = await erp.localization.generateTesakaWithholdingExport({
      tenantId,
      fromDateIso: '2026-06-01',
      toDateIso: '2026-06-30',
    });
    expect(tesaka.count).toBe(1);
    expect(tesaka.totalWithheldMinor).toBe(44_000);
  });

  it('Gate 16 Enterprise: Idempotencia 5x + 409 Conflict, $batch 4-ops Rollback ACID, Webhook DLQ Replay y DTW CSV Dry-Run', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Enterprise API Paraguay S.A.',
      planTier: 'COMERCIAL',
      fullName: 'Jorge Villalba',
      username: 'jorge.api',
      email: 'jorge@api.py',
      password: 'Password#Api26',
    });
    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');
    await erp.kernel.modules.toggleModule({ actor: admin, moduleKey: 'INVENTORY_LOGISTICS', enabled: true });
    await erp.kernel.modules.toggleModule({ actor: admin, moduleKey: 'SALES_CRM_O2C', enabled: true });
    await erp.kernel.modules.toggleModule({ actor: admin, moduleKey: 'ACCOUNTING_INTERNAL', enabled: true });
    await erp.finance.ensureExtendedChartAccounts(admin);

    const cust = await erp.mdm.createBusinessPartner({ actor: admin, name: 'Cliente Idempotente', roles: ['CUSTOMER'] });
    const srv = await erp.mdm.createItem({
      actor: admin,
      name: 'Suscripción API',
      itemType: 'SERVICE',
      listPriceMinor: 500_000,
      standardCostMinor: 0,
    });

    // 1. Idempotencia 5x -> exactamente 1 factura + conflicto 409 en payload alterado
    const payloadA = { partnerId: cust.id, amount: 500_000 };
    const createdIds = new Set<string>();
    for (let i = 0; i < 5; i += 1) {
      const { result } = await erp.integrations.executeIdempotent({
        tenantId,
        idempotencyKey: 'KEY-INV-001',
        payload: payloadA,
        work: () =>
          erp.salesAr.createArInvoice({
            actor: admin,
            partnerId: cust.id,
            postingDateIso: '2026-07-01',
            skipStockIssue: true,
            lines: [{ itemId: srv.id, quantity: 1 }],
          }),
      });
      createdIds.add(result.id);
    }
    expect(createdIds.size).toBe(1);
    expect(await erp.salesAr.listArDocuments(tenantId)).toHaveLength(1);

    await expect(
      erp.integrations.executeIdempotent({
        tenantId,
        idempotencyKey: 'KEY-INV-001',
        payload: { partnerId: cust.id, amount: 999_999 },
        work: async () => null,
      })
    ).rejects.toThrow(/INT_IDEMPOTENCY_CONFLICT/);

    // 2. $batch atómico de 4 operaciones donde la #4 falla (asiento descuadrado) -> rollback total #1..#3
    const bpsBefore = (await erp.mdm.listBusinessPartners(tenantId)).length;
    await expect(
      erp.integrations.executeODataBatch({
        actor: admin,
        requests: [
          { method: 'POST', collection: 'business_partners', payload: { name: 'Batch BP 1' } },
          { method: 'POST', collection: 'business_partners', payload: { name: 'Batch BP 2' } },
          { method: 'POST', collection: 'items', payload: { name: 'Batch Item 3', itemType: 'SERVICE', listPriceMinor: 100 } },
          {
            method: 'POST',
            collection: 'journal_entries',
            payload: {
              postingDateIso: '2026-07-01',
              memo: 'Asiento inválido descuadrado',
              lines: [
                { accountCode: '5.2.01', debitMinor: 1000, creditMinor: 0, currency: 'PYG' },
                { accountCode: '1.1.01', debitMinor: 0, creditMinor: 500, currency: 'PYG' },
              ],
            },
          },
        ],
      })
    ).rejects.toThrow();
    expect((await erp.mdm.listBusinessPartners(tenantId)).length).toBe(bpsBefore);

    // 3. Webhook Backoff Exponencial -> DEAD_LETTER -> Replay Manual
    const wh = await erp.integrations.registerWebhook({
      actor: admin,
      name: 'Webhook Conector Cloud',
      targetUrl: 'https://api.partner-sitto.com.py/events',
      eventTypes: ['erp.accounting.journal_posted'],
      signingSecret: 'whsec_test_2026_enterprise',
    });
    let curWh = wh;
    for (let f = 0; f < 5; f += 1) {
      curWh = await erp.integrations.recordWebhookDeliveryResult({
        actor: admin,
        webhookId: curWh.id,
        success: false,
        errorMessage: 'HTTP 503',
      });
    }
    expect(curWh.circuitState).toBe('DEAD_LETTER');
    expect(curWh.nextRetryBackoffSeconds).toBe(480); // 2^5 * 15s

    const replayedWh = await erp.integrations.replayDeadLetterWebhook({
      actor: admin,
      webhookId: curWh.id,
    });
    expect(replayedWh.circuitState).toBe('CLOSED');
    expect(replayedWh.consecutiveFailures).toBe(0);

    // 4. DTW CSV Dry-Run (reporta todos los errores, 0 escrituras) y Commit
    const csvWithErrors = 'code,name\nBP-1,Socio A\nBP-ERR,\nBP-2,Socio B\nBP-ERR2,X';
    const parsed = erp.integrations.parseCsvToRows(csvWithErrors);
    const dryRes = await erp.integrations.runDtwImport({
      actor: admin,
      entityType: 'BUSINESS_PARTNER',
      commitMode: 'DRY_RUN',
      rows: parsed,
    });
    expect(dryRes.committed).toBe(false);
    expect(dryRes.failedCount).toBe(2);
    expect(dryRes.errorReportCsv).toContain('DTW_ROW_INVALID');
    expect((await erp.mdm.listBusinessPartners(tenantId)).length).toBe(bpsBefore);
  });

  it('QA Gate Go-Live v1.0.0-GA: Stress Test Property-Based (300+ operaciones aleatorias multi-módulo) con Integrity Audit y Balance Cuadrado al 100%', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Stress Property-Based Paraguay S.A.',
      planTier: 'COMERCIAL',
      fullName: 'Director Auditor',
      username: 'auditor.qa',
      email: 'qa@sitto.py',
      password: 'Password#Stress26',
    });
    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'SITTO_WALLET_INTERNAL',
      enabled: false,
    });
    for (const mod of [
      'INVENTORY_LOGISTICS',
      'PURCHASING_P2P',
      'SALES_CRM_O2C',
      'ACCOUNTING_INTERNAL',
    ] as const) {
      await erp.kernel.modules.toggleModule({ actor: admin, moduleKey: mod, enabled: true });
    }
    await erp.finance.ensureExtendedChartAccounts(admin);

    const branch = await erp.mdm.createBranch({ actor: admin, name: 'Matriz QA', isPrimary: true });
    const wh1 = await erp.mdm.createWarehouse({ actor: admin, branchId: branch.id, name: 'Depósito Principal' });
    const wh2 = await erp.mdm.createWarehouse({ actor: admin, branchId: branch.id, name: 'Depósito Auxiliar' });
    const stockItem = await erp.mdm.createItem({
      actor: admin,
      name: 'Insumo Industrial QA',
      itemType: 'STOCK_GOOD',
      listPriceMinor: 200_000,
      standardCostMinor: 100_000,
    });
    const srvItem = await erp.mdm.createItem({
      actor: admin,
      name: 'Servicio Mensual QA',
      itemType: 'SERVICE',
      listPriceMinor: 350_000,
      standardCostMinor: 0,
    });
    const bpCust = await erp.mdm.createBusinessPartner({ actor: admin, name: 'Cliente QA', roles: ['CUSTOMER'] });
    const bpSupp = await erp.mdm.createBusinessPartner({ actor: admin, name: 'Proveedor QA', roles: ['SUPPLIER'] });
    const hb = await erp.banking.createHouseBankAccount({
      actor: admin,
      bankCode: 'ITAU_QA',
      bankName: 'Itaú QA',
      accountNumber: '111-222-333',
      openingBookBalanceMinor: 500_000_000,
    });
    await erp.inventory.postReceipt({
      actor: admin,
      itemId: stockItem.id,
      warehouseId: wh1.id,
      quantity: 2000,
      unitCostMinor: 100_000,
      memo: 'Carga stock inicial Property-Based',
    });

    const fa = await erp.finance.createFixedAssetNic16({
      actor: admin,
      assetCode: 'AF-QA-01',
      description: 'Maquinaria QA',
      assetClass: 'MACHINERY',
      acquisitionDateIso: '2026-01-01',
      usefulLifeMonths: 60,
      method: 'STRAIGHT_LINE',
    });
    await erp.finance.capitalizeFixedAsset({
      actor: admin,
      assetId: fa.id,
      capitalizationDateIso: '2026-01-01',
      acquisitionCostMinor: 60_000_000,
    });

    const rand = createSeededPrng(20261119);
    const totalOps = 300;
    for (let step = 0; step < totalOps; step += 1) {
      const pick = Math.floor(rand() * 8);
      const dateIso = `2026-08-${String((step % 28) + 1).padStart(2, '0')}`;
      if (pick === 0) {
        await erp.salesAr.createArInvoice({
          actor: admin,
          partnerId: bpCust.id,
          postingDateIso: dateIso,
          lines: [{ itemId: stockItem.id, warehouseId: wh1.id, quantity: 1, unitPriceMinor: 200_000 }],
        });
      } else if (pick === 1) {
        await erp.purchasingAp.createApInvoice({
          actor: admin,
          partnerId: bpSupp.id,
          vendorInvoiceRef: `QA-SUPP-${step}`,
          postingDateIso: dateIso,
          directStockReceive: true,
          lines: [{ itemId: stockItem.id, warehouseId: wh1.id, quantity: 2, unitCostMinor: 100_000 }],
        });
      } else if (pick === 2) {
        await erp.banking.createIncomingPayment({
          actor: admin,
          partnerId: bpCust.id,
          postingDateIso: dateIso,
          means: 'BANK_TRANSFER',
          houseBankAccountId: hb.id,
          onAccountMinor: 150_000,
        });
      } else if (pick === 3) {
        await erp.banking.createOutgoingPayment({
          actor: admin,
          partnerId: bpSupp.id,
          postingDateIso: dateIso,
          means: 'BANK_TRANSFER',
          houseBankAccountId: hb.id,
          whtRatePercent: 5,
          onAccountMinor: 100_000,
        });
      } else if (pick === 4) {
        await erp.inventory.transferBetweenWarehouses({
          actor: admin,
          itemId: stockItem.id,
          fromWarehouseId: wh1.id,
          toWarehouseId: wh2.id,
          quantity: 1,
          memo: `Transferencia QA ${step}`,
        });
      } else if (pick === 5) {
        await erp.salesAr.createArInvoice({
          actor: admin,
          partnerId: bpCust.id,
          postingDateIso: dateIso,
          skipStockIssue: true,
          lines: [{ itemId: srvItem.id, quantity: 1, unitPriceMinor: 350_000, taxPreset: 'IVA10' }],
        });
      } else if (pick === 6) {
        await erp.hrAdvanced.postPayrollBatch({
          actor: admin,
          periodYearMonth: '2026-08',
          postingDateIso: dateIso,
          lines: [
            {
              employeeId: `emp_${step}`,
              employeeName: `Colaborador ${step}`,
              grossSalaryMinor: 3_000_000,
              netPayableMinor: 2_730_000,
            },
          ],
        });
      } else {
        await erp.purchasingAp.postLandedCosts({
          actor: admin,
          postingDateIso: dateIso,
          allocationMethod: 'VALUE',
          components: [{ name: 'Flete QA', amountMinor: 25_000 }],
          items: [
            {
              itemId: stockItem.id,
              warehouseId: wh1.id,
              quantity: 1,
              baseFobTotalMinor: 100_000,
            },
          ],
        });
      }
    }

    await erp.finance.runDepreciation({
      actor: admin,
      postingDateIso: '2026-08-31',
      assetId: fa.id,
      monthsToDepreciate: 1,
    });

    const [tb, fs, audit] = await Promise.all([
      erp.accounting.getTrialBalance(tenantId, 'PYG'),
      erp.biAdvanced.getFinancialStatements({ tenantId, asOfDateIso: '2026-12-31' }),
      erp.admin.runIntegrityAudit(admin),
    ]);

    expect(tb.balanced).toBe(true);
    expect(tb.totalDebitMinor).toBe(tb.totalCreditMinor);
    expect(fs.balanceSheet.balanceEquationHolds).toBe(true);
    expect(audit.healthy).toBe(true);
    expect(audit.anomalies).toHaveLength(0);
    expect(audit.metrics.journalEntriesChecked).toBeGreaterThanOrEqual(240);
  });
});
