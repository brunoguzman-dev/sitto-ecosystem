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
    expect(src).not.toMatch(/\bfetch\s*\(/);
    expect(src).not.toContain('border-l-4');
  });
});
