import { describe, it, expect } from 'vitest';
import {
  ERP_TABLE_NAMES,
  InMemoryErpDriver,
  collectGrantsForRoleCodes,
  evaluateErpAuthorization,
  type ErpActorContext,
} from '@/erp/kernel';
import { createSittoErpRuntime } from '@/erp/runtime-services';
import nextConfig from '../../../next.config.mjs';

function makeActor(
  tenantId: string,
  userId: string,
  roleCode: ErpActorContext['roleCodes'][number],
  branchIds: string[] = [],
  teamIds: string[] = []
): ErpActorContext {
  return {
    tenantId,
    userId,
    roleCodes: [roleCode],
    grants: collectGrantsForRoleCodes([roleCode]),
    branchIds,
    teamIds,
  };
}

describe('Sprint 8 — Estrés Multi-Tenant (10 Empresas Concurrentes), Seguridad Zero-Leakage y Limpieza Productiva', () => {
  it('opera 10 empresas reales simultáneas (5 DEMO + 5 COMERCIAL) de punta a punta con códigos idénticos, cero colisiones y 100% integridad SHA-256', async () => {
    const driver = new InMemoryErpDriver();
    await driver.initialize();
    const erp = createSittoErpRuntime(driver);

    const companyIndexes = Array.from({ length: 10 }, (_, i) => i);

    const results = await Promise.all(
      companyIndexes.map(async (idx) => {
        const planTier = idx < 5 ? ('DEMO' as const) : ('COMERCIAL' as const);

        // 1. Registro Zero-Seed con PBKDF2-HMAC-SHA256 real
        const reg = await erp.kernel.auth.registerTenantAndAdmin({
          tenantName: `Empresa Piloto ${idx + 1} S.A.`,
          planTier,
          fullName: `Titular ${idx + 1}`,
          username: `admin.empresa${idx + 1}`,
          email: `admin${idx + 1}@piloto${idx + 1}.com.py`,
          password: `ClaveSegura#${idx + 1}2026`,
        });

        const tenantId = reg.tenant.id;
        const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

        // 2. Activación progresiva de módulos ERP de mercado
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

        // 3. Alta MDM con códigos idénticos en las 10 empresas (valida aislamiento de índices)
        const branch = await erp.mdm.createBranch({
          actor: admin,
          code: 'SUC-01',
          name: `Casa Matriz ${idx + 1}`,
          city: 'Asunción',
        });
        const cc = await erp.mdm.createCostCenter({
          actor: admin,
          code: 'CC-01',
          name: `Centro Operativo ${idx + 1}`,
          branchId: branch.id,
          monthlyBudgetPyg: 15_000_000,
        });
        const wh = await erp.mdm.createWarehouse({
          actor: admin,
          branchId: branch.id,
          code: 'ALM-01',
          name: `Depósito Central ${idx + 1}`,
        });
        const supplier = await erp.mdm.createBusinessPartner({
          actor: admin,
          name: `Proveedor Nacional ${idx + 1}`,
          roles: ['SUPPLIER'],
          paymentTermsDays: 30,
        });
        const customer = await erp.mdm.createBusinessPartner({
          actor: admin,
          name: `Cliente Corporativo ${idx + 1}`,
          roles: ['CUSTOMER'],
          creditLimitPyg: 50_000_000,
          paymentTermsDays: 15,
        });
        const item = await erp.mdm.createItem({
          actor: admin,
          sku: 'SKU-PROD-01',
          name: `Insumo Estratégico ${idx + 1}`,
          itemType: 'STOCK_GOOD',
          unitOfMeasure: 'UN',
          currency: 'PYG',
          listPriceMinor: 500_000,
          standardCostMinor: 300_000,
          reorderPoint: 2,
          defaultWarehouseId: wh.id,
        });

        const controller = makeActor(
          tenantId,
          `usr_ctrl_${idx}`,
          'FINANCE_CONTROLLER',
          [branch.id],
          ['team-1']
        );
        const collab = makeActor(
          tenantId,
          `usr_emp_${idx}`,
          'COLLABORATOR',
          [branch.id],
          ['team-1']
        );
        const leader = makeActor(
          tenantId,
          `usr_lead_${idx}`,
          'TEAM_LEADER',
          [branch.id],
          ['team-1']
        );
        const host = makeActor(tenantId, `usr_host_${idx}`, 'PARTNER_HOST', [branch.id]);

        // 4. RR. HH.: Legajo con PII salarial + Solicitud y aprobación SoD de ausencia
        const emp = await erp.hr.createEmployeeProfile({
          actor: admin,
          userId: collab.userId,
          employeeCode: 'EMP-001',
          fullName: `Colaborador ${idx + 1}`,
          jobTitle: 'Especialista Operativo',
          department: 'Operaciones',
          branchId: branch.id,
          costCenterId: cc.id,
          teamId: 'team-1',
          monthlySalaryPyg: 4_500_000 + idx * 100_000,
        });
        const leave = await erp.hr.submitLeaveRequest({
          actor: collab,
          employeeId: emp.id,
          leaveType: 'VACACIONES',
          startDateIso: '2026-12-07',
          endDateIso: '2026-12-08',
          reason: 'Descanso anual programado',
        });
        await erp.hr.decideLeaveRequest({
          actor: leader,
          leaveRequestId: leave.id,
          decision: 'APPROVED',
        });

        // 5. Operaciones & Proyectos: OKR + Tarea Kanban WIP=1 con imputación de horas
        const prj = await erp.ops.createObjective({
          actor: leader,
          title: `Proyecto Despliegue ${idx + 1}`,
          costCenterId: cc.id,
          branchId: branch.id,
          teamId: 'team-1',
          budgetPyg: 5_000_000,
          estimatedHours: 20,
        });
        const tsk = await erp.ops.createTask({
          actor: leader,
          title: `Ejecución núcleo ${idx + 1}`,
          objectiveId: prj.id,
          teamId: 'team-1',
          priority: 'HIGH',
          assigneeUserId: collab.userId,
          estimatedMinutes: 60,
        });
        await erp.ops.startTask({
          actor: collab,
          taskId: tsk.id,
          nowUtc: '2026-11-18T12:00:00.000Z',
        });
        await erp.ops.completeTask({
          actor: collab,
          taskId: tsk.id,
          nowUtc: '2026-11-18T13:00:00.000Z',
        });

        // 6. +Sitto Espacios Aliados (5% DEMO vs 12% COMERCIAL) + Billetera Interna
        const space = await erp.workspaces.registerPartnerSpace({
          actor: admin,
          code: 'ESP-CWK-01',
          name: `Cowork Aliado ${idx + 1}`,
          category: 'COWORKING',
          zone: 'Villa Morra',
          address: 'Av. España 1000',
          capacitySeats: 12,
          referenceRatePerPersonPyg: 100_000,
          benefitDescription: 'Acceso prioritario equipo',
          commercialCommissionBps: 1200, // 12% en COMERCIAL, 5% automático en DEMO
        });
        const rsv = await erp.workspaces.createReservationWithVoucher({
          actor: collab,
          spaceId: space.id,
          costCenterId: cc.id,
          scheduledDateIso: '2026-11-18',
          attendeesCount: 4,
        });
        const redeemed = await erp.workspaces.redeemVoucher({
          actor: host,
          voucherCode: rsv.voucher.voucherCode,
          redemptionPin: rsv.plainRedemptionPin,
          consumedAmountPyg: 400_000,
        });

        const alloc = await erp.wallet.createAllocation({
          actor: controller,
          code: 'WAL-2026-11',
          costCenterId: cc.id,
          periodYearMonth: '2026-11',
          allocatedLimitPyg: 2_000_000,
        });
        const walCons = await erp.wallet.settleConsumption({
          actor: controller,
          allocationId: alloc.id,
          consumedAmountPyg: 400_000,
          commissionRateBps: redeemed.voucher.commissionRateBps,
          partnerSpaceId: space.id,
          reservationId: rsv.reservation.id,
          voucherId: rsv.voucher.id,
          memo: `Sesión cowork empresa ${idx + 1}`,
        });

        // 7. Compras P2P: 10 un @ Gs. 300.000 = Gs. 3.000.000
        const po = await erp.purchasing.createPurchaseOrder({
          actor: admin,
          supplierPartnerId: supplier.id,
          costCenterId: cc.id,
          branchId: branch.id,
          lines: [{ itemId: item.id, warehouseId: wh.id, quantity: 10, unitCostMinor: 300_000 }],
        });
        await erp.purchasing.decidePurchaseOrder({
          actor: controller,
          purchaseOrderId: po.id,
          decision: 'APPROVED',
        });
        const grn = await erp.purchasing.postGoodsReceipt({
          actor: admin,
          purchaseOrderId: po.id,
          receivedLines: [{ lineNo: 1, quantityReceived: 10 }],
        });
        await erp.purchasing.performThreeWayMatch({
          actor: controller,
          purchaseOrderId: po.id,
          proformaReferenceCode: `PF-${idx + 1}`,
          proformaAmountMinor: 3_000_000,
          matchDateIso: '2026-11-18',
        });

        // 8. Ventas O2C: 6 un @ Gs. 500.000 = Gs. 3.000.000 (COGS = 1.800.000)
        const so = await erp.sales.confirmSalesOrder({
          actor: admin,
          customerPartnerId: customer.id,
          costCenterId: cc.id,
          branchId: branch.id,
          orderDateIso: '2026-11-18',
          lines: [{ itemId: item.id, warehouseId: wh.id, quantity: 6 }],
        });
        const dn = await erp.sales.postDeliveryNote({
          actor: admin,
          salesOrderId: so.id,
          deliverLines: [{ lineNo: 1, quantityDelivered: 6 }],
        });
        await erp.sales.exportCommercialSettlement({
          actor: admin,
          salesOrderId: so.id,
        });

        // 9. Contabilidad ACDOCA + Cierre de período + BI
        await erp.accounting.initializeParaguayChartOfAccounts(controller);
        await erp.accounting.postEntryForGoodsReceipt({
          actor: controller,
          receiptId: grn.receipt.id,
          postingDateIso: '2026-11-10',
          costCenterId: cc.id,
        });
        await erp.accounting.postEntryForDeliveryNote({
          actor: controller,
          deliveryId: dn.delivery.id,
          postingDateIso: '2026-11-12',
          costCenterId: cc.id,
        });
        await erp.accounting.postEntryForWalletMovement({
          actor: controller,
          movementId: walCons.movement.id,
          postingDateIso: '2026-11-14',
          costCenterId: cc.id,
        });

        const tb = await erp.accounting.getTrialBalance(tenantId, 'PYG');
        const pnl = await erp.accounting.getProfitAndLoss({
          tenantId,
          fromDateIso: '2026-11-01',
          toDateIso: '2026-11-30',
          costCenterId: cc.id,
        });
        await erp.accounting.closeFiscalPeriod({ actor: controller, year: 2026, month: 11 });

        const bi = await erp.analytics.getExecutiveDashboard(tenantId, '2026-11-18');
        const chain = await erp.kernel.audit.verifyChain(tenantId);

        return {
          idx,
          planTier,
          tenantId,
          admin,
          empId: emp.id,
          expectedSalary: 4_500_000 + idx * 100_000,
          voucherCommission: redeemed.voucher.commissionAmountPyg,
          tb,
          pnl,
          bi,
          chain,
        };
      })
    );

    // Verificar invariantes exactos en cada una de las 10 empresas
    expect(results).toHaveLength(10);
    for (const r of results) {
      expect(r.chain.valid).toBe(true);
      expect(r.chain.verifiedCount).toBeGreaterThanOrEqual(20);
      expect(r.tb.balanced).toBe(true);
      // Ingresos 3.000.000 - COGS 1.800.000 - Cowork 400.000 = Neto 800.000
      expect(r.pnl.totalRevenueMinor).toBe(3_000_000);
      expect(r.pnl.totalExpenseMinor).toBe(2_200_000);
      expect(r.pnl.netIncomeMinor).toBe(800_000);
      // Comisión: 5% de 400k (20.000) en DEMO vs 12% de 400k (48.000) en COMERCIAL
      expect(r.voucherCommission).toBe(r.planTier === 'DEMO' ? 20_000 : 48_000);
      expect(r.bi.northStar.redemptionRatePct).toBe(100);
      expect(r.bi.northStar.confirmedDemosCount).toBe(5);
      expect(r.bi.erpPulse.enabledModulesCount).toBe(10);

      expect(await erp.mdm.listBranches(r.tenantId)).toHaveLength(1);
      expect(await erp.mdm.listWarehouses(r.tenantId)).toHaveLength(1);
      expect(await erp.mdm.listItems(r.tenantId)).toHaveLength(1);
      expect(await erp.purchasing.listPurchaseOrders(r.tenantId)).toHaveLength(1);
      expect(await erp.sales.listSalesOrders(r.tenantId)).toHaveLength(1);
      expect(await erp.workspaces.listPartnerSpaces(r.tenantId)).toHaveLength(1);
    }

    // Pruebas de penetración y aislamiento estricto cruzado (Empresa 0 vs Empresa 1)
    const emp0 = results[0];
    const emp1 = results[1];

    // 1. Actor de Empresa 0 intenta acceder a legajo PII de Empresa 1 -> null (no existe en su tenant)
    expect(await erp.hr.getEmployeeProfile(emp0.admin, emp1.empId)).toBeNull();

    // 2. Autorización Kernel con targetTenantId ajeno -> estrictamente denegada
    const crossTenantDecision = evaluateErpAuthorization({
      actor: emp0.admin,
      targetTenantId: emp1.tenantId,
      module: 'CORE_ORG',
      resource: 'business_partner',
      action: 'read',
    });
    expect(crossTenantDecision.allowed).toBe(false);
    expect(crossTenantDecision.reason).toContain('tenant_id');

    // 3. Listados aislados por tenant jamás mezclan registros
    const stock0 = await erp.inventory.listStockBalances(emp0.tenantId);
    expect(stock0).toHaveLength(1);
    expect(stock0[0].tenantId).toBe(emp0.tenantId);
    expect(stock0[0].onHandQty).toBe(4); // 10 comprados - 6 despachados
  });

  it('arranca con 0 registros en las 98 tablas (Zero-Seed) y cumple cabeceras de seguridad OWASP', async () => {
    const driver = new InMemoryErpDriver();
    await driver.initialize();

    expect(ERP_TABLE_NAMES).toHaveLength(98);
    for (const table of ERP_TABLE_NAMES) {
      const rows = await driver.collection(table).findAllUnscoped();
      expect(rows).toHaveLength(0);
    }

    const health = await driver.healthCheck();
    expect(health.healthy).toBe(true);
    expect(health.tablesCount).toBe(98);

    // Verificar cabeceras OWASP configuradas en next.config.mjs
    expect(nextConfig.poweredByHeader).toBe(false);
    const headerRules = await nextConfig.headers?.();
    const globalHeaders = headerRules?.[0]?.headers ?? [];
    const byKey = new Map(globalHeaders.map((h) => [h.key.toLowerCase(), h.value]));

    expect(byKey.get('x-frame-options')).toBe('DENY');
    expect(byKey.get('x-content-type-options')).toBe('nosniff');
    expect(byKey.get('strict-transport-security')).toContain('max-age=31536000');
  });
});
