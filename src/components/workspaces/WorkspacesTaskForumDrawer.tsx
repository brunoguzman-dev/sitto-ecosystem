'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckSquare,
  Copy,
  ExternalLink,
  FileText,
  Film,
  GitBranch,
  Image as ImageIcon,
  Link2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Music,
  PanelRight,
  Paperclip,
  Plus,
  Reply,
  Send,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  compressFileForUpload,
  formatCompactFileSize,
} from '@/lib/client-media-compress';
import {
  WorkspacesClientError,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import { TEXT_LIMITS } from '@/lib/text-limits';
import type { TaskActivityDto } from '@/modules/workspaces/workspaces-activity-pg.service';
import type { KanbanColumnDto } from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  AttachmentKind,
  ChecklistItemDto,
  ProjectMemberDto,
  ProjectRole,
  TaskCommentDto,
  TaskDetailDto,
  TaskPriority,
  TaskStatus,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  computeProjectPermissions,
  type TaskRelationType,
} from '@/modules/workspaces/workspaces-rbac';
import type { TaskRelationDto } from '@/modules/workspaces/workspaces-relations-pg.service';
import type { ProjectLabelDto } from '@/modules/workspaces/workspaces-views-pg.service';
import type { WorkItemTypeDto } from '@/modules/workspaces/workspaces-workflows-pg.service';

export type DrawerViewMode = 'PEEK' | 'MODAL' | 'FULL';

