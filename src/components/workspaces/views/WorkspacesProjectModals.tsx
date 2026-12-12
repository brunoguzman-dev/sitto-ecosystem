'use client';

import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { KanbanColumnDto } from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  ProjectMemberDto,
  ProjectVisibility,
  TaskPriority,
  TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import type { WorkItemTypeDto } from '@/modules/workspaces/workspaces-workflows-pg.service';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';

interface ActorCompanyOption {
  orgId: string;
  legalName: string;
}

const PROJECT_COLORS = ['#6E8B14', '#243016', '#0EA5E9', '#D97706', '#7C3AED'];

export function CreateProjectModal({
  open,
  companies,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  companies: ActorCompanyOption[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    code?: string;
    description?: string;
    orgId: string | null;
    color: string;
    visibility: ProjectVisibility;
    startDate: string | null;
    targetDate: string | null;
  }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [orgId, setOrgId] = useState('');
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const [visibility, setVisibility] = useState<ProjectVisibility>('PRIVATE');
  const [startDate, setStartDate] = useState('');
  const [targetDate, setTargetDate] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onSubmit({
      name: name.trim(),
      code: code.trim() || undefined,
      description: description.trim() || undefined,
      orgId: orgId || companies[0]?.orgId || null,
      color,
      visibility,
      startDate: startDate || null,
      targetDate: targetDate || null,
    });
    setName('');
    setCode('');
    setDescription('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crear nuevo proyecto"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="studio-card w-full max-w-lg rounded-[16px] border border-[var(--studio-border)] p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Nuevo Proyecto
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-8">
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Nombre del proyecto
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Plataforma Clientes Q1"
              className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[13px] text-[var(--studio-ink)]"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Código (opcional)
            </label>
            <input
              type="text"
              maxLength={8}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="SQ1"
              className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[13px] font-mono text-[var(--studio-ink)]"
            />
          </div>
          {companies.length > 0 && (
            <div className="sm:col-span-6">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Organización
              </label>
              <select
                value={orgId || companies[0]?.orgId || ''}
                onChange={(e) => setOrgId(e.target.value)}
                className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
              >
                {companies.map((c) => (
                  <option key={c.orgId} value={c.orgId}>
                    {c.legalName}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Visibilidad
            </label>
            <select
              value={visibility}
              onChange={(e) =>
                setVisibility(e.target.value as ProjectVisibility)
              }
              className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
            >
              <option value="PRIVATE">Privado</option>
              <option value="TEAM">Equipos vinculados</option>
              <option value="ORGANIZATION">Organización</option>
            </select>
          </div>
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Fecha inicio
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] tabular-nums text-[var(--studio-ink)]"
            />
          </div>
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Fecha meta
            </label>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] tabular-nums text-[var(--studio-ink)]"
            />
          </div>
          <div className="sm:col-span-12">
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Descripción
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-[12.5px] text-[var(--studio-ink)]"
            />
          </div>
          <div className="sm:col-span-12 flex items-center gap-2">
            <span className="text-[11px] text-[var(--studio-muted)]">Color:</span>
            {PROJECT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setColor(hex)}
                aria-label={`Color proyecto ${hex}`}
                className={`w-5 h-5 rounded-full border ${
                  color === hex ? 'ring-2 ring-[#6E8B14] border-white' : 'border-transparent'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--studio-border)]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-body)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Crear proyecto
          </button>
        </div>
      </form>
    </div>
  );
}

export function CreateTaskModal({
  open,
  projectId,
  columns,
  members,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  projectId?: string | null;
  columns: KanbanColumnDto[];
  members: ProjectMemberDto[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    title: string;
    description: string;
    status: TaskStatus;
    columnId: string | null;
    priority: TaskPriority;
    dueAt: string | null;
    assigneeIds: string[];
    workItemTypeId?: string | null;
    estimatePoints?: number | null;
  }) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [columnId, setColumnId] = useState(columns[0]?.columnId ?? '');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [dueAt, setDueAt] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [types, setTypes] = useState<WorkItemTypeDto[]>([]);
  const [workItemTypeId, setWorkItemTypeId] = useState('');
  const [estimatePoints, setEstimatePoints] = useState('');

  React.useEffect(() => {
    if (!open || !projectId) {
      setTypes([]);
      return;
    }
    void workspacesFetch<{ types?: WorkItemTypeDto[] }>(
      `/api/v1/workspaces/projects/${projectId}/types`
    )
      .then((res) => {
        const active = (res.data.types ?? []).filter((t) => t.isActive);
        setTypes(active);
        const def = active.find((t) => t.isDefault) ?? active[0];
        setWorkItemTypeId(def?.typeId ?? '');
      })
      .catch(() => setTypes([]));
  }, [open, projectId]);

  if (!open) return null;

  const selectedCol =
    columns.find((c) => c.columnId === columnId) ?? columns[0] ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await onSubmit({
      title: title.trim(),
      description: description.trim(),
      status: selectedCol?.mappedStatus ?? 'TODO',
      columnId: selectedCol?.columnId ?? null,
      priority,
      dueAt: dueAt ? `${dueAt}T18:00:00Z` : null,
      assigneeIds: assigneeId ? [assigneeId] : [],
      workItemTypeId: workItemTypeId || null,
      estimatePoints: estimatePoints !== '' ? Number(estimatePoints) : null,
    });
    setTitle('');
    setDescription('');
    setDueAt('');
    setEstimatePoints('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nueva tarea"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="studio-card w-full max-w-lg rounded-[16px] border border-[var(--studio-border)] p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Nueva Tarea
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Título
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Implementar endpoints de métricas Kanban"
              className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[13px] text-[var(--studio-ink)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Columna / Estado
              </label>
              <select
                value={selectedCol?.columnId ?? ''}
                onChange={(e) => setColumnId(e.target.value)}
                className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
              >
                {columns.map((c) => (
                  <option key={c.columnId} value={c.columnId}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Prioridad
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
              >
                <option value="URGENT">Urgente</option>
                <option value="HIGH">Alta</option>
                <option value="MEDIUM">Media</option>
                <option value="LOW">Baja</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Responsable
              </label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
              >
                <option value="">Sin asignar</option>
                {members.map((m) => (
                  <option key={m.sittoAccountId} value={m.sittoAccountId}>
                    {m.fullName} (@{m.handle})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Fecha vencimiento
              </label>
              <input
                type="date"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] tabular-nums text-[var(--studio-ink)]"
              />
            </div>

            {types.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Tipo de elemento
                </label>
                <select
                  aria-label="Tipo de elemento"
                  value={workItemTypeId}
                  onChange={(e) => setWorkItemTypeId(e.target.value)}
                  className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
                >
                  {types.map((tp) => (
                    <option key={tp.typeId} value={tp.typeId}>
                      {tp.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Estimación (pts)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={estimatePoints}
                onChange={(e) => setEstimatePoints(e.target.value)}
                placeholder="Ej. 3"
                className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] tabular-nums text-[var(--studio-ink)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Descripción
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-[12.5px] text-[var(--studio-ink)]"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--studio-border)]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-body)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || !title.trim()}
            className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Crear tarea
          </button>
        </div>
      </form>
    </div>
  );
}
