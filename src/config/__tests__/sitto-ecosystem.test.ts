import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SittoPublicHomePage } from '@/components/home/SittoPublicHomePage';
import { SittoOverviewClient } from '@/components/overview/SittoOverviewClient';
import {
  SITTO_CORE_MODULE,
  SITTO_ECOSYSTEM_MODULES,
  SITTO_PUBLIC_FAQ_CATEGORIES,
  SITTO_SOLUTIONS,
  filterEcosystemModules,
  getEcosystemModuleById,
} from '@/config/sitto-ecosystem';

describe('Configuración compartida del ecosistema, /home y /overview', () => {
  it('usa nombres únicos (Workspace, Connect, CRM, Sitto ERP, Centro ID) y excluye Beneficios', () => {
    expect(SITTO_ECOSYSTEM_MODULES.map((m) => m.name)).toEqual([
      'Workspace',
      'Connect',
      'CRM',
      'Sitto ERP',
      'Centro ID',
    ]);

    expect(SITTO_SOLUTIONS.map((m) => m.name)).toEqual([
      'Workspace',
      'Connect',
      'CRM',
      'Sitto ERP',
    ]);
    expect(SITTO_CORE_MODULE.id).toBe('id');
    expect(SITTO_CORE_MODULE.name).toBe('Centro ID');
    expect(SITTO_CORE_MODULE.roleLabel).toBe('Identidad');

    const erp = getEcosystemModuleById('erp');
    expect(erp.status).toBe('active');
    expect(erp.href).toBe('/erp');

    const crm = getEcosystemModuleById('crm');
    expect(crm.status).toBe('active');
    expect(crm.href).toBe('/crm');

    const serialized = JSON.stringify(SITTO_ECOSYSTEM_MODULES).toLowerCase();
    expect(serialized).not.toContain('beneficios');
    expect(serialized).not.toContain('sitto workspaces');
    expect(serialized).not.toContain('sitto connect');
    expect(serialized).not.toContain('sitto id');
  });

  it('define las 5 categorías temáticas requeridas de FAQ sin jerga técnica ni Beneficios', () => {
    expect(SITTO_PUBLIC_FAQ_CATEGORIES.map((c) => c.label)).toEqual([
      'Sitto y Ecosistema',
      'Workspace',
      'Connect',
      'Centro ID y Privacidad',
      'Seguridad y Futuro',
    ]);

    for (const category of SITTO_PUBLIC_FAQ_CATEGORIES) {
      expect(category.items.length).toBeGreaterThanOrEqual(3);
    }

    const serializedFaq = JSON.stringify(SITTO_PUBLIC_FAQ_CATEGORIES).toLowerCase();
    expect(serializedFaq).not.toContain('beneficios');
    expect(serializedFaq).not.toContain('openfreemap');
    expect(serializedFaq).not.toContain('2fa');
    expect(serializedFaq).not.toContain('mfa');
    expect(serializedFaq).not.toContain('wa.me');
    expect(serializedFaq).not.toContain('mailto:');
  });

  it('filtra correctamente el directorio por cada categoría', () => {
    expect(filterEcosystemModules('todos')).toHaveLength(5);
    expect(filterEcosystemModules('gestion').map((m) => m.id)).toEqual([
      'workspaces',
      'crm',
      'erp',
    ]);
    expect(filterEcosystemModules('red').map((m) => m.id)).toEqual(['connect']);
    expect(filterEcosystemModules('identidad').map((m) => m.id)).toEqual(['id']);
    expect(filterEcosystemModules('proximamente')).toHaveLength(0);
  });

  it('renderiza /home sin QuickAccessStrip, sin línea inferior en nav, con 5 categorías FAQ y con isotipo en Directorio', () => {
    const anonHtml = renderToString(
      React.createElement(SittoPublicHomePage, { initialAuthenticated: false })
    ).replace(/<!-- -->/g, '');
    const anonVisibleText = anonHtml.replace(/<[^>]+>/g, ' ');

    expect(anonHtml).toContain('/images/ecosystem/hero-studio.webp');
    expect(anonVisibleText).toContain('Workspace');
    expect(anonVisibleText).toContain('Connect');
    expect(anonVisibleText).toContain('CRM');
    expect(anonVisibleText).toContain('Centro ID');
    expect(anonVisibleText).toContain('Sitto ERP');
    expect(anonVisibleText).toContain('Sitto en Paraguay');
    expect(anonVisibleText).toContain('Explorar Connect');
    expect(anonVisibleText).toContain('Abrir CRM');
    expect(anonVisibleText).toContain('Abrir Sitto ERP');
    expect(anonVisibleText).toContain('Iniciar sesión');
    expect(anonVisibleText).toContain('Crear cuenta');
    expect(anonVisibleText).toContain('Datos privados por defecto');
    expect(anonVisibleText).toContain('Hecho en Paraguay');
    expect(anonHtml).toContain('href="/crm"');
    expect(anonVisibleText).not.toContain('Próximamente');
    expect(anonVisibleText).not.toContain('Flujos conectados entre soluciones');

    // QuickAccessStrip eliminado de /home
    expect(anonVisibleText).not.toContain('Explorar Connect abierto');

    // Las 5 categorías FAQ aparecen en /home
    expect(anonVisibleText).toContain('Sitto y Ecosistema');
    expect(anonVisibleText).toContain('Centro ID y Privacidad');
    expect(anonVisibleText).toContain('Seguridad y Futuro');

    // Header sin borde inferior (border-b)
    const headerMatch = anonHtml.match(/<header[^>]*>/);
    expect(headerMatch).toBeTruthy();
    expect(headerMatch?.[0]).not.toContain('border-b');

    // Cero efecto neón superior
    expect(anonHtml).not.toContain('sitto-ambient-glow');

    // Isotipos presentes exclusivamente en el Directorio (1 por cada solución)
    expect(anonHtml.match(/aria-label="Workspace"/g)).toHaveLength(1);
    expect(anonHtml.match(/aria-label="Connect"/g)).toHaveLength(1);
    expect(anonHtml.match(/aria-label="CRM"/g)).toHaveLength(1);
    expect(anonHtml.match(/aria-label="Centro ID"/g)).toHaveLength(1);
    expect(anonHtml.match(/aria-label="Sitto ERP"/g)).toHaveLength(1);

    expect(anonVisibleText).not.toContain('Sitto Workspaces');
    expect(anonVisibleText).not.toContain('Sitto Connect');
    expect(anonVisibleText).not.toContain('Sitto ID');
    expect(anonVisibleText).not.toContain('Ecosistema Dual');
    expect(anonVisibleText).not.toContain('OpenFreeMap');
    expect(anonVisibleText.toLowerCase()).not.toContain('beneficios');

    const authHtml = renderToString(
      React.createElement(SittoPublicHomePage, { initialAuthenticated: true })
    );
    expect(authHtml).toContain('Ir a mi Overview');
  });

  it('renderiza /overview estratégico sin línea inferior en nav, con 4 KPIs, sin barra lateral, sin efecto neón ni logos decorativos', () => {
    const emptyHtml = renderToString(
      React.createElement(SittoOverviewClient, {
        user: {
          sittoAccountId: '01950000-0000-7000-8000-000000000001',
          handle: 'ana_py',
          fullName: 'Ana Rodríguez',
          email: 'ana@empresa.com.py',
          avatarUrl: null,
          rolOperativo: 'LIDER_EQUIPO',
        },
        workSummary: {
          activeProjectCount: 0,
          assignedOpenCount: 0,
          overdueCount: 0,
          dueTodayCount: 0,
          recentProjects: [],
        },
        connectSummary: {
          totalContacts: 0,
          pendingAllyConfirmations: 0,
          verifiedClientUses: 0,
          allyPendingInbox: 0,
          isVerifiedAlly: false,
          ownedAlliesCount: 0,
          recentContacts: [],
        },
      })
    ).replace(/<!-- -->/g, '');
    const visibleText = emptyHtml.replace(/<[^>]+>/g, ' ');

    expect(emptyHtml).not.toContain('<aside');
    expect(emptyHtml).not.toContain('sitto-ambient-glow');
    expect(emptyHtml).not.toContain('aria-label="Workspace"');
    expect(emptyHtml).not.toContain('aria-label="Connect"');
    expect(emptyHtml).not.toContain('aria-label="Centro ID"');
    expect(emptyHtml).not.toContain('aria-label="Sitto ERP"');

    // Header de overview sin border-b
    const headerMatch = emptyHtml.match(/<header[^>]*>/);
    expect(headerMatch).toBeTruthy();
    expect(headerMatch?.[0]).not.toContain('border-b');

    // 5 KPIs estratégicos de OverviewPulseMetrics (incluye CRM y Sitto ERP)
    expect(visibleText).toContain('Proyectos activos');
    expect(visibleText).toContain('Tareas asignadas');
    expect(visibleText).toContain('Contactos en Connect');
    expect(visibleText).toContain('Oportunidades CRM');
    expect(visibleText).toContain('Sitto ERP');

    expect(visibleText).toContain('Hola, Ana');
    expect(visibleText).toContain('Abrir Workspace');
    expect(visibleText).toContain('Abrir CRM');
    expect(visibleText).toContain('Explorar Connect');
    expect(visibleText).toContain('Crear proyecto');
    expect(visibleText).toContain('Acceso ERP');
    expect(visibleText).toContain('Gestionar Centro ID');

    // El nav superior no contiene ningún SVG/icono
    const navMatch = emptyHtml.match(/<nav[^>]*>[\s\S]*?<\/nav>/);
    expect(navMatch).toBeTruthy();
    expect(navMatch?.[0]).not.toContain('<svg');

    // Nombres únicos sin prefijo Sitto en Workspace, Connect y Centro ID
    expect(visibleText).not.toContain('Sitto Workspaces');
    expect(visibleText).not.toContain('Sitto Connect');
    expect(visibleText).not.toContain('Sitto ID');
  });
});