'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, CheckCheck } from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  getBrowserNotificationPermission,
  requestAndSubscribeWorkspacePush,
  syncDevicePushSubscriptionIfGranted,
  type BrowserPushPermission,
} from '@/lib/sitto-web-push-client';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';
import {
  getWorkspaceNotificationEventLabel,
  type WorkspaceNotificationDto,
} from '@/modules/workspaces/workspaces-notifications-domain';

export interface WorkspaceNotificationsPopoverProps {
  onNavigateTarget: (target: {
    url: string;
    projectId?: string | null;
    taskId?: string | null;
  }) => void;
}

export function WorkspaceNotificationsPopover({
  onNavigateTarget,
}: WorkspaceNotificationsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<WorkspaceNotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [permission, setPermission] = useState<BrowserPushPermission>('default');
  const [devicePushActive, setDevicePushActive] = useState(false);
  const [vapidConfigured, setVapidConfigured] = useState(true);
  const [subscribing, setSubscribing] = useState(false);
  const [testingPush, setTestingPush] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastSeenCreatedAtRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  useEffect(() => {
    const p = getBrowserNotificationPermission();
    setPermission(p);
    if (p === 'granted') {
      void syncDevicePushSubscriptionIfGranted().then((res) => {
        setDevicePushActive(res.subscribedToPushManager);
        setVapidConfigured(res.vapidConfigured);
      });
    }
  }, []);

  const fetchNotifications = useCallback(async (isInitial: boolean) => {
    if (
      !isInitial &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      return;
    }
    try {
      const qs =
        !isInitial && lastSeenCreatedAtRef.current
          ? `?since=${encodeURIComponent(lastSeenCreatedAtRef.current)}&limit=25`
          : '?limit=25';
      const res = await workspacesFetch<{
        notifications?: WorkspaceNotificationDto[];
        unreadCount?: number;
        serverTime?: string;
      }>(`/api/v1/workspaces/notifications${qs}`);

      const incoming = res.data.notifications ?? [];
      if (typeof res.data.unreadCount === 'number') {
        setUnreadCount(res.data.unreadCount);
      }

      if (isInitial) {
        for (const n of incoming) seenIdsRef.current.add(n.notificationId);
        if (incoming[0]?.createdAt) {
          lastSeenCreatedAtRef.current = incoming[0].createdAt;
        } else if (res.data.serverTime) {
          lastSeenCreatedAtRef.current = res.data.serverTime;
        }
        setItems(incoming);
        initializedRef.current = true;
        return;
      }

      const fresh = incoming.filter((n) => !seenIdsRef.current.has(n.notificationId));
      if (fresh.length === 0) return;

      for (const n of fresh) seenIdsRef.current.add(n.notificationId);
      if (fresh[0]?.createdAt) {
        lastSeenCreatedAtRef.current = fresh[0].createdAt;
      }
      setItems((prev) => [...fresh, ...prev].slice(0, 30));

      // Feedback colaborativo inmediato en pantalla + Push del navegador si está en segundo plano
      const top = fresh[0];
      emitSittoToast({
        nivel: 'info',
        titulo: top.title,
        mensaje: top.body || getWorkspaceNotificationEventLabel(top.eventType),
      });
    } catch {
      // Silencioso en polling colaborativo
    }
  }, []);

  useEffect(() => {
    void fetchNotifications(true);
    if (typeof window === 'undefined') return;
    let timerId: number | null = null;
    let cancelled = false;
    let lastInteractionAt = Date.now();

    const scheduleNext = () => {
      if (cancelled) return;
      if (timerId !== null) window.clearTimeout(timerId);
      const delayMs = Date.now() - lastInteractionAt > 45_000 ? 30_000 : 8_000;
      timerId = window.setTimeout(() => {
        if (!cancelled && document.visibilityState === 'visible' && navigator.onLine) {
          void fetchNotifications(false).finally(scheduleNext);
        } else {
          scheduleNext();
        }
      }, delayMs);
    };

    const poll = () => {
      lastInteractionAt = Date.now();
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void fetchNotifications(false);
      }
      scheduleNext();
    };

    const bumpActivity = () => {
      lastInteractionAt = Date.now();
    };

    scheduleNext();
    window.addEventListener('focus', poll);
    window.addEventListener('online', poll);
    window.addEventListener('pointerdown', bumpActivity, { passive: true });
    document.addEventListener('visibilitychange', poll);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('focus', poll);
      window.removeEventListener('online', poll);
      window.removeEventListener('pointerdown', bumpActivity);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [fetchNotifications]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const handleEnableBrowserNotifications = async () => {
    if (subscribing) return;
    setSubscribing(true);
    try {
      const res = await requestAndSubscribeWorkspacePush();
      setPermission(res.permission);
      setDevicePushActive(res.subscribedToPushManager);
      setVapidConfigured(res.vapidConfigured);
      if (res.permission === 'granted') {
        const fallbackMsg =
          res.reason === 'NO_VAPID'
            ? 'Las notificaciones Push del dispositivo no están habilitadas en este servidor.'
            : res.reason === 'NO_SW_OR_PUSH_MANAGER'
              ? 'En iPhone/iPad instalá la app en Pantalla de inicio desde Safari para activar Push.'
              : res.reason === 'PUSH_MANAGER_ERROR'
                ? 'Tu navegador bloqueó el servicio Push en esta sesión.'
                : res.reason === 'API_SAVE_ERROR'
                  ? 'No se pudo vincular el dispositivo en este momento. Intentá de nuevo.'
                  : 'Recibirás avisos mientras la app esté abierta.';
        emitSittoToast({
          nivel: res.subscribedToPushManager ? 'success' : 'info',
          titulo: res.subscribedToPushManager
            ? 'Notificaciones Push del dispositivo activadas'
            : 'Alertas del navegador activadas',
          mensaje: res.subscribedToPushManager
            ? 'Este dispositivo recibirá avisos incluso con la app cerrada.'
            : fallbackMsg,
        });
      } else if (res.permission === 'denied') {
        emitSittoToast({
          nivel: 'warning',
          titulo: 'Permiso bloqueado en el navegador',
          mensaje: 'Habilitá las notificaciones desde el candado de la barra de direcciones.',
        });
      }
    } finally {
      setSubscribing(false);
    }
  };

  const handleTestPush = async () => {
    if (testingPush) return;
    setTestingPush(true);
    try {
      await syncDevicePushSubscriptionIfGranted();
      const res = await workspacesFetch<{
        subscriptionsCount?: number;
        sent?: number;
        failed?: number;
        lastStatus?: number;
        lastError?: string;
      }>('/api/v1/workspaces/push-subscriptions/test', { method: 'POST' });
      if ((res.data.sent ?? 0) > 0) {
        emitSittoToast({
          nivel: 'success',
          titulo: 'Push enviado al dispositivo',
          mensaje: 'Si no aparece en pantalla, verificá los permisos de notificaciones de tu dispositivo.',
        });
      } else {
        emitSittoToast({
          nivel: 'warning',
          titulo: 'No se pudo entregar el Push',
          mensaje:
            res.data.lastError ||
            (res.data.subscriptionsCount === 0
              ? 'Este dispositivo aún no está suscrito. Tocá Vincular.'
              : `Estado HTTP ${res.data.lastStatus ?? 'desconocido'}`),
        });
      }
    } catch {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Error al probar Push',
      });
    } finally {
      setTestingPush(false);
    }
  };

  const handleMarkAllRead = async () => {
    setUnreadCount(0);
    setItems((prev) =>
      prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() }))
    );
    await workspacesFetch('/api/v1/workspaces/notifications', {
      method: 'PATCH',
      body: JSON.stringify({ markAll: true }),
    }).catch(() => {});
  };

  const handleClickItem = (item: WorkspaceNotificationDto) => {
    if (!item.readAt) {
      setUnreadCount((c) => Math.max(0, c - 1));
      setItems((prev) =>
        prev.map((n) =>
          n.notificationId === item.notificationId
            ? { ...n, readAt: new Date().toISOString() }
            : n
        )
      );
      void workspacesFetch('/api/v1/workspaces/notifications', {
        method: 'PATCH',
        body: JSON.stringify({ notificationIds: [item.notificationId] }),
      }).catch(() => {});
    }
    setOpen(false);
    onNavigateTarget({
      url: item.targetUrl,
      projectId: item.projectId,
      taskId: item.taskId,
    });
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notificaciones del workspace${unreadCount > 0 ? ` (${unreadCount} sin leer)` : ''}`}
        aria-expanded={open}
        className="relative min-h-[40px] min-w-[40px] px-2.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-body)] hover:text-[var(--studio-ink)] inline-flex items-center justify-center cursor-pointer transition-colors"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="ml-1 px-1.5 py-0.5 rounded-full bg-[#6E8B14] text-white text-[10px] font-bold leading-none tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="sitto-modal-in fixed sm:absolute right-3 sm:right-0 top-14 sm:top-full sm:mt-2 z-[70] w-[calc(100vw-24px)] sm:w-[360px] rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--studio-border)] flex items-center justify-between gap-2">
            <span className="text-[13px] font-bold text-[var(--studio-ink)]">
              Notificaciones
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="text-[11px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Marcar leídas</span>
              </button>
            )}
          </div>

          {/* Control de permisos Web Push */}
          {permission !== 'unsupported' && (
            <div className="px-4 py-2.5 border-b border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 text-[11.5px] text-[var(--studio-body)]">
                {permission === 'granted' ? (
                  <BellRing className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927] shrink-0" />
                ) : permission === 'denied' ? (
                  <BellOff className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
                ) : (
                  <Bell className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
                )}
                <span className="truncate">
                  {permission === 'granted'
                    ? devicePushActive
                      ? 'Push activo en este dispositivo'
                      : vapidConfigured
                        ? 'Alertas activas (vincular dispositivo)'
                        : 'Alertas activas en navegador'
                    : permission === 'denied'
                      ? 'Alertas bloqueadas en navegador'
                      : 'Recibí alertas en tu dispositivo'}
                </span>
              </div>
              {(permission === 'default' ||
                (permission === 'granted' && !devicePushActive && vapidConfigured)) && (
                <button
                  type="button"
                  disabled={subscribing}
                  onClick={() => void handleEnableBrowserNotifications()}
                  className="shrink-0 min-h-[40px] px-3 rounded-lg bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {subscribing
                    ? 'Activando...'
                    : permission === 'granted'
                      ? 'Vincular'
                      : 'Activar'}
                </button>
              )}
              {permission === 'granted' && devicePushActive && (
                <button
                  type="button"
                  disabled={testingPush}
                  onClick={() => void handleTestPush()}
                  className="shrink-0 min-h-[40px] px-3 rounded-lg border border-[var(--studio-border)] hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {testingPush ? 'Enviando...' : 'Probar'}
                </button>
              )}
            </div>
          )}

          <div className="max-h-[340px] overflow-y-auto divide-y divide-[var(--studio-border)]">
            {items.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-[var(--studio-muted)]">
                Sin novedades recientes en tus proyectos.
              </p>
            ) : (
              items.map((item) => (
                <button
                  key={item.notificationId}
                  type="button"
                  onClick={() => handleClickItem(item)}
                  className={`w-full px-4 py-3 text-left hover:bg-[var(--studio-elevated)] transition-colors cursor-pointer space-y-1 ${
                    !item.readAt ? 'bg-[#6E8B14]/[0.05]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#495F08] dark:text-[#B4D927]">
                      {getWorkspaceNotificationEventLabel(item.eventType)}
                    </span>
                    <span className="text-[10.5px] text-[var(--studio-muted)] tabular-nums">
                      {new Date(item.createdAt).toLocaleTimeString('es-PY', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-[12.5px] font-semibold text-[var(--studio-ink)] leading-snug">
                    {item.title}
                  </p>
                  {item.body && (
                    <p className="text-[11.5px] text-[var(--studio-body)] line-clamp-2">
                      {item.body}
                    </p>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
