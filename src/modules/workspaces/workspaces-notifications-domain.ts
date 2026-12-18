export type WorkspaceNotificationEventType =
  | 'TASK_ASSIGNED'
  | 'TASK_COMMENT'
  | 'PROJECT_ADDED'
  | 'WORKSPACE_ADDED';

export interface WorkspaceNotificationDto {
  notificationId: string;
  eventType: WorkspaceNotificationEventType;
  title: string;
  body: string;
  actorAccountId: string | null;
  actorName: string;
  actorHandle: string;
  targetUrl: string;
  projectId: string | null;
  taskId: string | null;
  orgId: string | null;
  readAt: string | null;
  createdAt: string;
}

export function buildWorkspaceNotificationUrl(params: {
  eventType: WorkspaceNotificationEventType;
  projectId?: string | null;
  taskId?: string | null;
}): string {
  if (params.projectId && params.taskId) {
    return `/workspaces?seccion=PROYECTOS&projectId=${encodeURIComponent(
      params.projectId
    )}&taskId=${encodeURIComponent(params.taskId)}`;
  }
  if (params.projectId) {
    return `/workspaces?seccion=PROYECTOS&projectId=${encodeURIComponent(
      params.projectId
    )}`;
  }
  if (params.eventType === 'WORKSPACE_ADDED') {
    return '/workspaces';
  }
  return '/workspaces';
}

export function filterNotificationRecipients(
  candidateAccountIds: Array<string | null | undefined>,
  actorAccountId?: string | null
): string[] {
  const seen = new Set<string>();
  const actor = actorAccountId ? String(actorAccountId).trim().toLowerCase() : '';
  const result: string[] = [];
  for (const raw of candidateAccountIds) {
    const id = raw ? String(raw).trim() : '';
    if (!id) continue;
    if (actor && id.toLowerCase() === actor) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(id);
  }
  return result;
}

export function getWorkspaceNotificationEventLabel(
  eventType: WorkspaceNotificationEventType
): string {
  switch (eventType) {
    case 'TASK_ASSIGNED':
      return 'Tarea asignada';
    case 'TASK_COMMENT':
      return 'Nuevo comentario';
    case 'PROJECT_ADDED':
      return 'Nuevo proyecto';
    case 'WORKSPACE_ADDED':
      return 'Nuevo workspace';
  }
}
