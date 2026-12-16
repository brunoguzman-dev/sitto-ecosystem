// ============================================================================
// SITTO WORKSPACES — DOMINIO PURO DE ROLES, WIP, CARGA Y ADJUNTOS SEGUROS
// Sin dependencia de `pg` para pruebas unitarias determinísticas.
// ============================================================================

export type ProjectStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
export type ProjectVisibility = 'PRIVATE' | 'TEAM' | 'ORGANIZATION';
export type ProjectRole =
  | 'ADMIN'
  | 'LEAD'
  | 'EDITOR'
  | 'COLLABORATOR'
  | 'MEMBER'
  | 'VIEWER';
export type TeamAccessRole = 'ADMIN' | 'EDITOR' | 'COLLABORATOR' | 'VIEWER';
export type TeamMemberRole = 'ADMIN' | 'LEAD' | 'MEMBER';
export type WorkModality = 'OFICINA' | 'REMOTO' | 'COWORKING' | 'HIBRIDO';
export type TaskStatus =
  | 'BACKLOG'
  | 'TODO'
  | 'IN_PROGRESS'
  | 'IN_REVIEW'
  | 'BLOCKED'
  | 'DONE';
export type TaskPriority = 'URGENT' | 'HIGH' | 'MEDIUM' | 'LOW';
export type AttachmentKind = 'LINK' | 'FILE' | 'IMAGE';
export type WipMode = 'WARN' | 'STRICT';
export type DueFilter = 'ALL' | 'OVERDUE' | 'TODAY' | 'THIS_WEEK' | 'NO_DUE_DATE';
export type WorkloadLevel = 'AVAILABLE' | 'BALANCED' | 'HIGH' | 'OVERLOADED';
export type StateGroup =
  | 'BACKLOG'
  | 'UNSTARTED'
  | 'STARTED'
  | 'COMPLETED'
  | 'CANCELLED';
export type TaskRelationType = 'BLOCKS' | 'RELATES_TO' | 'DUPLICATE_OF';
export type TaskActivityVerb =
  | 'CREATED'
  | 'UPDATED'
  | 'MOVED'
  | 'ASSIGNED'
  | 'UNASSIGNED'
  | 'COMMENTED'
  | 'ATTACHED'
  | 'LINKED'
  | 'ARCHIVED';

export const SORT_ORDER_GAP = 65535;
export const MIN_SORT_ORDER_GAP = 0.001;

export function mapStatusToStateGroup(status: TaskStatus): StateGroup {
  switch (status) {
    case 'BACKLOG':
      return 'BACKLOG';
    case 'TODO':
      return 'UNSTARTED';
    case 'IN_PROGRESS':
    case 'IN_REVIEW':
    case 'BLOCKED':
      return 'STARTED';
    case 'DONE':
      return 'COMPLETED';
  }
}

export function computeStateGroupProgress(counts: {
  backlog: number;
  unstarted: number;
  started: number;
  completed: number;
  cancelled: number;
}): number {
  const activeTotal =
    Math.max(0, counts.backlog) +
    Math.max(0, counts.unstarted) +
    Math.max(0, counts.started) +
    Math.max(0, counts.completed);
  if (activeTotal <= 0) return 0;
  return Math.min(100, Math.round((Math.max(0, counts.completed) / activeTotal) * 100));
}

export function computeMidpointSortOrder(
  prevSort: number | null,
  nextSort: number | null
): { sortOrder: number; needsRebalance: boolean } {
  if (prevSort !== null && nextSort !== null) {
    const mid = (prevSort + nextSort) / 2;
    const gap = Math.abs(nextSort - prevSort);
    const needsRebalance =
      gap < MIN_SORT_ORDER_GAP || mid === prevSort || mid === nextSort || !Number.isFinite(mid);
    return { sortOrder: mid, needsRebalance };
  }
  if (prevSort !== null) {
    return { sortOrder: prevSort + SORT_ORDER_GAP, needsRebalance: false };
  }
  if (nextSort !== null) {
    const candidate = nextSort > 1 ? nextSort / 2 : nextSort - SORT_ORDER_GAP;
    const gap = Math.abs(nextSort - candidate);
    return {
      sortOrder: candidate,
      needsRebalance: gap < MIN_SORT_ORDER_GAP || candidate === nextSort,
    };
  }
  return { sortOrder: SORT_ORDER_GAP, needsRebalance: false };
}

