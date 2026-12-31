'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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
  Minimize2,
  MoreHorizontal,
  Music,
  PanelRight,
  Paperclip,
  Plus,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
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
import { TaskForumSection } from './task-drawer/TaskForumSection';
import {
  TASK_PRIORITY_OPTIONS,
  TASK_STATUS_OPTIONS,
  TaskPropertiesInspector,
} from './task-drawer/TaskPropertiesInspector';

export type DrawerViewMode = 'PEEK' | 'MODAL' | 'FULL';
type MobileDrawerTab = 'SUMMARY' | 'PROPERTIES' | 'FORUM';
type ProgressiveSectionKey =
  | 'subtasks'
  | 'checklist'
  | 'attachments'
  | 'relations';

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

function formatDateInput(iso: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

function isSafeAttachmentUrl(url: string): boolean {
  const trimmed = url.trim();
  return (
    (trimmed.startsWith('/') && !trimmed.startsWith('//')) ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  );
}

const compactFieldCls =
  'w-full min-h-[42px] sm:min-h-[36px] rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[13.5px] sm:text-xs font-medium text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none disabled:opacity-70';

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
  const [mobileTab, setMobileTab] = useState<MobileDrawerTab>('SUMMARY');
  const [bottomTab, setBottomTab] = useState<'COMMENTS' | 'ACTIVITY'>(
    'COMMENTS'
  );
  const [openSections, setOpenSections] = useState<
    Record<ProgressiveSectionKey, boolean>
  >({
    subtasks: false,
    checklist: false,
    attachments: false,
    relations: false,
  });

  const [task, setTask] = useState<TaskDetailDto | null>(null);
  const [projectLabels, setProjectLabels] = useState<ProjectLabelDto[]>([]);
  const [projectTypes, setProjectTypes] = useState<WorkItemTypeDto[]>([]);
  const [relations, setRelations] = useState<TaskRelationDto[]>([]);
  const [activity, setActivity] = useState<TaskActivityDto[]>([]);
  const [peerCandidates, setPeerCandidates] = useState<TaskSummaryDto[]>([]);
  const [estimateDraft, setEstimateDraft] = useState('');
  const [customPropsDraft, setCustomPropsDraft] = useState<
    Record<string, unknown>
  >({});
  const [subscribing, setSubscribing] = useState(false);

  const [relTargetId, setRelTargetId] = useState('');
  const [relType, setRelType] = useState<TaskRelationType>('BLOCKS');

  const [loading, setLoading] = useState(false);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>(
    'idle'
  );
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
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [brokenPreviewIds, setBrokenPreviewIds] = useState<
    Record<string, boolean>
  >({});
  const attFileInputRef = useRef<HTMLInputElement | null>(null);
  const quickCommentFileRef = useRef<HTMLInputElement | null>(null);

  const [commentBody, setCommentBody] = useState('');
  const [replyTo, setReplyTo] = useState<{
    commentId: string;
    authorHandle: string;
  } | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [confirmDeleteTask, setConfirmDeleteTask] = useState(false);

  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const titleTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const subtasksSectionRef = useRef<HTMLDivElement | null>(null);
  const checklistSectionRef = useRef<HTMLDivElement | null>(null);
  const attachmentsSectionRef = useRef<HTMLDivElement | null>(null);
  const relationsSectionRef = useRef<HTMLDivElement | null>(null);

  const permissions = useMemo(() => computeProjectPermissions(myRole), [myRole]);
  const isViewer = !permissions.canMutateTasks;

  const projectTasksRef = useRef(projectTasks);
  projectTasksRef.current = projectTasks;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const loadedTaskIdRef = useRef<string | null>(null);

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearSaveTimer, [clearSaveTimer]);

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
    clearSaveTimer();
    setSaveState('idle');
    setConfirmDeleteTask(false);
    setHeaderMenuOpen(false);
    setReplyTo(null);
    setBottomTab('COMMENTS');
    setMobileTab('SUMMARY');
    setOpenSections({
      subtasks: false,
      checklist: false,
      attachments: false,
      relations: false,
    });
    setAttFile(null);
    if (taskId) {
      void loadTask();
    } else {
      loadedTaskIdRef.current = null;
      setTask(null);
      setRelations([]);
      setActivity([]);
    }
  }, [taskId, loadTask, clearSaveTimer]);

  // Auto-ajuste de altura para el título multilínea
  useEffect(() => {
    const el = titleTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [titleDraft, task?.taskId, mobileTab, viewMode]);

  useEffect(() => {
    if (!taskId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (headerMenuOpen) {
          setHeaderMenuOpen(false);
          setConfirmDeleteTask(false);
        } else {
          onCloseRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [taskId, headerMenuOpen]);

  useEffect(() => {
    if (!headerMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        headerMenuRef.current &&
        !headerMenuRef.current.contains(e.target as Node)
      ) {
        setHeaderMenuOpen(false);
        setConfirmDeleteTask(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [headerMenuOpen]);

  const patchTask = async (payload: Record<string, unknown>) => {
    if (!task || isViewer) return;
    clearSaveTimer();
    setBusy(true);
    setSaveState('saving');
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
      setEstimateDraft(
        t.estimatePoints !== null && t.estimatePoints !== undefined
          ? String(t.estimatePoints)
          : ''
      );
      setSaveState('saved');
      saveTimerRef.current = setTimeout(() => {
        setSaveState('idle');
      }, 2500);
      const actRes = await workspacesFetch<{ activity?: TaskActivityDto[] }>(
        `/api/v1/workspaces/tasks/${task.taskId}/activity?limit=50`
      ).catch(() => null);
      if (actRes?.data.activity) setActivity(actRes.data.activity);
      onTaskChanged();
    } catch (err) {
      setSaveState('idle');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la tarea.'
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleSubscribe = async () => {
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

  const handleToggleSubtaskDone = async (
    subId: string,
    currentStatus: TaskStatus
  ) => {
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
        setErrorMsg(
          'Selecciona un archivo o multimedia (máx. 4 MB) para adjuntar.'
        );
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
      setErrorMsg(
        'Solo se permiten enlaces http://, https:// o rutas internas (/...).'
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/tasks/${task.taskId}/attachments`,
        {
          method: 'POST',
          body: JSON.stringify({
            kind: attKind,
            title: cleanTitle,
            url: cleanUrl,
          }),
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

  const handleCopyCode = () => {
    if (!task?.code) return;
    void navigator.clipboard?.writeText(task.code);
    emitSittoToast({
      titulo: 'Código copiado',
      codigoReferencia: task.code,
      nivel: 'success',
    });
    setHeaderMenuOpen(false);
  };

  const handleCopyLink = () => {
    if (!task || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('task', task.taskId);
    void navigator.clipboard?.writeText(url.toString());
    emitSittoToast({
      titulo: 'Enlace copiado',
      codigoReferencia: task.code,
      nivel: 'success',
    });
    setHeaderMenuOpen(false);
  };

  const openProgressiveSection = (key: ProgressiveSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: true }));
    const refMap: Record<
      ProgressiveSectionKey,
      React.RefObject<HTMLDivElement | null>
    > = {
      subtasks: subtasksSectionRef,
      checklist: checklistSectionRef,
      attachments: attachmentsSectionRef,
      relations: relationsSectionRef,
    };
    requestAnimationFrame(() => {
      refMap[key].current?.scrollIntoView?.({
        behavior: 'smooth',
        block: 'nearest',
      });
    });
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
  const showSubtasksSection =
    Boolean(task && !task.parentTaskId) &&
    ((task?.subtasks.length ?? 0) > 0 || openSections.subtasks);
  const showChecklistSection =
    (task?.checklist.length ?? 0) > 0 || openSections.checklist;
  const showAttachmentsSection =
    (task?.attachments.length ?? 0) > 0 || openSections.attachments;
  const showRelationsSection =
    relations.length > 0 || openSections.relations;

  const overlayLayoutCls =
    viewMode === 'MODAL'
      ? 'items-stretch justify-stretch p-0 sm:items-center sm:justify-center sm:p-4'
      : viewMode === 'FULL'
        ? 'items-stretch justify-stretch p-0'
        : 'items-stretch justify-end p-0';

  const containerCls =
    viewMode === 'MODAL'
      ? 'h-[100dvh] w-full sm:h-[88dvh] sm:max-w-[1080px] sm:rounded-[14px] sm:border sm:border-[var(--studio-border)]'
      : viewMode === 'FULL'
        ? 'h-[100dvh] w-full border-0'
        : 'h-[100dvh] w-full sm:max-w-[940px] sm:border-l sm:border-[var(--studio-border)]';

  const commentsCount = task ? task.commentsTotalCount ?? task.comments.length : 0;

  return (
    <div
      className={`fixed inset-0 z-50 flex bg-black/60 backdrop-blur-[2px] ${overlayLayoutCls}`}
      role="dialog"
      aria-modal="true"
      aria-label="Detalle y foro de tarea"
      onClick={onClose}
    >
      <div
        className={`studio-card overflow-y-auto overflow-x-hidden shadow-2xl flex flex-col ${containerCls}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera limpia y ergonómica */}
        <header className="sticky top-0 z-20 flex h-[56px] shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-[var(--studio-border)] bg-[var(--studio-rail)] px-3.5 sm:px-5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center rounded-[6px] border border-[#6E8B14]/40 bg-[#B4D927]/15 px-2.5 py-0.5 font-[family-name:var(--font-sitto-mono)] text-[11px] font-bold tracking-wide text-[#495F08] dark:text-[#CBE766] tabular-nums shrink-0">
              {task?.code ?? 'TAREA'}
            </span>
            {task?.projectName && (
              <span className="truncate text-xs font-medium text-[var(--studio-muted)]">
                {task.projectName}
              </span>
            )}
            {isViewer && (
              <span className="rounded-md border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--studio-muted)] shrink-0">
                Solo lectura
              </span>
            )}
            {saveState !== 'idle' && (
              <span
                aria-live="polite"
                className={`hidden xs:inline-flex sm:inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium shrink-0 ${
                  saveState === 'saving'
                    ? 'text-[var(--studio-muted)]'
                    : 'text-[#495F08] dark:text-[#CBE766]'
                }`}
              >
                {saveState === 'saved' && <Check className="h-3 w-3" />}
                {saveState === 'saving' ? 'Guardando...' : 'Guardado'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Cambio de vista solo en escritorio */}
            <div className="hidden lg:inline-flex items-center rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-0.5">
              <button
                type="button"
                aria-label="Modo panel lateral (940px)"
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

            {/* Menú de acciones secundarias (⋯) */}
            {task && (
              <div ref={headerMenuRef} className="relative">
                <button
                  type="button"
                  aria-label="Más acciones"
                  aria-expanded={headerMenuOpen}
                  onClick={() => {
                    setHeaderMenuOpen((prev) => !prev);
                    setConfirmDeleteTask(false);
                  }}
                  className="inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>

                {headerMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-56 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-1.5 shadow-xl z-30 space-y-1">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="w-full min-h-[40px] sm:min-h-[34px] flex items-center gap-2 rounded-[7px] px-2.5 text-xs font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                      <span>Copiar código ({task.code})</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="w-full min-h-[40px] sm:min-h-[34px] flex items-center gap-2 rounded-[7px] px-2.5 text-xs font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
                    >
                      <Share2 className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                      <span>Copiar enlace</span>
                    </button>
                    <button
                      type="button"
                      disabled={subscribing}
                      onClick={() => {
                        void toggleSubscribe();
                        setHeaderMenuOpen(false);
                      }}
                      className="w-full min-h-[40px] sm:min-h-[34px] flex items-center gap-2 rounded-[7px] px-2.5 text-xs font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer disabled:opacity-50"
                    >
                      {task.isSubscribed ? (
                        <BellOff className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                      ) : (
                        <Bell className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                      )}
                      <span>
                        {task.isSubscribed
                          ? 'Dejar de seguir'
                          : 'Seguir actualizaciones'}
                      </span>
                    </button>
                    {canDeleteTask && (
                      <div className="pt-1 border-t border-[var(--studio-border)]">
                        {confirmDeleteTask ? (
                          <div className="space-y-1 p-1">
                            <p className="text-[11px] font-medium text-[#B42318] dark:text-rose-300 px-1">
                              ¿Eliminar esta tarea definitivamente?
                            </p>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteTask()}
                                className="flex-1 min-h-[36px] rounded-[7px] bg-rose-600 px-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTask(false)}
                                className="min-h-[36px] rounded-[7px] border border-[var(--studio-border)] px-2.5 text-xs font-medium text-[var(--studio-ink)] cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteTask(true)}
                            className="w-full min-h-[40px] sm:min-h-[34px] flex items-center gap-2 rounded-[7px] px-2.5 text-xs font-medium text-[#B42318] dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Eliminar tarea</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar detalle"
              className="inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Barra rápida móvil (< 1024px) */}
        {task && (
          <div className="lg:hidden border-b border-[var(--studio-border)] bg-[var(--studio-rail)] px-3.5 py-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                  {boardColumns.length > 0 && !task.parentTaskId
                    ? 'Columna'
                    : 'Estado'}
                </label>
                {boardColumns.length > 0 && !task.parentTaskId ? (
                  <select
                    aria-label="Columna móvil de la tarea"
                    value={task.columnId ?? ''}
                    disabled={isViewer || busy}
                    onChange={(e) => void patchTask({ columnId: e.target.value })}
                    className="w-full min-h-[42px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[13.5px] font-medium text-[var(--studio-ink)]"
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
                    className="w-full min-h-[42px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[13.5px] font-medium text-[var(--studio-ink)]"
                  >
                    {TASK_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                  Prioridad
                </label>
                <select
                  aria-label="Prioridad móvil de la tarea"
                  value={task.priority}
                  disabled={isViewer || busy}
                  onChange={(e) =>
                    void patchTask({ priority: e.target.value as TaskPriority })
                  }
                  className="w-full min-h-[42px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[13.5px] font-medium text-[var(--studio-ink)]"
                >
                  {TASK_PRIORITY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Pestañas fijas en móvil (< 1024px) */}
        {task && (
          <nav
            aria-label="Secciones de la tarea en móvil"
            className="lg:hidden sticky top-[56px] z-10 grid grid-cols-3 gap-1 border-b border-[var(--studio-border)] bg-[var(--studio-rail)] px-3.5"
          >
            {(
              [
                { id: 'SUMMARY', label: 'Resumen', count: null },
                {
                  id: 'PROPERTIES',
                  label: 'Propiedades',
                  count: task.assignees.length + task.labels.length,
                },
                { id: 'FORUM', label: 'Foro', count: commentsCount },
              ] as const
            ).map((tabItem) => {
              const active = mobileTab === tabItem.id;
              return (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setMobileTab(tabItem.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 border-b-2 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'border-[#6E8B14] text-[#495F08] dark:text-[#CBE766]'
                      : 'border-transparent text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                  }`}
                >
                  <span>{tabItem.label}</span>
                  {tabItem.count !== null && tabItem.count > 0 && (
                    <span className="rounded-full bg-[var(--studio-elevated)] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[var(--studio-ink)]">
                      {tabItem.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}

        <div className="p-3.5 sm:p-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] space-y-5 flex-1">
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
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_292px] gap-6 items-start">
              {/* Columna Principal: Resumen (+ Foro en escritorio) */}
              <div
                className={
                  mobileTab === 'SUMMARY'
                    ? 'space-y-5 min-w-0'
                    : 'hidden lg:block space-y-5 min-w-0'
                }
              >
                <div className="space-y-3">
                  {task.parentTask && (
                    <button
                      type="button"
                      onClick={() => onSelectTask?.(task.parentTask!.taskId)}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:border-[#6E8B14] cursor-pointer"
                    >
                      <ArrowLeft className="h-3 w-3 shrink-0" />
                      <span className="truncate">
                        Subtarea de {task.parentTask.code} ·{' '}
                        {task.parentTask.title}
                      </span>
                    </button>
                  )}

                  {/* Título multilínea auto-ajustable */}
                  <textarea
                    ref={titleTextareaRef}
                    rows={1}
                    maxLength={TEXT_LIMITS.TASK_TITLE_MAX}
                    value={titleDraft}
                    disabled={isViewer || busy}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                    }}
                    onBlur={() => {
                      if (
                        titleDraft.trim() &&
                        titleDraft.trim() !== task.title
                      ) {
                        void patchTask({ title: titleDraft.trim() });
                      }
                    }}
                    aria-label="Título de la tarea"
                    className="w-full resize-none overflow-hidden rounded-[10px] border border-transparent hover:border-[var(--studio-border)] focus:border-[#6E8B14] bg-transparent hover:bg-[var(--studio-elevated)]/40 focus:bg-[var(--studio-elevated)] px-2.5 py-1.5 text-[18px] sm:text-[20px] font-bold leading-snug tracking-[-0.025em] text-[var(--studio-ink)] focus:outline-none disabled:opacity-70 transition-colors"
                  />

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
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
                      className="w-full rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2.5 text-[14px] sm:text-xs leading-relaxed text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none"
                    />
                    {!isViewer && descDraft !== task.description && (
                      <div className="mt-2 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDescDraft(task.description)}
                          className="min-h-[38px] sm:min-h-[32px] rounded-lg border border-[var(--studio-border)] px-3 py-1 text-xs font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void patchTask({ description: descDraft })
                          }
                          className="min-h-[38px] sm:min-h-[32px] rounded-lg bg-[#6E8B14] px-3.5 py-1 text-xs font-semibold text-white hover:bg-[#556D10] cursor-pointer disabled:opacity-50"
                        >
                          Guardar descripción
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Barra de divulgación progresiva: solo expande secciones al solicitarlas */}
                {!isViewer && (
                  <div className="flex flex-wrap items-center gap-2">
                    {!task.parentTaskId && !showSubtasksSection && (
                      <button
                        type="button"
                        onClick={() => openProgressiveSection('subtasks')}
                        className="min-h-[38px] sm:min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-medium text-[var(--studio-ink)] cursor-pointer"
                      >
                        <GitBranch className="h-3.5 w-3.5 text-[#6E8B14]" />
                        <span>+ Subtarea</span>
                      </button>
                    )}
                    {!showChecklistSection && (
                      <button
                        type="button"
                        onClick={() => openProgressiveSection('checklist')}
                        className="min-h-[38px] sm:min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-medium text-[var(--studio-ink)] cursor-pointer"
                      >
                        <CheckSquare className="h-3.5 w-3.5 text-[#6E8B14]" />
                        <span>+ Checklist</span>
                      </button>
                    )}
                    {!showAttachmentsSection && (
                      <button
                        type="button"
                        onClick={() => openProgressiveSection('attachments')}
                        className="min-h-[38px] sm:min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-medium text-[var(--studio-ink)] cursor-pointer"
                      >
                        <Paperclip className="h-3.5 w-3.5 text-[#6E8B14]" />
                        <span>+ Adjunto</span>
                      </button>
                    )}
                    {!showRelationsSection && (
                      <button
                        type="button"
                        onClick={() => openProgressiveSection('relations')}
                        className="min-h-[38px] sm:min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-medium text-[var(--studio-ink)] cursor-pointer"
                      >
                        <Link2 className="h-3.5 w-3.5 text-[#6E8B14]" />
                        <span>+ Relación</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Subtareas (visible cuando tiene ítems o se abre desde barra rápida) */}
                {showSubtasksSection && (
                  <div
                    ref={subtasksSectionRef}
                    className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3.5 sm:p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                        <GitBranch className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                        Subtareas
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
                          {task.subtaskDoneCount}/{task.subtaskCount}
                        </span>
                        {task.subtasks.length === 0 && (
                          <button
                            type="button"
                            aria-label="Ocultar sección de subtareas"
                            onClick={() =>
                              setOpenSections((p) => ({ ...p, subtasks: false }))
                            }
                            className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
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
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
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
                                className="h-5 w-5 sm:h-4 sm:w-4 shrink-0 accent-[#6E8B14] cursor-pointer"
                              />
                              <button
                                type="button"
                                onClick={() => onSelectTask?.(sub.taskId)}
                                className={`min-h-[36px] sm:min-h-0 text-left text-xs truncate hover:text-[#495F08] dark:hover:text-[#CBE766] cursor-pointer ${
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
                      <form onSubmit={handleCreateSubtask} className="space-y-2 pt-1">
                        <input
                          type="text"
                          value={newSubTitle}
                          onChange={(e) => setNewSubTitle(e.target.value)}
                          placeholder="Nueva subtarea entregable..."
                          aria-label="Título de nueva subtarea"
                          className={compactFieldCls}
                        />
                        <div className="grid grid-cols-2 sm:grid-cols-[140px_164px_auto] gap-2">
                          <select
                            aria-label="Prioridad subtarea"
                            value={newSubPriority}
                            onChange={(e) =>
                              setNewSubPriority(e.target.value as TaskPriority)
                            }
                            className={compactFieldCls}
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
                            className={`${compactFieldCls} tabular-nums`}
                          />
                          <button
                            type="submit"
                            disabled={busy || !newSubTitle.trim()}
                            className="col-span-2 sm:col-span-1 min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg bg-[#243016] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1b2410] disabled:opacity-50 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Crear</span>
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* Checklist operativo */}
                {showChecklistSection && (
                  <div
                    ref={checklistSectionRef}
                    className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3.5 sm:p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                        <CheckSquare className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                        Checklist operativo
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
                          {checklistDone}/{task.checklist.length}
                        </span>
                        {task.checklist.length === 0 && (
                          <button
                            type="button"
                            aria-label="Ocultar sección de checklist"
                            onClick={() =>
                              setOpenSections((p) => ({
                                ...p,
                                checklist: false,
                              }))
                            }
                            className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {task.checklist.length > 0 && (
                      <div className="space-y-1.5">
                        {task.checklist.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2"
                          >
                            <label className="flex items-center gap-2.5 text-xs text-[var(--studio-ink)] cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={item.done}
                                disabled={isViewer || busy}
                                onChange={() =>
                                  void handleToggleChecklistItem(item.id)
                                }
                                className="h-5 w-5 sm:h-4 sm:w-4 shrink-0 accent-[#6E8B14] cursor-pointer"
                              />
                              <span
                                className={`break-words ${
                                  item.done
                                    ? 'line-through text-[var(--studio-muted)]'
                                    : ''
                                }`}
                              >
                                {item.text}
                              </span>
                            </label>
                            {!isViewer && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleRemoveChecklistItem(item.id)
                                }
                                aria-label="Quitar ítem"
                                className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {!isViewer && (
                      <form
                        onSubmit={handleAddChecklistItem}
                        className="flex flex-col sm:flex-row gap-2"
                      >
                        <input
                          type="text"
                          value={newCheckText}
                          onChange={(e) => setNewCheckText(e.target.value)}
                          placeholder="Agregar paso de verificación..."
                          aria-label="Nuevo paso de checklist"
                          className={`${compactFieldCls} flex-1 min-w-0`}
                        />
                        <button
                          type="submit"
                          disabled={busy || !newCheckText.trim()}
                          className="min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg bg-[#243016] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1b2410] disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Agregar</span>
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* Recursos y enlaces */}
                {showAttachmentsSection && (
                  <div
                    ref={attachmentsSectionRef}
                    className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3.5 sm:p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                        <Paperclip className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                        <span className="tabular-nums">
                          Recursos y enlaces ({task.attachments.length})
                        </span>
                      </span>
                      {task.attachments.length === 0 && (
                        <button
                          type="button"
                          aria-label="Ocultar sección de adjuntos"
                          onClick={() =>
                            setOpenSections((p) => ({
                              ...p,
                              attachments: false,
                            }))
                          }
                          className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {task.attachments.length > 0 && (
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
                              className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2.5 space-y-2"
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
                                        ? ` · de ${formatCompactFileSize(
                                            att.originalSizeBytes
                                          )}`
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
                                          void handleDeleteAttachment(
                                            att.attachmentId
                                          )
                                        }
                                        className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                                        aria-label="Eliminar adjunto"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                </div>
                              </div>

                              {isImageBinary &&
                                inlineUrl &&
                                (brokenPreviewIds[att.attachmentId] ? (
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
                                ))}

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
                    )}

                    {!isViewer && (
                      <div className="space-y-2.5 pt-1">
                        <div className="inline-flex rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5">
                          <button
                            type="button"
                            onClick={() => setAttMode('FILE')}
                            className={`min-h-[36px] sm:min-h-[28px] inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs sm:text-[11px] font-semibold cursor-pointer ${
                              attMode === 'FILE'
                                ? 'bg-[#6E8B14] text-white'
                                : 'text-[var(--studio-muted)]'
                            }`}
                          >
                            <Upload className="h-3 w-3" />
                            <span>Subir archivo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAttMode('LINK')}
                            className={`min-h-[36px] sm:min-h-[28px] rounded-md px-3 py-1 text-xs sm:text-[11px] font-semibold cursor-pointer ${
                              attMode === 'LINK'
                                ? 'bg-[#6E8B14] text-white'
                                : 'text-[var(--studio-muted)]'
                            }`}
                          >
                            Enlace externo
                          </button>
                        </div>

                        <form onSubmit={handleAddAttachment} className="space-y-2">
                          {attMode === 'LINK' ? (
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                              <select
                                aria-label="Tipo de recurso"
                                value={attKind}
                                onChange={(e) =>
                                  setAttKind(e.target.value as AttachmentKind)
                                }
                                className={`${compactFieldCls} sm:col-span-3`}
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
                                aria-label="Título del recurso"
                                className={`${compactFieldCls} sm:col-span-4`}
                              />
                              <input
                                type="text"
                                value={attUrl}
                                onChange={(e) => setAttUrl(e.target.value)}
                                placeholder="https://..."
                                aria-label="URL del recurso"
                                className={`${compactFieldCls} sm:col-span-3`}
                              />
                              <button
                                type="submit"
                                disabled={busy}
                                className="sm:col-span-2 min-h-[44px] sm:min-h-[36px] rounded-lg bg-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50 cursor-pointer"
                              >
                                Adjuntar
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div
                                onDragOver={(e) => {
                                  e.preventDefault();
                                  setIsDraggingFile(true);
                                }}
                                onDragLeave={() => setIsDraggingFile(false)}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  setIsDraggingFile(false);
                                  const dropped = e.dataTransfer.files?.[0];
                                  if (dropped) setAttFile(dropped);
                                }}
                                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2.5 transition-colors ${
                                  isDraggingFile
                                    ? 'border-[#6E8B14] bg-[#B4D927]/10'
                                    : 'border-[var(--studio-border)] bg-[var(--studio-surface)]'
                                }`}
                              >
                                <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                                  <Upload className="h-4 w-4 shrink-0 text-[#6E8B14]" />
                                  <span className="text-xs text-[var(--studio-ink)] truncate">
                                    {attFile
                                      ? `${attFile.name} (${formatCompactFileSize(
                                          attFile.size
                                        )})`
                                      : 'Elegir o arrastrar archivo / imagen (máx. 4 MB)'}
                                  </span>
                                  <input
                                    ref={attFileInputRef}
                                    type="file"
                                    aria-label="Seleccionar archivo adjunto"
                                    accept="image/*,video/mp4,video/webm,audio/*,.pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.zip"
                                    onChange={(e) =>
                                      setAttFile(e.target.files?.[0] ?? null)
                                    }
                                    className="sr-only"
                                  />
                                </label>
                                {attFile && (
                                  <button
                                    type="button"
                                    aria-label="Quitar archivo seleccionado"
                                    onClick={() => {
                                      setAttFile(null);
                                      if (attFileInputRef.current) {
                                        attFileInputRef.current.value = '';
                                      }
                                    }}
                                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  value={attTitle}
                                  onChange={(e) => setAttTitle(e.target.value)}
                                  placeholder="Título opcional"
                                  aria-label="Título opcional del archivo"
                                  className={`${compactFieldCls} flex-1 min-w-0`}
                                />
                                <button
                                  type="submit"
                                  disabled={busy || !attFile}
                                  className="min-h-[44px] sm:min-h-[36px] rounded-lg bg-[#6E8B14] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50 cursor-pointer shrink-0"
                                >
                                  {busy ? 'Subiendo...' : 'Adjuntar'}
                                </button>
                              </div>
                            </div>
                          )}
                        </form>
                      </div>
                    )}
                  </div>
                )}

                {/* Relaciones entre tareas */}
                {showRelationsSection && (
                  <div
                    ref={relationsSectionRef}
                    className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3.5 sm:p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                        <Link2 className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                        <span className="tabular-nums">
                          Relaciones y Dependencias ({relations.length})
                        </span>
                      </span>
                      {relations.length === 0 && (
                        <button
                          type="button"
                          aria-label="Ocultar sección de relaciones"
                          onClick={() =>
                            setOpenSections((p) => ({ ...p, relations: false }))
                          }
                          className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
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
                                onClick={() =>
                                  onSelectTask?.(rel.peerTask.taskId)
                                }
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
                                  className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-rose-500 shrink-0 cursor-pointer"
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
                        className="grid grid-cols-1 sm:grid-cols-[150px_minmax(0,1fr)_auto] gap-2"
                      >
                        <select
                          aria-label="Tipo de relación"
                          value={relType}
                          onChange={(e) =>
                            setRelType(e.target.value as TaskRelationType)
                          }
                          className={compactFieldCls}
                        >
                          <option value="BLOCKS">Bloquea a</option>
                          <option value="RELATES_TO">Relacionada con</option>
                          <option value="DUPLICATE_OF">Duplicada de</option>
                        </select>
                        <select
                          aria-label="Tarea destino"
                          value={relTargetId}
                          onChange={(e) => setRelTargetId(e.target.value)}
                          className={compactFieldCls}
                        >
                          <option value="">
                            Seleccionar tarea del proyecto...
                          </option>
                          {peerCandidates.map((cand) => (
                            <option key={cand.taskId} value={cand.taskId}>
                              [{cand.code}] {cand.title}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          disabled={busy || !relTargetId}
                          className="min-h-[44px] sm:min-h-[36px] rounded-lg bg-[#6E8B14] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50 cursor-pointer"
                        >
                          Vincular
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* Foro y Actividad en escritorio (>= 1024px) */}
                <div className="hidden lg:block">
                  <TaskForumSection
                    task={task}
                    activity={activity}
                    threadedComments={threadedComments}
                    bottomTab={bottomTab}
                    setBottomTab={setBottomTab}
                    isViewer={isViewer}
                    busy={busy}
                    loadingMoreComments={loadingMoreComments}
                    commentBody={commentBody}
                    setCommentBody={setCommentBody}
                    replyTo={replyTo}
                    setReplyTo={setReplyTo}
                    quickCommentFileRef={quickCommentFileRef}
                    onPostComment={handlePostComment}
                    onLoadMoreComments={handleLoadMoreComments}
                    onUploadQuickFile={(f) => uploadBinaryAttachment(f)}
                  />
                </div>
              </div>

              {/* Pestaña móvil: Propiedades (< 1024px) */}
              {mobileTab === 'PROPERTIES' && (
                <div className="lg:hidden min-w-0">
                  <TaskPropertiesInspector
                    task={task}
                    boardColumns={boardColumns}
                    projectTypes={projectTypes}
                    projectLabels={projectLabels}
                    projectMembers={projectMembers}
                    isViewer={isViewer}
                    busy={busy}
                    subscribing={subscribing}
                    areaDraft={areaDraft}
                    setAreaDraft={setAreaDraft}
                    startDraft={startDraft}
                    setStartDraft={setStartDraft}
                    dueDraft={dueDraft}
                    setDueDraft={setDueDraft}
                    estimateDraft={estimateDraft}
                    setEstimateDraft={setEstimateDraft}
                    customPropsDraft={customPropsDraft}
                    setCustomPropsDraft={setCustomPropsDraft}
                    newLabelText={newLabelText}
                    setNewLabelText={setNewLabelText}
                    onPatchTask={patchTask}
                    onToggleSubscribe={toggleSubscribe}
                    onToggleAssignee={toggleAssignee}
                    onAddLabel={handleAddLabel}
                    onRemoveLabel={handleRemoveLabel}
                    hideQuickFieldsOnMobile
                  />
                </div>
              )}

              {/* Pestaña móvil: Foro (< 1024px) con compositor fijo */}
              {mobileTab === 'FORUM' && (
                <div className="lg:hidden min-w-0">
                  <TaskForumSection
                    task={task}
                    activity={activity}
                    threadedComments={threadedComments}
                    bottomTab={bottomTab}
                    setBottomTab={setBottomTab}
                    isViewer={isViewer}
                    busy={busy}
                    loadingMoreComments={loadingMoreComments}
                    commentBody={commentBody}
                    setCommentBody={setCommentBody}
                    replyTo={replyTo}
                    setReplyTo={setReplyTo}
                    quickCommentFileRef={quickCommentFileRef}
                    onPostComment={handlePostComment}
                    onLoadMoreComments={handleLoadMoreComments}
                    onUploadQuickFile={(f) => uploadBinaryAttachment(f)}
                    stickyMobileComposer
                  />
                </div>
              )}

              {/* Inspector Rail de Propiedades en escritorio (>= 1024px) */}
              <aside className="hidden lg:block lg:sticky lg:top-16 min-w-0">
                <TaskPropertiesInspector
                  task={task}
                  boardColumns={boardColumns}
                  projectTypes={projectTypes}
                  projectLabels={projectLabels}
                  projectMembers={projectMembers}
                  isViewer={isViewer}
                  busy={busy}
                  subscribing={subscribing}
                  areaDraft={areaDraft}
                  setAreaDraft={setAreaDraft}
                  startDraft={startDraft}
                  setStartDraft={setStartDraft}
                  dueDraft={dueDraft}
                  setDueDraft={setDueDraft}
                  estimateDraft={estimateDraft}
                  setEstimateDraft={setEstimateDraft}
                  customPropsDraft={customPropsDraft}
                  setCustomPropsDraft={setCustomPropsDraft}
                  newLabelText={newLabelText}
                  setNewLabelText={setNewLabelText}
                  onPatchTask={patchTask}
                  onToggleSubscribe={toggleSubscribe}
                  onToggleAssignee={toggleAssignee}
                  onAddLabel={handleAddLabel}
                  onRemoveLabel={handleRemoveLabel}
                />
              </aside>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
