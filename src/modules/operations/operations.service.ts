// ============================================================================
// SITTO ERP — SERVICIO DE OPERACIONES, PROYECTOS (OKRs), KANBAN WIP=1 Y DMS
// ============================================================================

import {
  AuditLedgerService,
  DocumentSequenceService,
  OutboxService,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  sha256Hex,
  validateSegregationOfDuties,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
} from '@/erp/kernel';
import type { BranchRecord, CostCenterRecord } from '@/modules/mdm';
import type {
  DmsDocumentRecord,
  DmsLinkedEntityType,
  ObjectiveProjectRecord,
  OperationalTaskRecord,
  OperationsSummarySnapshot,
  SessionCadence,
  SessionModality,
  SlaEscalationAlert,
  TaskChecklistItem,
  TaskMessageRecord,
  TaskPriority,
  WorkSessionRecord,
  WorkSessionStatus,
} from './types';

const ALLOWED_SESSION_TRANSITIONS: Record<WorkSessionStatus, WorkSessionStatus[]> = {
  PLANNED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['PAUSED', 'CLOSED'],
  PAUSED: ['ACTIVE', 'CLOSED'],
  CLOSED: [],
  CANCELLED: [],
};

function sanitizeStorageFileName(fileName: string): string {
  const clean = fileName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_');
  return clean.length > 0 ? clean : 'archivo.bin';
}

