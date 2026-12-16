import { describe, expect, it } from 'vitest';
import robots from '@/app/robots';
import {
  resolveAccesoMetadata,
  resolveErpMetadata,
  resolveHomeMetadata,
  resolveSittoIdMetadata,
  resolveWorkspacesMetadata,
} from '@/lib/sitto-metadata';

describe('Metadatos dinámicos Open Graph y Twitter Cards por vista', () => {
  it('genera metadatos específicos para cada vista de Sitto Workspaces', () => {
    const kanban = resolveWorkspacesMetadata({ seccion: 'PROYECTOS', vista: 'KANBAN' });
    expect(kanban.title).toContain('Tablero Kanban');
    expect(kanban.openGraph?.title).toContain('Tablero Kanban');
    expect(kanban.twitter && 'card' in kanban.twitter ? kanban.twitter.card : null).toBe(
      'summary_large_image'
    );

    const task = resolveWorkspacesMetadata({ seccion: 'PROYECTOS', tarea: 'uuid-123' });
    expect(task.title).toContain('Detalle de Tarea');
    expect(task.openGraph?.description).toContain('subtareas');

    const dashboards = resolveWorkspacesMetadata({ seccion: 'DASHBOARDS' });
    expect(dashboards.title).toContain('Dashboards');
    expect(dashboards.openGraph?.url).toBe('/workspaces?seccion=DASHBOARDS');
  });

  it('genera metadatos contextuales para Home, Centro Sitto ID, Acceso y ERP', () => {
    const home = resolveHomeMetadata();
    expect(home.title).toContain('Sitto');
    expect(home.description).not.toContain('coworkings');

    const idSecurity = resolveSittoIdMetadata({ seccion: 'SECURITY' });
    expect(idSecurity.title).toContain('Seguridad y 2FA');

    const invite = resolveAccesoMetadata({ invitacion: 'TOKEN123' });
    expect(invite.openGraph?.title).toContain('invitaron');

    const erpFinance = resolveErpMetadata(['finance', 'journal']);
    expect(erpFinance.title).toContain('Finanzas');
  });

  it('genera robots.txt con rutas públicas permitidas, privadas bloqueadas y sitemap.xml', () => {
    const config = robots();
    const firstRule = Array.isArray(config.rules) ? config.rules[0] : config.rules;
    expect(firstRule.allow).toContain('/home');
    expect(firstRule.allow).toContain('/connect');
    expect(firstRule.disallow).toContain('/api/');
    expect(firstRule.disallow).toContain('/overview');
    expect(firstRule.disallow).toContain('/connect/admin');
    expect(config.sitemap).toMatch(/\/sitemap\.xml$/);
  });
});
