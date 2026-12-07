import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  obtenerEstadoPermisoNotificacion,
  solicitarPermisoNotificacion,
  dispararNotificacionDispositivo,
} from '../dispositivo-notificaciones';
import { NotificacionOperativa } from '@/types/sitto-ops';

describe('Notificaciones Nativas de Dispositivo Sitto', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    (globalThis as unknown as { window: typeof globalThis }).window = globalThis;
  });

  it('retorna unsupported cuando Notification no existe en window', () => {
    const original = globalThis.Notification;
    // @ts-expect-error simulando navegador sin soporte
    delete globalThis.Notification;
    expect(obtenerEstadoPermisoNotificacion()).toBe('unsupported');
    globalThis.Notification = original;
  });

  it('solicita permiso y dispara notificación cuando está concedido', async () => {
    const mockClose = vi.fn();
    class MockNotification {
      static permission = 'granted';
      static requestPermission = vi.fn().mockResolvedValue('granted');
      onclick: (() => void) | null = null;
      close = mockClose;
      constructor(public title: string, public options?: NotificationOptions) {}
    }

    globalThis.Notification = MockNotification as unknown as typeof Notification;

    expect(obtenerEstadoPermisoNotificacion()).toBe('granted');
    const perm = await solicitarPermisoNotificacion();
    expect(perm).toBe(true);

    const notif: NotificacionOperativa = {
      id: 'notif-test-1',
      ts: Date.now(),
      nivel: 'OPERATIVA_OLIVA',
      titulo: 'Objetivo asignado: OBJ-104',
      mensaje: 'Pruebas de regresión listas para iniciar.',
      codigoReferencia: 'OBJ-104',
      espacioNombre: 'Oficina Principal',
      destinatario: 'EQUIPO',
      vistaDestino: 'PISO',
      accionEtiqueta: 'Abrir',
      leida: false,
    };

    const enviado = await dispararNotificacionDispositivo(notif);
    expect(enviado).toBe(true);
  });
});
