import { z } from 'zod';

const uuidSchema = z.string().trim().uuid();

const projectVisibilitySchema = z.enum(['PRIVATE', 'TEAM', 'ORGANIZATION']);
const projectStatusSchema = z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED']);
const taskPrioritySchema = z.enum(['URGENT', 'HIGH', 'MEDIUM', 'LOW']);
const taskStatusSchema = z.enum([
  'BACKLOG',
  'TODO',
  'IN_PROGRESS',
  'IN_REVIEW',
  'BLOCKED',
  'DONE',
]);
const workModalitySchema = z.enum(['OFICINA', 'REMOTO', 'COWORKING', 'HIBRIDO']);

export const wsCreateProjectSchema = z
  .object({
    name: z.string().trim().min(2, 'Ingresá al menos 2 caracteres para el nombre del proyecto.').max(140),
    code: z.string().trim().max(24).optional(),
    description: z.string().trim().max(4000).optional(),
    orgId: uuidSchema.nullable().optional(),
    color: z.string().trim().max(20).optional(),
    visibility: projectVisibilitySchema.optional(),
    budgetPyg: z.union([z.number(), z.string()]).optional(),
    startDate: z.string().trim().max(32).nullable().optional(),
    targetDate: z.string().trim().max(32).nullable().optional(),
    initialModality: workModalitySchema.optional(),
    erpProjectRef: z.string().trim().max(64).nullable().optional(),
  })
  .passthrough();

export const wsUpdateProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(140).optional(),
    code: z.string().trim().max(24).optional(),
    description: z.string().trim().max(4000).optional(),
    color: z.string().trim().max(20).optional(),
    visibility: projectVisibilitySchema.optional(),
    status: projectStatusSchema.optional(),
    budgetPyg: z.union([z.number(), z.string()]).optional(),
    startDate: z.string().trim().max(32).nullable().optional(),
    targetDate: z.string().trim().max(32).nullable().optional(),
    version: z.number().int().positive().optional(),
  })
  .passthrough();

export const wsCreateTaskSchema = z
  .object({
    title: z.string().trim().min(1, 'El título de la tarea es obligatorio.').max(240),
    description: z.string().trim().max(8000).optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    areaTag: z.string().trim().max(64).optional(),
    dueAt: z.string().trim().max(40).nullable().optional(),
    parentTaskId: uuidSchema.nullable().optional(),
    boardId: uuidSchema.nullable().optional(),
    columnId: uuidSchema.nullable().optional(),
    workItemTypeId: uuidSchema.nullable().optional(),
    assigneeIds: z.array(uuidSchema).max(30).optional(),
    labelIds: z.array(uuidSchema).max(30).optional(),
  })
  .passthrough();

export const wsUpdateTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(240).optional(),
    description: z.string().trim().max(8000).optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    areaTag: z.string().trim().max(64).optional(),
    dueAt: z.string().trim().max(40).nullable().optional(),
    columnId: uuidSchema.nullable().optional(),
    boardId: uuidSchema.nullable().optional(),
    workItemTypeId: uuidSchema.nullable().optional(),
    assigneeIds: z.array(uuidSchema).max(30).optional(),
    labelIds: z.array(uuidSchema).max(30).optional(),
    version: z.number().int().positive().optional(),
  })
  .passthrough();

export const wsKanbanMoveSchema = z
  .object({
    moves: z
      .array(
        z
          .object({
            taskId: uuidSchema,
            targetColumnId: uuidSchema.nullable().optional(),
            targetStatus: taskStatusSchema.nullable().optional(),
            prevTaskId: uuidSchema.nullable().optional(),
            nextTaskId: uuidSchema.nullable().optional(),
            targetPosition: z.number().finite().min(0).optional(),
            expectedVersion: z.number().int().positive().optional(),
          })
          .passthrough()
      )
      .min(1, 'Debe incluirse al menos un movimiento.')
      .max(100),
  })
  .passthrough();

export const wsCreateCommentSchema = z
  .object({
    body: z.string().trim().min(1, 'El comentario no puede estar vacío.').max(6000),
    parentCommentId: uuidSchema.nullable().optional(),
  })
  .passthrough();

export const wsCreateTeamSchema = z
  .object({
    name: z.string().trim().min(2, 'El nombre del equipo debe tener al menos 2 caracteres.').max(120),
    code: z.string().trim().max(24).optional(),
    area: z.string().trim().max(60).optional(),
    color: z.string().trim().max(20).optional(),
    orgId: uuidSchema.nullable().optional(),
  })
  .passthrough();

export const wsCreateInitiativeSchema = z
  .object({
    name: z.string().trim().min(2, 'El nombre de la iniciativa debe tener al menos 2 caracteres.').max(140),
    code: z.string().trim().max(24).optional(),
    description: z.string().trim().max(4000).optional(),
    color: z.string().trim().max(20).optional(),
    orgId: uuidSchema.nullable().optional(),
  })
  .passthrough();

export const wsPushSubscribeSchema = z
  .object({
    endpoint: z.string().trim().url('Endpoint push inválido.').max(2048),
    keys: z.object({
      p256dh: z.string().trim().min(10).max(512),
      auth: z.string().trim().min(6).max(256),
    }),
  })
  .passthrough();