export interface ProjectPermissionsDto {
  canView: boolean;
  canManageProject: boolean;
  canManageMembersAndTeams: boolean;
  canManageBoards: boolean;
  canMutateTasks: boolean;
  canDeleteAnyTask: boolean;
}

export interface ProjectMilestoneDto {
  id: string;
  title: string;
  dueDate: string | null;
  done: boolean;
}

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB (límite seguro Vercel)

const PROJECT_ROLE_RANK: Record<ProjectRole, number> = {
  ADMIN: 4,
  LEAD: 4,
  EDITOR: 3,
  COLLABORATOR: 2,
  MEMBER: 2,
  VIEWER: 1,
};

export function projectRoleRank(role: ProjectRole | null | undefined): number {
  if (!role) return 0;
  return PROJECT_ROLE_RANK[role] ?? 0;
}

export function isAdminOrLeadRole(role: ProjectRole | null | undefined): boolean {
  return role === 'ADMIN' || role === 'LEAD';
}

export function resolveEffectiveProjectRole(
  directRole: ProjectRole | null | undefined,
  teamAccessRoles: Array<TeamAccessRole | ProjectRole>,
  hasOrgVisibilityAccess: boolean
): ProjectRole | null {
  let best: ProjectRole | null = directRole ?? null;
  let bestRank = projectRoleRank(best);

  for (const role of teamAccessRoles) {
    const r = projectRoleRank(role);
    if (r > bestRank) {
      best = role;
      bestRank = r;
    }
  }

  if (!best && hasOrgVisibilityAccess) {
    return 'VIEWER';
  }

  return best;
}

export function computeProjectPermissions(
  role: ProjectRole | null | undefined
): ProjectPermissionsDto {
  if (!role) {
    return {
      canView: false,
      canManageProject: false,
      canManageMembersAndTeams: false,
      canManageBoards: false,
      canMutateTasks: false,
      canDeleteAnyTask: false,
    };
  }

  if (role === 'ADMIN' || role === 'LEAD') {
    return {
      canView: true,
      canManageProject: true,
      canManageMembersAndTeams: true,
      canManageBoards: true,
      canMutateTasks: true,
      canDeleteAnyTask: true,
    };
  }

  if (role === 'EDITOR') {
    return {
      canView: true,
      canManageProject: false,
      canManageMembersAndTeams: false,
      canManageBoards: true,
      canMutateTasks: true,
      canDeleteAnyTask: true,
    };
  }

  if (role === 'COLLABORATOR' || role === 'MEMBER') {
    return {
      canView: true,
      canManageProject: false,
      canManageMembersAndTeams: false,
      canManageBoards: false,
      canMutateTasks: true,
      canDeleteAnyTask: false,
    };
  }

  return {
    canView: true,
    canManageProject: false,
    canManageMembersAndTeams: false,
    canManageBoards: false,
    canMutateTasks: false,
    canDeleteAnyTask: false,
  };
}

export function evaluateWipTransition(params: {
  currentCountInTarget: number;
  wipLimit: number | null;
  wipMode: WipMode;
  isSameColumn: boolean;
}): {
  exceeded: boolean;
  atLimit: boolean;
  blocked: boolean;
  nextCount: number;
} {
  const current = Math.max(0, Math.trunc(params.currentCountInTarget));
  const nextCount = params.isSameColumn ? current : current + 1;
  const limit =
    params.wipLimit !== null && Number.isFinite(params.wipLimit) && params.wipLimit > 0
      ? Math.trunc(params.wipLimit)
      : null;

  if (limit === null) {
    return { exceeded: false, atLimit: false, blocked: false, nextCount };
  }

  if (params.isSameColumn) {
    return {
      exceeded: current > limit,
      atLimit: current === limit,
      blocked: false,
      nextCount,
    };
  }

  const exceeded = nextCount > limit;
  const atLimit = nextCount === limit;
  const blocked = exceeded && params.wipMode === 'STRICT';
  return { exceeded, atLimit, blocked, nextCount };
}

