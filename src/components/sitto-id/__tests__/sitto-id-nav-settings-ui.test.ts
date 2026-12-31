import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Nav Superior, Centro ID y Configuración Workspace — Mobile First', () => {
  const root = process.cwd();

  it('StudioAppShell incluye CRM en menú móvil, enlaza Mi cuenta a /id cuando hay sesión y usa botones ghost en cabecera', () => {
    const src = fs.readFileSync(
      path.join(root, 'src/components/studio/StudioAppShell.tsx'),
      'utf8'
    );
    expect(src).toContain("href=\"/crm\"");
    expect(src).toContain("href={sesionAuthActiva ? '/id' : '/acceso'}");
    expect(src).toContain('border-transparent hover:bg-[var(--studio-elevated)]');
  });

  it('SittoIdCenterShell promueve 5 secciones en primer nivel con Privacidad directa y barra inferior limpia', () => {
    const src = fs.readFileSync(
      path.join(root, 'src/components/sitto-id/SittoIdCenterShell.tsx'),
      'utf8'
    );
    expect(src).toContain("OVERVIEW: 'Resumen'");
    expect(src).toContain("SHARING: 'Privacidad'");
    expect(src).toContain("id: 'id-mob-priv'");
    expect(src).toContain('hideMobileMore');
    expect(src).not.toContain('isSecurityGroup');
  });

  it('SittoIdOverviewPanel incluye acceso a CRM, oculta correo por defecto y alerta MFA pendiente en ámbar', () => {
    const src = fs.readFileSync(
      path.join(root, 'src/components/sitto-id/SittoIdOverviewPanel.tsx'),
      'utf8'
    );
    expect(src).toContain('href="/crm"');
    expect(src).toContain('<SittoSolutionMark id="crm" size="sm" />');
    expect(src).toContain('Correo oculto');
    expect(src).toContain('text-[#B45309] dark:text-amber-300');
  });

  it('SittoIdOrganizationsPanel usa tarjetas móviles (md:hidden) junto a la tabla desktop', () => {
    const src = fs.readFileSync(
      path.join(root, 'src/components/sitto-id/SittoIdOrganizationsPanel.tsx'),
      'utf8'
    );
    expect(src).toContain('className="md:hidden space-y-2.5"');
    expect(src).toContain('className="hidden md:block overflow-x-auto"');
  });

  it('SittoIdProfileCustomPanel usa sittoIdFetch sin fetch crudo y muestra barra flotante de cambios sin guardar', () => {
    const src = fs.readFileSync(
      path.join(root, 'src/components/sitto-id/SittoIdProfileCustomPanel.tsx'),
      'utf8'
    );
    expect(src).not.toMatch(/\bfetch\s*\(/);
    expect(src).toContain('Tenés cambios sin guardar');
    expect(src).toContain('Descartar');
    expect(src).not.toContain('reservas asignadas');
  });

  it('WorkspacesAccountSettingsPanel elimina ScopeChip y toggles duplicados de privacidad, y cumple Precision Studio', () => {
    const src = fs.readFileSync(
      path.join(root, 'src/components/workspaces/WorkspacesAccountSettingsPanel.tsx'),
      'utf8'
    );
    expect(src).not.toContain('ScopeChip');
    expect(src).not.toContain('savePrivacy');
    expect(src).toContain('Cuenta Sitto ID');
    expect(src).toContain('Invitar o agregar');
    expect(src).toContain('MobileBottomSheetSelect');
    expect(src).toContain('min-w-0 overflow-hidden');
    expect(src).toContain('Datos fiscales opcionales');
    expect(src).toContain('Buscar por nombre, @usuario o equipo...');
    expect(src).not.toMatch(/\bfetch\s*\(/);
    expect(src).not.toContain('border-l-4');
  });

  it('WorkspacesAgileOverview, WorkspacesTeamsPanel, NotificationsPopover y /home cumplen auditoría Mobile First y Precision Studio v4.0', () => {
    const bellSrc = fs.readFileSync(
      path.join(root, 'src/components/workspaces/WorkspaceNotificationsPopover.tsx'),
      'utf8'
    );
    expect(bellSrc).toContain('border border-transparent hover:bg-[var(--studio-elevated)]');

    const agileSrc = fs.readFileSync(
      path.join(root, 'src/components/workspaces/WorkspacesAgileOverview.tsx'),
      'utf8'
    );
    expect(agileSrc).not.toContain('Completed / Activas');
    expect(agileSrc).toContain('Continuar:');
    expect(agileSrc).toContain('hidden sm:inline-flex');
    expect(agileSrc).not.toMatch(/\bfetch\s*\(/);
    expect(agileSrc).not.toContain('border-l-4');

    const teamsSrc = fs.readFileSync(
      path.join(root, 'src/components/workspaces/WorkspacesTeamsPanel.tsx'),
      'utf8'
    );
    expect(teamsSrc).toContain('MobileBottomSheetSelect');
    expect(teamsSrc).toContain('SittoUserAvatar');
    expect(teamsSrc).toContain('Integrantes (');
    expect(teamsSrc).not.toMatch(/\bfetch\s*\(/);
    expect(teamsSrc).not.toContain('border-l-4');

    const bentoSrc = fs.readFileSync(
      path.join(root, 'src/components/home/ModuleBentoShowcase.tsx'),
      'utf8'
    );
    expect(bentoSrc).not.toContain('Tablero Kanban fluido');
    expect(bentoSrc).not.toContain('Equipos híbridos');
    expect(bentoSrc).not.toContain('Contacto externo directo');
    expect(bentoSrc).not.toContain('Confirmación en Mi Actividad');
    expect(bentoSrc).not.toContain('Pipeline comercial');
    expect(bentoSrc).not.toContain('Agenda y prospectos');

    const navHomeSrc = fs.readFileSync(
      path.join(root, 'src/components/home/HomeNavbar.tsx'),
      'utf8'
    );
    expect(navHomeSrc).toContain('Soluciones');
    expect(navHomeSrc).toContain('Flujos');
    expect(navHomeSrc).toContain('Guías');
    expect(navHomeSrc).toContain('Crear cuenta gratis');

    const pubHomeSrc = fs.readFileSync(
      path.join(root, 'src/components/home/SittoPublicHomePage.tsx'),
      'utf8'
    );
    expect(pubHomeSrc).not.toContain('EcosystemDirectory');
  });
});
