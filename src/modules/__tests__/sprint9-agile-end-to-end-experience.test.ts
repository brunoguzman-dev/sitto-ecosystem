import { describe, expect, it } from 'vitest';
import {
  InMemoryErpDriver,
  collectGrantsForRoleCodes,
  type ErpActorContext,
} from '@/erp/kernel';
import { createSittoErpRuntime } from '@/erp/runtime-services';

function createAgileHarness(tenantId = 'emp_agile_01') {
  const driver = new InMemoryErpDriver();
  const runtime = createSittoErpRuntime(driver);

  const actor: ErpActorContext = {
    tenantId,
    userId: 'usr_founder_01',
    roleCodes: ['TEAM_LEADER', 'ERP_ADMIN'],
    grants: collectGrantsForRoleCodes(['TEAM_LEADER', 'ERP_ADMIN']),
    branchIds: [],
    teamIds: [],
  };

  return {
    driver,
    ...runtime,
    actor,
  };
}

describe('Sprint 9 — Filosofía Ágil (+Humano y +Accesible) End-to-End', () => {
  it('auto-provisiona la estructura base de la empresa recién creada (idempotente) sin romper Zero-Seed previo', async () => {
    const h = createAgileHarness();
    await h.driver.initialize();

    // Antes de registrar empresa: 0 registros (Zero-Seed)
    expect(await h.mdm.listBranches(h.actor.tenantId)).toHaveLength(0);

    // Al registrar empresa en Onboarding, ensureCompanyBootstrapped crea la base automáticamente
    const boot1 = await h.agile.ensureCompanyBootstrapped({
      actor: h.actor,
      companyName: 'Estudio Creativo Asunción',
      city: 'Asunción',
      monthlyBudgetPyg: 4_500_000,
      teamMembers: [
        { id: 'usr_founder_01', nombre: 'Camila Fundadora', rol: 'Líder de Equipo', area: 'Dirección' },
        { id: 'usr_colab_02', nombre: 'Diego Diseñador', rol: 'Product Designer', area: 'Diseño' },
      ],
    });

    expect(boot1.createdBranch).toBe(true);
    expect(boot1.createdCostCenter).toBe(true);
    expect(boot1.createdWarehouse).toBe(true);
    expect(boot1.createdWallet).toBe(true);
    expect(boot1.syncedEmployees).toBe(2);

    const branches = await h.mdm.listBranches(h.actor.tenantId);
    const costCenters = await h.mdm.listCostCenters(h.actor.tenantId);
    const warehouses = await h.mdm.listWarehouses(h.actor.tenantId);
    const employees = await h.hr.listEmployeeProfiles(h.actor);
    const allocations = await h.wallet.listAllocations(h.actor.tenantId);

    expect(branches).toHaveLength(1);
    expect(branches[0]?.code).toBe('SUC-01');
    expect(costCenters[0]?.code).toBe('CC-01');
    expect(warehouses[0]?.code).toBe('ALM-01');
    expect(employees.map((e) => e.employeeCode)).toEqual(['EMP-001', 'EMP-002']);
    expect(allocations).toHaveLength(1);
    expect(allocations[0]?.allocatedLimitPyg).toBe(4_500_000);

    // Segunda llamada es 100% idempotente
    const boot2 = await h.agile.ensureCompanyBootstrapped({
      actor: h.actor,
      companyName: 'Estudio Creativo Asunción',
      monthlyBudgetPyg: 4_500_000,
      teamMembers: [
        { id: 'usr_founder_01', nombre: 'Camila Fundadora', rol: 'Líder de Equipo' },
        { id: 'usr_colab_02', nombre: 'Diego Diseñador', rol: 'Product Designer' },
      ],
    });
    expect(boot2.createdBranch).toBe(false);
    expect(boot2.syncedEmployees).toBe(0);
  });

  it('genera códigos correlativos automáticos (Smart Auto-Codes) cuando el usuario los omite', async () => {
    const h = createAgileHarness('emp_autocodes');
    await h.driver.initialize();

    const br1 = await h.mdm.createBranch({ actor: h.actor, name: 'Casa Matriz' });
    const br2 = await h.mdm.createBranch({ actor: h.actor, name: 'Sucursal Ciudad del Este' });
    expect(br1.code).toBe('SUC-01');
    expect(br2.code).toBe('SUC-02');

    const cc1 = await h.mdm.createCostCenter({
      actor: h.actor,
      name: 'Operaciones',
      monthlyBudgetPyg: 2_000_000,
    });
    expect(cc1.code).toBe('CC-01');

    const wh1 = await h.mdm.createWarehouse({
      actor: h.actor,
      branchId: br1.id,
      name: 'Depósito Principal',
    });
    expect(wh1.code).toBe('ALM-01');

    const item1 = await h.mdm.createItem({
      actor: h.actor,
      name: 'Kit Bienvenida Sitto',
      itemType: 'STOCK_GOOD',
      unitOfMeasure: 'UN',
      currency: 'PYG',
      listPriceMinor: 150_000,
      standardCostMinor: 90_000,
    });
    expect(item1.sku).toBe('SKU-001');

    const emp1 = await h.hr.createEmployeeProfile({
      actor: h.actor,
      userId: 'usr_emp_auto_1',
      fullName: 'Lucía Benítez',
      jobTitle: 'Coordinadora',
      department: 'Operaciones',
    });
    expect(emp1.employeeCode).toBe('EMP-001');

    const spc1 = await h.workspaces.registerPartnerSpace({
      actor: h.actor,
      name: 'Café del Sol WorkFriendly',
      category: 'CAFETERIA_WORKFRIENDLY',
      zone: 'Las Mercedes',
      address: 'Padre Cardozo 450',
      capacitySeats: 16,
      referenceRatePerPersonPyg: 40_000,
      benefitDescription: 'Café de especialidad + fibra 500 Mbps',
      commercialCommissionBps: 1000,
    });
    expect(spc1.code).toBe('ESP-01');

    const wal1 = await h.wallet.createAllocation({
      actor: h.actor,
      periodYearMonth: '2026-11',
      allocatedLimitPyg: 3_000_000,
    });
    expect(wal1.code).toBe('WAL-2026-11-01');
  });

  it('cambia de escala en 1 clic (MIPYME_AGIL ↔ COMERCIAL_STOCK ↔ ERP_COMPLETO_S4) respetando el DAG', async () => {
    const h = createAgileHarness('emp_presets');
    await h.driver.initialize();

    const pComercial = await h.agile.applyScalePreset({
      actor: h.actor,
      preset: 'COMERCIAL_STOCK',
    });
    expect(pComercial.enabledCount).toBe(9);

    const pCompleto = await h.agile.applyScalePreset({
      actor: h.actor,
      preset: 'ERP_COMPLETO_S4',
    });
    expect(pCompleto.enabledCount).toBe(10);
    const accounts = await h.accounting.listAccounts(h.actor.tenantId);
    expect(accounts.length).toBeGreaterThanOrEqual(12);

    // Regresar a modo MiPyME Ágil apaga en orden inverso de dependencias sin error DAG
    const pMipyme = await h.agile.applyScalePreset({
      actor: h.actor,
      preset: 'MIPYME_AGIL',
    });
    expect(pMipyme.enabledCount).toBe(6);
  });

  it('ejecuta Compra Ágil 1-Clic, Venta Ágil 1-Clic y Redención QR Ágil 1-Clic con asientos ACDOCA automáticos', async () => {
    const h = createAgileHarness('emp_e2e_1click');
    await h.driver.initialize();

    await h.agile.ensureCompanyBootstrapped({
      actor: h.actor,
      companyName: 'Distribuidora Ágil S.A.',
      monthlyBudgetPyg: 5_000_000,
    });
    await h.agile.applyScalePreset({
      actor: h.actor,
      preset: 'ERP_COMPLETO_S4',
    });

    // 1. Compra Ágil en 1 clic (creando proveedor e ítem al vuelo)
    const purchase = await h.agile.executeAgilePurchase({
      actor: h.actor,
      supplierName: 'Importadora Guaraní',
      itemName: 'Monitor 27" IPS 4K',
      quantity: 10,
      unitCostMinor: 1_200_000,
      unitListPriceMinor: 1_850_000,
    });
    expect(purchase.purchaseOrder.status).toBe('MATCHED_AP_PROFORMA');
    expect(purchase.purchaseOrder.threeWayMatchStatus).toBe('MATCHED');

    // Verificar que el stock ingresó al Kardex con CPP 1.200.000
    const balancesAfterBuy = await h.inventory.listStockBalances(h.actor.tenantId);
    expect(balancesAfterBuy).toHaveLength(1);
    expect(balancesAfterBuy[0]?.onHandQty).toBe(10);
    expect(balancesAfterBuy[0]?.avgUnitCostMinor).toBe(1_200_000);

    // 2. Venta Ágil en 1 clic (creando cliente al vuelo, reservando ATP, despachando y exportando CSV)
    const sale = await h.agile.executeAgileSale({
      actor: h.actor,
      customerName: 'Agencia Digital Sur',
      itemId: purchase.itemId,
      quantity: 4,
      unitPriceMinor: 1_850_000,
    });
    expect(sale.salesOrder.status).toBe('SETTLED_COMMERCIAL');
    expect(sale.deliveryNote.totalCogsMinor).toBe(4_800_000);
    expect(sale.settlementCsv).toContain('Agencia Digital Sur');

    const balancesAfterSale = await h.inventory.listStockBalances(h.actor.tenantId);
    expect(balancesAfterSale[0]?.onHandQty).toBe(6);

    // 3. Redención QR/PIN en 1 clic (valida PIN + descuenta Billetera + contabiliza gasto ACDOCA)
    const space = await h.workspaces.registerPartnerSpace({
      actor: h.actor,
      name: 'Hub Cowork Villa Morra',
      category: 'COWORKING',
      zone: 'Villa Morra',
      address: 'Senador Long 820',
      capacitySeats: 25,
      referenceRatePerPersonPyg: 65_000,
      benefitDescription: 'Sala privada + café ilimitado',
      commercialCommissionBps: 1000,
    });
    const rsv = await h.workspaces.createReservationWithVoucher({
      actor: h.actor,
      spaceId: space.id,
      scheduledDateIso: '2026-11-18',
      attendeesCount: 3,
    });

    const redemption = await h.agile.executeAgileWorkspaceRedemption({
      actor: h.actor,
      voucherCode: rsv.voucher.voucherCode,
      redemptionPin: rsv.plainRedemptionPin,
      consumedAmountPyg: 195_000,
    });
    expect(redemption.voucher.status).toBe('REDEEMED');
    expect(redemption.walletSettled).toBe(true);

    // Verificar Diario Universal ACDOCA cuadrado (Compra + Venta + Consumo Espacio Aliado)
    const entries = await h.accounting.listJournalEntries(h.actor.tenantId);
    expect(entries).toHaveLength(3);
    const tb = await h.accounting.getTrialBalance(h.actor.tenantId, 'PYG');
    expect(tb.balanced).toBe(true);

    // Estado de Resultados: Ingresos 7.400.000 - (COGS 4.800.000 + Espacio 195.000) = 2.405.000
    const pnl = await h.accounting.getProfitAndLoss({
      tenantId: h.actor.tenantId,
      fromDateIso: '2026-01-01',
      toDateIso: '2026-12-31',
      currency: 'PYG',
    });
    expect(pnl.totalRevenueMinor).toBe(7_400_000);
    expect(pnl.totalExpenseMinor).toBe(4_995_000);
    expect(pnl.netIncomeMinor).toBe(2_405_000);
  });
});
