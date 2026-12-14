import type { KanbanColumnDto } from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  ProjectMemberDto,
  TaskPriority,
  TaskStatus,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  mapStatusToStateGroup,
  type StateGroup,
} from '@/modules/workspaces/workspaces-rbac';
import type {
  SavedViewGroupBy,
  SavedViewLayout,
  SavedViewSubGroupBy,
} from '@/modules/workspaces/workspaces-views-pg.service';

export type ProjectViewTab = SavedViewLayout | 'AJUSTES';

export interface DisplayPropertiesConfig {
  code: boolean;
  priority: boolean;
  labels: boolean;
  dueDate: boolean;
  subtasks: boolean;
  checklists: boolean;
  assignees: boolean;
  blockers: boolean;
}

export interface DisplayConfig {
  groupBy: SavedViewGroupBy;
  subGroupBy: SavedViewSubGroupBy;
  props: DisplayPropertiesConfig;
}

export const DEFAULT_DISPLAY_CONFIG: DisplayConfig = {
  groupBy: 'STATUS',
  subGroupBy: 'NONE',
  props: {
    code: true,
    priority: true,
    labels: true,
    dueDate: true,
    subtasks: true,
    checklists: true,
    assignees: true,
    blockers: true,
  },
};

export const FALLBACK_COLUMNS: Array<{
  id: TaskStatus;
  label: string;
  color: string;
  stateGroup: StateGroup;
}> = [
  { id: 'BACKLOG', label: 'Backlog', color: '#94A3B8', stateGroup: 'BACKLOG' },
  { id: 'TODO', label: 'Pendiente', color: '#0EA5E9', stateGroup: 'UNSTARTED' },
  { id: 'IN_PROGRESS', label: 'En progreso', color: '#6E8B14', stateGroup: 'STARTED' },
  { id: 'IN_REVIEW', label: 'En revisión', color: '#D97706', stateGroup: 'STARTED' },
  { id: 'BLOCKED', label: 'Bloqueada', color: '#B42318', stateGroup: 'STARTED' },
  { id: 'DONE', label: 'Hecho', color: '#495F08', stateGroup: 'COMPLETED' },
];

export const STATE_GROUP_META: Array<{
  id: StateGroup;
  label: string;
  color: string;
  defaultStatus: TaskStatus;
}> = [
  { id: 'BACKLOG', label: 'Backlog', color: '#94A3B8', defaultStatus: 'BACKLOG' },
  { id: 'UNSTARTED', label: 'Por iniciar', color: '#0EA5E9', defaultStatus: 'TODO' },
  { id: 'STARTED', label: 'En curso', color: '#6E8B14', defaultStatus: 'IN_PROGRESS' },
  { id: 'COMPLETED', label: 'Completado', color: '#495F08', defaultStatus: 'DONE' },
  { id: 'CANCELLED', label: 'Cancelado', color: '#64748B', defaultStatus: 'BACKLOG' },
];

export const PRIORITY_BADGE: Record<TaskPriority, { label: string; cls: string }> = {
  URGENT: {
    label: 'Urgente',
    cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
  },
  HIGH: {
    label: 'Alta',
    cls: 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
  },
  MEDIUM: {
    label: 'Media',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  LOW: {
    label: 'Baja',
    cls: 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]',
  },
};

export const STATUS_OPTIONS: Array<{ id: TaskStatus; label: string }> = [
  { id: 'BACKLOG', label: 'Backlog' },
  { id: 'TODO', label: 'Pendiente' },
  { id: 'IN_PROGRESS', label: 'En progreso' },
  { id: 'IN_REVIEW', label: 'En revisión' },
  { id: 'BLOCKED', label: 'Bloqueada' },
  { id: 'DONE', label: 'Hecho' },
];

export interface TaskGroupBucket {
  key: string;
  label: string;
  color: string;
  defaultStatus: TaskStatus;
  columnId?: string;
  wipLimit?: number | null;
  wipMode?: 'WARN' | 'STRICT';
  tasks: TaskSummaryDto[];
}

