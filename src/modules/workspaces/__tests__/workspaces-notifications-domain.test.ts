import { describe, expect, it } from 'vitest';
import {
  buildWorkspaceNotificationUrl,
  filterNotificationRecipients,
  getWorkspaceNotificationEventLabel,
} from '@/modules/workspaces/workspaces-notifications-domain';

describe('Workspaces Notificaciones Colaborativas — Dominio puro', () => {
  it('filtra auto-notificaciones del actor y deduplica destinatarios', () => {
    const out = filterNotificationRecipients(
      ['acc-1', 'acc-2', 'ACC-1', null, undefined, '  acc-3  ', 'acc-2'],
      'acc-1'
    );
    expect(out).toEqual(['acc-2', 'acc-3']);
  });

  it('construye deep-links exactos por tipo de evento', () => {
    expect(
      buildWorkspaceNotificationUrl({
        eventType: 'TASK_ASSIGNED',
        projectId: 'proj-1',
        taskId: 'task-9',
      })
    ).toBe('/workspaces?seccion=PROYECTOS&projectId=proj-1&taskId=task-9');

    expect(
      buildWorkspaceNotificationUrl({
        eventType: 'PROJECT_ADDED',
        projectId: 'proj-2',
      })
    ).toBe('/workspaces?seccion=PROYECTOS&projectId=proj-2');

    expect(
      buildWorkspaceNotificationUrl({
        eventType: 'WORKSPACE_ADDED',
      })
    ).toBe('/workspaces');
  });

  it('devuelve etiquetas legibles para todos los disparadores colaborativos', () => {
    expect(getWorkspaceNotificationEventLabel('TASK_ASSIGNED')).toBe('Tarea asignada');
    expect(getWorkspaceNotificationEventLabel('TASK_COMMENT')).toBe('Nuevo comentario');
    expect(getWorkspaceNotificationEventLabel('PROJECT_ADDED')).toBe('Nuevo proyecto');
    expect(getWorkspaceNotificationEventLabel('WORKSPACE_ADDED')).toBe('Nuevo workspace');
  });
});
