'use client';

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Link2, Plus, Send, UserPlus, X } from 'lucide-react';
import { SittoColorPicker } from '@/components/common/SittoColorPicker';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import type { KanbanColumnDto } from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  ProjectMemberDto,
  ProjectRole,
  ProjectVisibility,
  TaskPriority,
  TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import type { WorkItemTypeDto } from '@/modules/workspaces/workspaces-workflows-pg.service';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';
import { TEXT_LIMITS } from '@/lib/text-limits';

interface ActorCompanyOption {
  orgId: string;
  legalName: string;
}

export function CreateProjectModal({
  open,
  companies,
  activeProjectsCount = 0,
  maxProjectsPerWorkspace = 5,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  companies: ActorCompanyOption[];
  activeProjectsCount?: number;
  maxProjectsPerWorkspace?: number;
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
  const [color, setColor] = useState('#6E8B14');
  const [visibility, setVisibility] = useState<ProjectVisibility>('PRIVATE');
  const [startDate, setStartDate] = useState('');
  const [targetDate, setTargetDate] = useState('');

  if (!open || typeof document === 'undefined') return null;

  const projectLimitReached = activeProjectsCount >= maxProjectsPerWorkspace;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || projectLimitReached) return;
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

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crear nuevo proyecto"
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="studio-card w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 shadow-2xl"
      >
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto -mt-1 mb-1"
        />
        <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3 gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Nuevo Proyecto
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums ${
                projectLimitReached
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                  : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]'
              }`}
            >
              {activeProjectsCount} / {maxProjectsPerWorkspace} proyectos
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {projectLimitReached && (
          <div className="rounded-[10px] border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-700 dark:text-amber-300">
            Este workspace alcanzó el límite de {maxProjectsPerWorkspace} proyectos activos en etapa Beta.
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-8">
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Nombre del proyecto
            </label>
            <input
              type="text"
              required
              autoFocus
              maxLength={TEXT_LIMITS.PROJECT_NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Plataforma Clientes Q1"
              className="w-full min-h-[42px] sm:min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[16px] sm:text-[13px] text-[var(--studio-ink)]"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Código (opcional)
            </label>
            <input
              type="text"
              maxLength={TEXT_LIMITS.PROJECT_CODE_MAX}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="SQ1"
              className="w-full min-h-[42px] sm:min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[16px] sm:text-[13px] font-mono text-[var(--studio-ink)]"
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
                className="w-full min-h-[42px] sm:min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[16px] sm:text-[12px] text-[var(--studio-ink)]"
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
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)]">
                Descripción
              </label>
              <span className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                {description.length}/{TEXT_LIMITS.PROJECT_DESC_MAX}
              </span>
            </div>
            <textarea
              rows={2}
              maxLength={TEXT_LIMITS.PROJECT_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-[12.5px] text-[var(--studio-ink)]"
            />
          </div>
          <div className="sm:col-span-12 flex items-center gap-2.5">
            <span className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Color del proyecto:
            </span>
            <SittoColorPicker
              ariaLabel="Color identificador del proyecto"
              value={color}
              onChange={setColor}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-2 border-t border-[var(--studio-border)]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] sm:min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-body)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="min-h-[42px] sm:min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Crear proyecto
          </button>
        </div>
      </form>
    </div>,
    document.body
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

  if (!open || typeof document === 'undefined') return null;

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

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nueva tarea"
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="studio-card w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 shadow-2xl"
      >
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto -mt-1 mb-1"
        />
        <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Nueva Tarea
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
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
              maxLength={TEXT_LIMITS.TASK_TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Implementar endpoints de métricas Kanban"
              className="w-full min-h-[42px] sm:min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[16px] sm:text-[13px] text-[var(--studio-ink)]"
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
                className="w-full min-h-[42px] sm:min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[16px] sm:text-[12px] text-[var(--studio-ink)]"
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
                className="w-full min-h-[42px] sm:min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[16px] sm:text-[12px] text-[var(--studio-ink)]"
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
                className="w-full min-h-[42px] sm:min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[16px] sm:text-[12px] text-[var(--studio-ink)]"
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
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)]">
                Descripción
              </label>
              <span className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                {description.length}/{TEXT_LIMITS.TASK_DESC_MAX}
              </span>
            </div>
            <textarea
              rows={2}
              maxLength={TEXT_LIMITS.TASK_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-[12.5px] text-[var(--studio-ink)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-2 border-t border-[var(--studio-border)]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] sm:min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-body)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || !title.trim()}
            className="min-h-[42px] sm:min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Crear tarea
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}

export function ProjectQuickInviteModal({
  open,
  projectId,
  projectName,
  projectCode,
  onClose,
  onInvited,
}: {
  open: boolean;
  projectId: string | null;
  projectName: string;
  projectCode: string;
  onClose: () => void;
  onInvited?: () => void;
}) {
  const [mode, setMode] = useState<'LINK' | 'DIRECT'>('LINK');
  const [role, setRole] = useState<ProjectRole>('MEMBER');
  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'URL' | 'TOKEN' | null>(null);

  if (!open || !projectId || typeof document === 'undefined') return null;

  const copyText = (value: string, key: 'URL' | 'TOKEN') => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
    emitSittoToast({
      nivel: 'success',
      titulo: key === 'URL' ? 'Enlace de invitación copiado' : 'Código copiado',
      mensaje: 'Compártelo con tu equipo para que ingresen en 1 clic.',
    });
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'DIRECT' && !identifier.trim()) {
      setErrorMsg('Ingresa el @handle o correo del usuario Sitto ID.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await workspacesFetch<{
        rawToken?: string;
        invitePath?: string;
      }>(`/api/v1/workspaces/projects/${projectId}/invites`, {
        method: 'POST',
        body: JSON.stringify({
          identifier: mode === 'DIRECT' ? identifier.trim() : null,
          presetRole: role,
          ttlDays: 7,
        }),
      });
      const rawToken = res.data.rawToken ?? '';
      const fullUrl =
        typeof window !== 'undefined' && res.data.invitePath
          ? `${window.location.origin}${res.data.invitePath}`
          : rawToken;
      setGeneratedUrl(fullUrl || null);
      setGeneratedToken(rawToken || null);
      if (fullUrl) {
        copyText(fullUrl, 'URL');
      }
      if (mode === 'DIRECT') setIdentifier('');
      onInvited?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo generar la invitación del proyecto.'
      );
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Invitar a ${projectName}`}
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4 shadow-2xl"
      >
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto -mt-1 mb-1"
        />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold text-[var(--studio-ink)] truncate">
              Invitar a [{projectCode}] {projectName}
            </h3>
            <p className="text-[12px] text-[var(--studio-muted)] mt-0.5">
              Comparte un enlace directo (7 días) o invita por @usuario Sitto ID.
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar modal de invitación"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('LINK');
              setErrorMsg(null);
            }}
            className={`min-h-[34px] rounded-[7px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'LINK'
                ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                : 'text-[var(--studio-muted)]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 text-[#6E8B14]" />
            <span>Enlace rápido</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('DIRECT');
              setErrorMsg(null);
            }}
            className={`min-h-[34px] rounded-[7px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'DIRECT'
                ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                : 'text-[var(--studio-muted)]'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 text-[#6E8B14]" />
            <span>Por @usuario / correo</span>
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-[10px] border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[12px] text-[#B42318] dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleGenerate} className="space-y-3">
          {mode === 'DIRECT' && (
            <div>
              <label className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1">
                @handle o correo de Sitto ID *
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Ej. @fernando o fernando@empresa.com"
                className="w-full min-h-[42px] sm:min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 text-[16px] sm:text-[12.5px] text-[var(--studio-ink)]"
              />
            </div>
          )}

          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1">
              Rol dentro del proyecto
            </label>
            <select
              aria-label="Rol de la invitación al proyecto"
              value={role}
              onChange={(e) => setRole(e.target.value as ProjectRole)}
              className="w-full min-h-[42px] sm:min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 text-[16px] sm:text-[12.5px] text-[var(--studio-ink)]"
            >
              <option value="MEMBER">Miembro (crear y mover sus tareas)</option>
              <option value="COLLABORATOR">Colaborador operativo</option>
              <option value="EDITOR">Editor (gestionar tablero)</option>
              <option value="ADMIN">Administrador del proyecto</option>
              <option value="VIEWER">Lector (solo consulta)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {mode === 'LINK' ? (
              <Link2 className="w-4 h-4" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>
              {busy
                ? 'Generando...'
                : mode === 'LINK'
                  ? 'Generar y copiar enlace de invitación'
                  : 'Enviar invitación al proyecto'}
            </span>
          </button>
        </form>

        {generatedUrl && (
          <div className="rounded-[12px] border border-[#6E8B14]/40 bg-[#B4D927]/10 p-3 space-y-2">
            <p className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766]">
              Invitación lista (vigencia 7 días)
            </p>
            <div className="flex items-center gap-2 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5">
              <span className="text-[11px] font-mono text-[var(--studio-ink)] truncate flex-1">
                {generatedUrl}
              </span>
              <button
                type="button"
                onClick={() => copyText(generatedUrl, 'URL')}
                className="shrink-0 px-2 py-1 rounded-[6px] bg-[var(--studio-elevated)] hover:border-[#6E8B14] border border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedKey === 'URL' ? (
                  <Check className="w-3 h-3 text-[#6E8B14]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedKey === 'URL' ? 'Copiado' : 'Copiar link'}</span>
              </button>
            </div>
            {generatedToken && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--studio-muted)]">
                <span className="font-mono truncate">
                  Código directo: <strong className="text-[var(--studio-ink)]">{generatedToken}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => copyText(generatedToken, 'TOKEN')}
                  className="text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer shrink-0"
                >
                  {copiedKey === 'TOKEN' ? 'Copiado' : 'Copiar código'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
