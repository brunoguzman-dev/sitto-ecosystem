import { describe, it, expect } from 'vitest';
import {
  InMemoryErpDriver,
  OptimisticLockError,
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

describe('Sprint 2 — Activador Modular (Feature Flags), MDM (SAP B1→S/4HANA) y RR. HH. Operativo', () => {
  it('gestiona Feature Flags por empresa respetando grafo de dependencias, RBAC, Outbox y Audit SHA-256', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Distribuidora Ypacaraí S.A.',
      planTier: 'DEMO',
      fullName: 'Marcos Villalba',
      username: 'marcos.v',
      email: 'marcos@ypacarai.py',
      password: 'Password#Ypa2026',
    });

    const admin = makeActor(reg.tenant.id, reg.user.id, 'ERP_ADMIN');
    const collab = makeActor(reg.tenant.id, 'usr_col_1', 'COLLABORATOR');

    // Arranque DEMO: 6 módulos núcleo activos, 4 ERP de mercado desactivados
    const initialMods = await erp.kernel.modules.listModules(reg.tenant.id);
    expect(initialMods).toHaveLength(10);
    expect(initialMods.filter((m) => m.enabled)).toHaveLength(6);
    expect(await erp.kernel.modules.isModuleEnabled(reg.tenant.id, 'PURCHASING_P2P')).toBe(false);

    // Colaborador sin permisos no puede encender módulos
    await expect(
      erp.kernel.modules.toggleModule({
        actor: collab,
        moduleKey: 'INVENTORY_LOGISTICS',
        enabled: true,
      })
    ).rejects.toThrow(/Permiso insuficiente/);

    // No se puede activar PURCHASING_P2P sin activar primero INVENTORY_LOGISTICS
    await expect(
      erp.kernel.modules.toggleModule({
        actor: admin,
        moduleKey: 'PURCHASING_P2P',
        enabled: true,
      })
    ).rejects.toThrow(/INVENTORY_LOGISTICS/);

    // Activar en orden correcto
    const invMod = await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'INVENTORY_LOGISTICS',
      enabled: true,
    });
    expect(invMod.enabled).toBe(true);

    const p2pMod = await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'PURCHASING_P2P',
      enabled: true,
    });
    expect(p2pMod.enabled).toBe(true);

    // No se puede apagar INVENTORY_LOGISTICS mientras PURCHASING_P2P siga activo
    await expect(
      erp.kernel.modules.toggleModule({
        actor: admin,
        moduleKey: 'INVENTORY_LOGISTICS',
        enabled: false,
      })
    ).rejects.toThrow(/PURCHASING_P2P/);

    // CORE_ORG jamás puede apagarse
    await expect(
      erp.kernel.modules.toggleModule({
        actor: admin,
        moduleKey: 'CORE_ORG',
        enabled: false,
      })
    ).rejects.toThrow(/CORE_ORG no puede desactivarse/);

    // Outbox + Audit Ledger SHA-256 íntegros
    const outbox = await erp.kernel.outbox.listPending(reg.tenant.id);
    expect(outbox.filter((e) => e.eventType === 'erp.tenant.module_toggled')).toHaveLength(2);
    expect((await erp.kernel.audit.verifyChain(reg.tenant.id)).valid).toBe(true);
  });

  it('opera MDM completo (Sucursales, Centros de Costo, Almacenes, Business Partner 360° e Ítems SKU) en Zero-Seed y multi-tenant', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const empA = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Agroindustrial Paraguarí',
      fullName: 'Julia Acosta',
      username: 'julia.acosta',
      email: 'julia@agro.py',
      password: 'Password#Agro1',
    });
    const empB = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Estudio Creativo Norte',
      fullName: 'Diego Núñez',
      username: 'diego.nunez',
      email: 'diego@norte.py',
      password: 'Password#Norte1',
    });

    const adminA = makeActor(empA.tenant.id, empA.user.id, 'ERP_ADMIN');

    // Zero-Seed: MDM arranca vacío
    const emptySummary = await erp.mdm.getSummary(empA.tenant.id);
    expect(emptySummary.branchesCount).toBe(0);
    expect(emptySummary.partnersCount).toBe(0);
    expect(emptySummary.itemsCount).toBe(0);

    // 1. Sucursal y Almacén con validación FK
    const brAsu = await erp.mdm.createBranch({
      actor: adminA,
      code: 'suc asu',
      name: 'Casa Matriz Asunción',
      city: 'Asunción',
    });
    expect(brAsu.code).toBe('SUC-ASU');
    expect(brAsu.isPrimary).toBe(true);

    await expect(
      erp.mdm.createWarehouse({
        actor: adminA,
        branchId: 'br_inexistente',
        code: 'ALM-99',
        name: 'Depósito Huérfano',
      })
    ).rejects.toThrow(/sucursal válida/);

    const whMain = await erp.mdm.createWarehouse({
      actor: adminA,
      branchId: brAsu.id,
      code: 'ALM-01',
      name: 'Depósito Central',
    });
    expect(whMain.isDefault).toBe(true);

    // 2. Centro de Costo + Optimistic Locking en actualización de presupuesto
    const ccOps = await erp.mdm.createCostCenter({
      actor: adminA,
      code: 'CC-OPS',
      name: 'Operaciones y Logística',
      branchId: brAsu.id,
      monthlyBudgetPyg: 15_000_000,
    });
    const ccUpdated = await erp.mdm.updateCostCenterBudget({
      actor: adminA,
      costCenterId: ccOps.id,
      monthlyBudgetPyg: 18_500_000,
      expectedVersion: 1,
    });
    expect(ccUpdated.version).toBe(2);
    expect(ccUpdated.monthlyBudgetPyg).toBe(18_500_000);

    await expect(
      erp.mdm.updateCostCenterBudget({
        actor: adminA,
        costCenterId: ccOps.id,
        monthlyBudgetPyg: 20_000_000,
        expectedVersion: 1, // versión vieja
      })
    ).rejects.toBeInstanceOf(OptimisticLockError);

    // 3. Business Partner 360° multi-rol sin RUC obligatorio
    const partner = await erp.mdm.createBusinessPartner({
      actor: adminA,
      name: 'Café Cowork Villa Morra',
      roles: ['SUPPLIER', 'WORKSPACE_PARTNER', 'CUSTOMER'],
      contactEmail: 'contacto@cafevillamorra.py',
      creditLimitPyg: 5_000_000,
      paymentTermsDays: 15,
    });
    expect(partner.code).toMatch(/^BP-\d{4}-000001$/);
    expect(partner.taxIdOpt).toBeUndefined();
    expect(partner.roles).toHaveLength(3);

    // Filtro por rol
    const alliedOnly = await erp.mdm.listBusinessPartners(empA.tenant.id, {
      role: 'WORKSPACE_PARTNER',
    });
    expect(alliedOnly).toHaveLength(1);

    // 4. Catálogo de Ítems (PYG entero + USD centavos + SKU único)
    const itemPyg = await erp.mdm.createItem({
      actor: adminA,
      sku: 'ins-cafe-01',
      name: 'Pack Café Especial 1Kg',
      itemType: 'STOCK_GOOD',
      unitOfMeasure: 'KG',
      currency: 'PYG',
      listPriceMinor: 120_000,
      standardCostMinor: 78_000,
      reorderPoint: 10,
      defaultWarehouseId: whMain.id,
    });
    expect(itemPyg.sku).toBe('INS-CAFE-01');

    await expect(
      erp.mdm.createItem({
        actor: adminA,
        sku: 'INS-CAFE-01',
        name: 'Duplicado',
        itemType: 'STOCK_GOOD',
        listPriceMinor: 100_000,
        standardCostMinor: 50_000,
      })
    ).rejects.toThrow(/ya está registrado/);

    const itemUsd = await erp.mdm.createItem({
      actor: adminA,
      sku: 'SRV-ERP-IMP',
      name: 'Consultoría de Procesos ERP',
      itemType: 'SERVICE',
      unitOfMeasure: 'HORA',
      currency: 'USD',
      listPriceMinor: 6_500, // USD 65.00
      standardCostMinor: 2_500,
    });
    expect(itemUsd.currency).toBe('USD');

    // Aislamiento estricto Multi-Tenant: Empresa B ve 0 registros de Empresa A
    const summaryA = await erp.mdm.getSummary(empA.tenant.id);
    const summaryB = await erp.mdm.getSummary(empB.tenant.id);
    expect(summaryA.itemsCount).toBe(2);
    expect(summaryA.totalMonthlyBudgetPyg).toBe(18_500_000);
    expect(summaryB.branchesCount).toBe(0);
    expect(summaryB.partnersCount).toBe(0);
    expect(summaryB.itemsCount).toBe(0);

    // Integridad Audit Ledger SHA-256
    expect((await erp.kernel.audit.verifyChain(empA.tenant.id)).valid).toBe(true);
  });

  it('opera RR. HH. (Legajos con RBAC PII de campo, Asistencia, Ausencias con Workflow SoD y Pre-liquidación)', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Consultora Itaipú Digital',
      fullName: 'Silvia Giménez',
      username: 'silvia.admin',
      email: 'silvia@itaipudigital.py',
      password: 'Password#Itaipu1',
    });

    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');
    const leader = makeActor(tenantId, 'usr_leader_1', 'TEAM_LEADER', ['team-ops']);
    const emp1Actor = makeActor(tenantId, 'usr_emp_1', 'COLLABORATOR', ['team-ops']);
    const emp2Actor = makeActor(tenantId, 'usr_emp_2', 'COLLABORATOR', ['team-ops']);
    const controller = makeActor(tenantId, 'usr_ctrl_1', 'FINANCE_CONTROLLER');

    // 1. Alta de legajos con datos sensibles PII/salariales
    const emp1 = await erp.hr.createEmployeeProfile({
      actor: admin,
      userId: emp1Actor.userId,
      employeeCode: 'EMP-001',
      fullName: 'Lucía Fernández',
      jobTitle: 'Analista de Operaciones',
      department: 'Operaciones',
      teamId: 'team-ops',
      documentNumberOpt: '4.812.900',
      monthlySalaryPyg: 5_200_000,
      emergencyContactPhone: '+595981000111',
    });

    const empLeader = await erp.hr.createEmployeeProfile({
      actor: admin,
      userId: leader.userId,
      employeeCode: 'EMP-002',
      fullName: 'Óscar Vera',
      jobTitle: 'Líder de Operaciones',
      department: 'Operaciones',
      teamId: 'team-ops',
      monthlySalaryPyg: 8_900_000,
    });

    // 2. RBAC de campo sobre PII/Salarios:
    // - Otro colaborador NO ve el salario ni documento de Lucía
    const viewByOtherCollab = await erp.hr.getEmployeeProfile(emp2Actor, emp1.id);
    expect(viewByOtherCollab?.piiRedacted).toBe(true);
    expect(viewByOtherCollab?.monthlySalaryPyg).toBeUndefined();
    expect(viewByOtherCollab?.documentNumberOpt).toBeUndefined();
    expect(viewByOtherCollab?.emergencyContactPhone).toBeUndefined();

    // - El líder de equipo tampoco ve salario/PII de su equipo
    const viewByLeader = await erp.hr.getEmployeeProfile(leader, emp1.id);
    expect(viewByLeader?.piiRedacted).toBe(true);
    expect(viewByLeader?.monthlySalaryPyg).toBeUndefined();

    // - La propia colaboradora SÍ ve sus datos personales
    const viewBySelf = await erp.hr.getEmployeeProfile(emp1Actor, emp1.id);
    expect(viewBySelf?.piiRedacted).toBe(false);
    expect(viewBySelf?.monthlySalaryPyg).toBe(5_200_000);

    // - Controller Financiero y Admin SÍ ven la compensación
    const viewByController = await erp.hr.getEmployeeProfile(controller, emp1.id);
    expect(viewByController?.piiRedacted).toBe(false);
    expect(viewByController?.monthlySalaryPyg).toBe(5_200_000);

    // 3. Control de Asistencia Híbrida (Check-in / Duplicado / Check-out)
    const checkIn = await erp.hr.checkInAttendance({
      actor: emp1Actor,
      employeeId: emp1.id,
      modality: 'ESPACIO_ALIADO',
      locationLabel: 'Cowork Villa Morra',
      nowUtc: '2026-11-18T12:00:00.000Z',
    });

    // Bloqueo de doble check-in abierto el mismo día
    await expect(
      erp.hr.checkInAttendance({
        actor: emp1Actor,
        employeeId: emp1.id,
        modality: 'REMOTO',
        nowUtc: '2026-11-18T13:00:00.000Z',
      })
    ).rejects.toThrow(/jornada abierta/);

    const checkOut = await erp.hr.checkOutAttendance({
      actor: emp1Actor,
      attendanceId: checkIn.id,
      nowUtc: '2026-11-18T20:00:00.000Z',
    });
    expect(checkOut.workedMinutes).toBe(480);

    // 4. Flujo de Vacaciones y Permisos con Workflow SoD
    const leave = await erp.hr.submitLeaveRequest({
      actor: emp1Actor,
      employeeId: emp1.id,
      leaveType: 'VACACIONES',
      startDateIso: '2026-11-23', // lunes
      endDateIso: '2026-11-25',   // miércoles (3 días hábiles)
      reason: 'Vacaciones anuales planificadas',
    });
    expect(leave.documentNumber).toBe('AUS-2026-000001');
    expect(leave.businessDays).toBe(3);

    // Superposición de fechas bloqueada
    await expect(
      erp.hr.submitLeaveRequest({
        actor: emp1Actor,
        employeeId: emp1.id,
        leaveType: 'PERMISO_PERSONAL',
        startDateIso: '2026-11-24',
        endDateIso: '2026-11-26',
        reason: 'Trámite superpuesto',
      })
    ).rejects.toThrow(/superpuesta/);

    // Segregación de Funciones (SoD): un líder que pide SUS propias vacaciones NO puede auto-aprobarlas
    const leaderOwnLeave = await erp.hr.submitLeaveRequest({
      actor: leader,
      employeeId: empLeader.id,
      leaveType: 'PERMISO_PERSONAL',
      startDateIso: '2026-11-30',
      endDateIso: '2026-11-30',
      reason: 'Asunto personal',
    });
    await expect(
      erp.hr.decideLeaveRequest({
        actor: leader,
        leaveRequestId: leaderOwnLeave.id,
        decision: 'APPROVED',
      })
    ).rejects.toThrow(/Control SoD activo/);

    // El líder SÍ puede aprobar la solicitud de Lucía (distinto usuario, mismo equipo)
    const approvedLeave = await erp.hr.decideLeaveRequest({
      actor: leader,
      leaveRequestId: leave.id,
      decision: 'APPROVED',
      note: 'Aprobado con cobertura de equipo',
      todayIso: '2026-11-24', // dentro del rango -> legajo pasa a ON_LEAVE
    });
    expect(approvedLeave.status).toBe('APPROVED');
    expect(approvedLeave.decidedByUserId).toBe(leader.userId);

    const emp1Refreshed = await erp.hr.getEmployeeProfile(admin, emp1.id);
    expect(emp1Refreshed?.status).toBe('ON_LEAVE');

    // 5. Pre-liquidación operativa de horas y ausencias aprobadas
    const summary = await erp.hr.getHoursSummary({
      actor: admin,
      fromDateIso: '2026-11-01',
      toDateIso: '2026-11-30',
    });
    const luciaRow = summary.find((r) => r.employeeId === emp1.id)!;
    expect(luciaRow.daysAttended).toBe(1);
    expect(luciaRow.totalWorkedHours).toBe(8);
    expect(luciaRow.approvedLeaveDays).toBe(3);

    // Integridad criptográfica Audit Ledger SHA-256 intacta
    const chain = await erp.kernel.audit.verifyChain(tenantId);
    expect(chain.valid).toBe(true);
    expect(chain.verifiedCount).toBeGreaterThanOrEqual(8);
  });
});