export function matchesDueFilter(
  dueAtIso: string | null | undefined,
  filter: DueFilter,
  now: Date = new Date()
): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'NO_DUE_DATE') return !dueAtIso;
  if (!dueAtIso) return false;

  const due = new Date(dueAtIso);
  if (Number.isNaN(due.getTime())) return false;

  const startOfToday = new Date(now);
  startOfToday.setUTCHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setUTCHours(23, 59, 59, 999);
  const endOfWeek = new Date(startOfToday);
  endOfWeek.setUTCDate(endOfWeek.getUTCDate() + 7);
  endOfWeek.setUTCHours(23, 59, 59, 999);

  if (filter === 'OVERDUE') {
    return due.getTime() < startOfToday.getTime();
  }
  if (filter === 'TODAY') {
    return (
      due.getTime() >= startOfToday.getTime() &&
      due.getTime() <= endOfToday.getTime()
    );
  }
  if (filter === 'THIS_WEEK') {
    return (
      due.getTime() >= startOfToday.getTime() &&
      due.getTime() <= endOfWeek.getTime()
    );
  }
  return true;
}

export function computeWorkloadMetrics(
  openTasksCount: number,
  weeklyCapacityTasks: number
): { loadPct: number; loadLevel: WorkloadLevel } {
  const safeOpen = Math.max(0, Math.trunc(openTasksCount));
  const safeCap = Math.max(1, Math.trunc(weeklyCapacityTasks));
  const loadPct = Math.round((safeOpen * 100) / safeCap);

  if (loadPct > 125) return { loadPct, loadLevel: 'OVERLOADED' };
  if (loadPct >= 100) return { loadPct, loadLevel: 'HIGH' };
  if (loadPct >= 60) return { loadPct, loadLevel: 'BALANCED' };
  return { loadPct, loadLevel: 'AVAILABLE' };
}

export function sanitizeLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const entry of raw) {
    const clean = String(entry ?? '').trim().slice(0, 32);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

export function sanitizeMilestones(raw: unknown): ProjectMilestoneDto[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectMilestoneDto[] = [];

  for (let i = 0; i < Math.min(raw.length, 20); i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = String(obj.title ?? '').trim().slice(0, 140);
    if (!title) continue;
    const id = String(obj.id ?? '').trim().slice(0, 64) || `ms-${i + 1}`;
    let dueDate: string | null = null;
    if (obj.dueDate !== null && obj.dueDate !== undefined && String(obj.dueDate).trim() !== '') {
      const rawStr = String(obj.dueDate).trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawStr)) {
        dueDate = rawStr;
      }
    }
    out.push({
      id,
      title,
      dueDate,
      done: Boolean(obj.done),
    });
  }
  return out;
}

const ALLOWED_ATTACHMENT_MIMES = new Set<string>([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/zip',
  'application/x-zip-compressed',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'audio/mpeg',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'video/mp4',
  'video/webm',
]);

function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  if (
    buf.byteLength >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf.byteLength >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.byteLength >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buf.byteLength >= 6) {
    const gifSig = buf.subarray(0, 6).toString('ascii');
    if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
      return 'image/gif';
    }
  }
  return null;
}

function inferMimeFromMagicBytes(buf: Buffer, fileName: string): string | null {
  const imgMime = detectImageMimeFromMagicBytes(buf);
  if (imgMime) return imgMime;

  if (buf.byteLength >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF') {
    return 'application/pdf';
  }
  if (buf.byteLength >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'video/mp4';
  }
  if (
    buf.byteLength >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  ) {
    return 'video/webm';
  }
  const lowerName = fileName.trim().toLowerCase();
  if (
    buf.byteLength >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07)
  ) {
    if (lowerName.endsWith('.docx')) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (lowerName.endsWith('.xlsx')) {
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    if (lowerName.endsWith('.pptx')) {
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    }
    return 'application/zip';
  }
  if (!buf.includes(0x00)) {
    if (lowerName.endsWith('.csv')) return 'text/csv';
    if (lowerName.endsWith('.md')) return 'text/markdown';
    if (lowerName.endsWith('.json')) return 'application/json';
    if (lowerName.endsWith('.txt')) return 'text/plain';
  }
  return null;
}

