'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Paperclip,
  Plus,
  Reply,
  Send,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AttachmentKind,
  ChecklistItemDto,
  ProjectMemberDto,
  ProjectRole,
  TaskDetailDto,
  TaskPriority,
  TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export interface WorkspacesTaskForumDrawerProps {
  taskId: string | null;
  projectMembers: ProjectMemberDto[];
  myRole: ProjectRole;
  currentAccountId: string | null;
  onClose: () => void;
  onTaskChanged: () => void;
}

const STATUS_OPTIONS: { id: TaskStatus; label: string }[] = [
  { id: 'BACKLOG', label: 'Backlog' },
  { id: 'TODO', label: 'Por hacer' },
  { id: 'IN_PROGRESS', label: 'En curso' },
  { id: 'IN_REVIEW', label: 'En revisión' },
  { id: 'BLOCKED', label: 'Bloqueada' },
  { id: 'DONE', label: 'Hecha' },
];

const PRIORITY_OPTIONS: { id: TaskPriority; label: string; cls: string }[] = [
  {
    id: 'URGENT',
    label: 'Urgente',
    cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
  },
  {
    id: 'HIGH',
    label: 'Alta',
    cls: 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
  },
  {
    id: 'MEDIUM',
    label: 'Media',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  {
    id: 'LOW',
    label: 'Baja',
    cls: 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]',
  },
];

function formatDateInput(iso: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-PY', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function isSafeAttachmentUrl(url: string): boolean {
  const trimmed = url.trim();
  return (
    (trimmed.startsWith('/') && !trimmed.startsWith('//')) ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  );
}