export interface WorkspacesTaskForumDrawerProps {
  taskId: string | null;
  projectMembers: ProjectMemberDto[];
  projectTasks?: TaskSummaryDto[];
  boardColumns?: KanbanColumnDto[];
  myRole: ProjectRole;
  currentAccountId: string | null;
  onClose: () => void;
  onTaskChanged: () => void;
  onSelectTask?: (taskId: string) => void;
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
  projectTasks = [],
  boardColumns = [],
  myRole,
  currentAccountId,
  onClose,
  onTaskChanged,
  onSelectTask,
}: WorkspacesTaskForumDrawerProps) {
  const [viewMode, setViewMode] = useState<DrawerViewMode>('PEEK');
  const [bottomTab, setBottomTab] = useState<'COMMENTS' | 'ACTIVITY'>('COMMENTS');

  const [task, setTask] = useState<TaskDetailDto | null>(null);
  const [projectLabels, setProjectLabels] = useState<ProjectLabelDto[]>([]);
  const [projectTypes, setProjectTypes] = useState<WorkItemTypeDto[]>([]);
  const [relations, setRelations] = useState<TaskRelationDto[]>([]);
  const [activity, setActivity] = useState<TaskActivityDto[]>([]);
  const [peerCandidates, setPeerCandidates] = useState<TaskSummaryDto[]>([]);
  const [estimateDraft, setEstimateDraft] = useState('');
  const [customPropsDraft, setCustomPropsDraft] = useState<Record<string, unknown>>({});
  const [subscribing, setSubscribing] = useState(false);

  const [relTargetId, setRelTargetId] = useState('');
  const [relType, setRelType] = useState<TaskRelationType>('BLOCKS');

  const [loading, setLoading] = useState(false);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [titleDraft, setTitleDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [areaDraft, setAreaDraft] = useState('General');
  const [startDraft, setStartDraft] = useState('');
  const [dueDraft, setDueDraft] = useState('');
  const [newLabelText, setNewLabelText] = useState('');
  const [newCheckText, setNewCheckText] = useState('');

  const [newSubTitle, setNewSubTitle] = useState('');
  const [newSubPriority, setNewSubPriority] = useState<TaskPriority>('MEDIUM');
  const [newSubDue, setNewSubDue] = useState('');

  const [attMode, setAttMode] = useState<'FILE' | 'LINK'>('FILE');
  const [attKind, setAttKind] = useState<AttachmentKind>('LINK');
  const [attTitle, setAttTitle] = useState('');
  const [attUrl, setAttUrl] = useState('');
  const [attFile, setAttFile] = useState<File | null>(null);
  const [brokenPreviewIds, setBrokenPreviewIds] = useState<Record<string, boolean>>({});
  const attFileInputRef = useRef<HTMLInputElement | null>(null);
  const quickCommentFileRef = useRef<HTMLInputElement | null>(null);

  const [commentBody, setCommentBody] = useState('');
  const [replyTo, setReplyTo] = useState<{
    commentId: string;
    authorHandle: string;
  } | null>(null);
  const [confirmDeleteTask, setConfirmDeleteTask] = useState(false);

  const permissions = useMemo(() => computeProjectPermissions(myRole), [myRole]);
  const isViewer = !permissions.canMutateTasks;

  const projectTasksRef = useRef(projectTasks);
  projectTasksRef.current = projectTasks;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const loadedTaskIdRef = useRef<string | null>(null);

  const loadTask = useCallback(async () => {
    if (!taskId) return;
    if (loadedTaskIdRef.current !== taskId) {
      setLoading(true);
    }
    setErrorMsg(null);
    try {
      const [taskRes, relRes, actRes] = await Promise.all([
        workspacesFetch<{ task: TaskDetailDto }>(
          `/api/v1/workspaces/tasks/${taskId}`
        ),
        workspacesFetch<{ relations?: TaskRelationDto[] }>(
          `/api/v1/workspaces/tasks/${taskId}/relations`
        ).catch(() => ({ data: { relations: [] } })),
        workspacesFetch<{ activity?: TaskActivityDto[] }>(
          `/api/v1/workspaces/tasks/${taskId}/activity?limit=50`
        ).catch(() => ({ data: { activity: [] } })),
      ]);

      const t = taskRes.data.task;
      loadedTaskIdRef.current = t.taskId;
      setTask(t);
      setTitleDraft(t.title);
      setDescDraft(t.description);
      setAreaDraft(t.areaTag);
      setStartDraft(formatDateInput(t.startAt));
      setDueDraft(formatDateInput(t.dueAt));
      setEstimateDraft(
        t.estimatePoints !== null && t.estimatePoints !== undefined
          ? String(t.estimatePoints)
          : ''
      );
      setCustomPropsDraft(t.customProperties ?? {});
      setRelations(relRes.data.relations ?? []);
      setActivity(actRes.data.activity ?? []);

      const labelsPromise = workspacesFetch<{ labels?: ProjectLabelDto[] }>(
        `/api/v1/workspaces/projects/${t.projectId}/labels`
      ).catch(() => ({ data: { labels: [] } }));
      const typesPromise = workspacesFetch<{ types?: WorkItemTypeDto[] }>(
        `/api/v1/workspaces/projects/${t.projectId}/types`
      ).catch(() => ({ data: { types: [] } }));
      const cachedProjectTasks = projectTasksRef.current;
      const tasksPromise =
        cachedProjectTasks.length > 0
          ? Promise.resolve({ data: { tasks: cachedProjectTasks } })
          : workspacesFetch<{ tasks?: TaskSummaryDto[] }>(
              `/api/v1/workspaces/projects/${t.projectId}/tasks?limit=50`
            ).catch(() => ({ data: { tasks: [] } }));

      const [lblRes, typesRes, ptsRes] = await Promise.all([
        labelsPromise,
        typesPromise,
        tasksPromise,
      ]);
      setProjectLabels(lblRes.data.labels ?? []);
      setProjectTypes((typesRes.data.types ?? []).filter((tp) => tp.isActive));
      setPeerCandidates(
        (ptsRes.data.tasks ?? []).filter((item) => item.taskId !== t.taskId)
      );
    } catch (err) {
      setErrorMsg(
        err instanceof WorkspacesClientError
          ? err.message
          : 'No se pudo cargar la tarea.'
      );
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    setConfirmDeleteTask(false);
    setReplyTo(null);
    setBottomTab('COMMENTS');
    if (taskId) {
      void loadTask();
    } else {
      loadedTaskIdRef.current = null;
      setTask(null);
      setRelations([]);
      setActivity([]);
    }
  }, [taskId, loadTask]);

  useEffect(() => {
    if (!taskId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [taskId]);

  const patchTask = async (payload: Record<string, unknown>) => {
    if (!task || isViewer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await workspacesFetch<{ task: TaskDetailDto }>(
        `/api/v1/workspaces/tasks/${task.taskId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );
      const t = res.data.task;
      setTask(t);
      setTitleDraft(t.title);
      setDescDraft(t.description);
      setAreaDraft(t.areaTag);
      setStartDraft(formatDateInput(t.startAt));
      setDueDraft(formatDateInput(t.dueAt));
      const actRes = await workspacesFetch<{ activity?: TaskActivityDto[] }>(
        `/api/v1/workspaces/tasks/${task.taskId}/activity?limit=50`
      ).catch(() => null);
      if (actRes?.data.activity) setActivity(actRes.data.activity);
      onTaskChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la tarea.'
      );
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

  const handleAddLabel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || isViewer) return;
    const clean = newLabelText.trim().slice(0, 32);
    if (!clean) return;
    if (task.labels.some((l) => l.toLowerCase() === clean.toLowerCase())) {
      setNewLabelText('');
      return;
    }
    setNewLabelText('');
    await patchTask({ labels: [...task.labels, clean] });
  };

  const handleRemoveLabel = async (label: string) => {
    if (!task || isViewer) return;
    await patchTask({
      labels: task.labels.filter((l) => l !== label),
    });
  };

  const handleCreateSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || isViewer || !newSubTitle.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${task.projectId}/tasks`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: newSubTitle.trim(),
            priority: newSubPriority,
            status: 'TODO',
            parentTaskId: task.taskId,
            dueAt: newSubDue ? `${newSubDue}T18:00:00Z` : null,
          }),
        }
      );
      setNewSubTitle('');
      setNewSubDue('');
      await loadTask();
      onTaskChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo crear la subtarea.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSubtaskDone = async (subId: string, currentStatus: TaskStatus) => {
    if (isViewer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const nextStatus: TaskStatus = currentStatus === 'DONE' ? 'TODO' : 'DONE';
      await workspacesFetch(`/api/v1/workspaces/tasks/${subId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadTask();
      onTaskChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la subtarea.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddRelation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || isViewer || !relTargetId) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/tasks/${task.taskId}/relations`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetTaskId: relTargetId,
            relationType: relType,
          }),
        }
      );
      setRelTargetId('');
      await loadTask();
      onTaskChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo crear la relación entre tareas.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRelation = async (relationId: string) => {
    if (!task || isViewer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/tasks/${task.taskId}/relations?relationId=${encodeURIComponent(
          relationId
        )}`,
        { method: 'DELETE' }
      );
      await loadTask();
      onTaskChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo eliminar la relación.'
      );
    } finally {
      setBusy(false);
    }
  };

  const uploadBinaryAttachment = async (
    fileToUpload: File,
    customTitle?: string
  ) => {
    if (!task || isViewer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const prepared = await compressFileForUpload(fileToUpload);
      const fd = new FormData();
      fd.append('file', prepared.file);
      if (customTitle && customTitle.trim()) {
        fd.append('title', customTitle.trim());
      }
      await workspacesFetch(
        `/api/v1/workspaces/tasks/${task.taskId}/attachments`,
        {
          method: 'POST',
          body: fd,
        }
      );
      setAttTitle('');
      setAttFile(null);
      if (attFileInputRef.current) attFileInputRef.current.value = '';
      if (quickCommentFileRef.current) quickCommentFileRef.current.value = '';
      if (prepared.compressed) {
        emitSittoToast({
          nivel: 'success',
          titulo: 'Archivo optimizado y adjuntado',
          mensaje: `${formatCompactFileSize(
            prepared.originalBytes
          )} → ${formatCompactFileSize(prepared.finalBytes)} (-${
            prepared.savedPercent
          }%)`,
        });
      } else {
        emitSittoToast({
          nivel: 'success',
          titulo: 'Archivo adjuntado',
          mensaje: `${prepared.file.name} (${formatCompactFileSize(
            prepared.finalBytes
          )})`,
        });
      }
      await loadTask();
      onTaskChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Error subiendo archivo adjunto.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || isViewer) return;

    if (attMode === 'FILE') {
      if (!attFile) {
        setErrorMsg('Selecciona un archivo o multimedia (máx. 4 MB) para adjuntar.');
        return;
      }
      await uploadBinaryAttachment(attFile, attTitle);
      return;
    }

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
      await workspacesFetch(
        `/api/v1/workspaces/tasks/${task.taskId}/attachments`,
        {
          method: 'POST',
          body: JSON.stringify({ kind: attKind, title: cleanTitle, url: cleanUrl }),
        }
      );
      setAttTitle('');
      setAttUrl('');
      emitSittoToast({
        nivel: 'success',
        titulo: 'Enlace adjuntado',
        mensaje: cleanTitle,
        codigoReferencia: task.code,
      });
      await loadTask();
      onTaskChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error adjuntando recurso.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!task || isViewer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/tasks/${task.taskId}/attachments?attachmentId=${encodeURIComponent(
          attachmentId
        )}`,
        { method: 'DELETE' }
      );
      await loadTask();
      onTaskChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo eliminar el adjunto.'
      );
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
      await workspacesFetch(`/api/v1/workspaces/tasks/${task.taskId}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          body: clean,
          parentCommentId: replyTo?.commentId ?? null,
        }),
      });
      setCommentBody('');
      setReplyTo(null);
      emitSittoToast({
        nivel: 'success',
        titulo: 'Comentario publicado',
        mensaje: replyTo ? `Respuesta en @${replyTo.authorHandle}` : task.title,
        codigoReferencia: task.code,
      });
      await loadTask();
      onTaskChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Error enviando comentario al foro.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLoadMoreComments = async () => {
    if (!task || loadingMoreComments) return;
    setLoadingMoreComments(true);
    try {
      const res = await workspacesFetch<{
        comments: TaskCommentDto[];
        pagination?: { totalCount: number; hasMore: boolean };
      }>(
        `/api/v1/workspaces/tasks/${task.taskId}/comments?limit=10&offset=${task.comments.length}`
      );
      const nextComments = res.data.comments ?? [];
      setTask((prev) =>
        prev
          ? {
              ...prev,
              comments: [
                ...prev.comments,
                ...nextComments.filter(
                  (c) => !prev.comments.some((p) => p.commentId === c.commentId)
                ),
              ],
              commentsTotalCount:
                res.data.pagination?.totalCount ?? prev.commentsTotalCount,
              commentsHasMore: res.data.pagination?.hasMore ?? false,
            }
          : prev
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudieron cargar más comentarios.'
      );
    } finally {
      setLoadingMoreComments(false);
    }
  };

  const handleDeleteTask = async () => {
    if (!task) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(`/api/v1/workspaces/tasks/${task.taskId}`, {
        method: 'DELETE',
      });
      emitSittoToast({
        nivel: 'info',
        titulo: 'Tarea eliminada',
        mensaje: task.title,
        codigoReferencia: task.code,
      });
      onTaskChanged();
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo eliminar la tarea.'
      );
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
    (permissions.canDeleteAnyTask ||
      (currentAccountId !== null && task.createdBy === currentAccountId));

  const checklistDone = task?.checklist.filter((c) => c.done).length ?? 0;

  const overlayLayoutCls =
    viewMode === 'MODAL'
      ? 'items-center justify-center p-4'
      : viewMode === 'FULL'
      ? 'items-stretch justify-stretch p-0'
      : 'justify-end';

  const containerCls =
    viewMode === 'MODAL'
      ? 'h-[88vh] w-full max-w-[980px] rounded-[12px] border border-[var(--studio-border)]'
      : viewMode === 'FULL'
      ? 'h-full w-full border-0'
      : 'h-full w-full max-w-[840px] border-l border-[var(--studio-border)]';

  return (
    <div
      className={`fixed inset-0 z-50 flex bg-black/60 backdrop-blur-[2px] ${overlayLayoutCls}`}
      role="dialog"
      aria-modal="true"
      aria-label="Detalle y foro de tarea"
      onClick={onClose}
    >
      <div
        className={`studio-card overflow-y-auto shadow-2xl flex flex-col ${containerCls}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 sm:gap-3 border-b border-[var(--studio-border)] bg-[var(--studio-rail)] px-3.5 sm:px-5 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center rounded-[6px] border border-[#6E8B14]/40 bg-[#B4D927]/15 px-2.5 py-0.5 font-[family-name:var(--font-sitto-mono)] text-[11px] font-bold tracking-wide text-[#495F08] dark:text-[#CBE766] tabular-nums">
              {task?.code ?? 'TAREA'}
            </span>
            {task?.code && (
              <button
                type="button"
                aria-label="Copiar código de tarea"
                title="Copiar código"
                onClick={() => {
                  void navigator.clipboard?.writeText(task.code);
                  emitSittoToast({
                    titulo: 'Código copiado',
                    codigoReferencia: task.code,
                    nivel: 'success',
                  });
                }}
                className="p-1 rounded-[5px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            )}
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
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden sm:inline-flex items-center rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-0.5">
              <button
                type="button"
                aria-label="Modo panel lateral (560px)"
                title="Panel lateral"
                onClick={() => setViewMode('PEEK')}
                className={`p-1.5 rounded-[6px] cursor-pointer ${
                  viewMode === 'PEEK'
                    ? 'bg-[#6E8B14] text-white'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <PanelRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Modo modal centrado"
                title="Modal centrado"
                onClick={() => setViewMode('MODAL')}
                className={`p-1.5 rounded-[6px] cursor-pointer ${
                  viewMode === 'MODAL'
                    ? 'bg-[#6E8B14] text-white'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Modo pantalla completa"
                title="Pantalla completa"
                onClick={() => setViewMode('FULL')}
                className={`p-1.5 rounded-[6px] cursor-pointer ${
                  viewMode === 'FULL'
                    ? 'bg-[#6E8B14] text-white'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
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
                    aria-label="Eliminar tarea"
                    className="inline-flex items-center justify-center gap-1 min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-[var(--studio-border)] text-xs font-medium text-[#B42318] dark:text-rose-300 hover:bg-rose-500/10"
                    title="Eliminar tarea"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Eliminar</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar detalle"
              className="inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 pb-[max(2rem,env(safe-area-inset-bottom,0px))] space-y-6 flex-1">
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
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_272px] gap-6 items-start">
              {/* Columna Principal: Título + Descripción + Subtareas + Checklist + Adjuntos + Foro */}
              <div className="space-y-5 min-w-0">
              <div className="space-y-3">
                {task.parentTask && (
                  <button
                    type="button"
                    onClick={() => onSelectTask?.(task.parentTask!.taskId)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:border-[#6E8B14]"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    Subtarea de {task.parentTask.code} · {task.parentTask.title}
                  </button>
                )}

                <input
                  type="text"
                  maxLength={TEXT_LIMITS.TASK_TITLE_MAX}
                  value={titleDraft}
                  disabled={isViewer || busy}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => {
                    if (titleDraft.trim() && titleDraft.trim() !== task.title) {
                      void patchTask({ title: titleDraft.trim() });
                    }
                  }}
                  aria-label="Título de la tarea"
                  className="w-full rounded-[10px] border border-transparent hover:border-[var(--studio-border)] focus:border-[#6E8B14] bg-[var(--studio-elevated)]/40 focus:bg-[var(--studio-elevated)] px-3 py-2 text-[17px] font-bold tracking-[-0.02em] text-[var(--studio-ink)] focus:outline-none disabled:opacity-70 transition-colors"
                />

                {/* Barra rápida de propiedades en móvil (<1024px) para editar estado, prioridad y fecha al instante */}
                <div className="lg:hidden grid grid-cols-2 gap-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                      {boardColumns.length > 0 && !task.parentTaskId ? 'Columna' : 'Estado'}
                    </label>
                    {boardColumns.length > 0 && !task.parentTaskId ? (
                      <select
                        aria-label="Columna móvil de la tarea"
                        value={task.columnId ?? ''}
                        disabled={isViewer || busy}
                        onChange={(e) => void patchTask({ columnId: e.target.value })}
                        className="w-full min-h-[40px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[16px] sm:text-xs font-medium text-[var(--studio-ink)]"
                      >
                        {boardColumns.map((col) => (
                          <option key={col.columnId} value={col.columnId}>
                            {col.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        aria-label="Estado móvil de la tarea"
                        value={task.status}
                        disabled={isViewer || busy}
                        onChange={(e) =>
                          void patchTask({ status: e.target.value as TaskStatus })
                        }
                        className="w-full min-h-[40px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[16px] sm:text-xs font-medium text-[var(--studio-ink)]"
                      >
                        {STATUS_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                      Prioridad
                    </label>
                    <select
                      aria-label="Prioridad móvil de la tarea"
                      value={task.priority}
                      disabled={isViewer || busy}
                      onChange={(e) =>
                        void patchTask({ priority: e.target.value as TaskPriority })
                      }
                      className="w-full min-h-[40px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[16px] sm:text-xs font-medium text-[var(--studio-ink)]"
                    >
                      {PRIORITY_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                      Fecha límite
                    </label>
                    <input
                      type="date"
                      aria-label="Fecha límite móvil de la tarea"
                      value={dueDraft}
                      disabled={isViewer || busy}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDueDraft(val);
                        void patchTask({ dueAt: val ? `${val}T18:00:00Z` : null });
                      }}
                      className="w-full min-h-[40px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[16px] sm:text-xs text-[var(--studio-ink)] tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)]">
                      Alcance y criterios de entrega
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                      {descDraft.length}/{TEXT_LIMITS.TASK_DESC_MAX}
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    maxLength={TEXT_LIMITS.TASK_DESC_MAX}
                    value={descDraft}
                    disabled={isViewer || busy}
                    onChange={(e) => setDescDraft(e.target.value)}
                    placeholder="Describe objetivos, dependencias o enlaces clave..."
                    className="w-full rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none"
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

              {/* Subtareas (solo en tareas de primer nivel) */}
              {!task.parentTaskId && (
                <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                      <GitBranch className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                      Subtareas
                    </span>
                    <span className="text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
                      {task.subtaskDoneCount}/{task.subtaskCount}
                    </span>
                  </div>

                  {task.subtaskCount > 0 && (
                    <div className="h-1.5 rounded-full bg-[var(--studio-surface)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#6E8B14]"
                        style={{
                          width: `${Math.round(
                            (task.subtaskDoneCount / task.subtaskCount) * 100
                          )}%`,
                        }}
                      />
                    </div>
                  )}

                  {task.subtasks.length > 0 && (
                    <div className="space-y-1.5">
                      {task.subtasks.map((sub) => (
                        <div
                          key={sub.taskId}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={sub.status === 'DONE'}
                              disabled={isViewer || busy}
                              onChange={() =>
                                void handleToggleSubtaskDone(
                                  sub.taskId,
                                  sub.status
                                )
                              }
                              aria-label={`Completar subtarea ${sub.code}`}
                              className="h-3.5 w-3.5 accent-[#6E8B14]"
                            />
                            <button
                              type="button"
                              onClick={() => onSelectTask?.(sub.taskId)}
                              className={`text-left text-xs truncate hover:text-[#495F08] dark:hover:text-[#CBE766] ${
                                sub.status === 'DONE'
                                  ? 'line-through text-[var(--studio-muted)]'
                                  : 'font-medium text-[var(--studio-ink)]'
                              }`}
                            >
                              <span className="font-mono text-[10px] font-bold mr-1.5 text-[#495F08] dark:text-[#CBE766]">
                                {sub.code}
                              </span>
                              {sub.title}
                            </button>
                          </div>
                          {sub.dueAt && (
                            <span className="text-[10px] text-[var(--studio-muted)] tabular-nums shrink-0">
                              {sub.dueAt.slice(0, 10)}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {!isViewer && (
                    <form
                      onSubmit={handleCreateSubtask}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1"
                    >
                      <input
                        type="text"
                        value={newSubTitle}
                        onChange={(e) => setNewSubTitle(e.target.value)}
                        placeholder="Nueva subtarea entregable..."
                        className="sm:col-span-6 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
                      />
                      <select
                        aria-label="Prioridad subtarea"
                        value={newSubPriority}
                        onChange={(e) =>
                          setNewSubPriority(e.target.value as TaskPriority)
                        }
                        className="sm:col-span-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1.5 text-xs text-[var(--studio-ink)]"
                      >
                        <option value="URGENT">Urgente</option>
                        <option value="HIGH">Alta</option>
                        <option value="MEDIUM">Media</option>
                        <option value="LOW">Baja</option>
                      </select>
                      <input
                        type="date"
                        aria-label="Vencimiento subtarea"
                        value={newSubDue}
                        onChange={(e) => setNewSubDue(e.target.value)}
                        className="sm:col-span-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1.5 text-xs text-[var(--studio-ink)] tabular-nums"
                      />
                      <button
                        type="submit"
                        disabled={busy || !newSubTitle.trim()}
                        className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[#243016] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1b2410] disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Crear
                      </button>
                    </form>
                  )}
                </div>
              )}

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
                      const mime = (att.mimeType ?? '').toLowerCase();
                      const isImageBinary =
                        att.hasBinaryData &&
                        (att.kind === 'IMAGE' || mime.startsWith('image/'));
                      const isAudioBinary =
                        att.hasBinaryData && mime.startsWith('audio/');
                      const isVideoBinary =
                        att.hasBinaryData && mime.startsWith('video/');
                      const inlineUrl =
                        att.hasBinaryData && safeHref !== '#'
                          ? `${safeHref}${safeHref.includes('?') ? '&' : '?'}inline=1`
                          : null;
                      const Icon =
                        att.kind === 'IMAGE' || mime.startsWith('image/')
                          ? ImageIcon
                          : mime.startsWith('video/')
                            ? Film
                            : mime.startsWith('audio/')
                              ? Music
                              : att.kind === 'FILE'
                                ? FileText
                                : Link2;
                      return (
                        <div
                          key={att.attachmentId}
                          className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-2 min-w-0 text-xs font-medium text-[var(--studio-ink)] hover:text-[#495F08] dark:hover:text-[#CBE766]"
                            >
                              <Icon className="h-3.5 w-3.5 shrink-0 text-[#495F08] dark:text-[#CBE766]" />
                              <span className="truncate">{att.title}</span>
                              {att.sizeBytes !== null && (
                                <span className="text-[10px] text-[var(--studio-muted)] tabular-nums shrink-0">
                                  ({formatCompactFileSize(att.sizeBytes)}
                                  {att.originalSizeBytes &&
                                  att.originalSizeBytes > att.sizeBytes
                                    ? ` · de ${formatCompactFileSize(att.originalSizeBytes)}`
                                    : ''}
                                  )
                                </span>
                              )}
                              <ExternalLink className="h-3 w-3 shrink-0 text-[var(--studio-muted)]" />
                            </a>
                            <div className="flex items-center gap-2 shrink-0">
                              {att.creatorHandle && (
                                <span className="font-mono text-[10px] text-[var(--studio-muted)]">
                                  @{att.creatorHandle}
                                </span>
                              )}
                              {!isViewer &&
                                (permissions.canDeleteAnyTask ||
                                  att.createdBy === currentAccountId) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDeleteAttachment(att.attachmentId)
                                    }
                                    className="text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                                    aria-label="Eliminar adjunto"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                            </div>
                          </div>

                          {isImageBinary && inlineUrl && (
                            brokenPreviewIds[att.attachmentId] ? (
                              <a
                                href={inlineUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14]"
                              >
                                <ExternalLink className="h-3.5 w-3.5 text-[#6E8B14]" />
                                Abrir imagen en pestaña nueva
                              </a>
                            ) : (
                              <a
                                href={inlineUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block rounded-md overflow-hidden border border-[var(--studio-border)] bg-[var(--studio-canvas)] max-w-[260px]"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={inlineUrl}
                                  alt={att.title}
                                  loading="lazy"
                                  onError={() =>
                                    setBrokenPreviewIds((prev) => ({
                                      ...prev,
                                      [att.attachmentId]: true,
                                    }))
                                  }
                                  className="max-h-36 w-full object-cover"
                                />
                              </a>
                            )
                          )}

                          {isAudioBinary && inlineUrl && (
                            <audio
                              controls
                              preload="metadata"
                              src={inlineUrl}
                              className="w-full h-8"
                            />
                          )}

                          {isVideoBinary && inlineUrl && (
                            <video
                              controls
                              preload="metadata"
                              src={inlineUrl}
                              className="w-full max-h-48 rounded-md border border-[var(--studio-border)] bg-black"
                            />
                          )}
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
                  <div className="space-y-2 pt-1">
                    <div className="inline-flex rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5">
                      <button
                        type="button"
                        onClick={() => setAttMode('LINK')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          attMode === 'LINK'
                            ? 'bg-[#6E8B14] text-white'
                            : 'text-[var(--studio-muted)]'
                        }`}
                      >
                        Enlace externo
                      </button>
                      <button
                        type="button"
                        onClick={() => setAttMode('FILE')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          attMode === 'FILE'
                            ? 'bg-[#6E8B14] text-white'
                            : 'text-[var(--studio-muted)]'
                        }`}
                      >
                        <Upload className="h-3 w-3" />
                        Subir multimedia / archivo (≤ 4 MB)
                      </button>
                    </div>

                    <form
                      onSubmit={handleAddAttachment}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2"
                    >
                      {attMode === 'LINK' ? (
                        <>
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
                        </>
                      ) : (
                        <>
                          <input
                            type="text"
                            value={attTitle}
                            onChange={(e) => setAttTitle(e.target.value)}
                            placeholder="Título opcional"
                            className="sm:col-span-4 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
                          />
                          <input
                            ref={attFileInputRef}
                            type="file"
                            aria-label="Seleccionar archivo adjunto"
                            accept="image/*,video/mp4,video/webm,audio/*,.pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.zip"
                            onChange={(e) =>
                              setAttFile(e.target.files?.[0] ?? null)
                            }
                            className="sm:col-span-6 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1 text-xs text-[var(--studio-ink)]"
                          />
                        </>
                      )}
                      <button
                        type="submit"
                        disabled={busy}
                        className="sm:col-span-2 rounded-lg bg-[#6E8B14] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
                      >
                        {busy && attMode === 'FILE' ? 'Subiendo...' : 'Adjuntar'}
                      </button>
                    </form>
                  </div>
                )}
              </div>

              {/* Relaciones entre tareas (Bloquea / Bloqueada por / Relacionada) */}
              <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                    <Link2 className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                    Relaciones y Dependencias ({relations.length})
                  </span>
                </div>

                {relations.length > 0 && (
                  <ul className="space-y-1.5">
                    {relations.map((rel) => {
                      const label =
                        rel.relationType === 'BLOCKS'
                          ? rel.direction === 'OUTBOUND'
                            ? 'Bloquea a'
                            : 'Bloqueada por'
                          : rel.relationType === 'DUPLICATE_OF'
                          ? 'Duplicada de'
                          : 'Relacionada con';
                      return (
                        <li
                          key={rel.relationId}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectTask?.(rel.peerTask.taskId)}
                            className="flex items-center gap-2 min-w-0 text-left cursor-pointer hover:underline"
                          >
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                rel.relationType === 'BLOCKS'
                                  ? 'bg-rose-500/10 text-[#B42318] dark:text-rose-300'
                                  : 'bg-[var(--studio-elevated)] text-[var(--studio-muted)]'
                              }`}
                            >
                              {label}
                            </span>
                            <span className="font-mono font-bold text-[#495F08] dark:text-[#CBE766] shrink-0">
                              {rel.peerTask.code}
                            </span>
                            <span className="truncate text-[var(--studio-ink)]">
                              {rel.peerTask.title}
                            </span>
                          </button>
                          {!isViewer && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleDeleteRelation(rel.relationId)
                              }
                              aria-label={`Eliminar relación ${rel.peerTask.code}`}
                              className="text-[var(--studio-muted)] hover:text-rose-500 shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {!isViewer && (
                  <form
                    onSubmit={handleAddRelation}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2"
                  >
                    <select
                      aria-label="Tipo de relación"
                      value={relType}
                      onChange={(e) =>
                        setRelType(e.target.value as TaskRelationType)
                      }
                      className="sm:col-span-4 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
                    >
                      <option value="BLOCKS">Bloquea a</option>
                      <option value="RELATES_TO">Relacionada con</option>
                      <option value="DUPLICATE_OF">Duplicada de</option>
                    </select>
                    <select
                      aria-label="Tarea destino"
                      value={relTargetId}
                      onChange={(e) => setRelTargetId(e.target.value)}
                      className="sm:col-span-6 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
                    >
                      <option value="">Seleccionar tarea del proyecto...</option>
                      {peerCandidates.map((cand) => (
                        <option key={cand.taskId} value={cand.taskId}>
                          [{cand.code}] {cand.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={busy || !relTargetId}
                      className="sm:col-span-2 rounded-lg bg-[#6E8B14] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
                    >
                      Vincular
                    </button>
                  </form>
                )}
              </div>

              {/* Foro contextual + Bitácora de Actividad */}
              <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--studio-border)] pb-2.5">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBottomTab('COMMENTS')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                        bottomTab === 'COMMENTS'
                          ? 'bg-[#6E8B14] text-white'
                          : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                      }`}
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Comentarios ({task.commentsTotalCount ?? task.comments.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBottomTab('ACTIVITY')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                        bottomTab === 'ACTIVITY'
                          ? 'bg-[#6E8B14] text-white'
                          : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                      }`}
                    >
                      <Activity className="h-3.5 w-3.5" />
                      Actividad ({activity.length})
                    </button>
                  </div>
                </div>

                {bottomTab === 'ACTIVITY' ? (
                  activity.length === 0 ? (
                    <p className="text-xs text-[var(--studio-muted)]">
                      Aún no se registran eventos de cambio en esta tarea.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {activity.map((ev) => (
                        <li
                          key={ev.activityId}
                          className="flex items-start justify-between gap-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-[#495F08] dark:text-[#CBE766]">
                                @{ev.actorHandle}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[var(--studio-elevated)] font-mono text-[10px] font-bold text-[var(--studio-body)]">
                                {ev.verb}
                              </span>
                              <span className="font-semibold text-[var(--studio-ink)]">
                                {ev.fieldName}
                              </span>
                            </div>
                            {(ev.oldValue || ev.newValue) && (
                              <div className="text-[11px] text-[var(--studio-muted)]">
                                {ev.oldValue ? `${ev.oldValue} → ` : ''}
                                <span className="text-[var(--studio-body)]">
                                  {ev.newValue ?? ''}
                                </span>
                              </div>
                            )}
                          </div>
                          <span className="text-[10px] text-[var(--studio-muted)] tabular-nums shrink-0">
                            {formatDateTime(ev.createdAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )
                ) : (
                  <>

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
                            <div className="flex items-center gap-2 min-w-0">
                              <SittoUserAvatar
                                name={root.authorName}
                                avatarUrl={root.authorAvatarUrl}
                                size="sm"
                              />
                              <span className="text-xs font-bold text-[var(--studio-ink)] truncate">
                                {root.authorName}
                              </span>
                              <span className="font-mono text-[11px] text-[#495F08] dark:text-[#CBE766] font-medium shrink-0">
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
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <SittoUserAvatar
                                      name={rep.authorName}
                                      avatarUrl={rep.authorAvatarUrl}
                                      size="xs"
                                    />
                                    <span className="text-xs font-semibold text-[var(--studio-ink)] truncate">
                                      {rep.authorName}
                                    </span>
                                    <span className="font-mono text-[11px] text-[#495F08] dark:text-[#CBE766] shrink-0">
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

                    {(task.commentsHasMore ||
                      task.comments.length <
                        (task.commentsTotalCount ?? task.comments.length)) && (
                      <button
                        type="button"
                        disabled={loadingMoreComments}
                        onClick={() => void handleLoadMoreComments()}
                        className="w-full min-h-[36px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-[#495F08] dark:text-[#CBE766] tabular-nums cursor-pointer disabled:opacity-50"
                      >
                        {loadingMoreComments
                          ? 'Cargando comentarios...'
                          : `Mostrar más comentarios (${Math.max(
                              1,
                              (task.commentsTotalCount ?? task.comments.length) -
                                task.comments.length
                            )} restantes)`}
                      </button>
                    )}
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
                      maxLength={TEXT_LIMITS.COMMENT_BODY_MAX}
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      placeholder="Escribe una actualización, decisión o pregunta en el hilo..."
                      className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2 text-xs text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none"
                    />
                    <div className="flex justify-end">
                      <span className="text-[10.5px] font-mono tabular-nums text-[var(--studio-muted)]">
                        {commentBody.length}/{TEXT_LIMITS.COMMENT_BODY_MAX}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--studio-ink)] cursor-pointer">
                        <ImageIcon className="h-3.5 w-3.5 text-[#6E8B14]" />
                        <span>Adjuntar imagen o archivo</span>
                        <input
                          ref={quickCommentFileRef}
                          type="file"
                          disabled={busy}
                          accept="image/*,video/mp4,video/webm,audio/*,.pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.zip"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadBinaryAttachment(f);
                          }}
                          className="sr-only"
                        />
                      </label>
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
                </>
                )}
              </div>
              </div>

              {/* Columna Derecha: Propiedades Inspector Rail estilo Plane */}
              <aside className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 space-y-4 lg:sticky lg:top-16">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] font-semibold text-[var(--studio-muted)]">
                    Propiedades
                  </p>
                  <button
                    type="button"
                    disabled={subscribing}
                    onClick={async () => {
                      if (!task) return;
                      setSubscribing(true);
                      try {
                        const res = await workspacesFetch<{
                          subscribed: boolean;
                          subscriberCount: number;
                        }>(`/api/v1/workspaces/tasks/${task.taskId}/subscribe`, {
                          method: task.isSubscribed ? 'DELETE' : 'POST',
                        });
                        setTask({
                          ...task,
                          isSubscribed: res.data.subscribed,
                          subscriberCount: res.data.subscriberCount,
                        });
                        emitSittoToast({
                          nivel: 'success',
                          titulo: res.data.subscribed
                            ? 'Suscripto al elemento'
                            : 'Suscripción cancelada',
                        });
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error
                            ? err.message
                            : 'No se pudo actualizar la suscripción.'
                        );
                      } finally {
                        setSubscribing(false);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-[7px] border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      task.isSubscribed
                        ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
                        : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                    }`}
                  >
                    {task.isSubscribed ? (
                      <BellOff className="w-3 h-3" />
                    ) : (
                      <Bell className="w-3 h-3" />
                    )}
                    <span className="tabular-nums">
                      {task.isSubscribed ? 'Siguiendo' : 'Seguir'} ({task.subscriberCount ?? 0})
                    </span>
                  </button>
                </div>

                <div className="space-y-3">
                  {projectTypes.length > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                          Tipo de elemento
                        </label>
                        <select
                          aria-label="Tipo de elemento de trabajo"
                          value={task.workItemTypeId ?? ''}
                          disabled={isViewer || busy}
                          onChange={(e) =>
                            void patchTask({
                              workItemTypeId: e.target.value || null,
                            })
                          }
                          className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 text-xs font-medium text-[var(--studio-ink)]"
                        >
                          {projectTypes.map((tp) => (
                            <option key={tp.typeId} value={tp.typeId}>
                              {tp.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                          Estimación (pts)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          aria-label="Puntos de estimación"
                          value={estimateDraft}
                          disabled={isViewer || busy}
                          onChange={(e) => setEstimateDraft(e.target.value)}
                          onBlur={() => {
                            const nextVal =
                              estimateDraft.trim() === ''
                                ? null
                                : Math.max(0, Math.min(100, Number(estimateDraft)));
                            if (nextVal !== (task.estimatePoints ?? null)) {
                              void patchTask({ estimatePoints: nextVal });
                            }
                          }}
                          placeholder="0-100"
                          className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 text-xs tabular-nums text-[var(--studio-ink)]"
                        />
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                      {boardColumns.length > 0 ? 'Columna / Estado' : 'Estado'}
                    </label>
                    {boardColumns.length > 0 && !task.parentTaskId ? (
                      <select
                        aria-label="Columna de la tarea"
                        value={task.columnId ?? ''}
                        disabled={isViewer || busy}
                        onChange={(e) =>
                          void patchTask({ columnId: e.target.value })
                        }
                        className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-xs font-medium text-[var(--studio-ink)]"
                      >
                        {boardColumns.map((col) => (
                          <option key={col.columnId} value={col.columnId}>
                            {col.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        aria-label="Estado de la tarea"
                        value={task.status}
                        disabled={isViewer || busy}
                        onChange={(e) =>
                          void patchTask({ status: e.target.value as TaskStatus })
                        }
                        className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-xs font-medium text-[var(--studio-ink)]"
                      >
                        {STATUS_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}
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
                      className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-xs font-medium text-[var(--studio-ink)]"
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
                      className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-xs text-[var(--studio-ink)]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                        Inicio
                      </label>
                      <input
                        type="date"
                        value={startDraft}
                        disabled={isViewer || busy}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStartDraft(val);
                          void patchTask({
                            startAt: val ? `${val}T09:00:00Z` : null,
                          });
                        }}
                        className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 text-[11px] text-[var(--studio-ink)] tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                        Límite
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
                        className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 text-[11px] text-[var(--studio-ink)] tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                {/* Etiquetas */}
                <div className="pt-3 border-t border-[var(--studio-border)] space-y-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--studio-muted)]">
                    <Tag className="h-3 w-3" />
                    Etiquetas
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {task.labels.map((lbl) => {
                      const catalogMatch = projectLabels.find(
                        (pl) => pl.name.toLowerCase() === lbl.toLowerCase()
                      );
                      return (
                        <span
                          key={lbl}
                          className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--studio-ink)]"
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{
                              backgroundColor: catalogMatch?.color ?? '#6E8B14',
                            }}
                          />
                          {lbl}
                          {!isViewer && (
                            <button
                              type="button"
                              onClick={() => void handleRemoveLabel(lbl)}
                              aria-label={`Quitar etiqueta ${lbl}`}
                              className="text-[var(--studio-muted)] hover:text-rose-500"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                    {!isViewer && (
                      <form onSubmit={handleAddLabel} className="inline-flex gap-1">
                        <input
                          type="text"
                          maxLength={TEXT_LIMITS.LABEL_NAME_MAX}
                          value={newLabelText}
                          onChange={(e) => setNewLabelText(e.target.value)}
                          placeholder="+ etiqueta"
                          className="w-24 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-0.5 text-[11px] text-[var(--studio-ink)]"
                        />
                      </form>
                    )}
                  </div>
                  {!isViewer && projectLabels.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {projectLabels
                        .filter(
                          (pl) =>
                            !task.labels.some(
                              (l) => l.toLowerCase() === pl.name.toLowerCase()
                            )
                        )
                        .map((pl) => (
                          <button
                            key={pl.labelId}
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void patchTask({
                                labels: [...task.labels, pl.name],
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-[5px] border border-dashed border-[var(--studio-border)] hover:border-[#6E8B14] px-1.5 py-0.5 text-[10.5px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: pl.color }}
                            />
                            + {pl.name}
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                {/* Responsables */}
                <div className="pt-3 border-t border-[var(--studio-border)] space-y-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--studio-muted)]">
                    <UserPlus className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                    Responsables ({task.assignees.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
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
                          className={`inline-flex items-center gap-1.5 rounded-full border pl-1 pr-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                            active
                              ? 'border-[#6E8B14] bg-[#B4D927]/20 text-[var(--studio-ink)] font-semibold'
                              : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                          }`}
                        >
                          <SittoUserAvatar
                            name={member.fullName || member.handle}
                            avatarUrl={member.avatarUrl}
                            size="xs"
                          />
                          {active && <Check className="w-2.5 h-2.5 text-[#6E8B14]" />}
                          <span className="font-[family-name:var(--font-sitto-mono)]">
                            @{member.handle}
                          </span>
                        </button>
                      );
                    })}
                    {projectMembers.length === 0 && (
                      <span className="text-[11px] text-[var(--studio-muted)]">
                        Sin miembros en este proyecto.
                      </span>
                    )}
                  </div>
                </div>

                {/* Propiedades Personalizadas del Tipo de Elemento */}
                {(() => {
                  const activeType = projectTypes.find(
                    (tp) => tp.typeId === task.workItemTypeId
                  );
                  const activeProps = (activeType?.properties ?? []).filter(
                    (p) => p.isActive
                  );
                  if (activeProps.length === 0) return null;
                  return (
                    <div className="pt-3 border-t border-[var(--studio-border)] space-y-2.5">
                      <p className="text-[11px] font-semibold text-[var(--studio-muted)]">
                        Propiedades de {activeType?.name}
                      </p>
                      {activeProps.map((prop) => {
                        const rawVal = customPropsDraft[prop.propKey];
                        const saveProp = (nextValue: unknown) => {
                          const updated = {
                            ...customPropsDraft,
                            [prop.propKey]: nextValue,
                          };
                          setCustomPropsDraft(updated);
                          void patchTask({ customProperties: updated });
                        };

                        return (
                          <div key={prop.propertyId} className="space-y-1">
                            <label className="block text-[11px] font-medium text-[var(--studio-body)]">
                              {prop.displayName}
                              {prop.isRequired ? ' *' : ''}
                            </label>
                            {prop.propertyType === 'SELECT' ? (
                              <select
                                value={String(rawVal ?? '')}
                                disabled={isViewer || busy}
                                onChange={(e) => saveProp(e.target.value || null)}
                                className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 text-xs text-[var(--studio-ink)]"
                              >
                                <option value="">Seleccionar...</option>
                                {prop.options.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : prop.propertyType === 'BOOLEAN' ? (
                              <button
                                type="button"
                                disabled={isViewer || busy}
                                onClick={() => saveProp(!Boolean(rawVal))}
                                className={`px-2.5 py-1 rounded-[7px] border text-[11.5px] font-medium cursor-pointer ${
                                  Boolean(rawVal)
                                    ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
                                    : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]'
                                }`}
                              >
                                {Boolean(rawVal) ? 'Sí' : 'No'}
                              </button>
                            ) : (
                              <input
                                type={
                                  prop.propertyType === 'NUMBER'
                                    ? 'number'
                                    : prop.propertyType === 'DATE'
                                    ? 'date'
                                    : prop.propertyType === 'URL'
                                    ? 'url'
                                    : 'text'
                                }
                                value={String(rawVal ?? '')}
                                disabled={isViewer || busy}
                                onChange={(e) =>
                                  setCustomPropsDraft((prev) => ({
                                    ...prev,
                                    [prop.propKey]: e.target.value,
                                  }))
                                }
                                onBlur={() => {
                                  const v = customPropsDraft[prop.propKey];
                                  saveProp(v === '' ? null : v);
                                }}
                                className="w-full h-8 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 text-xs text-[var(--studio-ink)]"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </aside>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