export function validateUploadedAttachmentBinary(params: {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): {
  ok: true;
  mimeType: string;
  kind: AttachmentKind;
  sizeBytes: number;
} | {
  ok: false;
  code: 'ATTACHMENT_TOO_LARGE' | 'INVALID_ATTACHMENT_TYPE';
  message: string;
} {
  let mime = String(params.mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (mime === 'image/jpg' || mime === 'image/pjpeg') mime = 'image/jpeg';
  else if (mime === 'image/x-png') mime = 'image/png';

  const buf = params.buffer;
  const sizeBytes = buf.byteLength;

  if (sizeBytes <= 0) {
    return {
      ok: false,
      code: 'INVALID_ATTACHMENT_TYPE',
      message: 'El archivo adjunto está vacío.',
    };
  }
  const detectedEarlyImage = detectImageMimeFromMagicBytes(buf);
  const isIncomingImage = mime.startsWith('image/') || Boolean(detectedEarlyImage);
  const maxAllowedBytes = isIncomingImage ? 12 * 1024 * 1024 : MAX_ATTACHMENT_BYTES;
  if (sizeBytes > maxAllowedBytes) {
    return {
      ok: false,
      code: 'ATTACHMENT_TOO_LARGE',
      message: isIncomingImage
        ? `La imagen "${params.fileName}" supera el límite de 12 MB.`
        : `El archivo "${params.fileName}" supera el límite de 4 MB.`,
    };
  }

  if (!mime || mime === 'application/octet-stream') {
    const inferred = inferMimeFromMagicBytes(buf, params.fileName);
    if (inferred) mime = inferred;
  } else if (mime.startsWith('image/')) {
    const detectedImg = detectImageMimeFromMagicBytes(buf);
    if (detectedImg && detectedImg !== mime) {
      mime = detectedImg;
    }
  }

  if (!ALLOWED_ATTACHMENT_MIMES.has(mime)) {
    return {
      ok: false,
      code: 'INVALID_ATTACHMENT_TYPE',
      message: `Tipo de archivo no permitido (${mime || 'desconocido'}). Se admiten imágenes (PNG, JPEG, WEBP, GIF), audio/video (MP3, MP4, WEBM, WAV, OGG), PDF, Office, ZIP, TXT, MD, CSV y JSON.`,
    };
  }

  // Verificación de magic bytes
  if (mime === 'application/pdf') {
    const sig = buf.subarray(0, 4).toString('ascii');
    if (sig !== '%PDF') {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria del archivo no coincide con un PDF válido.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'FILE', sizeBytes };
  }

  if (mime === 'image/png') {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buf.byteLength < 8 || !buf.subarray(0, 8).equals(pngSig)) {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria del archivo no coincide con una imagen PNG válida.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'IMAGE', sizeBytes };
  }

  if (mime === 'image/jpeg') {
    if (buf.byteLength < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria del archivo no coincide con una imagen JPEG válida.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'IMAGE', sizeBytes };
  }

  if (mime === 'image/webp') {
    const riff = buf.subarray(0, 4).toString('ascii');
    const webp = buf.subarray(8, 12).toString('ascii');
    if (buf.byteLength < 12 || riff !== 'RIFF' || webp !== 'WEBP') {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria del archivo no coincide con una imagen WEBP válida.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'IMAGE', sizeBytes };
  }

  if (mime === 'image/gif') {
    const gifSig = buf.subarray(0, 6).toString('ascii');
    if (buf.byteLength < 6 || (gifSig !== 'GIF87a' && gifSig !== 'GIF89a')) {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria del archivo no coincide con un GIF válido.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'IMAGE', sizeBytes };
  }

  if (
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed'
  ) {
    const isZipSig =
      buf.byteLength >= 4 &&
      buf[0] === 0x50 &&
      buf[1] === 0x4b &&
      (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07);
    if (!isZipSig) {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'El archivo comprimido o documento Office no posee una firma ZIP válida.',
      };
    }
    return {
      ok: true,
      mimeType: mime === 'application/x-zip-compressed' ? 'application/zip' : mime,
      kind: 'FILE',
      sizeBytes,
    };
  }

  if (mime === 'video/mp4' || mime === 'audio/mp4') {
    const ftyp = buf.subarray(4, 8).toString('ascii');
    if (buf.byteLength < 8 || ftyp !== 'ftyp') {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria no coincide con un archivo MP4/M4A válido.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'FILE', sizeBytes };
  }

  if (mime === 'video/webm' || mime === 'audio/webm') {
    const isEbml =
      buf.byteLength >= 4 &&
      buf[0] === 0x1a &&
      buf[1] === 0x45 &&
      buf[2] === 0xdf &&
      buf[3] === 0xa3;
    if (!isEbml) {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria no coincide con un contenedor WebM válido.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'FILE', sizeBytes };
  }

  if (mime === 'audio/ogg') {
    if (buf.byteLength < 4 || buf.subarray(0, 4).toString('ascii') !== 'OggS') {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria no coincide con un audio OGG válido.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'FILE', sizeBytes };
  }

  if (mime === 'audio/wav') {
    const riff = buf.subarray(0, 4).toString('ascii');
    const wave = buf.subarray(8, 12).toString('ascii');
    if (buf.byteLength < 12 || riff !== 'RIFF' || wave !== 'WAVE') {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria no coincide con un audio WAV válido.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'FILE', sizeBytes };
  }

  if (mime === 'audio/mpeg') {
    const id3 = buf.subarray(0, 3).toString('ascii') === 'ID3';
    const mp3Sync = buf.byteLength >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    if (!id3 && !mp3Sync) {
      return {
        ok: false,
        code: 'INVALID_ATTACHMENT_TYPE',
        message: 'La firma binaria no coincide con un archivo MP3 válido.',
      };
    }
    return { ok: true, mimeType: mime, kind: 'FILE', sizeBytes };
  }

  // Texto plano / Markdown / CSV / JSON: prohibir bytes NUL binarios
  if (buf.includes(0x00)) {
    return {
      ok: false,
      code: 'INVALID_ATTACHMENT_TYPE',
      message: 'El archivo de texto contiene bytes binarios no válidos.',
    };
  }

  return { ok: true, mimeType: mime, kind: 'FILE', sizeBytes };
}

