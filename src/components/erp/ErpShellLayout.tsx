'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Boxes,
  Calculator,
  Contact,
  Cpu,
  FileText,
  FolderKanban,
  IdCard,
  Landmark,
  Layers,
  LayoutGrid,
  LifeBuoy,
  Search,
  Settings,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Target,
  Users,
  Wrench,
  Factory,
} from 'lucide-react';
import { AuthOnboardingModal } from '@/components/auth/AuthOnboardingModal';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { ErpEnterpriseSearchModal } from '@/components/erp/ErpEnterpriseSearchModal';
import { SittoErpGateView } from '@/components/erp/SittoErpGateView';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
  type StudioNavItem,
} from '@/components/studio/StudioAppShell';
import {
  ERP_16_MODULES_TREE,
  nodeContainsPath,
  type ErpIconKey,
  type ErpSidebarNode,
} from '@/erp/navigation/erp-sidebar-tree';
import { resolverCapacidadesUsuarioEnContexto } from '@/lib/ops-logic';
import {
  asegurarRehidratacionSitto,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

const MODULE_ICON_MAP: Record<ErpIconKey, React.ComponentType<{ className?: string }>> = {
  Settings,
  BookOpen,
  Users,
  Target,
  ShoppingBag,
  ShoppingCart,
  Contact,
  Landmark,
  Boxes,
  Wrench,
  Factory,
  Cpu,
  LifeBuoy,
  IdCard,
  FolderKanban,
  BarChart3,
};

function renderErpModuleIcon(key?: ErpIconKey) {
  const Icon = key ? MODULE_ICON_MAP[key] : FileText;
  return <Icon className="w-4 h-4" />;
}

function mapSidebarNode(node: ErpSidebarNode, cleanPathname: string): StudioNavItem {
  const hasChildren = Boolean(node.children && node.children.length > 0);
  const active = cleanPathname === node.path;

  return {
    id: node.id,
    label: node.label,
    href: hasChildren ? undefined : node.path,
    active,
    badge: node.iconKey && hasChildren ? node.children?.length : undefined,
    icon: node.iconKey ? renderErpModuleIcon(node.iconKey) : <FileText className="w-3.5 h-3.5" />,
    defaultExpanded: nodeContainsPath(node, cleanPathname),
    children: node.children?.map((child) => mapSidebarNode(child, cleanPathname)),
  };
}

interface ErpShellLayoutProps {
  pathname: string;
  breadcrumbCurrent: string;
  children: React.ReactNode;
}

export function ErpShellLayout({
  pathname,
  breadcrumbCurrent,
  children,
}: ErpShellLayoutProps) {
  const {
    sesionAuthActiva,
    cuentasRegistradas,
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
    empresaActivaId,
    equipoActivoId,
    politicaModalidad,
    verificarIntegridadLedger,
  } = useSittoOpsStore();

  const [modalAuthAbierto, setModalAuthAbierto] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const cleanPathname = pathname.replace(/\/+$/, '') || '/erp';

  useEffect(() => {
    void asegurarRehidratacionSitto();
  }, []);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const integridadLedger = verificarIntegridadLedger();

  const navGroups: StudioNavGroup[] = useMemo(() => {
    const isHome = cleanPathname === '/erp';
    return [
      {
        title: 'Centro de Control',
        items: [
          {
            id: 'erp-centro-16',
            label: 'Centro General ERP',
            href: '/erp',
            active: isHome,
            icon: <LayoutGrid className="w-4 h-4" />,
          },
          {
            id: 'erp-quick-admin',
            label: 'Gestión y Sociedad',
            href: '/erp/admin',
            active: cleanPathname.startsWith('/erp/admin'),
            icon: <Settings className="w-4 h-4" />,
          },
          {
            id: 'erp-quick-finance',
            label: 'Finanzas y Contabilidad',
            href: '/erp/finance',
            active: cleanPathname.startsWith('/erp/finance'),
            icon: <Calculator className="w-4 h-4" />,
          },
        ],
      },
      {
        title: 'Módulos ERP',
        items: ERP_16_MODULES_TREE.map((mod) => mapSidebarNode(mod, cleanPathname)),
      },
    ];
  }, [cleanPathname]);

  if (!sesionAuthActiva) {
    return (
      <AuthOnboardingModal
        abierto={true}
        modoPantallaCompleta={true}
        initialTab="LOGIN"
        targetProduct="ERP"
        onCerrar={() => {
          if (typeof window !== 'undefined' && window.location.pathname !== '/erp') {
            window.location.assign('/erp');
          }
        }}
      />
    );
  }

  const cuentaBase = cuentasRegistradas.find(
    (c) => c.idUsuario === sesionAuthActiva.usuarioId
  );
  const capacidades = resolverCapacidadesUsuarioEnContexto({
    usuarioId: sesionAuthActiva.usuarioId,
    equipoId: equipoActivoId || politicaModalidad.equipoId,
    empresaId: empresaActivaId || sesionAuthActiva.organizacionId,
    rolActivo: sesionAuthActiva.rol,
    rolBaseCuenta: cuentaBase?.rol ?? sesionAuthActiva.rol,
    estado: {
      empresas,
      equipos,
      empresaLideres,
      empresaMiembros,
      equipoLideres,
      equipoMiembros,
    },
  });

  if (
    sesionAuthActiva.rol === 'COLABORADOR' &&
    !capacidades.puedeGestionarEmpresa &&
    !capacidades.puedeOperarEquipo
  ) {
    return (
      <div className="min-h-screen studio-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full studio-card sitto-hero-glow rounded-[16px] p-6 space-y-4 text-center">
          <div className="flex justify-center">
            <SittoLogo variant="color" className="h-6 w-auto" />
          </div>
          <div className="w-11 h-11 rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200 mx-auto flex items-center justify-center">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[18px] font-bold text-[var(--studio-ink)]">
              Acceso restringido por rol
            </h1>
            <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
              Ingresaste como Colaborador (<span className="font-mono">@{sesionAuthActiva.username}</span>). Sitto ERP es exclusivo para Administración y Dirección; tus tareas y espacios diarios están en Sitto Workspaces.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Link
              href="/workspaces"
              className="flex-1 min-h-[40px] px-4 py-2.5 rounded-[10px] bg-[#243016] hover:bg-[#1B2410] border border-[#364720] text-[#EBF1DC] text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>Ir a Sitto Workspaces</span>
            </Link>
            <Link
              href="/"
              className="min-h-[40px] px-4 py-2.5 rounded-[10px] studio-elevated text-[var(--studio-ink)] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1 transition-colors"
            >
              <span>Sitto Home</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!empresaActivaId) {
    return <SittoErpGateView />;
  }

  const mobilePrimaryItems: StudioMobileNavItem[] = [
    {
      id: 'erp-mob-home',
      label: 'Módulos',
      href: '/erp',
      active: cleanPathname === '/erp',
      icon: <LayoutGrid className="w-4 h-4" />,
    },
    {
      id: 'erp-mob-fin',
      label: 'Finanzas',
      href: '/erp/finance/journal-entries',
      active: cleanPathname.startsWith('/erp/finance'),
      icon: <Calculator className="w-4 h-4" />,
    },
    {
      id: 'erp-mob-sales',
      label: 'Ventas',
      href: '/erp/sales/invoices',
      active: cleanPathname.startsWith('/erp/sales'),
      icon: <ShoppingBag className="w-4 h-4" />,
    },
    {
      id: 'erp-mob-inv',
      label: 'Inventario',
      href: '/erp/inventory/items',
      active: cleanPathname.startsWith('/erp/inventory'),
      icon: <Boxes className="w-4 h-4" />,
    },
  ];

  return (
    <StudioAppShell
      product="ERP"
      breadcrumbCurrent={breadcrumbCurrent}
      navGroups={navGroups}
      mobilePrimaryItems={mobilePrimaryItems}
      enableUserMenuTabs={true}
      disableCommandPalette={true}
      onOpenSearch={() => setSearchOpen(true)}
      onOpenAuth={() => setModalAuthAbierto(true)}
      headerActions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] cursor-pointer transition-colors"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Buscar pantalla</span>
            <kbd className="px-1 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[10px] font-mono">
              ⌘K
            </kbd>
          </button>
          <Link
            href="/erp/gate"
            className="inline-flex items-center min-h-[36px] px-3 py-1.5 rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] transition-colors"
          >
            Cambiar empresa
          </Link>
        </div>
      }
      sidebarFooterCard={
        <div className="rounded-[12px] studio-elevated sitto-dot-grid p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[var(--studio-ink)]">
              Operación Contable Activa
            </span>
            <span className="text-[10.5px] font-bold font-mono text-[#495F08] dark:text-[#CBE766] tabular-nums">
              {integridadLedger.eventosVerificados} mov.
            </span>
          </div>
          <p className="text-[11px] text-[var(--studio-muted)] leading-snug">
            Libro Mayor multimoneda y facturación PY_SIFEN activos.
          </p>
        </div>
      }
    >
      {children}

      <ErpEnterpriseSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
      />

      <AuthOnboardingModal
        abierto={modalAuthAbierto}
        onCerrar={() => setModalAuthAbierto(false)}
      />
    </StudioAppShell>
  );
}
