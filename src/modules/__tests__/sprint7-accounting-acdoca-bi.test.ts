import { describe, it, expect } from 'vitest';
import {
  InMemoryErpDriver,
  collectGrantsForRoleCodes,
  type ErpActorContext,
} from '@/erp/kernel';
import { createSittoErpRuntime } from '@/erp/runtime-services';

function makeActor(
  tenantId: string,
  userId: string,
  roleCode: ErpActorContext['roleCodes'][number],
  branchIds: string[] = []
): ErpActorContext {
  return {
    tenantId,
    userId,
    roleCodes: [roleCode],
    grants: collectGrantsForRoleCodes([roleCode]),
    branchIds,
    teamIds: [],
  };
}

describe('Sprint 7 — Motor Contable Universal Journal ACDOCA (Debe=Haber), Cierre Períodos, P&L, Aging y BI North Star', () => {
  it('contabiliza automáticamente P2P/O2C/Billetera en ACDOCA, bloquea asientos descuadrados y períodos cerrados, revierte con contra-asiento y calcula P&L, Aging y BI real', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Grupo Industrial Asunción S.A.',
      planTier: 'DEMO',
      fullName: 'Beatriz Duarte',
      username: 'beatriz.duarte',
      email: 'beatriz@grupoasu.py',
      password: 'Password#Asu7',
    });

    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

    // Activar todos los módulos ERP de mercado
    for (const mod of [
      'INVENTORY_LOGISTICS',
      'PURCHASING_P2P',
      'SALES_CRM_O2C',
      'ACCOUNTING_INTERNAL',
    ] as const) {
      await erp.kernel.modules.toggleModule({
        actor: admin,
        moduleKey: mod,
        enabled: true,
      });
    }

    const controller = makeActor(tenantId, 'usr_ctrl_fin', 'FINANCE_CONTROLLER');

    // 1. Inicializar Plan de Cuentas Base Paraguay (Zero-Seed hasta ejecución explícita)
    expect(await erp.accounting.listAccounts(tenantId)).toHaveLength(0);
    const coa = await erp.accounting.initializeParaguayChartOfAccounts(controller);
    expect(coa).toHaveLength(12);

    // 2. Asiento descuadrado (Debe != Haber) estrictamente rechazado
    await expect(
      erp.accounting.postJournalEntry({
        actor: controller,
        postingDateIso: '2026-11-10',
        sourceDocType: 'MANUAL',
        sourceDocId: 'bad_1',
        memo: 'Intento descuadrado',
        lines: [
          { accountCode: '1.1.01', debitMinor: 500_000, creditMinor: 0, currency: 'PYG' },
          { accountCode: '4.1.01', debitMinor: 0, creditMinor: 499_999, currency: 'PYG' },
        ],
      })
    ).rejects.toThrow(/Asiento descuadrado/);

    // 3. Flujo real integrado: MDM -> Compra P2P (GRN) -> Venta O2C (Despacho) -> Contabilización ACDOCA
    const branch = await erp.mdm.createBranch({ actor: admin, code: 'SUC-01', name: 'Matriz' });
    const ccCom = await erp.mdm.createCostCenter({
      actor: admin,
      code: 'CC-COM',
      name: 'Comercial',
      branchId: branch.id,
      monthlyBudgetPyg: 20_000_000,
    });
    const wh = await erp.mdm.createWarehouse({
      actor: admin,
      branchId: branch.id,
      code: 'ALM-01',
      name: 'Depósito 1',
    });
    const supplier = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Proveedor Mayorista S.A.',
      roles: ['SUPPLIER'],
      paymentTermsDays: 30,
    });
    const customer = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Cliente Corporativo PY',
      roles: ['CUSTOMER'],
      paymentTermsDays: 15,
    });
    const item = await erp.mdm.createItem({
      actor: admin,
      sku: 'EQ-SOLAR-01',
      name: 'Panel Solar 450W',
      itemType: 'STOCK_GOOD',
      currency: 'PYG',
      listPriceMinor: 1_500_000,
      standardCostMinor: 900_000,
      defaultWarehouseId: wh.id,
    });

    // Compra de 4 paneles @ Gs. 900.000 = Gs. 3.600.000
    const po = await erp.purchasing.createPurchaseOrder({
      actor: admin,
      supplierPartnerId: supplier.id,
      costCenterId: ccCom.id,
      branchId: branch.id,
      lines: [{ itemId: item.id, warehouseId: wh.id, quantity: 4, unitCostMinor: 900_000 }],
    });
    await erp.purchasing.decidePurchaseOrder({
      actor: controller,
      purchaseOrderId: po.id,
      decision: 'APPROVED',
    });
    const grn = await erp.purchasing.postGoodsReceipt({
      actor: admin,
      purchaseOrderId: po.id,
      receivedLines: [{ lineNo: 1, quantityReceived: 4 }],
    });
    await erp.purchasing.performThreeWayMatch({
      actor: controller,
      purchaseOrderId: po.id,
      proformaReferenceCode: 'PF-2026-01',
      proformaAmountMinor: 3_600_000,
      matchDateIso: '2026-10-01', // Vence 2026-10-31 -> al 2026-12-10 estará en tramo 31-60 días
    });

    // Asiento automático por Recepción GRN (Debe 1.1.03 / Haber 2.1.01 por Gs. 3.600.000)
    const jeGrn = await erp.accounting.postEntryForGoodsReceipt({
      actor: controller,
      receiptId: grn.receipt.id,
      postingDateIso: '2026-11-05',
      costCenterId: ccCom.id,
    });
    expect(jeGrn.entryNumber).toBe('AST-2026-000001');
    expect(jeGrn.totalDebitMinor).toBe(3_600_000);

    // Venta de 2 paneles @ Gs. 1.500.000 = Gs. 3.000.000 (COGS = 2 * 900k = 1.800.000)
    const so = await erp.sales.confirmSalesOrder({
      actor: admin,
      customerPartnerId: customer.id,
      costCenterId: ccCom.id,
      branchId: branch.id,
      orderDateIso: '2026-11-10', // Vence 2026-11-25
      lines: [{ itemId: item.id, warehouseId: wh.id, quantity: 2 }],
    });
    const dn = await erp.sales.postDeliveryNote({
      actor: admin,
      salesOrderId: so.id,
      deliverLines: [{ lineNo: 1, quantityDelivered: 2 }],
    });

    // Asiento automático de 4 líneas por Despacho O2C (Ingreso 3.0M + COGS 1.8M)
    const jeDn = await erp.accounting.postEntryForDeliveryNote({
      actor: controller,
      deliveryId: dn.delivery.id,
      postingDateIso: '2026-11-12',
      costCenterId: ccCom.id,
    });
    expect(jeDn.lines).toHaveLength(4);
    expect(jeDn.totalDebitMinor).toBe(4_800_000);
    expect(jeDn.totalCreditMinor).toBe(4_800_000);

    // Gasto de Espacio Aliado en Billetera (Gs. 200.000) contabilizado en ACDOCA
    const wal = await erp.wallet.createAllocation({
      actor: controller,
      code: 'WAL-NOV-26',
      costCenterId: ccCom.id,
      periodYearMonth: '2026-11',
      allocatedLimitPyg: 1_000_000,
    });
    const walSettle = await erp.wallet.settleConsumption({
      actor: controller,
      allocationId: wal.id,
      consumedAmountPyg: 200_000,
      commissionRateBps: 500,
      memo: 'Sesión comercial en Cowork Aliado',
    });
    await erp.accounting.postEntryForWalletMovement({
      actor: controller,
      movementId: walSettle.movement.id,
      postingDateIso: '2026-11-15',
      costCenterId: ccCom.id,
    });

    // 4. Trial Balance cuadrado exacto + Estado de Resultados (P&L) por Centro de Costo
    // Ingresos 3.000.000 - COGS 1.800.000 - Gasto Espacio 200.000 = Resultado Neto Gs. 1.000.000
    const tb = await erp.accounting.getTrialBalance(tenantId, 'PYG');
    expect(tb.balanced).toBe(true);
    expect(tb.totalDebitMinor).toBe(tb.totalCreditMinor);

    const pnl = await erp.accounting.getProfitAndLoss({
      tenantId,
      fromDateIso: '2026-11-01',
      toDateIso: '2026-11-30',
      costCenterId: ccCom.id,
    });
    expect(pnl.totalRevenueMinor).toBe(3_000_000);
    expect(pnl.totalExpenseMinor).toBe(2_000_000);
    expect(pnl.netIncomeMinor).toBe(1_000_000);
    expect(pnl.netMarginPct).toBe(33.3);

    // 5. Contra-asiento de reversión (sin borrado físico)
    const manual = await erp.accounting.postJournalEntry({
      actor: controller,
      postingDateIso: '2026-11-18',
      sourceDocType: 'MANUAL',
      sourceDocId: 'err_1',
      memo: 'Gasto duplicado a revertir',
      lines: [
        { accountCode: '5.2.01', costCenterId: ccCom.id, debitMinor: 100_000, creditMinor: 0, currency: 'PYG' },
        { accountCode: '1.1.01', costCenterId: ccCom.id, debitMinor: 0, creditMinor: 100_000, currency: 'PYG' },
      ],
    });
    const rev = await erp.accounting.voidJournalEntry({
      actor: controller,
      entryId: manual.id,
      reversalDateIso: '2026-11-18',
      reason: 'Corrección por duplicidad',
    });
    expect(rev.voidedOriginal.status).toBe('VOIDED');
    expect(rev.reversalEntry.sourceDocType).toBe('REVERSAL');

    // Tras revertir, el Resultado Neto vuelve exactamente a Gs. 1.000.000
    const pnlAfterRev = await erp.accounting.getProfitAndLoss({
      tenantId,
      fromDateIso: '2026-11-01',
      toDateIso: '2026-11-30',
      costCenterId: ccCom.id,
    });
    expect(pnlAfterRev.netIncomeMinor).toBe(1_000_000);

    // 6. Cierre de Período Contable (2026-11): bloquea asientos retroactivos
    await erp.accounting.closeFiscalPeriod({ actor: controller, year: 2026, month: 11 });
    await expect(
      erp.accounting.postJournalEntry({
        actor: controller,
        postingDateIso: '2026-11-20',
        sourceDocType: 'MANUAL',
        sourceDocId: 'late_1',
        memo: 'Intento sobre período cerrado',
        lines: [
          { accountCode: '5.2.01', debitMinor: 50_000, creditMinor: 0, currency: 'PYG' },
          { accountCode: '1.1.01', debitMinor: 0, creditMinor: 50_000, currency: 'PYG' },
        ],
      })
    ).rejects.toThrow(/Período contable cerrado/);

    // 7. Aging CxC / CxP al 2026-12-10 + Export CSV contable
    const cashflow = await erp.accounting.getAgingAndCashflow({
      tenantId,
      asOfDateIso: '2026-12-10',
    });
    expect(cashflow.receivablesAging.current0To30Minor).toBe(3_000_000); // venció hace 15d -> 0-30
    expect(cashflow.payablesAging.days31To60Minor).toBe(3_600_000);      // venció hace 40d -> 31-60
    expect(cashflow.netProjectedCashflowMinor).toBe(-600_000);

    const csv = await erp.accounting.exportJournalCsv(tenantId);
    expect(csv).toContain('AST-2026-000001');
    expect(csv).toContain('4.1.01');

    // 8. BI Ejecutivo North Star (Usuarios activos · Demos confirmadas · Tasa de redención · SHA-256)
    const bi = await erp.analytics.getExecutiveDashboard(tenantId, '2026-12-10');
    expect(bi.northStar.activeUsersCount).toBe(1);
    expect(bi.northStar.confirmedDemosCount).toBe(1);
    expect(bi.erpPulse.enabledModulesCount).toBe(10);
    expect(bi.erpPulse.ytdRevenuePyg).toBe(3_000_000);
    expect(bi.erpPulse.ytdNetIncomePyg).toBe(1_000_000);
    expect(bi.governance.auditChainValid).toBe(true);
    expect(bi.governance.auditEntriesCount).toBeGreaterThanOrEqual(25);
  });
});
