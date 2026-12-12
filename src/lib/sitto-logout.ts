import { useSittoOpsStore } from '@/store/useSittoOpsStore';

export async function executeSittoFullLogout(): Promise<void> {
  if (typeof window !== 'undefined') {
    await Promise.allSettled([
      fetch('/api/v1/iam/db-logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
      }),
      fetch('/api/v1/iam/logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
      }),
    ]);

    try {
      window.localStorage.removeItem('sitto_active_workspace_scope');
      window.sessionStorage.removeItem('sitto_pending_invite_token');
    } catch {
      // ignore storage errors
    }
  }

  useSittoOpsStore.getState().cerrarSesionAuth();
}