export function WorkspacesTaskForumDrawer({
  taskId,
  projectMembers,
  myRole,
  currentAccountId,
  onClose,
  onTaskChanged,
}: WorkspacesTaskForumDrawerProps) {
  const [task, setTask] = useState<TaskDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [titleDraft, setTitleDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [areaDraft, setAreaDraft] = useState('General');
  const [dueDraft, setDueDraft] = useState('');
  const [newCheckText, setNewCheckText] = useState('');

  const [attKind, setAttKind] = useState<AttachmentKind>('LINK');
  const [attTitle, setAttTitle] = useState('');
  const [attUrl, setAttUrl] = useState('');

  const [commentBody, setCommentBody] = useState('');
  const [replyTo, setReplyTo] = useState<{
    commentId: string;
    authorHandle: string;
  } | null>(null);
  const [confirmDeleteTask, setConfirmDeleteTask] = useState(false);

  const isViewer = myRole === 'VIEWER';

  const loadTask = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v1/workspaces/tasks/${taskId}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.task) {
        setErrorMsg(data?.error || 'No se pudo cargar la tarea.');
        return;
      }
      const t = data.task as TaskDetailDto;
      setTask(t);
      setTitleDraft(t.title);
      setDescDraft(t.description);
      setAreaDraft(t.areaTag);
      setDueDraft(formatDateInput(t.dueAt));
    } catch {
      setErrorMsg('Error de red cargando la tarea.');
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    setConfirmDeleteTask(false);
    setReplyTo(null);
    if (taskId) {
      void loadTask();
    } else {
      setTask(null);
    }
  }, [taskId, loadTask]);

  useEffect(() => {
    if (!taskId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [taskId, onClose]);

  const patchTask = async (payload: Record<string, unknown>) => {
    if (!task || isViewer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v1/workspaces/tasks/${task.taskId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.task) {
        setErrorMsg(data?.error || 'No se pudo actualizar la tarea.');
        return;
      }
      const t = data.task as TaskDetailDto;
      setTask(t);
      setTitleDraft(t.title);
      setDescDraft(t.description);
      setAreaDraft(t.areaTag);
      setDueDraft(formatDateInput(t.dueAt));
      onTaskChanged();
    } catch {
      setErrorMsg('Error de conexión actualizando la tarea.');
    } finally {
      setBusy(false);
    }
  };

  const toggleAssignee = async (accountId: string) => {
    if (!task || isViewer) return;
    const currentIds = task.assignees.map((a) => a.sittoAccountId);
    const nextIds = currentIds.includes(accountId)
      ? currentIds.filter((id) => id !== accountId)
      : [...currentIds, accountId];
    await patchTask({ assigneeIds: nextIds });
  };

  const handleToggleChecklistItem = async (itemId: string) => {
    if (!task || isViewer) return;
    const nextList: ChecklistItemDto[] = task.checklist.map((item) =>
      item.id === itemId ? { ...item, done: !item.done } : item
    );
    await patchTask({ checklist: nextList });
  };

  const handleAddChecklistItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || isViewer) return;
    const clean = newCheckText.trim();
    if (!clean) return;
    const nextList: ChecklistItemDto[] = [
      ...task.checklist,
      { id: `chk-${Date.now()}`, text: clean, done: false },
    ];
    setNewCheckText('');
    await patchTask({ checklist: nextList });
  };

  const handleRemoveChecklistItem = async (itemId: string) => {
    if (!task || isViewer) return;
    const nextList = task.checklist.filter((item) => item.id !== itemId);
    await patchTask({ checklist: nextList });
  };

  const handleAddAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || isViewer) return;
    const cleanTitle = attTitle.trim();
    const cleanUrl = attUrl.trim();
    if (!cleanTitle || !cleanUrl) {
      setErrorMsg('Completa título y enlace para adjuntar el recurso.');
      return;
    }
    if (!isSafeAttachmentUrl(cleanUrl)) {
      setErrorMsg('Solo se permiten enlaces http://, https:// o rutas internas (/...).');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v1/workspaces/tasks/${task.taskId}/attachments`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: attKind, title: cleanTitle, url: cleanUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || 'No se pudo adjuntar el recurso.');
        return;
      }
      setAttTitle('');
      setAttUrl('');
      await loadTask();
      onTaskChanged();
    } catch {
      setErrorMsg('Error adjuntando recurso.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!task || isViewer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/tasks/${task.taskId}/attachments?attachmentId=${encodeURIComponent(
          attachmentId
        )}`,
        { method: 'DELETE', credentials: 'include' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || 'No se pudo eliminar el adjunto.');
        return;
      }
      await loadTask();
      onTaskChanged();
    } finally {
      setBusy(false);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || isViewer) return;
    const clean = commentBody.trim();
    if (!clean) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v1/workspaces/tasks/${task.taskId}/comments`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: clean,
          parentCommentId: replyTo?.commentId ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || 'No se pudo enviar el comentario.');
        return;
      }
      setCommentBody('');
      setReplyTo(null);
      await loadTask();
      onTaskChanged();
    } catch {
      setErrorMsg('Error enviando comentario al foro.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTask = async () => {
    if (!task) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v1/workspaces/tasks/${task.taskId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || 'No se pudo eliminar la tarea.');
        return;
      }
      onTaskChanged();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const threadedComments = useMemo(() => {
    if (!task) return [];
    const byParent = new Map<string, typeof task.comments>();
    const roots: typeof task.comments = [];
    const idSet = new Set(task.comments.map((c) => c.commentId));
    for (const c of task.comments) {
      if (c.parentCommentId && idSet.has(c.parentCommentId)) {
        const list = byParent.get(c.parentCommentId) ?? [];
        list.push(c);
        byParent.set(c.parentCommentId, list);
      } else {
        roots.push(c);
      }
    }
    return roots.map((root) => ({
      root,
      replies: byParent.get(root.commentId) ?? [],
    }));
  }, [task]);

  if (!taskId) return null;

  const canDeleteTask =
    task !== null &&
    (myRole === 'LEAD' ||
      (currentAccountId !== null && task.createdBy === currentAccountId));

  const checklistDone = task?.checklist.filter((c) => c.done).length ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Detalle y foro de tarea"
      onClick={onClose}
    >
      <div
        className="studio-card h-full w-full max-w-2xl overflow-y-auto border-l border-[var(--studio-border)] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center rounded-lg border border-[#6E8B14]/40 bg-[#B4D927]/15 px-2.5 py-1 font-mono text-[11px] font-bold tracking-wide text-[#495F08] dark:text-[#CBE766] tabular-nums">
              {task?.code ?? 'TAREA'}
            </span>
            {task?.projectName && (
              <span className="truncate text-xs font-medium text-[var(--studio-muted)]">
                {task.projectName}
              </span>
            )}
            {isViewer && (
              <span className="rounded-md border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--studio-muted)]">
                Solo lectura
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canDeleteTask && (
              <>
                {confirmDeleteTask ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDeleteTask}
                    className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    Confirmar eliminación
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDeleteTask(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--studio-border)] px-2.5 py-1.5 text-xs font-medium text-[#B42318] dark:text-rose-300 hover:bg-rose-500/10"
                    title="Eliminar tarea"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar detalle"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-6 flex-1">
          {errorMsg && (
            <div className="rounded-xl border border-[#FDA29B] bg-[#FEE4E2] dark:border-rose-500/30 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-[#B42318] dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {loading && !task ? (
            <div className="py-12 text-center text-sm text-[var(--studio-muted)]">
              Cargando detalle y foro de la tarea...
            </div>
          ) : task ? (
            <>
              {/* Título + Descripción */}
              <div className="space-y-3">
                <input
                  type="text"
                  value={titleDraft}
                  disabled={isViewer || busy}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => {
                    if (titleDraft.trim() && titleDraft.trim() !== task.title) {
                      void patchTask({ title: titleDraft.trim() });
                    }
                  }}
                  aria-label="Título de la tarea"
                  className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3.5 py-2.5 text-base font-bold text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none disabled:opacity-70"
                />

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                      Estado
                    </label>
                    <select
                      aria-label="Estado de la tarea"
                      value={task.status}
                      disabled={isViewer || busy}
                      onChange={(e) =>
                        void patchTask({ status: e.target.value as TaskStatus })
                      }
                      className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--studio-ink)]"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                      Prioridad
                    </label>
                    <select
                      aria-label="Prioridad de la tarea"
                      value={task.priority}
                      disabled={isViewer || busy}
                      onChange={(e) =>
                        void patchTask({ priority: e.target.value as TaskPriority })
                      }
                      className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--studio-ink)]"
                    >
                      {PRIORITY_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                      Área
                    </label>
                    <input
                      type="text"
                      value={areaDraft}
                      disabled={isViewer || busy}
                      onChange={(e) => setAreaDraft(e.target.value)}
                      onBlur={() => {
                        if (areaDraft.trim() && areaDraft.trim() !== task.areaTag) {
                          void patchTask({ areaTag: areaDraft.trim() });
                        }
                      }}
                      className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                      Fecha límite
                    </label>
                    <input
                      type="date"
                      value={dueDraft}
                      disabled={isViewer || busy}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDueDraft(val);
                        void patchTask({ dueAt: val ? `${val}T18:00:00Z` : null });
                      }}
                      className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)] tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Alcance y criterios de entrega
                  </label>
                  <textarea
                    rows={3}
                    value={descDraft}
                    disabled={isViewer || busy}
                    onChange={(e) => setDescDraft(e.target.value)}
                    placeholder="Describe objetivos, dependencias o enlaces clave..."
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none"
                  />
                  {!isViewer && descDraft !== task.description && (
                    <div className="mt-1.5 flex justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void patchTask({ description: descDraft })}
                        className="rounded-lg bg-[#6E8B14] px-3 py-1 text-xs font-semibold text-white hover:bg-[#556D10]"
                      >
                        Guardar descripción
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Responsables asignados */}
              <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                    <UserPlus className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                    Responsables asignados ({task.assignees.length})
                  </span>
                  <span className="text-[11px] text-[var(--studio-muted)]">
                    Clic para asignar o quitar
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {projectMembers.map((member) => {
                    const active = task.assignees.some(
                      (a) => a.sittoAccountId === member.sittoAccountId
                    );
                    return (
                      <button
                        key={member.sittoAccountId}
                        type="button"
                        disabled={isViewer || busy}
                        onClick={() => void toggleAssignee(member.sittoAccountId)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                          active
                            ? 'border-[#6E8B14] bg-[#B4D927]/20 text-[var(--studio-ink)]'
                            : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                        }`}
                      >
                        <span className="font-mono font-semibold">@{member.handle}</span>
                        <span className="text-[10px] opacity-75">
                          · {member.workModality}
                        </span>
                      </button>
                    );
                  })}
                  {projectMembers.length === 0 && (
                    <span className="text-xs text-[var(--studio-muted)]">
                      No hay miembros cargados en el proyecto.
                    </span>
                  )}
                </div>
              </div>

              {/* Checklist */}
              <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                    <CheckSquare className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                    Checklist operativo
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
                    {checklistDone}/{task.checklist.length}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {task.checklist.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2"
                    >
                      <label className="flex items-center gap-2.5 text-xs text-[var(--studio-ink)] cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          checked={item.done}
                          disabled={isViewer || busy}
                          onChange={() => void handleToggleChecklistItem(item.id)}
                          className="h-3.5 w-3.5 accent-[#6E8B14]"
                        />
                        <span
                          className={
                            item.done
                              ? 'line-through text-[var(--studio-muted)]'
                              : ''
                          }
                        >
                          {item.text}
                        </span>
                      </label>
                      {!isViewer && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveChecklistItem(item.id)}
                          aria-label="Quitar ítem"
                          className="text-[var(--studio-muted)] hover:text-rose-500"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {!isViewer && (
                  <form onSubmit={handleAddChecklistItem} className="flex gap-2">
                    <input
                      type="text"
                      value={newCheckText}
                      onChange={(e) => setNewCheckText(e.target.value)}
                      placeholder="Agregar paso de verificación..."
                      className="flex-1 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
                    />
                    <button
                      type="submit"
                      disabled={busy || !newCheckText.trim()}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#243016] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#194d3a] disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Agregar
                    </button>
                  </form>
                )}
              </div>

              {/* Recursos y enlaces */}
              <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                    <Paperclip className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                    Recursos y enlaces ({task.attachments.length})
                  </span>
                </div>

                {task.attachments.length > 0 ? (
                  <div className="space-y-2">
                    {task.attachments.map((att) => {
                      const safeHref = isSafeAttachmentUrl(att.url)
                        ? att.url
                        : '#';
                      const Icon =
                        att.kind === 'IMAGE'
                          ? ImageIcon
                          : att.kind === 'FILE'
                          ? FileText
                          : Link2;
                      return (
                        <div
                          key={att.attachmentId}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2"
                        >
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-2 min-w-0 text-xs font-medium text-[var(--studio-ink)] hover:text-[#495F08] dark:hover:text-[#CBE766]"
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0 text-[#495F08] dark:text-[#CBE766]" />
                            <span className="truncate">{att.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-[var(--studio-muted)]" />
                          </a>
                          <div className="flex items-center gap-2 shrink-0">
                            {att.creatorHandle && (
                              <span className="font-mono text-[10px] text-[var(--studio-muted)]">
                                @{att.creatorHandle}
                              </span>
                            )}
                            {!isViewer &&
                              (myRole === 'LEAD' ||
                                att.createdBy === currentAccountId) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleDeleteAttachment(att.attachmentId)
                                  }
                                  className="text-[var(--studio-muted)] hover:text-rose-500"
                                  aria-label="Eliminar adjunto"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--studio-muted)]">
                    Aún no hay enlaces, documentos ni referencias adjuntas.
                  </p>
                )}

                {!isViewer && (
                  <form
                    onSubmit={handleAddAttachment}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1"
                  >
                    <select
                      aria-label="Tipo de recurso"
                      value={attKind}
                      onChange={(e) =>
                        setAttKind(e.target.value as AttachmentKind)
                      }
                      className="sm:col-span-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
                    >
                      <option value="LINK">Enlace</option>
                      <option value="FILE">Documento</option>
                      <option value="IMAGE">Imagen</option>
                    </select>
                    <input
                      type="text"
                      value={attTitle}
                      onChange={(e) => setAttTitle(e.target.value)}
                      placeholder="Título del recurso"
                      className="sm:col-span-4 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
                    />
                    <input
                      type="text"
                      value={attUrl}
                      onChange={(e) => setAttUrl(e.target.value)}
                      placeholder="https://..."
                      className="sm:col-span-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="sm:col-span-2 rounded-lg bg-[#6E8B14] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
                    >
                      Adjuntar
                    </button>
                  </form>
                )}
              </div>

              {/* Foro contextual de la tarea */}
              <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                    <MessageSquare className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                    Foro de la tarea ({task.comments.length})
                  </span>
                </div>

                {threadedComments.length === 0 ? (
                  <p className="text-xs text-[var(--studio-muted)]">
                    Sin mensajes en el hilo. Inicia la conversación técnica o de seguimiento aquí.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {threadedComments.map(({ root, replies }) => (
                      <div key={root.commentId} className="space-y-2">
                        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-[var(--studio-ink)]">
                                {root.authorName}
                              </span>
                              <span className="font-mono text-[11px] text-[#495F08] dark:text-[#CBE766] font-medium">
                                @{root.authorHandle}
                              </span>
                            </div>
                            <span className="text-[10px] text-[var(--studio-muted)] tabular-nums">
                              {formatDateTime(root.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs leading-relaxed text-[var(--studio-ink)] whitespace-pre-wrap">
                            {root.body}
                          </p>
                          {!isViewer && (
                            <div className="mt-2 flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  setReplyTo({
                                    commentId: root.commentId,
                                    authorHandle: root.authorHandle,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--studio-muted)] hover:text-[#495F08] dark:hover:text-[#CBE766]"
                              >
                                <Reply className="h-3 w-3" />
                                Responder
                              </button>
                            </div>
                          )}
                        </div>

                        {replies.length > 0 && (
                          <div className="ml-4 space-y-2 border-l border-[var(--studio-border)] pl-3">
                            {replies.map((rep) => (
                              <div
                                key={rep.commentId}
                                className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-2.5"
                              >
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-semibold text-[var(--studio-ink)]">
                                      {rep.authorName}
                                    </span>
                                    <span className="font-mono text-[11px] text-[#495F08] dark:text-[#CBE766]">
                                      @{rep.authorHandle}
                                    </span>
                                  </div>
                                  <span className="text-[10px] text-[var(--studio-muted)] tabular-nums">
                                    {formatDateTime(rep.createdAt)}
                                  </span>
                                </div>
                                <p className="text-xs text-[var(--studio-ink)] whitespace-pre-wrap">
                                  {rep.body}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {!isViewer && (
                  <form onSubmit={handlePostComment} className="space-y-2 pt-1">
                    {replyTo && (
                      <div className="flex items-center justify-between rounded-lg border border-[#6E8B14]/40 bg-[#B4D927]/10 px-2.5 py-1 text-[11px] text-[var(--studio-ink)]">
                        <span>
                          Respondiendo al hilo de{' '}
                          <strong className="font-mono">@{replyTo.authorHandle}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setReplyTo(null)}
                          className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                    <textarea
                      rows={2}
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      placeholder="Escribe una actualización, decisión o pregunta en el hilo..."
                      className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2 text-xs text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={busy || !commentBody.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#6E8B14] px-4 py-2 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Publicar en foro
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