export class OperationsService {
  private readonly audit: AuditLedgerService;
  private readonly sequences: DocumentSequenceService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.sequences = new DocumentSequenceService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
  }

  private async assertProjectsAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'approve',
    teamId?: string
  ) {
    await this.modules.assertModuleEnabled(actor.tenantId, 'PROJECTS_TASKS');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'PROJECTS_TASKS',
      resource,
      action,
      targetTeamId: teamId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Permiso denegado sobre PROJECTS_TASKS:${resource}.`);
    }
  }

  // --------------------------------------------------------------------------
  // 1. PROYECTOS Y OBJETIVOS ESTRATÉGICOS (OKRs + IMPUTACIÓN DE HORAS Y COSTOS)
  // --------------------------------------------------------------------------

  async createObjective(params: {
    actor: ErpActorContext;
    title: string;
    description?: string;
    costCenterId?: string;
    branchId?: string;
    teamId?: string;
    targetMetricLabel?: string;
    targetValue?: number;
    budgetPyg?: MinorUnitAmount;
    estimatedHours?: number;
    startDateIso?: string;
    dueDateIso?: string;
  }): Promise<ObjectiveProjectRecord> {
    await this.assertProjectsAuthorized(params.actor, 'objective', 'create', params.teamId);

    const title = params.title.trim();
    if (title.length < 3) {
      throw new Error('El título del proyecto/objetivo debe tener al menos 3 caracteres.');
    }

    const budgetPyg = params.budgetPyg ?? 0;
    assertSafeMinorAmount(budgetPyg, 'Presupuesto de proyecto (PYG)');
    if (budgetPyg < 0) {
      throw new Error('El presupuesto del proyecto no puede ser negativo.');
    }

    if (params.costCenterId) {
      const cc = await this.driver
        .collection<CostCenterRecord>('cost_centers')
        .findById(params.actor.tenantId, params.costCenterId);
      if (!cc) {
        throw new Error('El centro de costo indicado no existe en tu empresa.');
      }
    }
    if (params.branchId) {
      const br = await this.driver
        .collection<BranchRecord>('branches')
        .findById(params.actor.tenantId, params.branchId);
      if (!br) {
        throw new Error('La sucursal indicada no existe en tu empresa.');
      }
    }

    const nowUtc = new Date().toISOString();
    const startDateIso = params.startDateIso ?? nowUtc.slice(0, 10);

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'PRJ'
      );
      const col = this.driver.collection<ObjectiveProjectRecord>('objectives');
      const obj = await col.insert({
        id: generateSecureId('prj'),
        tenantId: params.actor.tenantId,
        code: documentNumber,
        title,
        description: params.description?.trim() || undefined,
        costCenterId: params.costCenterId,
        branchId: params.branchId,
        teamId: params.teamId,
        ownerUserId: params.actor.userId,
        targetMetricLabel: params.targetMetricLabel?.trim() || '% Avance',
        targetValue: Math.max(1, params.targetValue ?? 100),
        currentValue: 0,
        budgetPyg,
        estimatedHours: Math.max(0, params.estimatedHours ?? 0),
        loggedMinutes: 0,
        startDateIso,
        dueDateIso: params.dueDateIso,
        status: 'ACTIVE',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'OBJECTIVE_PROJECT',
        entityId: obj.id,
        action: 'CREATE_OBJECTIVE_PROJECT',
        after: obj,
      });

      return obj;
    });
  }

  async updateObjectiveProgress(params: {
    actor: ErpActorContext;
    objectiveId: string;
    currentValue: number;
    status?: ObjectiveProjectRecord['status'];
  }): Promise<ObjectiveProjectRecord> {
    const col = this.driver.collection<ObjectiveProjectRecord>('objectives');
    const existing = await col.findById(params.actor.tenantId, params.objectiveId);
    if (!existing) {
      throw new Error('Proyecto u objetivo no encontrado.');
    }
    await this.assertProjectsAuthorized(params.actor, 'objective', 'update', existing.teamId);

    const nowUtc = new Date().toISOString();
    const nextValue = Math.max(0, params.currentValue);
    const nextStatus =
      params.status ?? (nextValue >= existing.targetValue ? 'COMPLETED' : existing.status);

    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...existing,
          currentValue: nextValue,
          status: nextStatus,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'OBJECTIVE_PROJECT',
        entityId: updated.id,
        action: 'UPDATE_OBJECTIVE_PROGRESS',
        before: { currentValue: existing.currentValue, status: existing.status },
        after: { currentValue: updated.currentValue, status: updated.status },
      });

      return updated;
    });
  }

  async listObjectives(tenantId: TenantId): Promise<ObjectiveProjectRecord[]> {
    const col = this.driver.collection<ObjectiveProjectRecord>('objectives');
    const list = await col.listByTenant(tenantId);
    return list.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  // --------------------------------------------------------------------------
  // 2. SESIONES DE TRABAJO MULTICADENCIA Y ROLLOVER DE PENDIENTES
  // --------------------------------------------------------------------------

  async createWorkSession(params: {
    actor: ErpActorContext;
    title: string;
    objectiveId?: string;
    teamId?: string;
    costCenterId?: string;
    cadence?: SessionCadence;
    modality?: SessionModality;
    workspaceLabel: string;
    scheduledDateIso?: string;
    startTimeLabel?: string;
    endTimeLabel?: string;
    authorizedBudgetPyg?: MinorUnitAmount;
    participantUserIds?: string[];
  }): Promise<WorkSessionRecord> {
    await this.assertProjectsAuthorized(params.actor, 'session', 'create', params.teamId);

    const title = params.title.trim();
    if (title.length < 3) {
      throw new Error('El título de la sesión debe tener al menos 3 caracteres.');
    }
    const budget = params.authorizedBudgetPyg ?? 0;
    assertSafeMinorAmount(budget, 'Presupuesto autorizado de sesión (PYG)');
    if (budget < 0) {
      throw new Error('El presupuesto autorizado de la sesión no puede ser negativo.');
    }

    if (params.objectiveId) {
      const obj = await this.driver
        .collection<ObjectiveProjectRecord>('objectives')
        .findById(params.actor.tenantId, params.objectiveId);
      if (!obj) {
        throw new Error('El proyecto/objetivo vinculado a la sesión no existe.');
      }
    }

    const nowUtc = new Date().toISOString();
    const participants = Array.from(
      new Set([params.actor.userId, ...(params.participantUserIds ?? [])])
    );

    return this.driver.runInTransaction(async () => {
      const col = this.driver.collection<WorkSessionRecord>('work_sessions');
      const session = await col.insert({
        id: generateSecureId('wses'),
        tenantId: params.actor.tenantId,
        objectiveId: params.objectiveId,
        teamId: params.teamId,
        costCenterId: params.costCenterId,
        title,
        cadence: params.cadence ?? 'SEMANAL',
        modality: params.modality ?? 'HIBRIDO',
        workspaceLabel: params.workspaceLabel.trim() || 'Oficina principal',
        scheduledDateIso: params.scheduledDateIso ?? nowUtc.slice(0, 10),
        startTimeLabel: params.startTimeLabel ?? '09:00',
        endTimeLabel: params.endTimeLabel ?? '17:00',
        authorizedBudgetPyg: budget,
        participantUserIds: participants,
        status: 'PLANNED',
        startedAtUtc: null,
        closedAtUtc: null,
        rolloverCount: 0,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'WORK_SESSION',
        entityId: session.id,
        action: 'CREATE_WORK_SESSION',
        after: session,
      });

      return session;
    });
  }

  async transitionSessionStatus(params: {
    actor: ErpActorContext;
    sessionId: string;
    nextStatus: WorkSessionStatus;
  }): Promise<WorkSessionRecord> {
    const col = this.driver.collection<WorkSessionRecord>('work_sessions');
    const existing = await col.findById(params.actor.tenantId, params.sessionId);
    if (!existing) {
      throw new Error('Sesión de trabajo no encontrada.');
    }
    await this.assertProjectsAuthorized(params.actor, 'session', 'update', existing.teamId);

    if (!ALLOWED_SESSION_TRANSITIONS[existing.status].includes(params.nextStatus)) {
      throw new Error(
        `Transición inválida de sesión: ${existing.status} -> ${params.nextStatus}.`
      );
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...existing,
          status: params.nextStatus,
          startedAtUtc:
            params.nextStatus === 'ACTIVE' && !existing.startedAtUtc
              ? nowUtc
              : existing.startedAtUtc,
          closedAtUtc: params.nextStatus === 'CLOSED' ? nowUtc : existing.closedAtUtc,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'WORK_SESSION',
        entityId: updated.id,
        action: `SESSION_${params.nextStatus}`,
        before: { status: existing.status },
        after: { status: updated.status },
      });

      return updated;
    });
  }

  /**
   * Transfiere atómicamente tareas pendientes o bloqueadas de una sesión a la siguiente.
   */
  async rolloverPendingTasks(params: {
    actor: ErpActorContext;
    fromSessionId: string;
    toSessionId: string;
  }): Promise<{ movedTaskIds: string[]; sourceSession: WorkSessionRecord }> {
    if (params.fromSessionId === params.toSessionId) {
      throw new Error('La sesión origen y destino del rollover deben ser distintas.');
    }
    const sesCol = this.driver.collection<WorkSessionRecord>('work_sessions');
    const [fromSes, toSes] = await Promise.all([
      sesCol.findById(params.actor.tenantId, params.fromSessionId),
      sesCol.findById(params.actor.tenantId, params.toSessionId),
    ]);
    if (!fromSes || !toSes) {
      throw new Error('Sesión origen o destino no encontrada en tu empresa.');
    }
    if (toSes.status === 'CLOSED' || toSes.status === 'CANCELLED') {
      throw new Error('La sesión destino del rollover no puede estar cerrada ni cancelada.');
    }
    await this.assertProjectsAuthorized(params.actor, 'session', 'update', fromSes.teamId);

    const taskCol = this.driver.collection<OperationalTaskRecord>('tasks');
    const allTasks = await taskCol.listByTenant(params.actor.tenantId);
    const toMove = allTasks.filter(
      (t) =>
        t.sessionId === fromSes.id &&
        (t.status === 'PENDING' || t.status === 'BLOCKED')
    );

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const movedTaskIds: string[] = [];
      for (const task of toMove) {
        await taskCol.updateWithVersion(
          { ...task, sessionId: toSes.id, updatedAtUtc: nowUtc },
          task.version
        );
        movedTaskIds.push(task.id);
      }

      const updatedSource = await sesCol.updateWithVersion(
        {
          ...fromSes,
          rolloverCount: fromSes.rolloverCount + movedTaskIds.length,
          updatedAtUtc: nowUtc,
        },
        fromSes.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'WORK_SESSION',
        entityId: fromSes.id,
        action: 'ROLLOVER_PENDING_TASKS',
        after: { fromSessionId: fromSes.id, toSessionId: toSes.id, movedTaskIds },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'WORK_SESSION',
        aggregateId: fromSes.id,
        eventType: 'erp.ops.session.rollover',
        payload: { fromSessionId: fromSes.id, toSessionId: toSes.id, count: movedTaskIds.length },
      });

      return { movedTaskIds, sourceSession: updatedSource };
    });
  }

  async listWorkSessions(tenantId: TenantId): Promise<WorkSessionRecord[]> {
    const col = this.driver.collection<WorkSessionRecord>('work_sessions');
    const list = await col.listByTenant(tenantId);
    return list.sort((a, b) => b.scheduledDateIso.localeCompare(a.scheduledDateIso));
  }

  // --------------------------------------------------------------------------
  // 3. TAREAS KANBAN WIP=1, DEPENDENCIAS ACÍCLICAS Y BLOQUEOS SLA >45 MIN
  // --------------------------------------------------------------------------

  async createTask(params: {
    actor: ErpActorContext;
    title: string;
    description?: string;
    objectiveId?: string;
    sessionId?: string;
    teamId?: string;
    priority?: TaskPriority;
    assigneeUserId?: string | null;
    dependsOnTaskIds?: string[];
    checklistTexts?: string[];
    estimatedMinutes?: number;
    slaThresholdMinutes?: number;
  }): Promise<OperationalTaskRecord> {
    await this.assertProjectsAuthorized(params.actor, 'task', 'create', params.teamId);

    const title = params.title.trim();
    if (title.length < 3) {
      throw new Error('El título de la tarea debe tener al menos 3 caracteres.');
    }

    const taskCol = this.driver.collection<OperationalTaskRecord>('tasks');
    const depIds = Array.from(new Set(params.dependsOnTaskIds ?? []));
    if (depIds.length > 0) {
      const existingTasks = await taskCol.listByTenant(params.actor.tenantId);
      const taskSet = new Set(existingTasks.map((t) => t.id));
      for (const depId of depIds) {
        if (!taskSet.has(depId)) {
          throw new Error(`La tarea predecesora ${depId} no existe en tu empresa.`);
        }
      }
    }

    const checklist: TaskChecklistItem[] = (params.checklistTexts ?? [])
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text, idx) => ({ id: `chk_${idx + 1}`, text, done: false }));

    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'TSK'
      );

      const task = await taskCol.insert({
        id: generateSecureId('tsk'),
        tenantId: params.actor.tenantId,
        taskNumber: documentNumber,
        objectiveId: params.objectiveId,
        sessionId: params.sessionId,
        teamId: params.teamId,
        title,
        description: params.description?.trim() || undefined,
        priority: params.priority ?? 'MEDIUM',
        status: 'PENDING',
        assigneeUserId: params.assigneeUserId ?? null,
        dependsOnTaskIds: depIds,
        checklist,
        estimatedMinutes: Math.max(5, Math.round(params.estimatedMinutes ?? 60)),
        loggedMinutes: 0,
        startedAtUtc: null,
        blockedAtUtc: null,
        blockReason: null,
        slaThresholdMinutes: Math.max(15, Math.round(params.slaThresholdMinutes ?? 45)),
        completedAtUtc: null,
        deliverableApprovedByUserId: null,
        deliverableApprovedAtUtc: null,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'OPERATIONAL_TASK',
        entityId: task.id,
        action: 'CREATE_TASK',
        after: task,
      });

      return task;
    });
  }

  /**
   * Vincula una dependencia entre tareas validando mediante DFS que el grafo permanezca acíclico (DAG).
   */
  async addTaskDependency(params: {
    actor: ErpActorContext;
    taskId: string;
    dependsOnTaskId: string;
  }): Promise<OperationalTaskRecord> {
    if (params.taskId === params.dependsOnTaskId) {
      throw new Error('Una tarea no puede depender de sí misma (ciclo directo).');
    }

    const taskCol = this.driver.collection<OperationalTaskRecord>('tasks');
    const allTasks = await taskCol.listByTenant(params.actor.tenantId);
    const byId = new Map(allTasks.map((t) => [t.id, t]));
    const task = byId.get(params.taskId);
    const predecessor = byId.get(params.dependsOnTaskId);
    if (!task || !predecessor) {
      throw new Error('Tarea origen o predecesora no encontrada en tu empresa.');
    }
    await this.assertProjectsAuthorized(params.actor, 'task', 'update', task.teamId);

    if (task.dependsOnTaskIds.includes(predecessor.id)) {
      return task;
    }

    // DFS desde `predecessor`: si alcanza `task.id`, añadir task -> predecessor cerraría un ciclo
    const visited = new Set<string>();
    const stack = [predecessor.id];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === task.id) {
        throw new Error(
          `Ciclo de dependencias prohibido: ${predecessor.taskNumber} ya depende directa o indirectamente de ${task.taskNumber}.`
        );
      }
      if (visited.has(current)) continue;
      visited.add(current);
      const node = byId.get(current);
      if (node) {
        for (const dep of node.dependsOnTaskIds) {
          stack.push(dep);
        }
      }
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await taskCol.updateWithVersion(
        {
          ...task,
          dependsOnTaskIds: [...task.dependsOnTaskIds, predecessor.id],
          updatedAtUtc: nowUtc,
        },
        task.version
      );
      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'OPERATIONAL_TASK',
        entityId: updated.id,
        action: 'ADD_TASK_DEPENDENCY',
        after: { taskNumber: updated.taskNumber, dependsOn: predecessor.taskNumber },
      });
      return updated;
    });
  }

  /**
   * Inicia una tarea haciendo cumplir:
   * 1) Predecesoras completadas (grafo de dependencias)
   * 2) Regla WIP=1 estricta (un colaborador solo puede tener 1 tarea en foco a la vez)
   */
  async startTask(params: {
    actor: ErpActorContext;
    taskId: string;
    nowUtc?: string;
  }): Promise<OperationalTaskRecord> {
    const taskCol = this.driver.collection<OperationalTaskRecord>('tasks');
    const existing = await taskCol.findById(params.actor.tenantId, params.taskId);
    if (!existing) {
      throw new Error('Tarea no encontrada.');
    }
    await this.assertProjectsAuthorized(params.actor, 'task', 'update', existing.teamId);

    if (existing.status !== 'PENDING' && existing.status !== 'BLOCKED') {
      throw new Error(`No se puede iniciar la tarea ${existing.taskNumber} en estado ${existing.status}.`);
    }

    const allTasks = await taskCol.listByTenant(params.actor.tenantId);

    // 1. Verificar predecesoras completadas
    if (existing.dependsOnTaskIds.length > 0) {
      const pendingDeps = existing.dependsOnTaskIds
        .map((id) => allTasks.find((t) => t.id === id))
        .filter((t) => t && t.status !== 'COMPLETED');
      if (pendingDeps.length > 0) {
        const labels = pendingDeps.map((d) => `${d!.taskNumber} (${d!.title})`).join(', ');
        throw new Error(
          `Dependencia bloqueante: antes de iniciar ${existing.taskNumber} debés completar: ${labels}.`
        );
      }
    }

    // 2. Verificar regla estricta WIP=1 para el responsable
    const assigneeId = existing.assigneeUserId ?? params.actor.userId;
    const activeWip = allTasks.find(
      (t) =>
        t.id !== existing.id &&
        t.status === 'IN_PROGRESS' &&
        t.assigneeUserId === assigneeId
    );
    if (activeWip) {
      throw new Error(
        `Límite WIP=1 activo: el responsable ya tiene en foco ${activeWip.taskNumber} (${activeWip.title}). Completala o bloqueala antes de iniciar otra.`
      );
    }

    const nowUtc = params.nowUtc ?? new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await taskCol.updateWithVersion(
        {
          ...existing,
          assigneeUserId: assigneeId,
          status: 'IN_PROGRESS',
          startedAtUtc: nowUtc,
          blockedAtUtc: null,
          blockReason: null,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'OPERATIONAL_TASK',
        entityId: updated.id,
        action: 'START_TASK',
        before: { status: existing.status },
        after: { status: updated.status, assigneeUserId: updated.assigneeUserId },
      });

      return updated;
    });
  }

  async blockTask(params: {
    actor: ErpActorContext;
    taskId: string;
    reason: string;
    nowUtc?: string;
  }): Promise<OperationalTaskRecord> {
    const taskCol = this.driver.collection<OperationalTaskRecord>('tasks');
    const existing = await taskCol.findById(params.actor.tenantId, params.taskId);
    if (!existing) {
      throw new Error('Tarea no encontrada.');
    }
    await this.assertProjectsAuthorized(params.actor, 'task', 'update', existing.teamId);

    const reason = params.reason.trim();
    if (reason.length < 4) {
      throw new Error('Debés especificar el motivo del bloqueo (mínimo 4 caracteres).');
    }
    if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
      throw new Error('No se puede bloquear una tarea cerrada o cancelada.');
    }

    const nowUtc = params.nowUtc ?? new Date().toISOString();
    const extraMinutes =
      existing.status === 'IN_PROGRESS' && existing.startedAtUtc
        ? Math.max(0, Math.round((Date.parse(nowUtc) - Date.parse(existing.startedAtUtc)) / 60_000))
        : 0;

    return this.driver.runInTransaction(async () => {
      const updated = await taskCol.updateWithVersion(
        {
          ...existing,
          status: 'BLOCKED',
          blockedAtUtc: nowUtc,
          blockReason: reason,
          loggedMinutes: existing.loggedMinutes + extraMinutes,
          startedAtUtc: null,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'OPERATIONAL_TASK',
        entityId: updated.id,
        action: 'BLOCK_TASK',
        before: { status: existing.status },
        after: { status: 'BLOCKED', blockReason: reason },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'OPERATIONAL_TASK',
        aggregateId: updated.id,
        eventType: 'erp.ops.task.blocked',
        payload: {
          taskId: updated.id,
          taskNumber: updated.taskNumber,
          reason,
          slaThresholdMinutes: updated.slaThresholdMinutes,
        },
      });

      return updated;
    });
  }

  /**
   * Completa la tarea e imputa atómicamente los minutos trabajados al Proyecto/Objetivo padre.
   */
  async completeTask(params: {
    actor: ErpActorContext;
    taskId: string;
    explicitLoggedMinutes?: number;
    nowUtc?: string;
  }): Promise<OperationalTaskRecord> {
    const taskCol = this.driver.collection<OperationalTaskRecord>('tasks');
    const existing = await taskCol.findById(params.actor.tenantId, params.taskId);
    if (!existing) {
      throw new Error('Tarea no encontrada.');
    }
    await this.assertProjectsAuthorized(params.actor, 'task', 'update', existing.teamId);

    if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
      throw new Error(`La tarea ${existing.taskNumber} ya fue finalizada.`);
    }

    const nowUtc = params.nowUtc ?? new Date().toISOString();
    const computedDelta =
      typeof params.explicitLoggedMinutes === 'number'
        ? Math.max(0, Math.round(params.explicitLoggedMinutes))
        : existing.startedAtUtc
          ? Math.max(1, Math.round((Date.parse(nowUtc) - Date.parse(existing.startedAtUtc)) / 60_000))
          : 0;

    return this.driver.runInTransaction(async () => {
      const updated = await taskCol.updateWithVersion(
        {
          ...existing,
          status: 'COMPLETED',
          loggedMinutes: existing.loggedMinutes + computedDelta,
          startedAtUtc: null,
          blockedAtUtc: null,
          blockReason: null,
          completedAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      // Imputación atómica de horas al Proyecto/Objetivo padre (estilo SAP PS)
      if (updated.objectiveId && computedDelta > 0) {
        const objCol = this.driver.collection<ObjectiveProjectRecord>('objectives');
        const obj = await objCol.findById(params.actor.tenantId, updated.objectiveId);
        if (obj) {
          await objCol.updateWithVersion(
            {
              ...obj,
              loggedMinutes: obj.loggedMinutes + computedDelta,
              updatedAtUtc: nowUtc,
            },
            obj.version
          );
        }
      }

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'OPERATIONAL_TASK',
        entityId: updated.id,
        action: 'COMPLETE_TASK',
        before: { status: existing.status, loggedMinutes: existing.loggedMinutes },
        after: {
          status: 'COMPLETED',
          loggedMinutes: updated.loggedMinutes,
          imputedToObjectiveId: updated.objectiveId ?? null,
        },
      });

      return updated;
    });
  }

  /**
   * Firma formal de entregable con control de Segregación de Funciones (SoD):
   * el responsable que ejecutó la tarea no puede auto-certificar el entregable.
   */
  async approveDeliverable(params: {
    actor: ErpActorContext;
    taskId: string;
  }): Promise<OperationalTaskRecord> {
    const taskCol = this.driver.collection<OperationalTaskRecord>('tasks');
    const existing = await taskCol.findById(params.actor.tenantId, params.taskId);
    if (!existing) {
      throw new Error('Tarea no encontrada.');
    }
    await this.assertProjectsAuthorized(params.actor, 'task', 'approve', existing.teamId);

    if (existing.status !== 'COMPLETED') {
      throw new Error('Solo se pueden aprobar entregables de tareas completadas.');
    }

    if (existing.assigneeUserId) {
      const sod = validateSegregationOfDuties({
        creatorUserId: existing.assigneeUserId,
        approverUserId: params.actor.userId,
        amountPyg: 0,
        sodThresholdPyg: 0,
      });
      if (!sod.allowed) {
        throw new Error(
          'Control SoD activo: el responsable que ejecutó la tarea no puede auto-aprobar su entregable.'
        );
      }
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await taskCol.updateWithVersion(
        {
          ...existing,
          deliverableApprovedByUserId: params.actor.userId,
          deliverableApprovedAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'OPERATIONAL_TASK',
        entityId: updated.id,
        action: 'APPROVE_DELIVERABLE',
        after: {
          taskNumber: updated.taskNumber,
          approvedBy: params.actor.userId,
        },
      });

      return updated;
    });
  }

  async evaluateSlaEscalations(
    tenantId: TenantId,
    nowMs: number = Date.now()
  ): Promise<SlaEscalationAlert[]> {
    const all = await this.driver
      .collection<OperationalTaskRecord>('tasks')
      .listByTenant(tenantId);

    const alerts: SlaEscalationAlert[] = [];
    for (const task of all) {
      if (task.status !== 'BLOCKED' || !task.blockedAtUtc) continue;
      const blockedMinutes = Math.max(
        0,
        Math.round((nowMs - Date.parse(task.blockedAtUtc)) / 60_000)
      );
      if (blockedMinutes >= task.slaThresholdMinutes) {
        alerts.push({
          taskId: task.id,
          taskNumber: task.taskNumber,
          title: task.title,
          assigneeUserId: task.assigneeUserId,
          blockedMinutes,
          slaThresholdMinutes: task.slaThresholdMinutes,
          severity:
            blockedMinutes >= task.slaThresholdMinutes * 2 || task.priority === 'CRITICAL'
              ? 'CRITICAL'
              : 'WARNING',
          blockReason: task.blockReason ?? 'Sin motivo registrado',
        });
      }
    }
    return alerts.sort((a, b) => b.blockedMinutes - a.blockedMinutes);
  }

  async listTasks(
    tenantId: TenantId,
    filter?: { objectiveId?: string; sessionId?: string; status?: OperationalTaskRecord['status'] }
  ): Promise<OperationalTaskRecord[]> {
    const all = await this.driver
      .collection<OperationalTaskRecord>('tasks')
      .listByTenant(tenantId);
    return all
      .filter((t) => {
        if (filter?.objectiveId && t.objectiveId !== filter.objectiveId) return false;
        if (filter?.sessionId && t.sessionId !== filter.sessionId) return false;
        if (filter?.status && t.status !== filter.status) return false;
        return true;
      })
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  // --------------------------------------------------------------------------
  // 4. CHAT OPERATIVO POR TAREA
  // --------------------------------------------------------------------------

  async postTaskMessage(params: {
    actor: ErpActorContext;
    taskId: string;
    senderName: string;
    body: string;
    attachmentDocumentIds?: string[];
  }): Promise<TaskMessageRecord> {
    const task = await this.driver
      .collection<OperationalTaskRecord>('tasks')
      .findById(params.actor.tenantId, params.taskId);
    if (!task) {
      throw new Error('Tarea no encontrada para registrar mensaje.');
    }
    await this.assertProjectsAuthorized(params.actor, 'chat', 'create', task.teamId);

    const body = params.body.trim();
    if (!body) {
      throw new Error('El mensaje no puede estar vacío.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const col = this.driver.collection<TaskMessageRecord>('task_messages');
      const msg = await col.insert({
        id: generateSecureId('msg'),
        tenantId: params.actor.tenantId,
        taskId: task.id,
        senderUserId: params.actor.userId,
        senderName: params.senderName.trim() || 'Usuario',
        body,
        attachmentDocumentIds: params.attachmentDocumentIds ?? [],
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'TASK_MESSAGE',
        aggregateId: msg.id,
        eventType: 'erp.ops.task.message_posted',
        payload: { taskId: task.id, taskNumber: task.taskNumber, senderUserId: msg.senderUserId },
      });

      return msg;
    });
  }

  async listTaskMessages(tenantId: TenantId, taskId: string): Promise<TaskMessageRecord[]> {
    const all = await this.driver
      .collection<TaskMessageRecord>('task_messages')
      .listByTenant(tenantId);
    return all
      .filter((m) => m.taskId === taskId)
      .sort((a, b) => a.createdAtUtc.localeCompare(b.createdAtUtc));
  }

  // --------------------------------------------------------------------------
  // 5. GESTOR DOCUMENTAL VERSIONADO (DMS — LISTO PARA OBJECT STORAGE)
  // --------------------------------------------------------------------------

  async registerDocument(params: {
    actor: ErpActorContext;
    linkedEntityType: DmsLinkedEntityType;
    linkedEntityId: string;
    title: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    contentDigestSeed?: string;
    notes?: string;
    teamId?: string;
  }): Promise<DmsDocumentRecord> {
    await this.assertProjectsAuthorized(params.actor, 'document', 'create', params.teamId);

    const title = params.title.trim();
    const safeName = sanitizeStorageFileName(params.fileName);
    if (title.length < 2) {
      throw new Error('El título del documento es obligatorio.');
    }
    if (!Number.isInteger(params.sizeBytes) || params.sizeBytes < 0) {
      throw new Error('El tamaño del archivo en bytes debe ser un entero no negativo.');
    }

    const col = this.driver.collection<DmsDocumentRecord>('documents');
    const existing = (await col.listByTenant(params.actor.tenantId)).filter(
      (d) =>
        d.linkedEntityType === params.linkedEntityType &&
        d.linkedEntityId === params.linkedEntityId &&
        d.fileName === safeName
    );
    const nextDocVersion =
      existing.length > 0 ? Math.max(...existing.map((d) => d.documentVersion)) + 1 : 1;

    const docId = generateSecureId('doc');
    const checksumSha256 = await sha256Hex(
      `${params.actor.tenantId}|${params.linkedEntityType}|${params.linkedEntityId}|${safeName}|v${nextDocVersion}|${params.sizeBytes}|${params.contentDigestSeed ?? ''}`
    );
    const storageKey = `tenants/${params.actor.tenantId}/dms/${docId}/v${nextDocVersion}_${safeName}`;
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const doc = await col.insert({
        id: docId,
        tenantId: params.actor.tenantId,
        linkedEntityType: params.linkedEntityType,
        linkedEntityId: params.linkedEntityId,
        title,
        fileName: safeName,
        mimeType: params.mimeType.trim() || 'application/octet-stream',
        sizeBytes: params.sizeBytes,
        checksumSha256,
        storageKey,
        documentVersion: nextDocVersion,
        uploadedByUserId: params.actor.userId,
        notes: params.notes?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PROJECTS_TASKS',
        entityType: 'DMS_DOCUMENT',
        entityId: doc.id,
        action: 'REGISTER_DMS_DOCUMENT',
        after: {
          title: doc.title,
          fileName: doc.fileName,
          documentVersion: doc.documentVersion,
          checksumSha256: doc.checksumSha256,
          storageKey: doc.storageKey,
        },
      });

      return doc;
    });
  }

  async listDocuments(
    tenantId: TenantId,
    filter?: { linkedEntityType?: DmsLinkedEntityType; linkedEntityId?: string }
  ): Promise<DmsDocumentRecord[]> {
    const all = await this.driver
      .collection<DmsDocumentRecord>('documents')
      .listByTenant(tenantId);
    return all
      .filter((d) => {
        if (filter?.linkedEntityType && d.linkedEntityType !== filter.linkedEntityType) return false;
        if (filter?.linkedEntityId && d.linkedEntityId !== filter.linkedEntityId) return false;
        return true;
      })
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  // --------------------------------------------------------------------------
  // 6. RESUMEN OPERATIVO EN TIEMPO REAL
  // --------------------------------------------------------------------------

  async getSummary(
    tenantId: TenantId,
    nowMs: number = Date.now()
  ): Promise<OperationsSummarySnapshot> {
    const [objectives, sessions, tasks, alerts, docs] = await Promise.all([
      this.listObjectives(tenantId),
      this.listWorkSessions(tenantId),
      this.listTasks(tenantId),
      this.evaluateSlaEscalations(tenantId, nowMs),
      this.listDocuments(tenantId),
    ]);

    const totalMinutes = tasks.reduce((sum, t) => sum + t.loggedMinutes, 0);

    return {
      activeProjects: objectives.filter((o) => o.status === 'ACTIVE').length,
      activeSessions: sessions.filter((s) => s.status === 'ACTIVE').length,
      totalTasks: tasks.length,
      inProgressTasks: tasks.filter((t) => t.status === 'IN_PROGRESS').length,
      blockedTasks: tasks.filter((t) => t.status === 'BLOCKED').length,
      completedTasks: tasks.filter((t) => t.status === 'COMPLETED').length,
      slaBreachesCount: alerts.length,
      totalLoggedHours: Math.round((totalMinutes / 60) * 100) / 100,
      documentsCount: docs.length,
    };
  }
}