export function buildTaskGroups(params: {
  tasks: TaskSummaryDto[];
  groupBy: SavedViewGroupBy;
  boardColumns: KanbanColumnDto[];
  members: ProjectMemberDto[];
}): TaskGroupBucket[] {
  const { tasks, groupBy, boardColumns, members } = params;

  if (groupBy === 'NONE') {
    return [
      {
        key: 'ALL',
        label: 'Todas las tareas',
        color: '#6E8B14',
        defaultStatus: 'TODO',
        tasks,
      },
    ];
  }

  if (groupBy === 'STATE_GROUP') {
    return STATE_GROUP_META.map((sg) => ({
      key: sg.id,
      label: sg.label,
      color: sg.color,
      defaultStatus: sg.defaultStatus,
      tasks: tasks.filter(
        (t) => (t.stateGroup ?? mapStatusToStateGroup(t.status)) === sg.id
      ),
    }));
  }

  if (groupBy === 'PRIORITY') {
    const order: TaskPriority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];
    const colors: Record<TaskPriority, string> = {
      URGENT: '#B42318',
      HIGH: '#D97706',
      MEDIUM: '#6E8B14',
      LOW: '#94A3B8',
    };
    return order.map((prio) => ({
      key: prio,
      label: PRIORITY_BADGE[prio].label,
      color: colors[prio],
      defaultStatus: 'TODO',
      tasks: tasks.filter((t) => t.priority === prio),
    }));
  }

  if (groupBy === 'ASSIGNEE') {
    const buckets: TaskGroupBucket[] = members.map((m) => ({
      key: m.sittoAccountId,
      label: `${m.fullName} (@${m.handle})`,
      color: '#6E8B14',
      defaultStatus: 'TODO',
      tasks: tasks.filter((t) =>
        t.assignees.some((a) => a.sittoAccountId === m.sittoAccountId)
      ),
    }));
    buckets.push({
      key: 'UNASSIGNED',
      label: 'Sin asignar',
      color: '#94A3B8',
      defaultStatus: 'TODO',
      tasks: tasks.filter((t) => t.assignees.length === 0),
    });
    return buckets;
  }

  // Default: STATUS (Board columns or fallback columns)
  const byOrder = (a: TaskSummaryDto, b: TaskSummaryDto) =>
    (a.sortOrder ?? a.position ?? 0) - (b.sortOrder ?? b.position ?? 0);

  if (boardColumns.length > 0) {
    return boardColumns.map((col, idx) => ({
      key: col.columnId,
      label: col.name,
      color: col.color || '#6E8B14',
      defaultStatus: col.mappedStatus,
      columnId: col.columnId,
      wipLimit: col.wipLimit,
      wipMode: col.wipMode,
      tasks: tasks
        .filter(
          (t) =>
            t.columnId === col.columnId ||
            (!t.columnId &&
              t.status === col.mappedStatus &&
              idx ===
                boardColumns.findIndex((c) => c.mappedStatus === col.mappedStatus))
        )
        .sort(byOrder),
    }));
  }

  return FALLBACK_COLUMNS.map((fc) => ({
    key: fc.id,
    label: fc.label,
    color: fc.color,
    defaultStatus: fc.id,
    tasks: tasks.filter((t) => t.status === fc.id).sort(byOrder),
  }));
}

export function buildSubGroupSlices(params: {
  tasks: TaskSummaryDto[];
  subGroupBy: SavedViewSubGroupBy;
  members: ProjectMemberDto[];
}): Array<{ key: string; label: string; tasks: TaskSummaryDto[] }> {
  const { tasks, subGroupBy, members } = params;
  if (subGroupBy === 'NONE') {
    return [{ key: 'ALL', label: '', tasks }];
  }
  if (subGroupBy === 'PRIORITY') {
    const order: TaskPriority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];
    return order.map((p) => ({
      key: p,
      label: `Prioridad ${PRIORITY_BADGE[p].label}`,
      tasks: tasks.filter((t) => t.priority === p),
    }));
  }
  // ASSIGNEE
  const slices = members.map((m) => ({
    key: m.sittoAccountId,
    label: `@${m.handle} · ${m.fullName}`,
    tasks: tasks.filter((t) =>
      t.assignees.some((a) => a.sittoAccountId === m.sittoAccountId)
    ),
  }));
  slices.push({
    key: 'UNASSIGNED',
    label: 'Sin asignar',
    tasks: tasks.filter((t) => t.assignees.length === 0),
  });
  return slices;
}
