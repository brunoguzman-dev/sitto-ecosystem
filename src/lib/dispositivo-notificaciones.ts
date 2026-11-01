import { NotificacionOperativa } from '@/types/sitto-ops';
import { emitirChimeAuditivo, emitirVibracionHaptica } from '@/lib/operativa-feedback';

export type EstadoPermisoNotificacion = 'granted' | 'denied' | 'default' | 'unsupported';

/**
 * Consulta el estado actual de permisos de notificación del navegador/dispositivo.
 */
export function obtenerEstadoPermisoNotificacion(): EstadoPermisoNotificacion {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as EstadoPermisoNotificacion;
}

/**
 * Solicita autorización al usuario para mostrar notificaciones nativas en el panel del dispositivo.
 */
export async function solicitarPermisoNotificacion(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }

  try {
    const res = await Notification.requestPermission();
    return res === 'granted';
  } catch (err) {
    console.warn('[Notificaciones] Error solicitando permiso:', err);
    return false;
  }
}

/**
 * Dispara una notificación nativa en el panel del sistema operativo del dispositivo
 * (Android, iPhone/iPad, Windows, Mac), acompañada de vibración y sonido háptico.
 */
export async function dispararNotificacionDispositivo(
  notif: NotificacionOperativa
): Promise<boolean> {
  // Emitir feedback sensorial en piso de todas formas
  if (notif.nivel === 'CRITICA_VINO') {
    emitirVibracionHaptica('bloqueo');
    emitirChimeAuditivo('bloqueo');
  } else {
    emitirVibracionHaptica('exito');
    emitirChimeAuditivo('exito');
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }

  if (Notification.permission !== 'granted') {
    return false;
  }

  const titulo = notif.titulo;
  const urlDestino = `/?vista=${notif.vistaDestino}${
    notif.tareaId ? `&tareaId=${encodeURIComponent(notif.tareaId)}` : ''
  }`;

  const complementoDoc = notif.codigoDocumento
    ? ` • ${notif.codigoDocumento}${
        notif.nroPallet ? ` (${notif.nroPallet})` : ''
      }`
    : '';

  const options: NotificationOptions & { vibrate?: number[] } = {
    body: `${notif.mensaje}${complementoDoc}`,
    icon: '/icons/icon-192x192.png',
    badge: '/icons/icon-192x192.png',
    tag: notif.id || `sitto-${Date.now()}`,
    vibrate:
      notif.nivel === 'CRITICA_VINO'
        ? [250, 100, 250, 100, 400]
        : [120, 60, 120],
    data: {
      url: urlDestino,
      id: notif.id,
      tareaId: notif.tareaId,
      vista: notif.vistaDestino,
    },
    requireInteraction: notif.nivel === 'CRITICA_VINO',
    silent: false,
  };

  try {
    // 1. Prioridad: Vía Service Worker (Permite mostrar notificaciones en segundo plano y pantalla bloqueada)
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(titulo, options);
        return true;
      }
    }

    // 2. Fallback: Notificación tradicional de ventana
    const nativa = new Notification(titulo, options);
    nativa.onclick = () => {
      window.focus();
      if (window.location.search !== urlDestino) {
        window.location.href = urlDestino;
      }
      nativa.close();
    };
    return true;
  } catch (err) {
    console.warn('[Notificaciones] Error al emitir notificación nativa:', err);
    return false;
  }
}
