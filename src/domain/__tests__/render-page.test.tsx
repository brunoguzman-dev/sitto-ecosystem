import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';

vi.mock('@/store/useSittoOpsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/store/useSittoOpsStore')>();
  const wrapped = ((selector?: (s: unknown) => unknown) => {
    const st = actual.useSittoOpsStore.getState();
    return typeof selector === 'function' ? selector(st) : st;
  }) as typeof actual.useSittoOpsStore;
  Object.assign(wrapped, actual.useSittoOpsStore);
  return { ...actual, useSittoOpsStore: wrapped };
});

import SittoWorkspacePage from '@/app/page';
import SittoErpPage from '@/app/erp/page';
import SittoErpSubmodulePage from '@/app/erp/[...slug]/page';
import SittoErpGatePage from '@/app/erp/gate/page';
import SittoWorkspacesPage from '@/app/workspaces/page';
import AccesoSittoPage from '@/app/acceso/page';
import { AuthOnboardingModal } from '@/components/auth/AuthOnboardingModal';
import { normalizarUsernameSitto } from '@/lib/ops-logic';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

describe('Render SSR sin errores de interfaz ni datos falsos (Next.js App Router)', () => {
  beforeEach(() => {
    useSittoOpsStore.getState().resetearDemo();
  });

  it('arranca en estado virgen mostrando Sitto Home estilo Welcome conectado a /erp, /workspaces y /acceso sin software embebido ni competidores', () => {
    const html = renderToString(<SittoWorkspacePage />);
    expect(html).toContain('Sitto ERP');
    expect(html).toContain('Sitto Workspaces');
    expect(html).toContain('Sitto Wallet');
    expect(html).toContain('Coworkings');
    expect(html).toContain('Oficinas Privadas');
    expect(html).toContain('Cafeterías');
    expect(html).toContain('Otros');
    expect(html).toContain('/erp');
    expect(html).toContain('/workspaces');
    expect(html).toContain('Iniciar sesión');
    expect(html).toContain('sitto-logo-box');
    expect(html).not.toContain('Navegación inferior móvil');
    expect(html).not.toContain('Contraer barra lateral');
    expect(html).not.toContain('Croissant');
    expect(html).not.toContain('SAP');
    expect(html).not.toContain('Odoo');
    expect(html).not.toContain('Power BI');
    expect(html).not.toContain('Valentina');
    expect(html).not.toContain('Lucas Benítez');
    expect(html).not.toContain('SITTO2026');
    expect(html).not.toContain('ACCESO RÁPIDO DEMO');
    expect(html).not.toContain('Grupo Corporativo Atlas');
    expect(html).not.toContain('Cambiar Rol');

    const htmlAcceso = renderToString(<AccesoSittoPage />);
    expect(htmlAcceso).not.toContain('Acceso a Sitto Workspace');
    expect(htmlAcceso).toContain('Ingresá con tu cuenta personal de Sitto');
    expect(htmlAcceso).toContain('Iniciar sesión');
    expect(htmlAcceso).toContain('Crear cuenta');
    expect(htmlAcceso).not.toContain('SITTO2026');
  });

  it('aísla estrictamente las vistas por rol autenticado (Líder, Colaborador, Admin)', () => {
    // 1. Colaborador autenticado opera en Sitto Workspaces / piso y queda bloqueado en /erp
    const colab = useSittoOpsStore.getState().registrarCuentaPersonal({
      nombreUsuario: 'Lucas Vera',
      username: 'lucas_v',
      email: 'lucasv@test.local',
      password: 'password123',
      especialidad: 'Frontend UI',
      rol: 'COLABORADOR',
    });
    expect(colab.ok).toBe(true);

    const htmlWsColab = renderToString(<SittoWorkspacesPage />).replace(/<!-- -->/g, '');
    expect(htmlWsColab).toContain('Lucas Vera');
    expect(htmlWsColab).toContain('Colaborador');
    expect(htmlWsColab).toContain('Sitto Workspaces');
    expect(htmlWsColab).toContain('Panel Ágil');
    expect(htmlWsColab).toContain('Proyectos');
    expect(htmlWsColab).not.toContain('Operación de Red Sitto');
    expect(htmlWsColab).not.toContain('Cambiar Rol');

    const htmlColabErpBloqueado = renderToString(<SittoErpPage />).replace(/<!-- -->/g, '');
    expect(htmlColabErpBloqueado).toContain('Acceso restringido por rol');

    // 2. Líder registra su cuenta y equipo en Workspaces y Sitto ERP
    useSittoOpsStore.getState().cerrarSesionAuth();
    const lid = useSittoOpsStore.getState().registrarCuentaYEquipo({
      nombreUsuario: 'Clara Franco',
      username: 'clara_f',
      email: 'clara@equipo.local',
      password: 'password123',
      organizacionNombre: 'Equipo Alpha',
      nombreEquipo: 'Producto Alpha',
      plantillaId: 'STARTUP_TECH',
    });
    expect(lid.ok).toBe(true);

    const htmlHomeLider = renderToString(<SittoWorkspacePage />).replace(/<!-- -->/g, '');
    expect(htmlHomeLider).toContain('Clara Franco');
    expect(htmlHomeLider).toContain('Bienvenido de nuevo, Clara');
    expect(htmlHomeLider).toContain('Unirme con código');
    expect(htmlHomeLider).toContain('/erp');
    expect(htmlHomeLider).toContain('/workspaces');

    const htmlWsLider = renderToString(<SittoWorkspacesPage />).replace(/<!-- -->/g, '');
    expect(htmlWsLider).toContain('Sitto Workspaces');
    expect(htmlWsLider).toContain('Panel Ágil');
    expect(htmlWsLider).toContain('Proyectos');
    expect(htmlWsLider).toContain('Equipos y Modalidad');
    expect(htmlWsLider).not.toContain('Operación de Red Sitto');
    expect(htmlWsLider).not.toContain('Cambiar Rol');

    // 3. Admin registra su cuenta corporativa y accede a los 16 módulos ERP + Panel Workspaces
    useSittoOpsStore.getState().cerrarSesionAuth();
    const adm = useSittoOpsStore.getState().registrarCuentaYEquipo({
      nombreUsuario: 'Raúl Benítez',
      username: 'raul_adm',
      email: 'raul@corp.local',
      password: 'password123',
      organizacionNombre: 'Corp Real S.A.',
      nombreEquipo: 'Operaciones',
      plantillaId: 'CORPORATIVO_ENTERPRISE',
      rolCreador: 'ADMIN_CORP',
    });
    expect(adm.ok).toBe(true);

    const htmlErpAdmin = renderToString(<SittoErpPage />).replace(/<!-- -->/g, '');
    expect(htmlErpAdmin).toContain('Sitto ERP');
    expect(htmlErpAdmin).toContain('Corp Real S.A.');
    expect(htmlErpAdmin).toContain('16 módulos');
    expect(htmlErpAdmin).not.toContain('Grupo Corporativo Atlas');
    expect(htmlErpAdmin).not.toContain('Cambiar Rol');

    const htmlWsAdmin = renderToString(<SittoWorkspacesPage />).replace(/<!-- -->/g, '');
    expect(htmlWsAdmin).toContain('Panel Ágil');
    expect(htmlWsAdmin).toContain('Proyectos');
    expect(htmlWsAdmin).toContain('Equipos y Modalidad');
    expect(htmlWsAdmin).not.toContain('Espacios y Mapa');
  });

  it('Sprint 5 — Carga macro simulación 10 empresas (>50 usu.), preferencias Dark Mode, BI Dinámico y restauración virgen', () => {
    const sim = useSittoOpsStore.getState().cargarSimulacionMacro10Empresas();
    expect(sim.totalEmpresas).toBe(10);
    expect(sim.totalEquipos).toBeGreaterThan(7);
    expect(sim.totalUsuarios).toBeGreaterThan(50);

    const stSim = useSittoOpsStore.getState();
    expect(stSim.empresas).toHaveLength(10);
    expect(stSim.equipos.length).toBeGreaterThanOrEqual(12);
    expect(stSim.cuentasRegistradas.length).toBeGreaterThanOrEqual(55);
    expect(stSim.ultimaSimulacionMacro?.totalEmpresas).toBe(10);

    // Accesibilidad visual + jornada >5h y pausa activa
    stSim.setTemaVisual('OSCURO');
    stSim.setEscalaTexto('GRANDE');
    stSim.setDensidadInterfaz('COMPACTA');
    stSim.simularJornadaExtendida5Horas();
    expect(useSittoOpsStore.getState().temaVisual).toBe('OSCURO');
    expect(useSittoOpsStore.getState().escalaTexto).toBe('GRANDE');
    expect(useSittoOpsStore.getState().densidadInterfaz).toBe('COMPACTA');
    expect(useSittoOpsStore.getState().minutosJornadaActiva).toBeGreaterThanOrEqual(300);

    stSim.registrarPausaActivaDescanso();
    expect(useSittoOpsStore.getState().minutosJornadaActiva).toBeLessThan(300);

    // Restauración estricta a estado virgen sin contaminación persistente
    useSittoOpsStore.getState().resetearDemo();
    const stVirgen = useSittoOpsStore.getState();
    expect(stVirgen.empresas).toHaveLength(0);
    expect(stVirgen.cuentasRegistradas).toHaveLength(0);
    expect(stVirgen.ultimaSimulacionMacro).toBeNull();
    expect(stVirgen.temaVisual).toBe('OSCURO');
    stVirgen.setTemaVisual('CLARO');
    expect(useSittoOpsStore.getState().temaVisual).toBe('CLARO');
    stVirgen.setTemaVisual('OSCURO');
  });

  it('arranca 100% limpio sin cuentas precargadas y aísla estrictamente dos empresas registradas reales en Admin', () => {
    // Arranque productivo virgen: cero cuentas precargadas ni bypass demo
    expect(useSittoOpsStore.getState().cuentasRegistradas).toHaveLength(0);
    expect(useSittoOpsStore.getState().empresas).toHaveLength(0);
    expect(
      useSittoOpsStore.getState().iniciarSesionAuth('@valeria.dominguez', 'AdminSur#2026').ok
    ).toBe(false);

    const htmlLogin = renderToString(<SittoWorkspacePage />).replace(/<!-- -->/g, '');
    expect(htmlLogin).toContain('Iniciar sesión');
    expect(htmlLogin).not.toContain('valeria.dominguez');
    expect(htmlLogin).not.toContain('AdminSur#2026');

    // Alta real de Empresa 1 y Empresa 2 (sin datos sembrados)
    expect(
      useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Valeria Domínguez',
        username: 'valeria.dominguez',
        email: 'v.dominguez@grupoindustrial.com.py',
        password: 'PasswordProd#1',
        rolCreador: 'ADMIN_CORP',
        organizacionNombre: 'Grupo Industrial Sur S.A.',
        nombreEquipo: 'Plataforma Core & ERP',
        plantillaId: 'STARTUP_TECH',
      }).ok
    ).toBe(true);
    useSittoOpsStore.getState().cerrarSesionAuth();

    expect(
      useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Rodrigo Acosta',
        username: 'rodrigo.acosta',
        email: 'r.acosta@andp.gob.py',
        password: 'PasswordProd#2',
        rolCreador: 'ADMIN_CORP',
        organizacionNombre: 'Agencia Nacional de Datos Públicos',
        nombreEquipo: 'Transformación Digital',
        plantillaId: 'CORPORATIVO_ENTERPRISE',
      }).ok
    ).toBe(true);

    const htmlAdm2 = renderToString(<SittoErpPage />).replace(/<!-- -->/g, '');
    expect(htmlAdm2).toContain('Agencia Nacional de Datos Públicos');
    expect(htmlAdm2).not.toContain('Grupo Industrial Sur S.A.');

    // Volver a Admin 1: solo ve Empresa 1
    useSittoOpsStore.getState().cerrarSesionAuth();
    expect(
      useSittoOpsStore.getState().iniciarSesionAuth('@valeria.dominguez', 'PasswordProd#1').ok
    ).toBe(true);
    const htmlAdm1 = renderToString(<SittoErpPage />).replace(/<!-- -->/g, '');
    expect(htmlAdm1).toContain('Grupo Industrial Sur S.A.');
    expect(htmlAdm1).not.toContain('Agencia Nacional de Datos Públicos');

    useSittoOpsStore.getState().resetearDemo();
  });

  it('usa logotipo oficial de Sitto en Login/Acceso, elimina badge superior de rol e incluye NAV contraíble/extraíble y toggle sutil de modo oscuro', () => {
    const htmlLogin = renderToString(<SittoWorkspacePage />).replace(/<!-- -->/g, '');
    expect(htmlLogin).toContain('aria-label="Sitto"');
    expect(htmlLogin).toContain('sitto-logo-box');
    expect(htmlLogin).toContain('sitto-logo-wordmark');
    expect(htmlLogin).not.toContain('>S</div>');

    expect(
      useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Valeria Domínguez',
        username: 'valeria.dominguez',
        email: 'v.dominguez@grupoindustrial.com.py',
        password: 'PasswordProd#1',
        rolCreador: 'ADMIN_CORP',
        organizacionNombre: 'Grupo Industrial Sur S.A.',
        nombreEquipo: 'Plataforma Core & ERP',
        plantillaId: 'STARTUP_TECH',
      }).ok
    ).toBe(true);

    const htmlErpWorkspace = renderToString(<SittoErpPage />).replace(/<!-- -->/g, '');
    // Controles del NAV izquierdo contraíble/extraíble, dock móvil limpio (5 slots + "Más") y toggle sutil de Dark Mode
    expect(htmlErpWorkspace).toContain('aria-label="Contraer barra lateral"');
    expect(htmlErpWorkspace).toContain('aria-label="Extraer menú lateral"');
    expect(htmlErpWorkspace).toContain('aria-label="Alternar Modo Oscuro"');
    expect(htmlErpWorkspace).toContain('aria-label="Mostrar más opciones"');
    const navMovilMatch = htmlErpWorkspace.match(
      /<nav aria-label="Navegación inferior móvil"[\s\S]*?<\/nav>/
    );
    expect(navMovilMatch?.[0]).toContain('grid-cols-5');
    expect(navMovilMatch?.[0]).not.toContain('grid-cols-7');
    // Eliminado el chip grueso antiguo "Tema Claro ·" y badge superior de rol
    expect(htmlErpWorkspace).not.toContain('Tema Claro ·');
    expect(htmlErpWorkspace).not.toContain('Modo Oscuro ·');
    expect(htmlErpWorkspace).not.toContain('uppercase tracking-wider">Administrador</span>');

    useSittoOpsStore.getState().resetearDemo();
  });

  it('arquitectura secuencial de Login y Crear cuenta: Paso 1 muestra solo identidad personal sin sobrecarga de roles ni empresa', () => {
    const htmlLogin = renderToString(
      <AuthOnboardingModal abierto={true} modoPantallaCompleta={true} initialTab="LOGIN" />
    ).replace(/<!-- -->/g, '');
    expect(htmlLogin).toContain('Ingresá con tu cuenta personal de Sitto');
    expect(htmlLogin).toContain('aria-label="Mostrar contraseña"');
    expect(htmlLogin).toContain('Creá tu cuenta');
    expect(htmlLogin).not.toContain('AdminSur#2026');

    const htmlRegistroPaso1 = renderToString(
      <AuthOnboardingModal abierto={true} modoPantallaCompleta={true} initialTab="REGISTRO" />
    ).replace(/<!-- -->/g, '');
    expect(htmlRegistroPaso1).toContain('1. Tu cuenta');
    expect(htmlRegistroPaso1).toContain('2. Tu rol');
    expect(htmlRegistroPaso1).toContain('3. Tu espacio');
    expect(htmlRegistroPaso1).toContain('Nombre y apellido');
    expect(htmlRegistroPaso1).toContain('Usuario único (@handle)');
    expect(htmlRegistroPaso1).toContain('Correo electrónico');
    expect(htmlRegistroPaso1).toContain('Continuar');
    expect(htmlRegistroPaso1).not.toContain('¿Cuál es tu rol en Sitto?');
    expect(htmlRegistroPaso1).not.toContain('Presupuesto sesión (Gs.)');
    expect(normalizarUsernameSitto('Sofía Secuencial'.replace(/\s+/g, '.'))).toBe('sofia.secuencial');
  });

  it('refleja la propuesta dual separada Sitto ERP + Sitto Workspaces en Sitto Home alineada a los planes oficiales sin Pitch ni competidores', () => {
    const htmlHome = renderToString(<SittoWorkspacePage />).replace(/<!-- -->/g, '');
    expect(htmlHome).toContain('Sitto ERP');
    expect(htmlHome).toContain('Sitto Workspaces');
    expect(htmlHome).toContain('Sitto Wallet');
    expect(htmlHome).toContain('Coworkings');
    expect(htmlHome).toContain('Oficinas Privadas');
    expect(htmlHome).toContain('Cafeterías');
    expect(htmlHome).toContain('Otros');
    expect(htmlHome).toContain('Abrir Sitto ERP');
    expect(htmlHome).toContain('Explorar Sitto Workspaces');
    expect(htmlHome).toContain('Guía rápida');
    expect(htmlHome).toContain('Finanzas y Contabilidad');
    expect(htmlHome).toContain('Entrada');
    expect(htmlHome).toContain('Gratis');
    expect(htmlHome).toContain('Equipo');
    expect(htmlHome).toContain('Gs. 45.000');
    expect(htmlHome).toContain('Enterprise');
    expect(htmlHome).toContain('USD 80');
    expect(htmlHome).toContain('Crear cuenta y empezar');
    expect(htmlHome).toContain('Plataformas');
    expect(htmlHome).toContain('Módulos ERP');
    expect(htmlHome).toContain('Espacios y Red');
    expect(htmlHome).toContain('Información');
    expect(htmlHome).toContain('Planes y Precios');
    expect(htmlHome).toContain('Localización Fiscal PY');
    expect(htmlHome).toContain('+595 982 579016');
    expect(htmlHome).not.toContain('/pitch');
    expect(htmlHome).not.toContain('Presentación Demo');
    expect(htmlHome).not.toContain('Slack');
    expect(htmlHome).not.toContain('Notion');
    expect(htmlHome).not.toContain('Croissant');
    expect(htmlHome).not.toContain('SAP');
    expect(htmlHome).not.toContain('Odoo');
    expect(htmlHome).not.toContain('Power BI');
    expect(htmlHome).not.toContain('Core Gate 00');
  });

  it('separa estrictamente /erp (Sitto ERP) y /workspaces (Sitto Workspaces administrado por Sitto + Wallet exclusiva) con aislamiento por rol', () => {
    // 1. Sin sesión -> /erp pide acceso; /workspaces permite explorar red administrada por Sitto
    const htmlErpAnon = renderToString(<SittoErpPage />).replace(/<!-- -->/g, '');
    expect(htmlErpAnon).toContain('Iniciar sesión');
    expect(htmlErpAnon).toContain('Crear cuenta');
    expect(htmlErpAnon).toContain('Sitto ERP');

    const htmlWsAnon = renderToString(<SittoWorkspacesPage />).replace(/<!-- -->/g, '');
    expect(htmlWsAnon).toContain('Iniciar sesión');
    expect(htmlWsAnon).toContain('Crear cuenta');
    expect(htmlWsAnon).toContain('Sitto Workspaces');
    expect(htmlWsAnon).toContain('Panel Ágil');
    expect(htmlWsAnon).not.toContain('Coworkings');
    expect(htmlWsAnon).not.toContain('Oficinas Privadas');
    expect(htmlWsAnon).not.toContain('Cafeterías');
    expect(htmlWsAnon).not.toContain('Sitto Wallet');
    expect(htmlWsAnon).not.toContain('Croissant');
    expect(htmlWsAnon).not.toContain('WeWork');

    // 2. ADMIN_CORP autenticado: /erp 100% libre de Workspaces, Wallet y competidores; /workspaces sin ERP
    const regAdm = useSittoOpsStore.getState().registrarCuentaYEquipo({
      nombreUsuario: 'Marcos Ibarra',
      username: 'marcos_erp',
      email: 'marcos@empresa.py',
      password: 'Password2026!',
      organizacionNombre: 'Distribuidora Central S.A.',
      nombreEquipo: 'Finanzas & Ops',
      plantillaId: 'CORPORATIVO_ENTERPRISE',
      rolCreador: 'ADMIN_CORP',
    });
    expect(regAdm.ok).toBe(true);

    const htmlErpAdm = renderToString(<SittoErpPage />).replace(/<!-- -->/g, '');
    expect(htmlErpAdm).toContain('Sitto ERP');
    expect(htmlErpAdm).toContain('Módulos');
    expect(htmlErpAdm).toContain('Favoritos');
    for (const modLabel of [
      '01. Gestión',
      '02. Finanzas',
      '03. CRM',
      '04. Oportunidades',
      '05. Ventas - Clientes',
      '06. Compras - Proveedores',
      '07. Socios de Negocios',
      '08. Gestión de Bancos',
      '09. Inventario',
      '10. Recursos',
      '11. Producción',
      '12. MRP',
      '13. Servicio',
      '14. Recursos Humanos',
      '15. Gestión de Proyectos',
      '16. Informes, BI &amp; IA',
    ]) {
      expect(htmlErpAdm).toContain(modLabel);
    }
    expect(htmlErpAdm).toContain('PY_SIFEN');
    expect(htmlErpAdm).not.toContain('01·07');
    expect(htmlErpAdm).not.toContain('03–06');
    expect(htmlErpAdm).not.toContain('08–12');
    expect(htmlErpAdm).not.toContain('13–16');
    expect(htmlErpAdm).not.toContain('Objetivos OKR');
    expect(htmlErpAdm).not.toContain('Entregables &amp; Docs');
    expect(htmlErpAdm).not.toContain('Monitor 360°');
    expect(htmlErpAdm).not.toContain('Workspaces');
    expect(htmlErpAdm).not.toContain('Wallet');
    expect(htmlErpAdm).not.toContain('Billetera');
    expect(htmlErpAdm).not.toContain('Croissant');
    expect(htmlErpAdm).not.toContain('SAP');
    expect(htmlErpAdm).not.toContain('Odoo');
    expect(htmlErpAdm).not.toContain('Power BI');
    expect(htmlErpAdm).not.toContain('ERP_SITTO_PLUS');
    expect(htmlErpAdm).not.toContain('Reiniciar Datos Demo');
    expect(htmlErpAdm).not.toContain('Flujo Comercial 5 Pasos');
    expect(htmlErpAdm).not.toContain('Core Gate 00');
    expect(htmlErpAdm).not.toContain('OData v4 AST');
    expect(htmlErpAdm).not.toContain('Locks Pesimistas');
    expect(htmlErpAdm).not.toContain('NUMERIC(19,6)');

    const htmlErpJe = renderToString(
      <SittoErpSubmodulePage params={{ slug: ['finance', 'journal-entries'] }} />
    ).replace(/<!-- -->/g, '');
    expect(htmlErpJe).toContain('Asiento contable');
    expect(htmlErpJe).toContain('/erp/finance/journal-entries');
    expect(htmlErpJe).toContain('Crear');
    expect(htmlErpJe).toContain('Buscar');
    expect(htmlErpJe).toContain('Ver/Editar');
    expect(htmlErpJe).not.toContain('Workspaces');
    expect(htmlErpJe).not.toContain('SAP');

    const htmlErpOrder = renderToString(
      <SittoErpSubmodulePage params={{ slug: ['sales', 'orders'] }} />
    ).replace(/<!-- -->/g, '');
    expect(htmlErpOrder).toContain('Pedido de venta');
    expect(htmlErpOrder).toContain('Contenido');
    expect(htmlErpOrder).toContain('Logística');
    expect(htmlErpOrder).toContain('Finanzas');
    expect(htmlErpOrder).toContain('Anexos');
    expect(htmlErpOrder).toContain('Campos de Usuario (UDF)');
    expect(htmlErpOrder).toContain('Copiar de');
    expect(htmlErpOrder).toContain('Copiar a');
    expect(htmlErpOrder).toContain('Vista previa de asiento');
    expect(htmlErpOrder).toContain('Mapa de relaciones');

    // 8 Pantallas operativas reales (Socios, Artículos, Oferta, Pedido, Entrega, Factura, Informes RG 90, Pagos recibidos)
    const realFlowChecks: Array<{ slug: string[]; expected: string[] }> = [
      {
        slug: ['business-partners', 'master'],
        expected: ['Datos maestros de socio de negocios', 'Grupo Industrial Sur S.A.', '80091234-9'],
      },
      {
        slug: ['inventory', 'items'],
        expected: ['Datos maestros de artículo e inventario', 'En Stock', 'Comprometido', 'Disponible', 'Costo Promedio'],
      },
      {
        slug: ['sales', 'quotations'],
        expected: ['Oferta de venta', 'Nueva Oferta'],
      },
      {
        slug: ['sales', 'deliveries'],
        expected: ['Entrega', 'Copiar desde Pedido', 'Vista previa de asiento'],
      },
      {
        slug: ['sales', 'invoices'],
        expected: ['Factura de clientes', 'Copiar de', 'Vista previa de asiento', 'Descargar KuDE', 'Descargar XML'],
      },
      {
        slug: ['sales', 'reports'],
        expected: ['Libro IVA Ventas', 'Exportar RG 90 (CSV)', 'Exportar RG 90 (JSON)'],
      },
      {
        slug: ['banking', 'incoming-payments'],
        expected: ['Pagos recibidos', 'Vista previa de asiento'],
      },
    ];

    for (const check of realFlowChecks) {
      const htmlScreen = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      for (const token of check.expected) {
        expect(htmlScreen).toContain(token);
      }
      expect(htmlScreen).not.toContain('Reiniciar Datos Demo');
      expect(htmlScreen).not.toContain('Cargar Datos Demo');
      expect(htmlScreen).not.toContain('Workspaces');
      expect(htmlScreen).not.toContain('Wallet');
      expect(htmlScreen).not.toContain('Croissant');
      expect(htmlScreen).not.toContain('SAP');
      expect(htmlScreen).not.toContain('Odoo');
      expect(htmlScreen).not.toContain('Power BI');
    }

    // S02: Pantallas dedicadas del Módulo 01 (Gestión) sin términos prohibidos
    const adminChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['admin', 'companies'], expectedText: 'Sociedades registradas en la instancia ERP' },
      { slug: ['admin', 'init', 'company-details'], expectedText: 'Identidad legal y fiscal' },
      { slug: ['admin', 'init', 'general-settings'], expectedText: 'Parametrizaciones generales' },
      { slug: ['admin', 'init', 'posting-periods'], expectedText: 'Generar ejercicio fiscal' },
      { slug: ['admin', 'init', 'document-numbering'], expectedText: 'Crear serie' },
      { slug: ['admin', 'init', 'document-settings'], expectedText: 'Plantilla de glosa contable automática' },
      { slug: ['admin', 'init', 'users'], expectedText: 'Licencia nominativa' },
      { slug: ['admin', 'users'], expectedText: 'Licencia nominativa' },
      { slug: ['admin', 'init', 'authorizations'], expectedText: 'Matriz efectiva registrada' },
      { slug: ['admin', 'init', 'data-ownership'], expectedText: 'Relación jerárquica' },
      { slug: ['admin', 'init', 'opening-balances'], expectedText: 'Contabilizar saldo inicial' },
      { slug: ['admin', 'definitions'], expectedText: 'Asistente Activación Tardía Multi-Branch' },
      { slug: ['admin', 'exchange-rates'], expectedText: 'Simulador exacto' },
      { slug: ['admin', 'approvals'], expectedText: 'Crear modelo de autorización' },
      { slug: ['admin', 'alerts'], expectedText: 'Sandbox READ ONLY' },
      { slug: ['admin', 'customization'], expectedText: 'Registrar UDF' },
      { slug: ['admin', 'utilities'], expectedText: 'Verificador de integridad contable' },
      { slug: ['admin', 'localization'], expectedText: 'Localización Paraguay' },
    ];
    for (const check of adminChecks) {
      const htmlAdmin = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlAdmin).toContain(check.expectedText);
      expect(htmlAdmin).not.toContain('Workspaces');
      expect(htmlAdmin).not.toContain('Wallet');
      expect(htmlAdmin).not.toContain('Croissant');
      expect(htmlAdmin).not.toContain('SAP');
      expect(htmlAdmin).not.toContain('Odoo');
      expect(htmlAdmin).not.toContain('Power BI');
    }

    // S03: Pantallas dedicadas del Módulo 02 (Finanzas) sin términos prohibidos
    const financeChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['finance'], expectedText: 'Plan de Cuentas (8 Cajones)' },
      { slug: ['finance', 'chart-of-accounts'], expectedText: '1. Activo' },
      { slug: ['finance', 'chart-of-accounts', 'edit'], expectedText: 'Reorganizar atributos del Plan de Cuentas' },
      { slug: ['finance', 'journal-entries'], expectedText: 'Crear asiento (Inmutable)' },
      { slug: ['finance', 'journal-vouchers'], expectedText: 'Crear lote preliminar' },
      { slug: ['finance', 'posting-templates'], expectedText: 'Crear modelo porcentual' },
      { slug: ['finance', 'recurring-postings'], expectedText: 'Ejecutar pendientes' },
      { slug: ['finance', 'reverse-transactions'], expectedText: 'Ejecutar Auto-Stornos programados' },
      { slug: ['finance', 'reconciliations'], expectedText: 'Reconciliar selección' },
      { slug: ['finance', 'fx-differences'], expectedText: 'Simular NIC 21' },
      { slug: ['finance', 'conversion-differences'], expectedText: 'Simular ajuste SC' },
      { slug: ['finance', 'period-end-closing'], expectedText: 'Ejecutar Cierre' },
      { slug: ['finance', 'cost-accounting'], expectedText: '5 Dimensiones' },
      { slug: ['finance', 'budgets'], expectedText: 'Definir y distribuir' },
      { slug: ['finance', 'fixed-assets'], expectedText: 'Depreciation Run y Cambio Ejercicio' },
      { slug: ['finance', 'report-templates'], expectedText: 'Guardar modelo' },
      { slug: ['finance', 'reports'], expectedText: 'Sumas y Saldos' },
      { slug: ['finance', 'tax-paraguay'], expectedText: 'Tributación DNIT Paraguay 2026' },
    ];
    for (const check of financeChecks) {
      const htmlFin = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlFin).toContain(check.expectedText);
      expect(htmlFin).not.toContain('Workspaces');
      expect(htmlFin).not.toContain('Wallet');
      expect(htmlFin).not.toContain('Croissant');
      expect(htmlFin).not.toContain('SAP');
      expect(htmlFin).not.toContain('Odoo');
      expect(htmlFin).not.toContain('Power BI');
    }

    // M16: Pantallas dedicadas del Módulo 16 (Informes, BI & IA) sin términos prohibidos
    const reportingChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['reports'], expectedText: 'Búsqueda Empresarial (Enterprise Search)' },
      { slug: ['reports', 'catalog'], expectedText: 'Catálogo de Informes Estándar y Financieros' },
      { slug: ['reports', 'query-manager'], expectedText: 'Generador SQL Read-Only' },
      { slug: ['reports', 'layouts'], expectedText: 'Precedencia Jerárquica de Impresión' },
      { slug: ['reports', 'dashboards'], expectedText: 'BI Gerencial Paraguay 2026 (Datos Reales SQL)' },
      { slug: ['reports', 'pivot'], expectedText: 'Análisis Interactivo Multidimensional' },
      { slug: ['reports', 'schedules'], expectedText: 'Programación Automática con Macros de Fecha' },
      { slug: ['reports', 'ai-copilot'], expectedText: 'Copiloto IA Analítico' },
    ];
    for (const check of reportingChecks) {
      const htmlRpt = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlRpt).toContain(check.expectedText);
      expect(htmlRpt).not.toContain('Workspaces');
      expect(htmlRpt).not.toContain('Wallet');
      expect(htmlRpt).not.toContain('Billetera');
      expect(htmlRpt).not.toContain('Croissant');
      expect(htmlRpt).not.toContain('SAP');
      expect(htmlRpt).not.toContain('Odoo');
      expect(htmlRpt).not.toContain('Power BI');
    }

    // M03: Pantallas dedicadas del Módulo 03 (CRM) sin términos prohibidos
    const crmChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['crm'], expectedText: 'Gestión Comercial y Pipeline CRM' },
      { slug: ['crm', 'activities'], expectedText: 'Gestión de Actividades, Recurrencia y Recordatorios' },
      { slug: ['crm', 'calendar'], expectedText: 'Calendario Comercial y Agenda de Equipo' },
      { slug: ['crm', 'campaigns', 'wizard'], expectedText: 'Asistente de Generación y Lanzamiento de Campañas' },
      { slug: ['crm', 'campaigns'], expectedText: 'Campañas de Marketing y Respuestas' },
      { slug: ['crm', 'target-groups'], expectedText: 'Grupos Objetivo y Segmentación de Audiencias' },
      { slug: ['crm', 'reports'], expectedText: 'Informes Analíticos CRM' },
    ];
    for (const check of crmChecks) {
      const htmlCrm = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlCrm).toContain(check.expectedText);
      expect(htmlCrm).not.toContain('Workspaces');
      expect(htmlCrm).not.toContain('Wallet');
      expect(htmlCrm).not.toContain('Billetera');
      expect(htmlCrm).not.toContain('Croissant');
      expect(htmlCrm).not.toContain('SAP');
      expect(htmlCrm).not.toContain('Odoo');
      expect(htmlCrm).not.toContain('Power BI');
    }

    // M04: Pantallas dedicadas del Módulo 04 (Oportunidades) sin términos prohibidos
    const oppChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['opportunities'], expectedText: 'Cartera Activa de Oportunidades' },
      { slug: ['opportunities', 'manage'], expectedText: 'Oportunidad (Ventas y Compras)' },
      { slug: ['opportunities', 'pipeline'], expectedText: 'Embudo de Oportunidades' },
      { slug: ['opportunities', 'reports'], expectedText: 'Informes de Oportunidades' },
    ];
    for (const check of oppChecks) {
      const htmlOpp = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlOpp).toContain(check.expectedText);
      expect(htmlOpp).not.toContain('Workspaces');
      expect(htmlOpp).not.toContain('Wallet');
      expect(htmlOpp).not.toContain('Billetera');
      expect(htmlOpp).not.toContain('Croissant');
      expect(htmlOpp).not.toContain('SAP');
      expect(htmlOpp).not.toContain('Odoo');
      expect(htmlOpp).not.toContain('Power BI');
    }

    // Módulo 06: 16 rutas reales de Compras y Proveedores
    const purChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['purchasing'], expectedText: 'Tablero Procure-to-Pay' },
      { slug: ['purchasing', 'requests'], expectedText: 'Solicitudes de Compra Internas' },
      { slug: ['purchasing', 'quotations'], expectedText: 'Ofertas de Compra / RFQ' },
      { slug: ['purchasing', 'quotations', 'compare'], expectedText: 'Asistente de Generación y Comparación de RFQ' },
      { slug: ['purchasing', 'orders'], expectedText: 'Pedidos de Compra / Purchase Orders' },
      { slug: ['purchasing', 'goods-receipts'], expectedText: 'Entradas de Mercancías OP / GRPO' },
      { slug: ['purchasing', 'return-requests'], expectedText: 'Solicitudes de Devolución a Proveedor' },
      { slug: ['purchasing', 'goods-returns'], expectedText: 'Devolución de Mercancías a Proveedor' },
      { slug: ['purchasing', 'down-payment-requests'], expectedText: 'Solicitudes de Anticipo a Proveedores' },
      { slug: ['purchasing', 'down-payment-invoices'], expectedText: 'Facturas de Anticipo a Proveedores' },
      { slug: ['purchasing', 'invoices'], expectedText: 'Facturas de Proveedores / A/P Invoice' },
      { slug: ['purchasing', 'reserve-invoices'], expectedText: 'Facturas de Reserva de Proveedores' },
      { slug: ['purchasing', 'credit-memos'], expectedText: 'Notas de Crédito de Proveedores' },
      { slug: ['purchasing', 'autofacturas'], expectedText: 'Emisión de Autofacturas DNIT y Retención IRE' },
      { slug: ['purchasing', 'landed-costs'], expectedText: 'Precios de Entrega / Landed Costs' },
      { slug: ['purchasing', 'recurring'], expectedText: 'Transacciones Periódicas de Compras' },
      { slug: ['purchasing', 'reports'], expectedText: 'Informes de Compras, Libro IVA Compras y Retenciones' },
    ];
    for (const check of purChecks) {
      const htmlPur = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlPur).toContain(check.expectedText);
      expect(htmlPur).not.toContain('Workspaces');
      expect(htmlPur).not.toContain('Wallet');
      expect(htmlPur).not.toContain('Billetera');
      expect(htmlPur).not.toContain('Croissant');
      expect(htmlPur).not.toContain('SAP');
      expect(htmlPur).not.toContain('Odoo');
      expect(htmlPur).not.toContain('Power BI');
    }

    // Módulo 10: 4 rutas reales de Recursos y Capacidades
    const rscChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['resources'], expectedText: 'Centro de Recursos Productivos y Definiciones de Planta' },
      { slug: ['resources', 'master'], expectedText: 'Maestro de Recursos Productivos (ObjType 290)' },
      { slug: ['resources', 'capacities'], expectedText: 'Matriz Diaria de Capacidad, Reservas (4 Métodos) y Absorción WIP' },
      { slug: ['resources', 'reports'], expectedText: 'Informes de Recursos (Utilización, Cuellos de Botella, Absorción WIP)' },
    ];
    for (const check of rscChecks) {
      const htmlRsc = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlRsc).toContain(check.expectedText);
      expect(htmlRsc).not.toContain('Workspaces');
      expect(htmlRsc).not.toContain('Wallet');
      expect(htmlRsc).not.toContain('Billetera');
      expect(htmlRsc).not.toContain('Croissant');
      expect(htmlRsc).not.toContain('SAP');
      expect(htmlRsc).not.toContain('Odoo');
      expect(htmlRsc).not.toContain('Power BI');
    }

    // Módulo 11: 7 rutas reales de Producción y Manufactura
    const prodChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['production'], expectedText: 'Centro de Producción y Rutas' },
      { slug: ['production', 'boms'], expectedText: 'Editor de Lista de Materiales (ObjType 66)' },
      { slug: ['production', 'boms', 'management'], expectedText: 'Gestión Global de Componentes BOM' },
      { slug: ['production', 'orders'], expectedText: 'Nueva Orden de Fabricación (ObjType 202)' },
      { slug: ['production', 'issue'], expectedText: 'Emisión para Producción (ObjType 60)' },
      { slug: ['production', 'receipt'], expectedText: 'Recibo de Producción y Backflush Automático (ObjType 59)' },
      { slug: ['production', 'reports'], expectedText: 'Informe de Manufactura' },
    ];
    for (const check of prodChecks) {
      const htmlProd = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlProd).toContain(check.expectedText);
      expect(htmlProd).not.toContain('Workspaces');
      expect(htmlProd).not.toContain('Wallet');
      expect(htmlProd).not.toContain('Billetera');
      expect(htmlProd).not.toContain('Croissant');
      expect(htmlProd).not.toContain('SAP');
      expect(htmlProd).not.toContain('Odoo');
      expect(htmlProd).not.toContain('Power BI');
    }

    // Módulo 12: 5 rutas reales de MRP
    const mrpChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['mrp'], expectedText: 'Intervalos de Pedido (POQ)' },
      { slug: ['mrp', 'forecasts'], expectedText: 'Previsión de Demanda Básica e Inteligente (ObjType 198)' },
      { slug: ['mrp', 'wizard'], expectedText: 'Asistente MRP en 6 Pasos — Configuración de Escenario' },
      { slug: ['mrp', 'recommendations'], expectedText: 'Recomendaciones de Pedido (ObjType 199)' },
      { slug: ['mrp', 'reports'], expectedText: 'Informe MRP' },
    ];
    for (const check of mrpChecks) {
      const htmlMrp = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlMrp).toContain(check.expectedText);
      expect(htmlMrp).not.toContain('Workspaces');
      expect(htmlMrp).not.toContain('Wallet');
      expect(htmlMrp).not.toContain('Billetera');
      expect(htmlMrp).not.toContain('Croissant');
      expect(htmlMrp).not.toContain('SAP');
      expect(htmlMrp).not.toContain('Odoo');
      expect(htmlMrp).not.toContain('Power BI');
    }

    // M13: Pantallas dedicadas del Módulo 13 (Servicio) sin términos prohibidos
    const serviceChecks: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['service'], expectedText: 'Centro de Servicio Postventa y Configuración SLA' },
      { slug: ['service', 'calls'], expectedText: 'Llamada de Servicio (Ventas y Compras — ObjType 191)' },
      { slug: ['service', 'equipment-cards'], expectedText: 'Tarjeta de Equipo e Historial 360° (ObjType 176)' },
      { slug: ['service', 'contracts'], expectedText: 'Contratos de Servicio y Matriz Horaria SLA (ObjType 190)' },
      { slug: ['service', 'solutions'], expectedText: 'Base de Conocimientos de Soluciones Full-Text (ObjType 189)' },
      { slug: ['service', 'monitor'], expectedText: 'Monitor de Servicio SLA y Escalaciones' },
      { slug: ['service', 'reports'], expectedText: 'Informes Analíticos de Servicio y MTTR' },
    ];
    for (const check of serviceChecks) {
      const htmlSvc = renderToString(
        <SittoErpSubmodulePage params={{ slug: check.slug }} />
      ).replace(/<!-- -->/g, '');
      expect(htmlSvc).toContain(check.expectedText);
      expect(htmlSvc).not.toContain('Workspaces');
      expect(htmlSvc).not.toContain('Wallet');
      expect(htmlSvc).not.toContain('Billetera');
      expect(htmlSvc).not.toContain('Croissant');
      expect(htmlSvc).not.toContain('SAP');
      expect(htmlSvc).not.toContain('Odoo');
      expect(htmlSvc).not.toContain('Power BI');
    }

    const htmlWsAdm = renderToString(<SittoWorkspacesPage />).replace(/<!-- -->/g, '');
    expect(htmlWsAdm).toContain('Panel Ágil');
    expect(htmlWsAdm).toContain('Proyectos');
    expect(htmlWsAdm).toContain('Equipos y Modalidad');
    expect(htmlWsAdm).toContain('Equipos y Modalidad');
    expect(htmlWsAdm).not.toContain('Asientos y Suscripción');
    expect(htmlWsAdm).not.toContain('Coworkings');
    expect(htmlWsAdm).not.toContain('Espacios y Mapa');
    expect(htmlWsAdm).not.toContain('Sitto Wallet');
    expect(htmlWsAdm).not.toContain('Sitto ERP');
    expect(htmlWsAdm).not.toContain('Fiscal PY_SIFEN');
    expect(htmlWsAdm).not.toContain('Explosión MRP');
    expect(htmlWsAdm).not.toContain('Croissant');
    expect(htmlWsAdm).not.toContain('SAP');

    // 3. COLABORADOR autenticado: bloqueado en /erp; operativo en /workspaces sin ERP
    useSittoOpsStore.getState().cerrarSesionAuth();
    const regColab = useSittoOpsStore.getState().registrarCuentaPersonal({
      nombreUsuario: 'Elena Franco',
      username: 'elena_ws',
      email: 'elena@empresa.py',
      password: 'Password2026!',
      especialidad: 'Diseño UX',
      rol: 'COLABORADOR',
    });
    expect(regColab.ok).toBe(true);

    const htmlErpColab = renderToString(<SittoErpPage />).replace(/<!-- -->/g, '');
    expect(htmlErpColab).toContain('Acceso restringido por rol');
    expect(htmlErpColab).toContain('/workspaces');

    const htmlWsColab = renderToString(<SittoWorkspacesPage />).replace(/<!-- -->/g, '');
    expect(htmlWsColab).toContain('Panel Ágil');
    expect(htmlWsColab).toContain('Proyectos');
    expect(htmlWsColab).toContain('Equipos y Modalidad');
    expect(htmlWsColab).not.toContain('Coworkings');
    expect(htmlWsColab).not.toContain('Sitto Wallet');
    expect(htmlWsColab).not.toContain('Operación de Red Sitto');
    expect(htmlWsColab).not.toContain('Sitto ERP');

    useSittoOpsStore.getState().resetearDemo();
  });

  it('Sitto ID y Gate ERP (/erp/gate) bloquean anónimos antes del código/token, usan acceso Sitto ID (con Google OAuth2) y mínimo 10 caracteres', () => {
    const htmlLogin = renderToString(
      <AuthOnboardingModal abierto={true} modoPantallaCompleta={true} initialTab="LOGIN" targetProduct="ERP" />
    ).replace(/<!-- -->/g, '');
    expect(htmlLogin).toContain('Iniciar sesión');
    expect(htmlLogin).toContain('Continuar con Google');
    expect(htmlLogin).not.toContain('Continuar con Microsoft');
    expect(htmlLogin).not.toContain('Continuar con Atlassian');

    const htmlRegistro = renderToString(
      <AuthOnboardingModal abierto={true} modoPantallaCompleta={true} initialTab="REGISTRO" targetProduct="ERP" />
    ).replace(/<!-- -->/g, '');
    expect(htmlRegistro).toContain('Contraseña (mínimo 10 caracteres)');
    expect(htmlRegistro).toContain('Continuar con Google');

    // Sin sesión Sitto ID -> /erp/gate obliga autenticación y jamás muestra Código de Empresa ni Token
    const htmlGateAnon = renderToString(<SittoErpGatePage />).replace(/<!-- -->/g, '');
    expect(htmlGateAnon).toContain('Iniciar sesión');
    expect(htmlGateAnon).not.toContain('Código de Empresa');
    expect(htmlGateAnon).not.toContain('Token de invitación');

    // Con sesión Sitto ID sin empresa -> /erp/gate y /erp muestran Gate de Empresa y Token aislado
    useSittoOpsStore.getState().registrarCuentaPersonal({
      nombreUsuario: 'Carlos Gate',
      username: 'carlos_gate',
      email: 'carlos.gate@empresa.py',
      password: 'Password2026!',
      especialidad: 'Dirección Financiera',
      rol: 'ADMIN_CORP',
    });

    const htmlGateAuth = renderToString(<SittoErpGatePage />).replace(/<!-- -->/g, '');
    expect(htmlGateAuth).toContain('Accedé a tu empresa en Sitto ERP');
    expect(htmlGateAuth).toContain('Código Empresa');
    expect(htmlGateAuth).toContain('Token Invitación');
    expect(htmlGateAuth).toContain('Token de invitación');
    expect(htmlGateAuth).not.toContain('Workspaces');
    expect(htmlGateAuth).not.toContain('Wallet');
    expect(htmlGateAuth).not.toContain('Croissant');
    expect(htmlGateAuth).not.toContain('SAP');

    const htmlErpSinEmpresa = renderToString(<SittoErpPage />).replace(/<!-- -->/g, '');
    expect(htmlErpSinEmpresa).toContain('Accedé a tu empresa en Sitto ERP');

    useSittoOpsStore.getState().resetearDemo();
  });

  it('renderiza en SSR las 7 pantallas del Módulo 14 (Recursos Humanos /erp/hr/*) con vocabulario estricto ERP', () => {
    const regAdm = useSittoOpsStore.getState().registrarCuentaYEquipo({
      nombreUsuario: 'Marcos Ibarra',
      username: 'marcos_hr_erp',
      email: 'marcos.hr@empresa.py',
      password: 'Password2026!',
      organizacionNombre: 'Distribuidora Central S.A.',
      nombreEquipo: 'RRHH Corporativo',
      plantillaId: 'CORPORATIVO_ENTERPRISE',
      rolCreador: 'ADMIN_CORP',
    });
    expect(regAdm.ok).toBe(true);

    const hrRoutes: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['hr'], expectedText: 'Catálogos Maestros de Recursos Humanos' },
      { slug: ['hr', 'employees'], expectedText: 'Legajos Maestros de Empleados' },
      { slug: ['hr', 'org-chart'], expectedText: 'Árbol Jerárquico Acíclico' },
      { slug: ['hr', 'absences'], expectedText: 'Solicitar Ausencia o Vacaciones' },
      { slug: ['hr', 'timesheets'], expectedText: 'Registrar Hoja de Horas (ObjType 205)' },
      { slug: ['hr', 'payroll-bridge'], expectedText: 'Liquidador Nómina Paraguay 2026 (IPS / MTESS)' },
      { slug: ['hr', 'reports'], expectedText: 'Directorio Corporativo (Sin PII)' },
    ];

    for (const r of hrRoutes) {
      const html = renderToString(<SittoErpSubmodulePage params={{ slug: r.slug }} />).replace(
        /<!-- -->/g,
        ''
      );
      expect(html).toContain('14. Recursos Humanos');
      expect(html).toContain(r.expectedText);
      expect(html).not.toContain('Workspaces');
      expect(html).not.toContain('Wallet');
      expect(html).not.toContain('Billetera');
      expect(html).not.toContain('Croissant');
      expect(html).not.toContain('SAP');
      expect(html).not.toContain('Odoo');
      expect(html).not.toContain('Power BI');
    }

    useSittoOpsStore.getState().resetearDemo();
  });

  it('renderiza en SSR las 7 pantallas del Módulo 15 (Gestión de Proyectos /erp/projects/*) sin fugas de marca', () => {
    const regAdm = useSittoOpsStore.getState().registrarCuentaYEquipo({
      nombreUsuario: 'Marcos Ibarra',
      username: 'marcos_prj_erp',
      email: 'marcos.prj@empresa.py',
      password: 'Password2026!',
      organizacionNombre: 'Distribuidora Central S.A.',
      nombreEquipo: 'PMO Corporativo',
      plantillaId: 'CORPORATIVO_ENTERPRISE',
      rolCreador: 'ADMIN_CORP',
    });
    expect(regAdm.ok).toBe(true);

    const prjRoutes: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['projects'], expectedText: 'Catálogos Estándar de Proyectos' },
      { slug: ['projects', 'financial-projects'], expectedText: 'Nuevo Proyecto Financiero (ObjType 63)' },
      { slug: ['projects', 'manage'], expectedText: 'Portafolio de Proyectos' },
      { slug: ['projects', 'gantt'], expectedText: 'Cronograma Gantt y Holgura Total (CPM)' },
      { slug: ['projects', 'billing-wizard'], expectedText: 'Proyecto Externo Facturable' },
      { slug: ['projects', 'revenue-recognition'], expectedText: 'Método PoC NIIF 15' },
      { slug: ['projects', 'reports'], expectedText: 'Presupuesto vs Costo Real' },
    ];

    for (const r of prjRoutes) {
      const html = renderToString(<SittoErpSubmodulePage params={{ slug: r.slug }} />).replace(
        /<!-- -->/g,
        ''
      );
      expect(html).toContain('15. Gestión de Proyectos');
      expect(html).toContain(r.expectedText);
      expect(html).not.toContain('Workspaces');
      expect(html).not.toContain('Wallet');
      expect(html).not.toContain('Billetera');
      expect(html).not.toContain('Croissant');
      expect(html).not.toContain('SAP');
      expect(html).not.toContain('Odoo');
      expect(html).not.toContain('Power BI');
    }

    const bpRoutes: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['business-partners'], expectedText: 'Directorio Unificado de Socios de Negocios' },
      { slug: ['business-partners', 'master'], expectedText: 'Datos maestros de socio de negocios' },
      { slug: ['business-partners', 'catalog-numbers'], expectedText: 'Catálogo de Números de Artículo por Socio de Negocios' },
      { slug: ['business-partners', 'blanket-agreements'], expectedText: 'Acuerdos Globales de Ventas y Compras' },
      { slug: ['business-partners', 'reconciliations'], expectedText: 'Reconciliaciones Internas' },
      { slug: ['business-partners', 'dunning'], expectedText: 'Asistente de Reclamaciones y Cobranzas' },
      { slug: ['business-partners', 'reports'], expectedText: 'Antigüedad de Saldos Retroactiva' },
    ];
    for (const r of bpRoutes) {
      const html = renderToString(<SittoErpSubmodulePage params={{ slug: r.slug }} />).replace(
        /<!-- -->/g,
        ''
      );
      expect(html).toContain('07. Socios de Negocios');
      expect(html).toContain(r.expectedText);
      expect(html).not.toContain('Workspaces');
      expect(html).not.toContain('SAP');
    }

    const salesRoutes: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['sales'], expectedText: 'Operaciones Rápidas Order-to-Cash' },
      { slug: ['sales', 'quotations'], expectedText: 'Oferta de venta' },
      { slug: ['sales', 'orders'], expectedText: 'Pedido de venta' },
      { slug: ['sales', 'deliveries'], expectedText: 'Entrega' },
      { slug: ['sales', 'return-requests'], expectedText: 'Solicitudes de Devolución' },
      { slug: ['sales', 'returns'], expectedText: 'Devoluciones de Venta' },
      { slug: ['sales', 'down-payment-requests'], expectedText: 'Solicitudes de Anticipo de Clientes' },
      { slug: ['sales', 'down-payment-invoices'], expectedText: 'Facturas de Anticipo de Clientes' },
      { slug: ['sales', 'invoices'], expectedText: 'Factura de clientes' },
      { slug: ['sales', 'invoices-with-payment'], expectedText: 'Factura de Clientes + Pago Atómico' },
      { slug: ['sales', 'reserve-invoices'], expectedText: 'Facturas de Reserva de Clientes' },
      { slug: ['sales', 'credit-memos'], expectedText: 'Notas de Crédito de Clientes' },
      { slug: ['sales', 'debit-memos'], expectedText: 'Notas de Débito de Clientes (NDE Paraguay)' },
      { slug: ['sales', 'receipts'], expectedText: 'Cobranzas de Facturas a Crédito y Recibos Oficiales' },
      { slug: ['sales', 'doc-generation-wizard'], expectedText: 'Asistente de Generación Masiva de Documentos' },
      { slug: ['sales', 'recurring'], expectedText: 'Transacciones Periódicas de Ventas' },
      { slug: ['sales', 'drafts'], expectedText: 'Documentos Preliminares de Ventas' },
      { slug: ['sales', 'reports'], expectedText: 'Libro IVA Ventas' },
    ];
    for (const r of salesRoutes) {
      const html = renderToString(<SittoErpSubmodulePage params={{ slug: r.slug }} />).replace(
        /<!-- -->/g,
        ''
      );
      expect(html).toContain('05. Ventas - Clientes');
      expect(html).toContain(r.expectedText);
      expect(html).not.toContain('Workspaces');
      expect(html).not.toContain('SAP');
    }

    const bankingRoutes: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['banking'], expectedText: '08. Gestión de Bancos' },
      { slug: ['banking', 'incoming-payments'], expectedText: 'Pagos recibidos' },
      { slug: ['banking', 'deposits'], expectedText: 'Depósitos (25)' },
      { slug: ['banking', 'outgoing-payments'], expectedText: 'Pagos Efectuados (46)' },
      { slug: ['banking', 'checks'], expectedText: 'Cheques (57)' },
      { slug: ['banking', 'credit-vouchers'], expectedText: 'Vouchers Tarjeta' },
      { slug: ['banking', 'payment-wizard'], expectedText: 'Asistente Pagos' },
      { slug: ['banking', 'statements'], expectedText: 'Extractos BSP' },
      { slug: ['banking', 'external-reconciliations'], expectedText: 'Concil. Externa' },
      { slug: ['banking', 'bills-of-exchange'], expectedText: 'Letras Cambio (182)' },
      { slug: ['banking', 'reports'], expectedText: 'Flujo de Caja / NIC 7' },
    ];
    for (const r of bankingRoutes) {
      const html = renderToString(<SittoErpSubmodulePage params={{ slug: r.slug }} />).replace(
        /<!-- -->/g,
        ''
      );
      expect(html).toContain('08. Gestión de Bancos');
      expect(html).toContain('Módulo 08 · Bancos y Tesorería');
      expect(html).toContain(r.expectedText);
      expect(html).not.toContain('Workspaces');
      expect(html).not.toContain('SAP');
    }

    const inventoryRoutes: Array<{ slug: string[]; expectedText: string }> = [
      { slug: ['inventory'], expectedText: '09. Inventario' },
      { slug: ['inventory', 'items'], expectedText: 'Datos maestros de artículo e inventario' },
      { slug: ['inventory', 'warehouses-bins'], expectedText: 'Almacenes y Bins (64)' },
      { slug: ['inventory', 'batches-serials'], expectedText: 'Lotes y Series' },
      { slug: ['inventory', 'goods-receipts'], expectedText: 'Entradas (59)' },
      { slug: ['inventory', 'goods-issues'], expectedText: 'Salidas (60)' },
      { slug: ['inventory', 'transfer-requests'], expectedText: 'Solic. Traslado' },
      { slug: ['inventory', 'stock-transfers'], expectedText: 'Transferencias (67)' },
      { slug: ['inventory', 'countings'], expectedText: 'Conteo Inventario' },
      { slug: ['inventory', 'stock-postings'], expectedText: 'Contabilización Stock' },
      { slug: ['inventory', 'revaluations'], expectedText: 'Revaluación (162)' },
      { slug: ['inventory', 'remisiones'], expectedText: 'Notas de Remisión DNIT y Trazabilidad de Traslado' },
      { slug: ['inventory', 'pricing'], expectedText: 'Precios 6 Niveles' },
      { slug: ['inventory', 'pick-pack'], expectedText: 'Pick &amp; Pack (156)' },
      { slug: ['inventory', 'reports'], expectedText: 'Auditoría Histórica / GL' },
    ];
    for (const r of inventoryRoutes) {
      const html = renderToString(<SittoErpSubmodulePage params={{ slug: r.slug }} />).replace(
        /<!-- -->/g,
        ''
      );
      expect(html).toContain('09. Inventario');
      expect(html).toContain('Módulo 09 · Inventario y Precios');
      expect(html).toContain(r.expectedText);
      expect(html).not.toContain('Workspaces');
      expect(html).not.toContain('SAP');
    }

    useSittoOpsStore.getState().resetearDemo();
  });
});