// ============================================================================
// DOMINIO PURO: ARQUITECTURA DE CUENTA, TIPOS/FLUJOS, INICIATIVAS Y DASHBOARDS
// ============================================================================

export type WorkspaceRolePlane = 'OWNER_ADMIN' | 'LEAD' | 'MEMBER' | 'GUEST';

export type WorkItemPropertyType =
  | 'TEXT'
  | 'NUMBER'
  | 'SELECT'
  | 'MULTI_SELECT'
  | 'DATE'
  | 'BOOLEAN'
  | 'URL';

export interface WorkItemPropertyDefinitionDto {
  propertyId: string;
  propKey: string;
  displayName: string;
  propertyType: WorkItemPropertyType;
  options: string[];
  isRequired: boolean;
  isActive: boolean;
}

export interface WorkflowTransitionRuleDto {
  fromColumnId: string;
  toColumnId: string;
  label?: string;
  allowedRoles: ProjectRole[];
  requireAssignee: boolean;
  requireEstimate: boolean;
  requireComment: boolean;
}

export type InitiativeState =
  | 'DRAFT'
  | 'PLANNED'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'PAUSED'
  | 'CANCELLED';

export type InitiativeHealth =
  | 'ON_TRACK'
  | 'AT_RISK'
  | 'OFF_TRACK'
  | 'COMPLETED';

export type DashboardWidgetKey =
  | 'KPI_SUMMARY'
  | 'STATE_DISTRIBUTION'
  | 'THROUGHPUT_TREND'
  | 'PRIORITY_BREAKDOWN'
  | 'TYPE_BREAKDOWN'
  | 'INITIATIVE_HEALTH'
  | 'PROJECTS_PROGRESS'
  | 'TEAM_WORKLOAD'
  | 'OVERDUE_WATCHLIST';

export function mapCompanyRoleToWorkspaceRole(
  companyRole: string | null | undefined
): WorkspaceRolePlane {
  if (companyRole === 'ADMIN_CORP') return 'OWNER_ADMIN';
  if (companyRole === 'LIDER_EQUIPO') return 'LEAD';
  if (companyRole === 'GUEST') return 'GUEST';
  return 'MEMBER';
}

export function canManageWorkspaceSettings(
  companyRole: string | null | undefined
): boolean {
  return companyRole === 'ADMIN_CORP';
}

