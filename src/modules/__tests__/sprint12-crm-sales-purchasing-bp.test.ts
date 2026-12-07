import { describe, expect, it } from 'vitest';
import {
  InMemoryErpDriver,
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

describe('Sprint 3 (Roadmap SAP B1) — Gates 03 CRM, 04 Ventas A/R, 05 Compras A/P & Landed Costs y 06 Socios 360°', () => {
  it('verifica CRM (conversión Lead->Cliente + motivo pérdida), Ventas A/R (anticipo, factura c/IVA, reserva, NC, pago atómico), Compras A/P (duplicados + GRPO variance + Landed Costs 69) y Socios 360°', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Comercial Paraguay Norte S.A.',
      planTier: 'COMERCIAL',
      fullName: 'Carlos Franco',
      username: 'carlos.dir',
      email: 'carlos@norte.py',
      password: 'Password#Norte26',
    });
    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

    // Desacoplamiento Sitto Wallet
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

    const branch = await erp.mdm.createBranch({ actor: admin, name: 'Matriz Asunción', isPrimary: true });
    const wh = await erp.mdm.createWarehouse({ actor: admin, branchId: branch.id, name: 'Central WMS' });
    const item = await erp.mdm.createItem({
      actor: admin,
      name: 'Impresora Térmica Industrial',
      itemType: 'STOCK_GOOD',
      listPriceMinor: 1_500_000,
      standardCostMinor: 900_000,
    });
    await erp.inventory.postReceipt({
      actor: admin,
      itemId: item.id,
      warehouseId: wh.id,
      quantity: 10,
      unitCostMinor: 900_000,
      memo: 'Stock inicial comercial',
    });

    // ------------------------------------------------------------------------
    // GATE 03: CRM (Oportunidades, Campaña ROI y conversión LEAD -> CUSTOMER)
    // ------------------------------------------------------------------------
    const lead = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Farmacia Esperanza (Lead)',
      roles: ['LEAD'],
      paymentTermsDays: 30,
    });
    const supplier = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Mayorista Tech S.A.',
      roles: ['SUPPLIER'],
    });
    const camp = await erp.crm.createCampaign({
      actor: admin,
      name: 'Feria PYMEs 2026',
      channel: 'EVENTO',
      startDateIso: '2026-03-01',
      endDateIso: '2026-03-31',
      budgetCostMinor: 2_000_000,
    });
    const opp = await erp.crm.createOpportunity({
      actor: admin,
      name: 'Equipamiento Sucursal Luque',
      partnerId: lead.id,
      potentialAmountMinor: 10_000_000,
      expectedCloseDateIso: '2026-04-30',
      stage: 'PROPOSAL',
      campaignId: camp.id,
    });
    expect(opp.weightedAmountMinor).toBe(5_000_000);

    await erp.crm.linkMarketingDocToOpportunity({
      actor: admin,
      opportunityId: opp.id,
      docId: 'qt_ref_1',
    });
    await expect(
      erp.crm.advanceOpportunityStage({
        actor: admin,
        opportunityId: opp.id,
        nextStage: 'NEGOTIATION',
        newPartnerId: supplier.id,
      })
    ).rejects.toThrow(/CRM_BP_LOCKED_WITH_LINKED_DOCS/);

    const oppLoss = await erp.crm.createOpportunity({
      actor: admin,
      name: 'Oportunidad Descartada',
      partnerId: lead.id,
      potentialAmountMinor: 1_000_000,
      expectedCloseDateIso: '2026-04-30',
    });
    await expect(
      erp.crm.advanceOpportunityStage({ actor: admin, opportunityId: oppLoss.id, nextStage: 'LOST' })
    ).rejects.toThrow(/CRM_LOST_REASON_REQUIRED/);

    const wonRes = await erp.crm.advanceOpportunityStage({
      actor: admin,
      opportunityId: opp.id,
      nextStage: 'WON',
    });
    expect(wonRes.leadConvertedToCustomer).toBe(true);
    const updatedBp = (await erp.mdm.listBusinessPartners(tenantId)).find((b) => b.id === lead.id)!;
    expect(updatedBp.roles).toContain('CUSTOMER');

    // ------------------------------------------------------------------------
    // GATE 04: VENTAS A/R (Anticipo, Factura c/IVA + Cuotas + Margen + Reserva + Pago)
    // ------------------------------------------------------------------------
    await expect(
      erp.salesAr.createArInvoice({
        actor: admin,
        partnerId: lead.id,
        postingDateIso: '2026-04-10',
        lines: [{ itemId: item.id, quantity: 1, discountPercent: 55 }],
      })
    ).rejects.toThrow(/SLS_MAX_DISCOUNT_EXCEEDED/);

    const dpUsd = await erp.salesAr.createArDownPayment({
      actor: admin,
      partnerId: lead.id,
      postingDateIso: '2026-04-05',
      currency: 'USD',
      netAmountMinor: 50_000,
    });
    await expect(
      erp.salesAr.createArInvoice({
        actor: admin,
        partnerId: lead.id,
        postingDateIso: '2026-04-06',
        currency: 'PYG',
        downPaymentIds: [dpUsd.id],
        skipStockIssue: true,
        lines: [{ itemId: item.id, quantity: 1 }],
      })
    ).rejects.toThrow(/SLS_DP_CURRENCY_MISMATCH/);

    const dpPyg = await erp.salesAr.createArDownPayment({
      actor: admin,
      partnerId: lead.id,
      postingDateIso: '2026-04-06',
      currency: 'PYG',
      netAmountMinor: 500_000,
    });

    const arInv = await erp.salesAr.createArInvoice({
      actor: admin,
      partnerId: lead.id,
      postingDateIso: '2026-04-10',
      downPaymentIds: [dpPyg.id],
      installmentsCount: 3,
      fromDeliveryId: 'deliv_101',
      lines: [
        {
          itemId: item.id,
          warehouseId: wh.id,
          quantity: 2,
          unitPriceMinor: 1_500_000,
          taxPreset: 'IVA10',
        },
      ],
    });
    expect(arInv.netTotalMinor).toBe(3_000_000);
    expect(arInv.taxTotalMinor).toBe(300_000);
    expect(arInv.grossTotalMinor).toBe(3_300_000);
    expect(arInv.downPaymentDrawnMinor).toBe(500_000);
    expect(arInv.installments).toHaveLength(3);
    expect(arInv.installments.reduce((s, c) => s + c.amountMinor, 0)).toBe(arInv.openMinor);

    await expect(erp.salesAr.assertDeliveryCanCancel(tenantId, 'deliv_101')).rejects.toThrow(
      /SLS_CANNOT_CANCEL_INVOICED_DELIVERY/
    );

    const invWithPay = await erp.salesAr.createArInvoiceWithPayment({
      actor: admin,
      partnerId: lead.id,
      postingDateIso: '2026-04-12',
      lines: [{ itemId: item.id, warehouseId: wh.id, quantity: 1, unitPriceMinor: 1_500_000 }],
      paymentMeans: 'CASH',
    });
    expect(invWithPay.invoice.status).toBe('CLOSED');

    const cn = await erp.salesAr.createArCreditMemo({
      actor: admin,
      partnerId: lead.id,
      postingDateIso: '2026-04-14',
      restockToWarehouseId: wh.id,
      lines: [{ itemId: item.id, quantity: 1, unitPriceMinor: 1_500_000, taxPreset: 'IVA10' }],
    });
    expect(cn.docType).toBe('AR_CREDIT_MEMO');

    // ------------------------------------------------------------------------
    // GATE 05: COMPRAS A/P (RFQ, Duplicado Proveedor, Varianza GRPO, Landed Costs 69)
    // ------------------------------------------------------------------------
    const rfq1 = await erp.purchasingAp.createPurchaseQuotation({
      actor: admin,
      partnerId: supplier.id,
      postingDateIso: '2026-04-01',
      leadTimeDays: 10,
      lines: [{ itemId: item.id, quantity: 5, unitCostMinor: 920_000 }],
    });
    const ranked = await erp.purchasingAp.comparePurchaseQuotations([rfq1.id], tenantId);
    expect(ranked).toHaveLength(1);

    const apInv = await erp.purchasingAp.createApInvoice({
      actor: admin,
      partnerId: supplier.id,
      vendorInvoiceRef: '001-002-9988',
      postingDateIso: '2026-04-15',
      fromGrpoId: 'grpo_1',
      lines: [
        {
          itemId: item.id,
          warehouseId: wh.id,
          quantity: 5,
          orderedQuantity: 5,
          unitCostMinor: 950_000,
          grpoUnitCostMinor: 900_000,
          taxPreset: 'IVA10',
        },
      ],
    });
    expect(apInv.netTotalMinor).toBe(4_750_000);

    await expect(
      erp.purchasingAp.createApInvoice({
        actor: admin,
        partnerId: supplier.id,
        vendorInvoiceRef: '001-002-9988',
        postingDateIso: '2026-04-16',
        lines: [{ itemId: item.id, quantity: 1, unitCostMinor: 900_000 }],
      })
    ).rejects.toThrow(/PUR_DUPLICATE_VENDOR_INVOICE_REF/);

    const lc = await erp.purchasingAp.postLandedCosts({
      actor: admin,
      postingDateIso: '2026-04-16',
      allocationMethod: 'VALUE',
      components: [
        { name: 'Flete Internacional', amountMinor: 400_000 },
        { name: 'Despacho Aduana', amountMinor: 200_000 },
      ],
      items: [
        {
          itemId: item.id,
          warehouseId: wh.id,
          quantity: 5,
          baseFobTotalMinor: 4_500_000,
        },
      ],
    });
    expect(lc.totalExtraCostMinor).toBe(600_000);
    expect(lc.allocations[0].newAvgUnitCostMinor).toBeGreaterThan(900_000);

    // ------------------------------------------------------------------------
    // GATE 06: SOCIOS 360° (Congelamiento, Consolidación, Acuerdos, Dunning, Aging)
    // ------------------------------------------------------------------------
    const agreement = await erp.bpAdvanced.createBlanketAgreement({
      actor: admin,
      partnerId: supplier.id,
      agreementType: 'PURCHASE',
      method: 'MONETARY',
      startDateIso: '2026-01-01',
      endDateIso: '2026-12-31',
      lines: [{ itemId: item.id, description: 'Compra anual', plannedQty: 10, unitPriceMinor: 900_000 }],
    });
    await erp.bpAdvanced.consumeBlanketAgreement({
      actor: admin,
      agreementId: agreement.id,
      postingDateIso: '2026-04-10',
      amountMinor: 5_000_000,
    });
    await expect(
      erp.bpAdvanced.consumeBlanketAgreement({
        actor: admin,
        agreementId: agreement.id,
        postingDateIso: '2026-04-11',
        amountMinor: 5_000_000,
      })
    ).rejects.toThrow(/BP_BLANKET_AGREEMENT_EXCEEDED/);

    await expect(
      erp.bpAdvanced.setConsolidationParent({
        actor: admin,
        partnerId: lead.id,
        consolidationParentId: lead.id,
      })
    ).rejects.toThrow(/BP_INVALID_CONSOLIDATION_HIERARCHY/);

    await erp.bpAdvanced.freezeBusinessPartner({
      actor: admin,
      partnerId: lead.id,
      frozenFromIso: '2026-05-01',
      frozenToIso: '2026-05-31',
    });
    await expect(
      erp.salesAr.createArInvoice({
        actor: admin,
        partnerId: lead.id,
        postingDateIso: '2026-05-15',
        skipStockIssue: true,
        lines: [{ itemId: item.id, quantity: 1 }],
      })
    ).rejects.toThrow(/BP_FROZEN_ON_POSTING_DATE/);

    const aging = await erp.bpAdvanced.getBpAgingReport({
      tenantId,
      asOfDateIso: '2026-06-30',
      role: 'CUSTOMER',
    });
    expect(aging.length).toBeGreaterThanOrEqual(1);

    const dunning = await erp.bpAdvanced.runDunningWizard({
      actor: admin,
      runDateIso: '2026-06-30',
      annualInterestRatePct: 18,
      postInterestEntry: true,
    });
    expect(dunning.notices.length).toBeGreaterThanOrEqual(1);

    const tb = await erp.accounting.getTrialBalance(tenantId, 'PYG');
    expect(tb.balanced).toBe(true);
  });
});
