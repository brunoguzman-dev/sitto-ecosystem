import { describe, expect, it } from 'vitest';
import {
  InMemoryErpDriver,
  SAP_OBJ_TYPE,
  collectGrantsForRoleCodes,
  type ErpActorContext,
} from '@/erp/kernel';
import { createSittoErpRuntime } from '@/erp/runtime-services';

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

describe('Sprint 2 (Roadmap SAP B1) — Gate 01 Admin, Gate 02 Finanzas/NIC 16 y Gate 07 Bancos', () => {
  it('Gate 01: Parametrización inmutable post-transacción, períodos (bisiesto + solapamiento), FX directo/indirecto, series y alertas anti-SQLi', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Administradora Guaraní S.R.L.',
      planTier: 'COMERCIAL',
      fullName: 'Lucía Benítez',
      username: 'lucia.admin',
      email: 'lucia@guarani.py',
      password: 'Password#Admin26',
    });
    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

    // Desacoplamiento estricto: apagar Wallet Sitto no debe frenar M1/M2/M7
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'SITTO_WALLET_INTERNAL',
      enabled: false,
    });
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'ACCOUNTING_INTERNAL',
      enabled: true,
    });
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'INVENTORY_LOGISTICS',
      enabled: true,
    });

    // 1. Parámetros de empresa iniciales sin RUC obligatorio
    const cfg = await erp.admin.upsertCompanySettings({
      actor: admin,
      patch: {
        companyName: 'Administradora Guaraní S.R.L.',
        localCurrency: 'PYG',
        systemCurrency: 'USD',
        defaultRateMethod: 'DIRECT',
        valuationMethod: 'MOVING_AVERAGE',
      },
    });
    expect(cfg.localCurrency).toBe('PYG');
    expect(cfg.taxIdOpt).toBeUndefined();

    // 2. Períodos 2024 (bisiesto Feb = 2024-02-29) y prevención de solapamiento
    const periods2024 = await erp.admin.generateFiscalYearPeriods({
      actor: admin,
      fiscalYear: 2024,
    });
    expect(periods2024).toHaveLength(12);
    expect(periods2024[1].endDateIso).toBe('2024-02-29');

    await expect(
      erp.admin.createPostingPeriod({
        actor: admin,
        periodCode: '2024-OVERLAP',
        periodName: 'Solapado',
        fiscalYear: 2024,
        monthIndex: 2,
        startDateIso: '2024-02-15',
        endDateIso: '2024-03-10',
      })
    ).rejects.toThrow(/ADM_PERIOD_OVERLAP/);

    // Cambiar 2024-03 a UNLOCKED_EXCEPT_SALES y 2024-04 a LOCKED
    const marPeriod = periods2024[2];
    const aprPeriod = periods2024[3];
    await erp.admin.updatePostingPeriodStatus({
      actor: admin,
      periodId: marPeriod.id,
      status: 'UNLOCKED_EXCEPT_SALES',
    });
    await erp.admin.updatePostingPeriodStatus({
      actor: admin,
      periodId: aprPeriod.id,
      status: 'LOCKED',
    });

    // 3. Saldos Iniciales (G/L, Socio de Negocio e Inventario) en período abierto 2024-01
    await erp.finance.ensureExtendedChartAccounts(admin);
    const obGl = await erp.admin.postOpeningBalances({
      actor: admin,
      type: 'GL_ACCOUNT',
      postingDateIso: '2024-01-05',
      glLines: [{ accountCode: '1.1.01', debitMinor: 50_000_000 }],
    });
    expect(obGl.entryNumber).toContain('AST-');

    // Tras contabilizar el primer asiento, queda bloqueado cambiar localCurrency / valuationMethod
    await expect(
      erp.admin.upsertCompanySettings({
        actor: admin,
        patch: { localCurrency: 'USD' },
      })
    ).rejects.toThrow(/ADM_SETTING_LOCKED_AFTER_POSTING/);

    // Parámetros operativos no bloqueantes sí pueden actualizarse
    const updatedCfg = await erp.admin.upsertCompanySettings({
      actor: admin,
      patch: { creditLimitMode: 'BLOCK' },
    });
    expect(updatedCfg.creditLimitMode).toBe('BLOCK');

    // Validar que 2024-03 rechaza MANUAL pero permite DN (Ventas) y 2024-04 rechaza todo
    await expect(
      erp.accounting.postJournalEntry({
        actor: admin,
        postingDateIso: '2024-03-10',
        sourceDocType: 'MANUAL',
        sourceDocId: 'm-03',
        memo: 'Gasto bloqueado en UNLOCKED_EXCEPT_SALES',
        lines: [
          { accountCode: '5.2.01', debitMinor: 100_000, creditMinor: 0, currency: 'PYG' },
          { accountCode: '1.1.01', debitMinor: 0, creditMinor: 100_000, currency: 'PYG' },
        ],
      })
    ).rejects.toThrow(/ADM_PERIOD_LOCKED/);

    const allowedSalesInMar = await erp.accounting.postJournalEntry({
      actor: admin,
      postingDateIso: '2024-03-11',
      sourceDocType: 'DN',
      sourceDocId: 'dn-03',
      memo: 'Entrega de venta permitida en UNLOCKED_EXCEPT_SALES',
      lines: [
        { accountCode: '1.1.02', debitMinor: 200_000, creditMinor: 0, currency: 'PYG' },
        { accountCode: '4.1.01', debitMinor: 0, creditMinor: 200_000, currency: 'PYG' },
      ],
    });
    expect(allowedSalesInMar.status).toBe('POSTED');

    await expect(
      erp.accounting.postJournalEntry({
        actor: admin,
        postingDateIso: '2024-04-02',
        sourceDocType: 'DN',
        sourceDocId: 'dn-04',
        memo: 'Venta bloqueada en período LOCKED',
        lines: [
          { accountCode: '1.1.02', debitMinor: 100_000, creditMinor: 0, currency: 'PYG' },
          { accountCode: '4.1.01', debitMinor: 0, creditMinor: 100_000, currency: 'PYG' },
        ],
      })
    ).rejects.toThrow(/ADM_PERIOD_LOCKED/);

    // 4. Conversión cambiaria directa/indirecta y triangulación con ErpDecimal
    const directConv = erp.admin.convertCurrencyWithMode({
      amountMinor: 10_000, // USD 100.00
      fromCurrency: 'USD',
      toCurrency: 'PYG',
      localCurrency: 'PYG',
      rate: 7500,
      method: 'DIRECT',
    });
    expect(directConv.convertedMinor).toBe(750_000);

    const indirectConv = erp.admin.convertCurrencyWithMode({
      amountMinor: 750_000,
      fromCurrency: 'PYG',
      toCurrency: 'USD',
      localCurrency: 'PYG',
      rate: '0.00013333',
      method: 'INDIRECT',
    });
    expect(indirectConv.convertedMinor).toBe(10_000); // USD 100.00

    const triConv = erp.admin.triangulateCurrencyConversion({
      amountMinor: 10_000, // EUR 100.00
      fromCurrency: 'EUR',
      toCurrency: 'USD',
      localCurrency: 'PYG',
      directRateFromToLocal: 8100,
      directRateToToLocal: 7500,
    });
    expect(triConv.localEquivalentMinor).toBe(810_000);
    expect(triConv.convertedMinor).toBe(10_800); // USD 108.00 exacto

    // 5. Series documentales correlativas con agotamiento
    await erp.admin.createDocumentSeries({
      actor: admin,
      seriesName: 'SER-ASUNCION-24',
      sapObjType: SAP_OBJ_TYPE.JOURNAL_ENTRY,
      prefix: 'ASU-',
      initialNumber: 1,
      lastNumber: 2,
      periodIndicator: '2024',
      numDigits: 4,
    });
    const seq1 = await erp.admin.allocateSeriesDocNum({
      actor: admin,
      sapObjType: SAP_OBJ_TYPE.JOURNAL_ENTRY,
      periodIndicator: '2024',
    });
    const seq2 = await erp.admin.allocateSeriesDocNum({
      actor: admin,
      sapObjType: SAP_OBJ_TYPE.JOURNAL_ENTRY,
      periodIndicator: '2024',
    });
    expect(seq1.documentNumber).toBe('ASU-0001');
    expect(seq2.documentNumber).toBe('ASU-0002');
    await expect(
      erp.admin.allocateSeriesDocNum({
        actor: admin,
        sapObjType: SAP_OBJ_TYPE.JOURNAL_ENTRY,
        periodIndicator: '2024',
      })
    ).rejects.toThrow(/ADM_SERIES_EXHAUSTED/);

    // 6. Saldos Iniciales de Socio e Inventario + Suplente + Alertas Anti-SQLi + Auditoría
    const branch = await erp.mdm.createBranch({ actor: admin, name: 'Casa Central', isPrimary: true });
    const wh = await erp.mdm.createWarehouse({ actor: admin, branchId: branch.id, name: 'Depósito A' });
    const sku = await erp.mdm.createItem({
      actor: admin,
      name: 'Router Empresarial',
      itemType: 'STOCK_GOOD',
      listPriceMinor: 600_000,
      standardCostMinor: 400_000,
    });
    const bp = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Distribuidora Chaco',
      roles: ['CUSTOMER'],
    });
    await erp.admin.postOpeningBalances({
      actor: admin,
      type: 'BUSINESS_PARTNER',
      postingDateIso: '2024-01-06',
      bpLines: [{ partnerId: bp.id, role: 'CUSTOMER', balanceMinor: 1_200_000 }],
    });
    const obInv = await erp.admin.postOpeningBalances({
      actor: admin,
      type: 'INVENTORY',
      postingDateIso: '2024-01-07',
      inventoryLines: [{ itemId: sku.id, warehouseId: wh.id, quantity: 5, unitCostMinor: 400_000 }],
    });
    expect(obInv.movementsCreated).toBe(1);

    await erp.admin.registerApprovalSubstitute({
      actor: admin,
      authorizerUserId: 'dir_fin',
      substituteUserId: 'sup_fin',
      validFromIso: '2024-01-01',
      validToIso: '2024-12-31',
    });
    const approvers = await erp.admin.resolveEffectiveApprovers({
      tenantId,
      authorizerUserId: 'dir_fin',
      asOfDateIso: '2024-06-15',
    });
    expect(approvers).toEqual(['dir_fin', 'sup_fin']);

    await expect(
      erp.admin.createAlertRule({
        actor: admin,
        name: 'Inyección SQL',
        triggerType: 'QUERY_THRESHOLD',
        allowedTable: 'journal_entries',
        queryCondition: 'totalDebitMinor > 0; DROP TABLE journal_entries;',
        frequency: 'IMMEDIATE',
        recipientUserIds: [reg.user.id],
      })
    ).rejects.toThrow(/ADM_ALERT_QUERY_UNSAFE/);

    const safeAlert = await erp.admin.createAlertRule({
      actor: admin,
      name: 'Asientos altos',
      triggerType: 'QUERY_THRESHOLD',
      allowedTable: 'journal_entries',
      queryCondition: 'totalDebitMinor > 10000000',
      frequency: 'DAILY',
      recipientUserIds: [reg.user.id],
    });
    expect(safeAlert.active).toBe(true);

    const audit = await erp.admin.runIntegrityAudit(admin);
    expect(audit.healthy).toBe(true);
    expect(audit.anomalies).toHaveLength(0);
  });

  it('Gate 02: Reglas CoA, Lotes Voucher Atómicos (Rollback total), Recurrentes, NIC 21 Auto-Storno, Cierre Anual, Presupuesto y NIC 16', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Industrias del Este S.A.',
      planTier: 'COMERCIAL',
      fullName: 'Marcos Vera',
      username: 'marcos.fin',
      email: 'marcos@este.py',
      password: 'Password#Fin2026',
    });
    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');
    const opsBuyer = makeActor(tenantId, 'usr_buyer_1', 'OPERATIONS_BUYER');
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'ACCOUNTING_INTERNAL',
      enabled: true,
    });

    await erp.finance.ensureExtendedChartAccounts(admin);

    // 1. CoA: Título no imputable, Congelada, Confidencial, Cuenta Control sin PartnerId
    const titleAcc = await erp.accounting.createAccount({
      actor: admin,
      code: '1.9.00',
      name: 'Título Activos Especiales',
      accountType: 'ASSET',
      isPostable: false,
    });
    expect(titleAcc.isPostable).toBe(false);

    await expect(
      erp.accounting.postJournalEntry({
        actor: admin,
        postingDateIso: '2026-02-01',
        sourceDocType: 'MANUAL',
        sourceDocId: 't1',
        memo: 'Intento imputar cuenta título',
        lines: [
          { accountCode: '1.9.00', debitMinor: 100_000, creditMinor: 0, currency: 'PYG' },
          { accountCode: '1.1.01', debitMinor: 0, creditMinor: 100_000, currency: 'PYG' },
        ],
      })
    ).rejects.toThrow(/FIN_ACCOUNT_NOT_POSTABLE/);

    await erp.accounting.createAccount({
      actor: admin,
      code: '5.2.99',
      name: 'Gastos Congelados',
      accountType: 'EXPENSE',
      isFrozen: true,
    });
    await expect(
      erp.accounting.postJournalEntry({
        actor: admin,
        postingDateIso: '2026-02-01',
        sourceDocType: 'MANUAL',
        sourceDocId: 't2',
        memo: 'Intento cuenta congelada',
        lines: [
          { accountCode: '5.2.99', debitMinor: 50_000, creditMinor: 0, currency: 'PYG' },
          { accountCode: '1.1.01', debitMinor: 0, creditMinor: 50_000, currency: 'PYG' },
        ],
      })
    ).rejects.toThrow(/FIN_ACCOUNT_FROZEN/);

    await erp.accounting.createAccount({
      actor: admin,
      code: '5.2.98',
      name: 'Remuneración Confidencial',
      accountType: 'EXPENSE',
      isConfidential: true,
    });
    const juniorPoster: ErpActorContext = {
      ...opsBuyer,
      grants: [
        ...opsBuyer.grants,
        {
          module: 'ACCOUNTING_INTERNAL',
          resource: '*',
          actions: ['read', 'create', 'post'],
          scope: 'TENANT',
        },
      ],
    };
    await expect(
      erp.accounting.postJournalEntry({
        actor: juniorPoster,
        postingDateIso: '2026-02-01',
        sourceDocType: 'MANUAL',
        sourceDocId: 't3',
        memo: 'Intento sin autorización confidencial',
        lines: [
          { accountCode: '5.2.98', debitMinor: 50_000, creditMinor: 0, currency: 'PYG' },
          { accountCode: '1.1.01', debitMinor: 0, creditMinor: 50_000, currency: 'PYG' },
        ],
      })
    ).rejects.toThrow(/FIN_CONFIDENTIAL_ACCOUNT_FORBIDDEN/);

    await erp.finance.updateAccountControlFlags({
      actor: admin,
      accountCode: '1.1.02',
      isControlAccount: true,
      controlRole: 'AR',
    });
    await expect(
      erp.accounting.postJournalEntry({
        actor: admin,
        postingDateIso: '2026-02-01',
        sourceDocType: 'MANUAL',
        sourceDocId: 't4',
        memo: 'Control AR sin partnerId',
        lines: [
          { accountCode: '1.1.02', debitMinor: 100_000, creditMinor: 0, currency: 'PYG' },
          { accountCode: '4.1.01', debitMinor: 0, creditMinor: 100_000, currency: 'PYG' },
        ],
      })
    ).rejects.toThrow(/FIN_INVALID_CONTROL_ACCOUNT_BP/);

    // 2. Atomic Journal Voucher Batch: 2 válidos + 3ro fallando -> ROLLBACK de TODOS los 3
    const beforeCount = (await erp.accounting.listJournalEntries(tenantId)).length;
    const failingBatch = await erp.finance.createJournalVoucherBatch({
      actor: admin,
      memo: 'Lote con fallo en línea 3',
      draftEntries: [
        {
          postingDateIso: '2026-02-10',
          memo: 'Válido 1',
          lines: [
            { accountCode: '5.2.01', debitMinor: 100_000, creditMinor: 0, currency: 'PYG' },
            { accountCode: '1.1.01', debitMinor: 0, creditMinor: 100_000, currency: 'PYG' },
          ],
        },
        {
          postingDateIso: '2026-02-10',
          memo: 'Válido 2',
          lines: [
            { accountCode: '5.2.01', debitMinor: 200_000, creditMinor: 0, currency: 'PYG' },
            { accountCode: '1.1.01', debitMinor: 0, creditMinor: 200_000, currency: 'PYG' },
          ],
        },
        {
          postingDateIso: '2026-02-10',
          memo: 'Falla por cuenta congelada',
          lines: [
            { accountCode: '5.2.99', debitMinor: 50_000, creditMinor: 0, currency: 'PYG' },
            { accountCode: '1.1.01', debitMinor: 0, creditMinor: 50_000, currency: 'PYG' },
          ],
        },
      ],
    });
    await expect(
      erp.finance.postJournalVoucherBatch({ actor: admin, batchId: failingBatch.id })
    ).rejects.toThrow(/FIN_ACCOUNT_FROZEN/);
    expect((await erp.accounting.listJournalEntries(tenantId)).length).toBe(beforeCount);

    // 3. Recurrentes y NIC 21 FX + Auto-Storno
    await erp.finance.createRecurringPosting({
      actor: admin,
      code: 'ALQ-OFICINA',
      description: 'Alquiler Mensual',
      frequency: 'MONTHLY',
      startDateIso: '2026-02-01',
      lines: [
        { accountCode: '5.2.01', debitMinor: 2_500_000, creditMinor: 0, currency: 'PYG' },
        { accountCode: '1.1.01', debitMinor: 0, creditMinor: 2_500_000, currency: 'PYG' },
      ],
    });
    const recPosted = await erp.finance.executeDueRecurringPostings({
      actor: admin,
      asOfDateIso: '2026-02-15',
    });
    expect(recPosted).toHaveLength(1);
    const tplAfter = (await erp.finance.listRecurringPostings(tenantId))[0];
    expect(tplAfter.nextExecutionDateIso).toBe('2026-03-01');

    const fxRes = await erp.finance.executeExchangeRateDifferences({
      actor: admin,
      valuationDateIso: '2026-02-28',
      autoStornoDateIso: '2026-03-01',
      foreignAccountCode: '1.1.01',
      foreignCurrency: 'USD',
      foreignAmountMinor: 100_000, // USD 1,000.00
      previousRate: 7400,
      closingRate: 7500,
    });
    expect(fxRes.differenceLocalMinor).toBe(100_000);
    expect(fxRes.valuationEntry).not.toBeNull();
    expect(fxRes.stornoEntry).not.toBeNull();

    // 4. Costos 5D y Presupuestos
    await erp.finance.upsertAccountBudget({
      actor: admin,
      accountCode: '5.2.01',
      fiscalYear: 2026,
      annualLimitMinor: 3_000_000,
      actionOnExceed: 'BLOCK',
    });
    await expect(
      erp.finance.postJournalEntryWithBudgetCheck({
        actor: admin,
        postingDateIso: '2026-02-20',
        sourceDocType: 'MANUAL',
        sourceDocId: 'bdg-over',
        memo: 'Gasto sobre presupuesto',
        lines: [
          { accountCode: '5.2.01', debitMinor: 1_000_000, creditMinor: 0, currency: 'PYG' }, // YTD 2.5M + 1M > 3M
          { accountCode: '1.1.01', debitMinor: 0, creditMinor: 1_000_000, currency: 'PYG' },
        ],
      })
    ).rejects.toThrow(/FIN_BUDGET_EXCEEDED/);

    await expect(
      erp.finance.upsertDistributionRule({
        actor: admin,
        ruleCode: 'REP-ERR',
        description: 'Suma inválida',
        dimension: 1,
        validFromIso: '2026-01-01',
        validToIso: '2026-12-31',
        allocations: [
          { costCenterId: 'cc_adm', costCenterCode: 'ADM', factorPercent: 60 },
          { costCenterId: 'cc_vta', costCenterCode: 'VTA', factorPercent: 30 },
        ],
      })
    ).rejects.toThrow(/FIN_DISTRIBUTION_SUM_INVALID/);

    // 5. Activos Fijos NIC 16 (Línea Recta, Saldo Decreciente con Switch-to-SL, Depreciación, Venta/Desguace)
    const scheduleDb = erp.finance.simulateDepreciationSchedule({
      acquisitionCostMinor: 12_000_000,
      salvageValueMinor: 0,
      usefulLifeMonths: 12,
      method: 'DECLINING_BALANCE',
      decliningFactorPercent: 200,
      switchToStraightLine: true,
    });
    expect(scheduleDb).toHaveLength(12);
    expect(scheduleDb.some((r) => r.switchedToStraightLine)).toBe(true);
    expect(scheduleDb[11].netBookValueMinor).toBe(0);
    expect(scheduleDb[11].accumulatedMinor).toBe(12_000_000);

    const fa = await erp.finance.createFixedAssetNic16({
      actor: admin,
      assetCode: 'AF-SRV-01',
      description: 'Servidor Contable',
      assetClass: 'IT_EQUIPMENT',
      acquisitionDateIso: '2026-01-10',
      usefulLifeMonths: 12,
      method: 'STRAIGHT_LINE',
      salvageValueMinor: 0,
    });
    await erp.finance.capitalizeFixedAsset({
      actor: admin,
      assetId: fa.id,
      capitalizationDateIso: '2026-01-10',
      acquisitionCostMinor: 12_000_000,
    });
    const depRes = await erp.finance.runDepreciation({
      actor: admin,
      postingDateIso: '2026-01-31',
      assetId: fa.id,
      monthsToDepreciate: 2,
    });
    expect(depRes.totalDepreciationMinor).toBe(2_000_000);
    expect(depRes.processedAssets[0].netBookValueMinor).toBe(10_000_000);

    const saleRes = await erp.finance.retireFixedAsset({
      actor: admin,
      assetId: fa.id,
      retirementDateIso: '2026-03-01',
      mode: 'SALE',
      saleProceedsMinor: 11_000_000,
    });
    expect(saleRes.asset.status).toBe('RETIRED');
    expect(saleRes.gainOrLossMinor).toBe(1_000_000); // 11M - 10M NBV = 1M ganancia

    // 6. Cierre Anual 2026: deja todas las cuentas de Ingresos y Egresos en 0
    await erp.accounting.postJournalEntry({
      actor: admin,
      postingDateIso: '2026-03-05',
      sourceDocType: 'MANUAL',
      sourceDocId: 'ing-1',
      memo: 'Ingreso por servicios antes de cierre',
      lines: [
        { accountCode: '1.1.01', debitMinor: 5_000_000, creditMinor: 0, currency: 'PYG' },
        { accountCode: '4.1.01', debitMinor: 0, creditMinor: 5_000_000, currency: 'PYG' },
      ],
    });
    const closeRes = await erp.finance.executePeriodEndClosing({
      actor: admin,
      fiscalYear: 2026,
      closingDateIso: '2026-12-31',
      fromDateIso: '2026-01-01',
      toDateIso: '2026-12-31',
    });
    expect(closeRes.closingEntries.length).toBeGreaterThanOrEqual(1);
    const tb = await erp.accounting.getTrialBalance(tenantId, 'PYG');
    expect(tb.balanced).toBe(true);
    for (const row of tb.rows) {
      if (row.accountType === 'REVENUE' || row.accountType === 'EXPENSE') {
        expect(row.naturalBalanceMinor).toBe(0);
      }
      if (row.accountCode === '3.1.03') {
        expect(row.naturalBalanceMinor).toBe(0);
      }
    }
  });

  it('Gate 07: House Banks, Pagos (WHT + Descuento + FX + PCI-DSS), Cheques (Endoso + Rechazo + Bloqueo Cancelación), Wizard ISO 20022, Extractos SHA-256 y Flujo NIC 7', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Comercial Asunción Tesorería',
      planTier: 'COMERCIAL',
      fullName: 'Sofía González',
      username: 'sofia.tes',
      email: 'sofia@tesoreria.py',
      password: 'Password#Tes2026',
    });
    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'SITTO_WALLET_INTERNAL',
      enabled: false,
    });
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'ACCOUNTING_INTERNAL',
      enabled: true,
    });
    await erp.finance.ensureExtendedChartAccounts(admin);

    const hb = await erp.banking.createHouseBankAccount({
      actor: admin,
      bankCode: 'ITAU_PY',
      bankName: 'Banco Itaú Paraguay S.A.',
      accountNumber: '700-991122-0',
      iban: 'PY09ITAU000000007009911220',
      currency: 'PYG',
      openingBookBalanceMinor: 10_000_000,
    });

    const customer = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Supermercado Central',
      roles: ['CUSTOMER'],
    });
    const supplier = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Importadora Pacífico',
      roles: ['SUPPLIER'],
    });

    // 1. PCI-DSS guard: rechazar PAN o CVV
    await expect(
      erp.banking.createIncomingPayment({
        actor: admin,
        partnerId: customer.id,
        postingDateIso: '2026-04-01',
        means: 'CARD',
        onAccountMinor: 500_000,
        card: {
          cardBrand: 'VISA',
          last4: '4242',
          voucherCode: 'VCH-01',
          amountMinor: 500_000,
          cvv: '123',
        },
      })
    ).rejects.toThrow(/BNK_PCI_CARD_DATA_FORBIDDEN/);

    // Cobro válido con tarjeta (PCI last4)
    const cardPay = await erp.banking.createIncomingPayment({
      actor: admin,
      partnerId: customer.id,
      postingDateIso: '2026-04-01',
      means: 'CARD',
      onAccountMinor: 500_000,
      card: {
        cardBrand: 'VISA',
        last4: '4242',
        voucherCode: 'VCH-01',
        amountMinor: 500_000,
      },
    });
    expect(cardPay.payment.cardLast4).toBe('4242');

    // 2. Cheques: Cobro con cheque -> Endoso a Proveedor -> Prohibido doble endoso
    const incCheck1 = await erp.banking.createIncomingPayment({
      actor: admin,
      partnerId: customer.id,
      postingDateIso: '2026-04-02',
      means: 'CHECK',
      checks: [{ checkNumber: 'CHK-100', dueDateIso: '2026-04-20', amountMinor: 1_500_000 }],
    });
    const chkId1 = incCheck1.checksCreated[0].id;

    // Endosar CHK-100 al proveedor con WHT
    const endorsePay = await erp.banking.createOutgoingPayment({
      actor: admin,
      partnerId: supplier.id,
      postingDateIso: '2026-04-03',
      means: 'ENDORSED_CHECK',
      endorsedCheckId: chkId1,
      allocations: [
        {
          docType: 'AP_INV',
          docId: 'ap_1',
          docNumber: 'F-001',
          appliedGrossMinor: 1_500_000,
          cashDiscountMinor: 0,
          netAppliedMinor: 1_500_000,
        },
      ],
    });
    expect(endorsePay.payment.status).toBe('POSTED');

    // Intentar endosar nuevamente el mismo cheque
    await expect(
      erp.banking.createOutgoingPayment({
        actor: admin,
        partnerId: supplier.id,
        postingDateIso: '2026-04-04',
        means: 'ENDORSED_CHECK',
        endorsedCheckId: chkId1,
      })
    ).rejects.toThrow(/BNK_CHECK_NOT_IN_HAND/);

    // Cobro #2 con cheque -> Depósito (Obj 25 con comisión + IVA) -> Prohibida cancelación -> Rechazo (Bounce)
    const incCheck2 = await erp.banking.createIncomingPayment({
      actor: admin,
      partnerId: customer.id,
      postingDateIso: '2026-04-05',
      means: 'CHECK',
      checks: [{ checkNumber: 'CHK-200', dueDateIso: '2026-04-06', amountMinor: 2_000_000 }],
    });
    const chkId2 = incCheck2.checksCreated[0].id;

    const depositRes = await erp.banking.createDeposit({
      actor: admin,
      houseBankAccountId: hb.id,
      postingDateIso: '2026-04-06',
      checkIds: [chkId2],
      commissionMinor: 20_000,
      commissionVatMinor: 2_000,
    });
    expect(depositRes.netBankCreditMinor).toBe(1_978_000);

    // No se puede cancelar cobro con cheque ya depositado
    await expect(
      erp.banking.cancelPayment({
        actor: admin,
        paymentId: incCheck2.payment.id,
        cancellationDateIso: '2026-04-07',
        reason: 'Intento cancelar cheque depositado',
      })
    ).rejects.toThrow(/BNK_CANNOT_CANCEL_DEPOSITED_CHECK/);

    const bounceRes = await erp.banking.bounceReceivedCheck({
      actor: admin,
      checkId: chkId2,
      bounceDateIso: '2026-04-08',
      reason: 'Fondos insuficientes',
    });
    expect(bounceRes.check.status).toBe('BOUNCED');

    // Cobro sin depósito sí se cancela inmutablemente vía contra-asiento
    const cancelCard = await erp.banking.cancelPayment({
      actor: admin,
      paymentId: cardPay.payment.id,
      cancellationDateIso: '2026-04-08',
      reason: 'Anulación voucher erróneo',
    });
    expect(cancelCard.payment.status).toBe('CANCELED');
    expect(cancelCard.reversalEntry.sourceDocType).toBe('REVERSAL');

    // 3. Payment Wizard: excluye bloqueados, netea Notas de Crédito y genera XML ISO 20022
    const wizardRec = await erp.banking.recommendPaymentWizard({
      tenantId,
      asOfDueDateIso: '2026-04-30',
      candidates: [
        {
          docId: 'f1',
          docNumber: 'FC-01',
          docType: 'AP_INV',
          partnerId: supplier.id,
          partnerName: supplier.name,
          currency: 'PYG',
          openMinor: 3_000_000,
          dueDateIso: '2026-04-15',
          ibanOrAccount: 'PY11CONT00001234',
        },
        {
          docId: 'nc1',
          docNumber: 'NC-01',
          docType: 'CREDIT_MEMO',
          partnerId: supplier.id,
          partnerName: supplier.name,
          currency: 'PYG',
          openMinor: 500_000,
          dueDateIso: '2026-04-15',
        },
        {
          docId: 'f_blk',
          docNumber: 'FC-BLK',
          docType: 'AP_INV',
          partnerId: supplier.id,
          partnerName: supplier.name,
          currency: 'PYG',
          openMinor: 900_000,
          dueDateIso: '2026-04-15',
          paymentBlock: true,
        },
      ],
    });
    expect(wizardRec.excludedBlockedItems).toHaveLength(1);
    expect(wizardRec.plans).toHaveLength(1);
    expect(wizardRec.plans[0].netToPayMinor).toBe(2_500_000); // 3M - 500k NC

    const wizExec = await erp.banking.executePaymentWizard({
      actor: admin,
      executionDateIso: '2026-04-15',
      houseBankAccountId: hb.id,
      plans: wizardRec.plans,
    });
    expect(wizExec.paymentsCreated).toHaveLength(1);
    expect(wizExec.paymentsCreated[0].netPaidMinor).toBe(2_500_000);
    expect(wizExec.iso20022Xml).toContain('urn:iso:std:iso:20022:tech:xsd:pain.001.001.09');
    expect(wizExec.iso20022Xml).toContain('<CdtTrfTxInf>');
    expect(wizExec.iso20022Xml).toContain('PY11CONT00001234');

    // 4. Pago USD con WHT + Descuento + Realized FX Diff + Extracto BSP SHA-256
    const fxOut = await erp.banking.createOutgoingPayment({
      actor: admin,
      partnerId: supplier.id,
      postingDateIso: '2026-04-16',
      currency: 'USD',
      docRate: 7600,
      means: 'BANK_TRANSFER',
      whtRatePercent: 10,
      allocations: [
        {
          docType: 'AP_INV',
          docId: 'ap_usd_1',
          docNumber: 'INV-USD-1',
          appliedGrossMinor: 10_000, // USD 100.00
          cashDiscountMinor: 1_000,  // USD 10.00 descuento
          netAppliedMinor: 9_000,    // Base WHT = USD 90.00 -> WHT 9.00 -> Pago neto = 81.00
          historicalRate: 7400,
        },
      ],
    });
    expect(fxOut.payment.whtDeductedMinor).toBe(900);
    expect(fxOut.payment.netPaidMinor).toBe(8_100);
    expect(fxOut.payment.realizedFxDiffMinor).not.toBe(0);

    // Extracto BSP: auto-match contra pago del Wizard (-2.500.000) + duplicado SHA-256 + continuidad
    const stmt1 = await erp.banking.importBankStatement({
      actor: admin,
      houseBankAccountId: hb.id,
      statementNumber: 'BSP-2026-04-A',
      statementDateIso: '2026-04-20',
      rawFileContent: 'STMT1|2026-04-15|-2500000|WIZ-2026-04-15',
      openingBalanceMinor: 10_000_000,
      closingBalanceMinor: 7_450_000,
      lines: [
        {
          valueDateIso: '2026-04-15',
          amountMinor: -2_500_000,
          reference: 'WIZ-2026-04-15',
          memo: 'Transferencia Wizard Proveedor',
        },
        {
          valueDateIso: '2026-04-20',
          amountMinor: -50_000,
          reference: 'FEE-BANK',
          memo: 'Mantenimiento cuenta bancaria',
        },
      ],
    });
    expect(stmt1.lines[0].status).toBe('MATCHED_AUTO');
    expect(stmt1.lines[1].status).toBe('UNMATCHED');

    // Archivo duplicado rechazado por SHA-256
    await expect(
      erp.banking.importBankStatement({
        actor: admin,
        houseBankAccountId: hb.id,
        statementNumber: 'BSP-DUP',
        statementDateIso: '2026-04-20',
        rawFileContent: 'STMT1|2026-04-15|-2500000|WIZ-2026-04-15',
        openingBalanceMinor: 10_000_000,
        closingBalanceMinor: 7_450_000,
        lines: [],
      })
    ).rejects.toThrow(/BNK_DUPLICATE_STATEMENT_FILE/);

    await erp.banking.finalizeBankStatement({ actor: admin, statementId: stmt1.id });

    // Salto de continuidad rechazado (openingBalance != closing anterior 7_450_000)
    await expect(
      erp.banking.importBankStatement({
        actor: admin,
        houseBankAccountId: hb.id,
        statementNumber: 'BSP-GAP',
        statementDateIso: '2026-04-30',
        rawFileContent: 'STMT2|GAP',
        openingBalanceMinor: 7_000_000,
        closingBalanceMinor: 7_000_000,
        lines: [],
      })
    ).rejects.toThrow(/BNK_STATEMENT_CONTINUITY_GAP/);

    // 5. Flujo de Caja NIC 7 e Integridad Global Balanceada
    const forecast = await erp.banking.getCashFlowForecast({
      tenantId,
      asOfDateIso: '2026-04-30',
    });
    expect(forecast.buckets).toHaveLength(5);
    const tbPyg = await erp.accounting.getTrialBalance(tenantId, 'PYG');
    expect(tbPyg.balanced).toBe(true);
    const tbUsd = await erp.accounting.getTrialBalance(tenantId, 'USD');
    expect(tbUsd.balanced).toBe(true);
  });
});
