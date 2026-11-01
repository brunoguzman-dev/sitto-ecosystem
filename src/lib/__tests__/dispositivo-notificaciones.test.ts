import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  obtenerEstadoPermisoNotificacion,
  solicitarPermisoNotificacion,
  dispararNotificacionDispositivo,
} from '../dispositivo-notificaciones';
import { NotificacionOperativa } from '@/types/sitto-ops';

describe('dispositivo-notificaciones', () => {
  const originalWindow = globalThis.window;
  const originalNotification = globalThis.Notification;

  beforeEach(() => {
    // Simular entorno de navegador por defecto
    // @ts-expect-error mock window
    globalThis.window = globalThis;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalNotification) {
      globalThis.Notification = originalNotification;
    } else {
      // @ts-expect-error test cleanup
      delete globalThis.Notification;
    }
    if (originalWindow) {
      globalThis.window = originalWindow;
    } else {
      // @ts-expect-error test cleanup
      delete globalThis.window;
    }
  });

  describe('obtenerEstadoPermisoNotificacion', () => {
    it('retorna "unsupported" si Notification no está presente', () => {
      // @ts-expect-error mock window without Notification
      delete globalThis.Notification;
      expect(obtenerEstadoPermisoNotificacion()).toBe('unsupported');
    });

    it('retorna el valor de Notification.permission si está disponible', () => {
      // @ts-expect-error mock Notification
      globalThis.Notification = {
        permission: 'granted',
      };
      expect(obtenerEstadoPermisoNotificacion()).toBe('granted');
    });
  });

  describe('solicitarPermisoNotificacion', () => {
    it('retorna false si Notification no está soportado', async () => {
      // @ts-expect-error mock unsupported
      delete globalThis.Notification;
      const res = await solicitarPermisoNotificacion();
      expect(res).toBe(false);
    });

    it('retorna true cuando el usuario concede el permiso', async () => {
      // @ts-expect-error mock requestPermission
      globalThis.Notification = {
        permission: 'default',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      };
      const res = await solicitarPermisoNotificacion();
      expect(res).toBe(true);
    });

    it('retorna false cuando el usuario deniega el permiso', async () => {
      // @ts-expect-error mock requestPermission
      globalThis.Notification = {
        permission: 'default',
        requestPermission: vi.fn().mockResolvedValue('denied'),
      };
      const res = await solicitarPermisoNotificacion();
      expect(res).toBe(false);
    });
  });

  describe('dispararNotificacionDispositivo', () => {
    const notifCritica: NotificacionOperativa = {
      id: 'notif-1',
      ts: Date.now(),
      nivel: 'CRITICA_VINO',
      titulo: '🚨 Requiere atención de supervisión · ROC-001',
      mensaje: 'Falta mercadería reportada',
      destinatario: 'SUPERVISION',
      vistaDestino: 'TORRE',
      tareaId: 'tar-1',
      accionEtiqueta: 'Resolver',
      leida: false,
    };

    it('retorna false si el permiso no está otorgado', async () => {
      // @ts-expect-error mock Notification
      globalThis.Notification = {
        permission: 'denied',
      };
      const resultado = await dispararNotificacionDispositivo(notifCritica);
      expect(resultado).toBe(false);
    });

    it('dispara notificación tradicional si el permiso está concedido y no hay Service Worker', async () => {
      const mockNotificationConstructor = vi.fn();
      // @ts-expect-error mock constructor
      mockNotificationConstructor.permission = 'granted';
      // @ts-expect-error mock
      globalThis.Notification = mockNotificationConstructor;

      const resultado = await dispararNotificacionDispositivo(notifCritica);
      expect(resultado).toBe(true);
      expect(mockNotificationConstructor).toHaveBeenCalledWith(
        '🚨 Requiere atención de supervisión · ROC-001',
        expect.objectContaining({
          body: expect.stringContaining('Falta mercadería'),
          requireInteraction: true,
        })
      );
    });
  });
});
