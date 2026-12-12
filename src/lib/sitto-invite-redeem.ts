import {
  setActiveWorkspaceScope,
  WorkspacesClientError,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';

const PENDING_INVITE_STORAGE_KEY = 'sitto_pending_invite_token';

export function savePendingInviteToken(token: string): void {
  if (typeof window === 'undefined') return;
  const clean = extractInviteToken(token);
  if (!clean) return;
  try {
    window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

export function peekPendingInviteToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearPendingInviteToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function extractInviteToken(rawInput: string): string {
  const trimmed = String(rawInput ?? '').trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?')) {
    try {
      const normalized = /^https?:\/\//i.test(trimmed)
        ? trimmed
        : `https://sitto.local${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
      const u = new URL(normalized);
      const fromQuery =
        u.searchParams.get('invite') ||
        u.searchParams.get('projectInvite') ||
        u.searchParams.get('workspaceInvite') ||
        u.searchParams.get('invitacion') ||
        u.searchParams.get('token');
      if (fromQuery && fromQuery.trim()) {
        return decodeURIComponent(fromQuery.trim());
      }
    } catch {
      // Fallback to raw trimmed string
    }
  }

  return trimmed;
}

export interface RedeemInviteOutcome {
  kind: 'PROJECT' | 'WORKSPACE';
  message: string;
  projectId?: string;
  projectCode?: string;
  projectName?: string;
  orgId?: string;
  orgName?: string;
}

async function redeemProjectToken(token: string): Promise<RedeemInviteOutcome> {
  const res = await workspacesFetch<{
    ok?: boolean;
    projectId?: string;
    projectCode?: string;
    projectName?: string;
    orgId?: string | null;
  }>('/api/v1/workspaces/project-invites', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });

  if (res.data.orgId) {
    setActiveWorkspaceScope(res.data.orgId);
  }

  const label = res.data.projectCode
    ? `[${res.data.projectCode}] ${res.data.projectName ?? ''}`.trim()
    : res.data.projectName ?? 'el proyecto';

  return {
    kind: 'PROJECT',
    projectId: res.data.projectId,
    projectCode: res.data.projectCode,
    projectName: res.data.projectName,
    orgId: res.data.orgId ?? undefined,
    message: `Te uniste correctamente a ${label}.`,
  };
}

async function redeemWorkspaceToken(token: string): Promise<RedeemInviteOutcome> {
  const res = await workspacesFetch<{
    ok?: boolean;
    orgId?: string;
    orgName?: string;
  }>('/api/v1/iam/account/invitations', {
    method: 'POST',
    body: JSON.stringify({ action: 'REDEEM_TOKEN', token }),
  });

  if (res.data.orgId) {
    setActiveWorkspaceScope(res.data.orgId);
  }

  return {
    kind: 'WORKSPACE',
    orgId: res.data.orgId,
    orgName: res.data.orgName,
    message: `Te uniste al workspace ${res.data.orgName ?? 'Sitto'}.`,
  };
}

export async function redeemAnySittoInvite(
  rawInput: string
): Promise<RedeemInviteOutcome> {
  const token = extractInviteToken(rawInput);
  if (!token) {
    throw new Error('Ingresa un código o pega un enlace de invitación válido.');
  }

  const looksLikeProjectInvite = /^PRJ-/i.test(token);

  if (looksLikeProjectInvite) {
    try {
      return await redeemProjectToken(token);
    } catch (err) {
      if (
        err instanceof WorkspacesClientError &&
        (err.status === 404 || err.status === 400)
      ) {
        return await redeemWorkspaceToken(token);
      }
      throw err;
    }
  }

  try {
    return await redeemWorkspaceToken(token);
  } catch (err) {
    if (
      err instanceof WorkspacesClientError &&
      (err.status === 404 || err.status === 400)
    ) {
      return await redeemProjectToken(token);
    }
    throw err;
  }
}
