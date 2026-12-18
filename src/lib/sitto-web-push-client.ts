'use client';

export type BrowserPushPermission = 'default' | 'granted' | 'denied' | 'unsupported';

export function getBrowserNotificationPermission(): BrowserPushPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (!existing) {
      await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

export type DevicePushFailureReason =
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'NO_SW_OR_PUSH_MANAGER'
  | 'NO_VAPID'
  | 'PUSH_MANAGER_ERROR'
  | 'API_SAVE_ERROR';

export async function syncDevicePushSubscriptionIfGranted(): Promise<{
  permission: BrowserPushPermission;
  subscribedToPushManager: boolean;
  vapidConfigured: boolean;
  reason?: DevicePushFailureReason;
  detail?: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      permission: 'unsupported',
      subscribedToPushManager: false,
      vapidConfigured: false,
      reason: 'UNSUPPORTED',
    };
  }
  const perm = Notification.permission;
  if (perm !== 'granted') {
    return {
      permission: perm,
      subscribedToPushManager: false,
      vapidConfigured: true,
      reason: perm === 'denied' ? 'PERMISSION_DENIED' : undefined,
    };
  }

  const reg = await ensureServiceWorkerRegistration();
  if (!reg || !('pushManager' in reg)) {
    return {
      permission: 'granted',
      subscribedToPushManager: false,
      vapidConfigured: true,
      reason: 'NO_SW_OR_PUSH_MANAGER',
    };
  }

  let vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || '';
  try {
    const statusRes = await fetch('/api/v1/workspaces/push-subscriptions', {
      credentials: 'include',
      cache: 'no-store',
    });
    if (statusRes.ok) {
      const statusJson = (await statusRes.json().catch(() => ({}))) as {
        vapidPublicKey?: string | null;
      };
      if (statusJson.vapidPublicKey) {
        vapidKey = statusJson.vapidPublicKey.trim();
      }
    }
  } catch {
    // Continuar con NEXT_PUBLIC_VAPID_PUBLIC_KEY si estaba en build
  }

  if (!vapidKey) {
    return {
      permission: 'granted',
      subscribedToPushManager: false,
      vapidConfigured: false,
      reason: 'NO_VAPID',
    };
  }

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const applicationServerKey = urlBase64ToUint8Array(vapidKey);
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey.buffer as ArrayBuffer,
      });
    }

    const raw = sub.toJSON();
    if (!raw.endpoint || !raw.keys?.p256dh || !raw.keys?.auth) {
      return {
        permission: 'granted',
        subscribedToPushManager: false,
        vapidConfigured: true,
        reason: 'PUSH_MANAGER_ERROR',
        detail: 'Suscripción incompleta del navegador.',
      };
    }

    const saveRes = await fetch('/api/v1/workspaces/push-subscriptions', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: raw.endpoint,
        keys: { p256dh: raw.keys.p256dh, auth: raw.keys.auth },
      }),
    });
    if (!saveRes.ok) {
      return {
        permission: 'granted',
        subscribedToPushManager: false,
        vapidConfigured: true,
        reason: 'API_SAVE_ERROR',
        detail: `HTTP ${saveRes.status}`,
      };
    }
    return {
      permission: 'granted',
      subscribedToPushManager: true,
      vapidConfigured: true,
    };
  } catch (err) {
    return {
      permission: 'granted',
      subscribedToPushManager: false,
      vapidConfigured: true,
      reason: 'PUSH_MANAGER_ERROR',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function requestAndSubscribeWorkspacePush(): Promise<{
  permission: BrowserPushPermission;
  subscribedToPushManager: boolean;
  vapidConfigured: boolean;
  reason?: DevicePushFailureReason;
  detail?: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { permission: 'unsupported', subscribedToPushManager: false, vapidConfigured: false };
  }

  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();

  if (permission !== 'granted') {
    return { permission, subscribedToPushManager: false, vapidConfigured: true };
  }

  return syncDevicePushSubscriptionIfGranted();
}

export async function showLocalServiceWorkerNotification(params: {
  title: string;
  body: string;
  url: string;
  tag?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const reg = await ensureServiceWorkerRegistration();
  if (reg && 'showNotification' in reg) {
    try {
      await reg.showNotification(params.title, {
        body: params.body,
        icon: '/icons/icon-192x192.png',
        badge: '/icons/icon-192x192.png',
        tag: params.tag ?? 'sitto-ws-alert',
        data: { url: params.url || '/workspaces' },
      });
      return true;
    } catch {
      // Fallback abajo
    }
  }

  try {
    const n = new Notification(params.title, {
      body: params.body,
      icon: '/icons/icon-192x192.png',
      tag: params.tag ?? 'sitto-ws-alert',
    });
    n.onclick = () => {
      window.focus();
      if (params.url) window.location.assign(params.url);
    };
    return true;
  } catch {
    return false;
  }
}
