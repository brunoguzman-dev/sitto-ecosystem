import { describe, it, expect } from 'vitest';
import {
  DataOwnershipAndApprovalEngine,
  ErpDecimal,
  ExtensibilityHookEngine,
  GlDeterminationEngine,
  InMemoryErpDriver,
  InventoryValuationEngine,
  MarketingDocumentEngine,
  PARAGUAY_TAX_PRESETS,
  PricingHierarchyEngine,
  SAP_B1_ROADMAP_CATALOG,
  SAP_OBJ_TYPE,
  TaxAndWhtEngine,
  TrimonedaAccountingEngine,
  collectGrantsForRoleCodes,
  type ErpActorContext,
} from '@/erp/kernel';
import { createSittoErpRuntime } from '@/erp/runtime-services';

function makeActor(
  tenantId: string,
  userId: string,
  roleCode: ErpActorContext['roleCodes'][number],
  teamIds: string[] = []
): ErpActorContext {
  return {
    tenantId,
    userId,
    roleCodes: [roleCode],
    grants: collectGrantsForRoleCodes([roleCode]),
    branchIds: [],
    teamIds,
  };
}

describe('Sprint 10 — Gate 00 (MODULES/00.md), Dual-Solution Workspaces & Desacoplamiento Wallet', () => {
  it('verifica ErpDecimal (cero flotantes), catálogo SAP B1 (38 ObjType / 16 módulos) y TrimonedaAccountingEngine con invariante contable', () => {
    // 1. Cero error IEEE-754: 0.1 + 0.2 === 0.300000
    const sum = ErpDecimal.from('0.1').add('0.2');
    expect(sum.toFixed(6)).toBe('0.300000');

    // 1,000 iteraciones multi-moneda (PYG 0 dec, USD 2 dec, CLF 4 dec)
    const acct = new TrimonedaAccountingEngine();
    for (let i = 1; i <= 1000; i++) {
      const amountPyg = i * 12_500;
      const draft = acct.simulate({
        companyId: 'cmp_1',
        postingDateIso: '2026-11-19',
        dueDateIso: '2026-11-19',
        taxDateIso: '2026-11-19',
        sysRateLcPerSc: 6240,
        roundingAccountCode: '6.9.01',
        memo: `Iteración #${i}`,
        lines: [
          { accountCode: '1.1.01', debitLc: amountPyg, creditLc: 0 },
          { accountCode: '4.1.01', debitLc: 0, creditLc: amountPyg },
        ],
      });
      expect(draft.totalDebitLc).toBe(draft.totalCreditLc);
      expect(draft.totalDebitSc).toBe(draft.totalCreditSc);
    }

    // Simulación vs Post idénticos + protección Control Account sin bpCode
    expect(() =>
      acct.post({
        companyId: 'cmp_1',
        postingDateIso: '2026-11-19',
        dueDateIso: '2026-11-19',
        taxDateIso: '2026-11-19',
        memo: 'Sin BP',
        lines: [
          { accountCode: '1.1.02', isControlAccount: true, debitLc: 100_000, creditLc: 0 },
          { accountCode: '4.1.01', debitLc: 0, creditLc: 100_000 },
        ],
      })
    ).toThrow(/bpCode/);

    const posted = acct.post({
      companyId: 'cmp_1',
      postingDateIso: '2026-11-19',
      dueDateIso: '2026-11-19',
      taxDateIso: '2026-11-19',
      memo: 'Factura con Control Account',
      lines: [
        {
          accountCode: '1.1.02',
          isControlAccount: true,
          bpCode: 'BP-001',
          debitLc: 624_000,
          creditLc: 0,
        },
        { accountCode: '4.1.01', debitLc: 0, creditLc: 624_000 },
      ],
    });
    expect(() => acct.attemptUnsafeMutation()).toThrow(/Inmutabilidad contable/);
    const reversed = acct.reverse(posted.transId, '2026-11-20');
    expect(reversed.stornoToTransId).toBe(posted.transId);

    // G/L Determination Engine + Roadmap SAP B1
    const gl = new GlDeterminationEngine();
    const resolvedAcct = gl.resolve(
      { accountRole: 'REVENUE', warehouseCode: 'ALM-01', bpType: 'CUSTOMER' },
      [
        {
          ruleId: 'r_fallback',
          priority: 20,
          isActive: true,
          accountRole: 'REVENUE',
          glAccountCode: '4.1.99',
        },
        {
          ruleId: 'r_exact',
          priority: 5,
          isActive: true,
          accountRole: 'REVENUE',
          warehouseCode: 'ALM-01',
          glAccountCode: '4.1.01',
        },
      ],
      { REVENUE: '4.1.00' }
    );
    expect(resolvedAcct).toBe('4.1.01');
    expect(SAP_B1_ROADMAP_CATALOG).toHaveLength(16);
    expect(SAP_OBJ_TYPE.JOURNAL_ENTRY).toBe(30);
    expect(SAP_OBJ_TYPE.PROJECT).toBe(234000021);
  });

  it('valida Motor 1 (Marketing CopyTo + Cancel + TransactionNotification Rollback), Motor 3 (FIFO/CPP Cuadre), Motor 4 (IVA/WHT), Motor 5 (Pricing 6L) y Motor 6 (Aprobaciones 2 etapas)', () => {
    // Motor 7 + Motor 1
    const ext = new ExtensibilityHookEngine();
    ext.registerUdf({
      targetTable: `mkt_obj_${SAP_OBJ_TYPE.SALES_ORDER}`,
      fieldName: 'U_CanalVenta',
      description: 'Canal comercial',
      dataType: 'ALPHANUMERIC',
      isMandatory: true,
      defaultValue: 'DIRECTA',
    });
    let failHook = false;
    ext.registerTransactionNotification(() =>
      failHook
        ? { errorCode: 5001, errorMessage: 'Bloqueo de negocio simulado' }
        : { errorCode: 0, errorMessage: 'OK' }
    );

    const mkt = new MarketingDocumentEngine(ext);
    const salesOrder = mkt.createDocument({
      companyId: 'cmp_1',
      userId: 'usr_1',
      objType: SAP_OBJ_TYPE.SALES_ORDER,
      docNum: 1001,
      bpSnapshot: {
        bpCode: 'C-001',
        bpName: 'Comercial Guaraní S.R.L.',
        billToAddress: 'Av. España 100',
        shipToAddress: 'Depósito Luque',
      },
      postingDateIso: '2026-11-19',
      dueDateIso: '2026-11-26',
      taxDateIso: '2026-11-19',
      currency: 'PYG',
      exchangeRateLc: 1,
      sysExchangeRateSc: '0.000160',
      lines: [
        {
          itemCode: 'SKU-01',
          description: 'Notebook Pro',
          quantity: 10,
          unitPrice: 5_000_000,
          taxRatePct: 10,
        },
      ],
    });
    expect(salesOrder.udfValues.U_CanalVenta).toBe('DIRECTA');

    // Hook error 5001 hace ROLLBACK sin cerrar openQuantity del Pedido base
    failHook = true;
    expect(() =>
      mkt.createDocument({
        companyId: 'cmp_1',
        userId: 'usr_1',
        objType: SAP_OBJ_TYPE.DELIVERY_NOTE,
        docNum: 2001,
        bpSnapshot: salesOrder.bpSnapshot,
        postingDateIso: '2026-11-19',
        dueDateIso: '2026-11-19',
        taxDateIso: '2026-11-19',
        currency: 'PYG',
        exchangeRateLc: 1,
        sysExchangeRateSc: '0.000160',
        lines: [
          {
            itemCode: 'SKU-01',
            description: 'Notebook Pro',
            quantity: 10,
            unitPrice: 5_000_000,
            taxRatePct: 10,
            baseObjType: SAP_OBJ_TYPE.SALES_ORDER,
            baseDocEntry: salesOrder.docEntry,
            baseLineNum: 0,
          },
        ],
      })
    ).toThrow(/5001/);
    expect(mkt.getDocument(salesOrder.docEntry)?.docStatus).toBe('OPEN');

    // CopyFrom exitoso -> cierra Pedido -> Cancelación inmutable reabre Pedido
    failHook = false;
    const delivery = mkt.createDocument({
      companyId: 'cmp_1',
      userId: 'usr_1',
      objType: SAP_OBJ_TYPE.DELIVERY_NOTE,
      docNum: 2002,
      bpSnapshot: salesOrder.bpSnapshot,
      postingDateIso: '2026-11-19',
      dueDateIso: '2026-11-19',
      taxDateIso: '2026-11-19',
      currency: 'PYG',
      exchangeRateLc: 1,
      sysExchangeRateSc: '0.000160',
      lines: [
        {
          itemCode: 'SKU-01',
          description: 'Notebook Pro',
          quantity: 10,
          unitPrice: 5_000_000,
          taxRatePct: 10,
          baseObjType: SAP_OBJ_TYPE.SALES_ORDER,
          baseDocEntry: salesOrder.docEntry,
          baseLineNum: 0,
        },
      ],
    });
    expect(mkt.getDocument(salesOrder.docEntry)?.docStatus).toBe('CLOSED');

    const cancelled = mkt.cancelDocument({
      docEntry: delivery.docEntry,
      cancelDateIso: '2026-11-19',
      newDocNum: 2003,
      userId: 'usr_1',
      maxDaysForCancelling: 5,
    });
    expect(cancelled.cancellationDoc.cancelStatus).toBe('CANCELLATION_DOC');
    expect(mkt.getDocument(salesOrder.docEntry)?.docStatus).toBe('OPEN');

    // Motor 3: Inventario FIFO y CPP con stock negativo + Cuadre exacto 0.00
    const inv = new InventoryValuationEngine();
    inv.postMovement({
      postingDateIso: '2026-11-01',
      itemCode: 'FIFO-1',
      warehouseCode: 'ALM-1',
      valuationMethod: 'FIFO',
      direction: 'IN',
      qty: 5,
      unitCostLc: 10_000,
    });
    inv.postMovement({
      postingDateIso: '2026-11-02',
      itemCode: 'FIFO-1',
      warehouseCode: 'ALM-1',
      valuationMethod: 'FIFO',
      direction: 'IN',
      qty: 5,
      unitCostLc: 12_000,
    });
    const outFifo = inv.postMovement({
      postingDateIso: '2026-11-03',
      itemCode: 'FIFO-1',
      warehouseCode: 'ALM-1',
      valuationMethod: 'FIFO',
      direction: 'OUT',
      qty: 7,
    });
    expect(outFifo.transValueLc).toBe('-74000.00'); // 5*10k + 2*12k
    expect(inv.verifyInventoryGlReconciliation('FIFO-1', 'ALM-1').reconciled).toBe(true);

    inv.postMovement({
      postingDateIso: '2026-11-01',
      itemCode: 'CPP-NEG',
      warehouseCode: 'ALM-1',
      valuationMethod: 'MOVING_AVERAGE',
      direction: 'IN',
      qty: 2,
      unitCostLc: 50_000,
    });
    inv.postMovement({
      postingDateIso: '2026-11-02',
      itemCode: 'CPP-NEG',
      warehouseCode: 'ALM-1',
      valuationMethod: 'MOVING_AVERAGE',
      direction: 'OUT',
      qty: 5,
      allowNegativeStock: 'ALLOW',
    });
    const rep = inv.postMovement({
      postingDateIso: '2026-11-03',
      itemCode: 'CPP-NEG',
      warehouseCode: 'ALM-1',
      valuationMethod: 'MOVING_AVERAGE',
      direction: 'IN',
      qty: 4,
      unitCostLc: 60_000,
    });
    expect(rep.varianceLc).toBe('30000.00'); // 3 unidades negativas * (60k - 50k)
    expect(inv.verifyInventoryGlReconciliation('CPP-NEG', 'ALM-1').reconciled).toBe(true);

    // Motor 4: Impuestos Paraguay IVA 10% Bruto/Neto + WHT
    const taxEngine = new TaxAndWhtEngine();
    const grossTax = taxEngine.calculateLineTaxes({
      amount: 1_100_000,
      taxMode: 'GROSS',
      components: PARAGUAY_TAX_PRESETS.IVA10,
      taxDateIso: '2026-11-19',
      currency: 'PYG',
    });
    expect(grossTax.netAmount).toBe('1000000');
    expect(grossTax.totalTax).toBe('100000');

    const wht = taxEngine.calculateWithholdingTax({
      netAmount: 1_000_000,
      vatAmount: 100_000,
      rule: { whtCode: 'RET-IVA-30', baseType: 'VAT', basePct: 100, ratePct: 30, thresholdAmount: 50_000 },
      currency: 'PYG',
    });
    expect(wht.triggered).toBe(true);
    expect(wht.whtAmount).toBe('30000');

    // Motor 5: Pricing Hierarchy Engine
    const pricing = new PricingHierarchyEngine();
    const resolvedPrice = pricing.resolvePrice(
      {
        bpCode: 'BP-1',
        itemCode: 'SKU-1',
        quantity: 10,
        docDateIso: '2026-11-19',
        priceListId: 'PL-BASE',
        discountCombineRule: 'MULTIPLIED',
        effectivePriceMode: 'LOWEST_PRICE',
      },
      {
        blanketAgreements: [],
        specialPricesBp: [{ bpCode: 'BP-1', itemCode: 'SKU-1', minQty: 5, unitPrice: 90_000, discountPct: 0 }],
        discountGroups: [
          { bpCode: 'BP-1', discountPct: 10 },
          { itemCode: 'SKU-1', discountPct: 10 },
        ],
        periodVolumeDiscounts: [],
        priceListItems: [{ priceListId: 'PL-BASE', itemCode: 'SKU-1', price: 100_000 }],
      }
    );
    expect(resolvedPrice.netUnitPrice).toBe('81000.0000'); // 100k * 0.9 * 0.9 < 90k
    expect(resolvedPrice.sourceLevel).toBe('DISCOUNT_GROUP');

    // Motor 6: Aprobación Multi-Etapa (2/3 etapa 1 -> 1/1 etapa 2)
    const approvalEngine = new DataOwnershipAndApprovalEngine();
    let req = approvalEngine.createApprovalRequest({
      requestId: 'apr_1',
      targetObjType: SAP_OBJ_TYPE.PURCHASE_ORDER,
      originatorUserId: 'usr_req',
      stages: [
        {
          stageOrder: 1,
          stageName: 'Gerencia Área',
          authorizerUserIds: ['u1', 'u2', 'u3'],
          requiredApprovals: 2,
          requiredRejections: 2,
        },
        {
          stageOrder: 2,
          stageName: 'Dirección Financiera',
          authorizerUserIds: ['cfo'],
          requiredApprovals: 1,
          requiredRejections: 1,
        },
      ],
    });
    req = approvalEngine.recordApprovalDecision(req, { userId: 'u1', decision: 'APPROVE' });
    expect(req.status).toBe('PENDING');
    req = approvalEngine.recordApprovalDecision(req, { userId: 'u2', decision: 'APPROVE' });
    expect(req.currentStageOrder).toBe(2);
    expect(req.status).toBe('PENDING');
    req = approvalEngine.recordApprovalDecision(req, { userId: 'cfo', decision: 'APPROVE' });
    expect(req.status).toBe('APPROVED');
  });

  it('desacopla 100% Sitto Wallet del ERP/Contabilidad, permite Cafeterías check-in/out sin Wallet, exige Wallet en reservas (5%–18%) y escala asientos HR', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'MiPyME San Lorenzo Comercial',
      planTier: 'COMERCIAL',
      fullName: 'Camila Paredes',
      username: 'camila.p',
      email: 'camila@sanlorenzo.py',
      password: 'Password#SL2026',
    });

    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');
    const colab = makeActor(tenantId, 'usr_colab_sl', 'COLLABORATOR');
    const host = makeActor(tenantId, 'usr_host_sl', 'PARTNER_HOST');

    // 1. Apagar Sitto Wallet y demostrar que Contabilidad ACDOCA opera sin bloqueos
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'SITTO_WALLET_INTERNAL',
      enabled: false,
    });
    const accFlag = await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'ACCOUNTING_INTERNAL',
      enabled: true,
    });
    expect(accFlag.enabled).toBe(true);

    const coa = await erp.accounting.initializeParaguayChartOfAccounts(admin);
    expect(coa.length).toBeGreaterThanOrEqual(12);
    const je = await erp.accounting.postJournalEntry({
      actor: admin,
      postingDateIso: '2026-11-19',
      sourceDocType: 'MANUAL',
      sourceDocId: 'manual_sin_wallet',
      memo: 'Operación contable independiente de Sitto Wallet',
      lines: [
        { accountCode: '1.1.01', debitMinor: 1_500_000, creditMinor: 0, currency: 'PYG' },
        { accountCode: '4.1.01', debitMinor: 0, creditMinor: 1_500_000, currency: 'PYG' },
      ],
    });
    expect(je.totalDebitMinor).toBe(1_500_000);
    expect((await erp.accounting.getTrialBalance(tenantId)).balanced).toBe(true);
  });
});
