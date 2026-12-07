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
  teamIds: string[] = ['team-ops']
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

describe('Sprint 3 — Operaciones y Proyectos ERP (OKRs, Sesiones, Kanban WIP=1, DAG, SLA >45m, Chats y DMS)', () => {
  it('gestiona proyectos vinculados a MDM, sesiones multicadencia con rollover y tareas con dependencias DAG acíclicas + WIP=1', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Ingeniería Guairá S.R.L.',
      fullName: 'Roberto Cabrera',
      username: 'roberto.cabrera',
      email: 'roberto@guaira.py',
      password: 'Password#Guaira1',
    });

    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');
    const leader = makeActor(tenantId, 'usr_leader_ops', 'TEAM_LEADER');
    const dev = makeActor(tenantId, 'usr_dev_1', 'COLLABORATOR');

    // Centro de costo real desde MDM
    const cc = await erp.mdm.createCostCenter({
      actor: admin,
      code: 'CC-ING',
      name: 'Ingeniería y Proyectos',
      monthlyBudgetPyg: 25_000_000,
    });

    // 1. Proyecto / Objetivo (PRJ-YYYY-000001)
    const project = await erp.ops.createObjective({
      actor: leader,
      title: 'Implementación ERP Piloto Q4',
      costCenterId: cc.id,
      teamId: 'team-ops',
      budgetPyg: 12_000_000,
      estimatedHours: 80,
    });
    expect(project.code).toMatch(/^PRJ-\d{4}-000001$/);
    expect(project.loggedMinutes).toBe(0);

    // 2. Sesiones con máquina de estados
    const ses1 = await erp.ops.createWorkSession({
      actor: leader,
      title: 'Sprint Semanal #1',
      objectiveId: project.id,
      teamId: 'team-ops',
      cadence: 'SEMANAL',
      modality: 'ESPACIO_ALIADO',
      workspaceLabel: 'Cowork Carmelitas',
      authorizedBudgetPyg: 450_000,
    });
    const ses2 = await erp.ops.createWorkSession({
      actor: leader,
      title: 'Sprint Semanal #2',
      objectiveId: project.id,
      teamId: 'team-ops',
      cadence: 'SEMANAL',
      modality: 'OFICINA_PROPIA',
      workspaceLabel: 'Casa Matriz',
    });

    const ses1Active = await erp.ops.transitionSessionStatus({
      actor: leader,
      sessionId: ses1.id,
      nextStatus: 'ACTIVE',
    });
    expect(ses1Active.status).toBe('ACTIVE');

    // 3. Tareas con dependencia (T2 depende de T1) y protección anti-ciclos DAG
    const t1 = await erp.ops.createTask({
      actor: leader,
      title: 'Levantar catálogo de productos',
      objectiveId: project.id,
      sessionId: ses1.id,
      teamId: 'team-ops',
      priority: 'HIGH',
      assigneeUserId: dev.userId,
      estimatedMinutes: 90,
    });
    const t2 = await erp.ops.createTask({
      actor: leader,
      title: 'Configurar puntos de reorden en depósitos',
      objectiveId: project.id,
      sessionId: ses1.id,
      teamId: 'team-ops',
      priority: 'CRITICAL',
      assigneeUserId: dev.userId,
      dependsOnTaskIds: [t1.id],
    });
    const t3 = await erp.ops.createTask({
      actor: leader,
      title: 'Revisar manual de procesos',
      objectiveId: project.id,
      sessionId: ses1.id,
      teamId: 'team-ops',
      assigneeUserId: dev.userId,
    });

    // Intento de crear ciclo T1 -> T2 cuando T2 ya depende de T1 -> bloqueado por DFS
    await expect(
      erp.ops.addTaskDependency({
        actor: leader,
        taskId: t1.id,
        dependsOnTaskId: t2.id,
      })
    ).rejects.toThrow(/Ciclo de dependencias prohibido/);

    // Intento de iniciar T2 antes de completar T1 -> bloqueado por dependencia
    await expect(
      erp.ops.startTask({ actor: dev, taskId: t2.id })
    ).rejects.toThrow(/Dependencia bloqueante/);

    // Iniciar T1 funciona
    await erp.ops.startTask({
      actor: dev,
      taskId: t1.id,
      nowUtc: '2026-11-18T12:00:00.000Z',
    });

    // Regla estricta WIP=1: el mismo colaborador NO puede iniciar T3 mientras T1 está IN_PROGRESS
    await expect(
      erp.ops.startTask({ actor: dev, taskId: t3.id })
    ).rejects.toThrow(/Límite WIP=1 activo/);

    // Completar T1 imputa atómicamente los 120 minutos al Proyecto padre
    const t1Done = await erp.ops.completeTask({
      actor: dev,
      taskId: t1.id,
      nowUtc: '2026-11-18T14:00:00.000Z',
    });
    expect(t1Done.loggedMinutes).toBe(120);

    const refreshedProject = (await erp.ops.listObjectives(tenantId))[0];
    expect(refreshedProject.loggedMinutes).toBe(120);

    // Control SoD en firma de entregable: quien ejecutó T1 no puede auto-aprobarla
    await expect(
      erp.ops.approveDeliverable({ actor: dev, taskId: t1.id })
    ).rejects.toThrow(/Permiso insuficiente|Control SoD/);

    const approved = await erp.ops.approveDeliverable({ actor: leader, taskId: t1.id });
    expect(approved.deliverableApprovedByUserId).toBe(leader.userId);

    // Ahora que T1 está completada, T2 ya se puede iniciar y luego hacer rollover de T3 a ses2
    const rollover = await erp.ops.rolloverPendingTasks({
      actor: leader,
      fromSessionId: ses1.id,
      toSessionId: ses2.id,
    });
    expect(rollover.movedTaskIds).toHaveLength(2); // T2 y T3 pendientes se mueven a ses2
    expect(rollover.sourceSession.rolloverCount).toBe(2);
  });

  it('detecta escalamientos SLA >45 min, registra chats por tarea y versiona documentos DMS con SHA-256', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Textil Encarnación S.A.',
      fullName: 'Nadia Benítez',
      username: 'nadia.textil',
      email: 'nadia@textil.py',
      password: 'Password#Textil1',
    });

    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');
    const collab = makeActor(tenantId, 'usr_op_1', 'COLLABORATOR');

    const task = await erp.ops.createTask({
      actor: admin,
      title: 'Validar recepción de muestras de telas',
      teamId: 'team-ops',
      priority: 'CRITICAL',
      assigneeUserId: collab.userId,
      slaThresholdMinutes: 45,
    });

    await erp.ops.startTask({
      actor: collab,
      taskId: task.id,
      nowUtc: '2026-11-18T10:00:00.000Z',
    });

    await erp.ops.blockTask({
      actor: collab,
      taskId: task.id,
      reason: 'Proveedor aún no confirmó horario de entrega en depósito',
      nowUtc: '2026-11-18T10:30:00.000Z',
    });

    // A los 30 min aún no supera SLA de 45 min
    const beforeSla = await erp.ops.evaluateSlaEscalations(
      tenantId,
      Date.parse('2026-11-18T11:00:00.000Z')
    );
    expect(beforeSla).toHaveLength(0);

    // A los 50 min dispara escalamiento SLA (CRITICAL por prioridad crítica)
    const afterSla = await erp.ops.evaluateSlaEscalations(
      tenantId,
      Date.parse('2026-11-18T11:20:00.000Z')
    );
    expect(afterSla).toHaveLength(1);
    expect(afterSla[0].blockedMinutes).toBe(50);
    expect(afterSla[0].severity).toBe('CRITICAL');

    // Chat por tarea
    await erp.ops.postTaskMessage({
      actor: collab,
      taskId: task.id,
      senderName: 'Operador 1',
      body: 'Se llamó al depósito; llegan a las 14:00.',
    });
    const msgs = await erp.ops.listTaskMessages(tenantId, task.id);
    expect(msgs).toHaveLength(1);

    // Gestor Documental DMS con auto-versionado v1 -> v2 y checksum SHA-256
    const docV1 = await erp.ops.registerDocument({
      actor: collab,
      linkedEntityType: 'TASK',
      linkedEntityId: task.id,
      title: 'Remito Interno de Muestras',
      fileName: 'remito muestras.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 120_400,
      contentDigestSeed: 'v1-payload',
      teamId: 'team-ops',
    });
    const docV2 = await erp.ops.registerDocument({
      actor: collab,
      linkedEntityType: 'TASK',
      linkedEntityId: task.id,
      title: 'Remito Interno de Muestras (Corregido)',
      fileName: 'remito muestras.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 124_800,
      contentDigestSeed: 'v2-payload',
      teamId: 'team-ops',
    });

    expect(docV1.documentVersion).toBe(1);
    expect(docV2.documentVersion).toBe(2);
    expect(docV1.checksumSha256).toHaveLength(64);
    expect(docV1.checksumSha256).not.toBe(docV2.checksumSha256);
    expect(docV2.storageKey).toContain(`/v2_remito_muestras.pdf`);

    // Resumen consolidado + cadena Audit Ledger SHA-256 íntegra
    const summary = await erp.ops.getSummary(tenantId, Date.parse('2026-11-18T11:20:00.000Z'));
    expect(summary.blockedTasks).toBe(1);
    expect(summary.slaBreachesCount).toBe(1);
    expect(summary.documentsCount).toBe(2);

    const chain = await erp.kernel.audit.verifyChain(tenantId);
    expect(chain.valid).toBe(true);
    expect(chain.verifiedCount).toBe(6);
  });
});