export type WorkflowTransitionCheckResult =
  | { allowed: true }
  | {
      allowed: false;
      code:
        | 'WORKFLOW_TRANSITION_NOT_ALLOWED'
        | 'WORKFLOW_ROLE_RESTRICTED'
        | 'WORKFLOW_ASSIGNEE_REQUIRED'
        | 'WORKFLOW_ESTIMATE_REQUIRED'
        | 'WORKFLOW_COMMENT_REQUIRED';
      message: string;
    };

export function evaluateWorkflowTransition(params: {
  enforceTransitions: boolean;
  fromColumnId: string | null | undefined;
  toColumnId: string;
  actorRole: ProjectRole;
  transitions: WorkflowTransitionRuleDto[];
  hasAssignee: boolean;
  hasEstimate: boolean;
  commentCount: number;
  fromColumnName?: string;
  toColumnName?: string;
}): WorkflowTransitionCheckResult {
  if (!params.enforceTransitions) {
    return { allowed: true };
  }
  if (!params.fromColumnId || params.fromColumnId === params.toColumnId) {
    return { allowed: true };
  }

  const rule = params.transitions.find(
    (t) =>
      t.fromColumnId === params.fromColumnId && t.toColumnId === params.toColumnId
  );

  if (!rule) {
    const fromLabel = params.fromColumnName || 'estado actual';
    const toLabel = params.toColumnName || 'estado destino';
    return {
      allowed: false,
      code: 'WORKFLOW_TRANSITION_NOT_ALLOWED',
      message: `El flujo de trabajo activo no permite pasar directamente de "${fromLabel}" a "${toLabel}".`,
    };
  }

  if (
    Array.isArray(rule.allowedRoles) &&
    rule.allowedRoles.length > 0 &&
    !rule.allowedRoles.includes(params.actorRole)
  ) {
    return {
      allowed: false,
      code: 'WORKFLOW_ROLE_RESTRICTED',
      message: `Tu rol (${params.actorRole}) no tiene permiso para ejecutar esta transición del flujo.`,
    };
  }

  if (rule.requireAssignee && !params.hasAssignee) {
    return {
      allowed: false,
      code: 'WORKFLOW_ASSIGNEE_REQUIRED',
      message:
        'Esta transición requiere asignar al menos un responsable antes de avanzar.',
    };
  }

  if (rule.requireEstimate && !params.hasEstimate) {
    return {
      allowed: false,
      code: 'WORKFLOW_ESTIMATE_REQUIRED',
      message:
        'Esta transición requiere definir puntos de estimación antes de avanzar.',
    };
  }

  if (rule.requireComment && params.commentCount <= 0) {
    return {
      allowed: false,
      code: 'WORKFLOW_COMMENT_REQUIRED',
      message:
        'Esta transición requiere registrar al menos un comentario de respaldo en el elemento.',
    };
  }

  return { allowed: true };
}

