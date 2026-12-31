import { setActiveWorkspaceScope } from '@/lib/sitto-workspaces-client';
import {
  resetServerSessionSyncCache,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

const THEME_KEYS = new Set(['sitto-theme', 'sitto_tema_visual']);

/**
 * Purga total en el cliente tras cierre de sesión, revocación o desactivación de cuenta:
 * limpia memoria (Zustand), persistencia local, sessionStorage, cookies accesibles y Cache API / SW.
 */
export async function purgeSittoClientData(options?: {
  preserveTheme?: boolean;
}): Promise<void> {
  resetServerSessionSyncCache();
  setActiveWorkspaceScope(null);
  useSittoOpsStore.getState().purgarDatosSensiblesSesion();
  useSittoOpsStore.persist?.clearStorage?.();

  if (typeof window === 'undefined') return;

  try {
    window.sessionStorage.clear();
  } catch {
    // ignore storage errors
  }

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (options?.preserveTheme && THEME_KEYS.has(key)) continue;
      if (key.startsWith('sitto')) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }

  try {
    if ('caches' in window) {
      const cacheKeys = await window.caches.keys();
      await Promise.all(cacheKeys.map((k) => window.caches.delete(k)));
    }
  } catch {
    // ignore cache errors
  }

  try {
    window.navigator.serviceWorker?.controller?.postMessage({
      type: 'SITTO_PURGE_CACHE',
    });
  } catch {
    // ignore SW errors
  }
}

export async function executeSittoFullLogout(): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      if ('serviceWorker' in window.navigator && 'PushManager' in window) {
        const reg = await Promise.race([
          window.navigator.serviceWorker.ready,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
        ]);
        const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
        if (sub) {
          await fetch('/api/v1/workspaces/push-subscriptions', {
            method: 'DELETE',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          }).catch(() => undefined);
          await sub.unsubscribe().catch(() => undefined);
        }
      }
    } catch {
      // Desuscripción Push best-effort antes del logout
    }

    await Promise.allSettled([
      fetch('/api/v1/erp/gate/logout-company', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
      }),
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
  }

  await purgeSittoClientData({ preserveTheme: true });

  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem('sitto_logged_out', '1');
    } catch {
      // ignore storage errors
    }
  }
}