export function validateAndSanitizeCustomProperties(
  definitions: WorkItemPropertyDefinitionDto[],
  rawPayload: Record<string, unknown> | null | undefined,
  opts?: { enforceRequired?: boolean }
):
  | { ok: true; sanitized: Record<string, unknown> }
  | { ok: false; message: string } {
  const input =
    rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
      ? rawPayload
      : {};
  const activeDefs = definitions.filter((d) => d.isActive);
  const defByKey = new Map(activeDefs.map((d) => [d.propKey, d]));
  const sanitized: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(input)) {
    const def = defByKey.get(key);
    if (!def) continue;
    if (val === null || val === undefined || val === '') {
      continue;
    }

    switch (def.propertyType) {
      case 'TEXT': {
        sanitized[key] = String(val).trim().slice(0, 500);
        break;
      }
      case 'NUMBER': {
        const num = Number(val);
        if (!Number.isFinite(num)) {
          return {
            ok: false,
            message: `La propiedad "${def.displayName}" debe ser un número válido.`,
          };
        }
        sanitized[key] = num;
        break;
      }
      case 'BOOLEAN': {
        if (typeof val === 'boolean') {
          sanitized[key] = val;
        } else if (val === 'true' || val === 'false') {
          sanitized[key] = val === 'true';
        } else {
          return {
            ok: false,
            message: `La propiedad "${def.displayName}" debe ser booleana (sí/no).`,
          };
        }
        break;
      }
      case 'DATE': {
        const cleanDate = String(val).trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
          return {
            ok: false,
            message: `La propiedad "${def.displayName}" debe tener formato YYYY-MM-DD.`,
          };
        }
        sanitized[key] = cleanDate;
        break;
      }
      case 'SELECT': {
        const cleanOpt = String(val).trim();
        if (def.options.length > 0 && !def.options.includes(cleanOpt)) {
          return {
            ok: false,
            message: `El valor "${cleanOpt}" no es una opción válida para "${def.displayName}".`,
          };
        }
        sanitized[key] = cleanOpt.slice(0, 120);
        break;
      }
      case 'MULTI_SELECT': {
        if (!Array.isArray(val)) {
          return {
            ok: false,
            message: `La propiedad "${def.displayName}" requiere una lista de opciones.`,
          };
        }
        const cleaned = Array.from(
          new Set(
            val
              .map((v) => String(v ?? '').trim())
              .filter(Boolean)
          )
        );
        if (def.options.length > 0) {
          const invalid = cleaned.find((opt) => !def.options.includes(opt));
          if (invalid) {
            return {
              ok: false,
              message: `La opción "${invalid}" no pertenece al catálogo de "${def.displayName}".`,
            };
          }
        }
        if (cleaned.length > 0) {
          sanitized[key] = cleaned.slice(0, 20);
        }
        break;
      }
      case 'URL': {
        const cleanUrl = String(val).trim().slice(0, 500);
        if (
          !cleanUrl.startsWith('https://') &&
          !cleanUrl.startsWith('http://')
        ) {
          return {
            ok: false,
            message: `La propiedad "${def.displayName}" debe ser una URL http:// o https:// válida.`,
          };
        }
        sanitized[key] = cleanUrl;
        break;
      }
    }
  }

  if (opts?.enforceRequired) {
    for (const def of activeDefs) {
      if (!def.isRequired) continue;
      const v = sanitized[def.propKey];
      const missing =
        v === undefined ||
        v === null ||
        v === '' ||
        (Array.isArray(v) && v.length === 0);
      if (missing) {
        return {
          ok: false,
          message: `La propiedad personalizada "${def.displayName}" es obligatoria para este tipo de elemento.`,
        };
      }
    }
  }

  return { ok: true, sanitized };
}

export function computeCompletionRatePct(
  completed: number,
  total: number
): number {
  const safeTotal = Math.max(0, Math.trunc(total));
  if (safeTotal <= 0) return 0;
  const safeDone = Math.max(0, Math.min(safeTotal, Math.trunc(completed)));
  return Math.round((safeDone * 100) / safeTotal);
}

export function computeInitiativeRollup(
  projects: Array<{
    taskCount: number;
    doneCount: number;
    blockedCount: number;
    overdueCount: number;
  }>
): {
  projectCount: number;
  totalTasks: number;
  completedTasks: number;
  blockedTasks: number;
  overdueTasks: number;
  progressPct: number;
  suggestedHealth: InitiativeHealth;
} {
  let totalTasks = 0;
  let completedTasks = 0;
  let blockedTasks = 0;
  let overdueTasks = 0;

  for (const p of projects) {
    totalTasks += Math.max(0, Math.trunc(p.taskCount));
    completedTasks += Math.max(0, Math.trunc(p.doneCount));
    blockedTasks += Math.max(0, Math.trunc(p.blockedCount));
    overdueTasks += Math.max(0, Math.trunc(p.overdueCount));
  }

  const progressPct = computeCompletionRatePct(completedTasks, totalTasks);
  let suggestedHealth: InitiativeHealth = 'ON_TRACK';
  if (totalTasks > 0 && completedTasks >= totalTasks) {
    suggestedHealth = 'COMPLETED';
  } else if (totalTasks > 0) {
    const riskRatio = (blockedTasks + overdueTasks) / totalTasks;
    if (riskRatio > 0.25) {
      suggestedHealth = 'OFF_TRACK';
    } else if (riskRatio > 0.1 || blockedTasks > 0) {
      suggestedHealth = 'AT_RISK';
    }
  }

  return {
    projectCount: projects.length,
    totalTasks,
    completedTasks,
    blockedTasks,
    overdueTasks,
    progressPct,
    suggestedHealth,
  };
}
