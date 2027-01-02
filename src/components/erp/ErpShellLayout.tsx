'use client';

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Boxes,
  Contact,
  Cpu,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  HelpCircle,
  IdCard,
  Landmark,
  Layers,
  LayoutGrid,
  LifeBuoy,
  Plus,
  Settings,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Store,
  Target,
  Users,
  Wrench,
  Factory,
} from 'lucide-react';
import { AuthOnboardingModal } from '@/components/auth/AuthOnboardingModal';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { InAppOnboardingCard } from '@/components/common/InAppOnboardingCard';
import { ErpAccessRequestView } from '@/components/erp/ErpAccessRequestView';
import { ErpEnterpriseSearchModal } from '@/components/erp/ErpEnterpriseSearchModal';
import {
  ERP_EXPERIENCE_MODE_STORAGE_KEY,
  ERP_ONBOARDING_STEPS,
  filterErpModulesByMode,
  getErpModuleDocHref,
  type ErpExperienceMode,
} from '@/erp/navigation/erp-experience-mode';
import { SittoErpComingSoonView } from '@/components/erp/SittoErpComingSoonView';
import { SittoErpGateView } from '@/components/erp/SittoErpGateView';
import type { SittoProductEntitlementsDto } from '@/iam/sitto-id-domain';
import type { ErpAccessRequestDto } from '@/iam/erp-access-requests-pg.service';
import type { CompanyModuleStatusDto } from '@/modules/administration/erp-tenant-modules-pg.service';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import {
  isSittoCrmRouteAccessible,
  isSittoErpRouteAccessible,
} from '@/lib/sitto-public-flags';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
  type StudioNavItem,
} from '@/components/studio/StudioAppShell';
import {
  ERP_16_MODULES_TREE,
  findErpRouteNode,
  nodeContainsPath,
  type ErpIconKey,
  type ErpSidebarNode,
} from '@/erp/navigation/erp-sidebar-tree';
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

interface ErpShellContextValue {
  experienceMode: ErpExperienceMode;
  setExperienceMode: (mode: ErpExperienceMode) => void;
  companyModules: CompanyModuleStatusDto[];
  reloadCompanyModules: () => Promise<void>;
  activeSession: {
    companyId: number;
    companyCode: string;
    legalName: string;
    roleCode?: string | null;
    fromCurrentBrowser: boolean;
  } | null;
}

const ErpShellContext = createContext<ErpShellContextValue>({
  experienceMode: 'CORE_MIPYME',
  setExperienceMode: () => {},
  companyModules: [],
  reloadCompanyModules: async () => {},
  activeSession: null,
});

export function useErpShellContext(): ErpShellContextValue {
  return useContext(ErpShellContext);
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
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);

  const [modalAuthAbierto, setModalAuthAbierto] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [experienceMode, setExperienceMode] = useState<ErpExperienceMode>('CORE_MIPYME');
  const [companyModules, setCompanyModules] = useState<CompanyModuleStatusDto[]>([]);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [accessState, setAccessState] = useState<{
    status: 'IDLE' | 'LOADING' | 'READY' | 'ERROR';
    account: { sittoAccountId: string; handle: string; fullName: string; email: string } | null;
    entitlements: SittoProductEntitlementsDto | null;
    latestRequest: ErpAccessRequestDto | null;
    activeSession: {
      companyId: number;
      companyCode: string;
      legalName: string;
      roleCode?: string | null;
      fromCurrentBrowser: boolean;
    } | null;
    errorText: string | null;
  }>({
    status: 'IDLE',
    account: null,
    entitlements: null,
    latestRequest: null,
    activeSession: null,
    errorText: null,
  });

  const cleanPathname = pathname.replace(/\/+$/, '') || '/erp';

  const loadErpAccess = React.useCallback(async () => {
    setAccessState((prev) => ({ ...prev, status: 'LOADING', errorText: null }));
    try {
      const [reqRes, gateRes] = await Promise.all([
        fetch('/api/v1/iam/id/erp-access-request', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch('/api/v1/erp/gate/my-companies', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        }).catch(() => null),
      ]);
      if (reqRes.status === 401) {
        setAccessState({
          status: 'ERROR',
          account: null,
          entitlements: null,
          latestRequest: null,
          activeSession: null,
          errorText: 'Tu sesión de Sitto ID expiró. Iniciá sesión nuevamente.',
        });
        return;
      }
      const data = (await reqRes.json().catch(() => ({}))) as {
        ok?: boolean;
        account?: { sittoAccountId: string; handle: string; fullName: string; email: string };
        entitlements?: SittoProductEntitlementsDto;
        latestRequest?: ErpAccessRequestDto | null;
        error?: string;
      };
      if (!reqRes.ok || !data.entitlements || !data.account) {
        setAccessState({
          status: 'ERROR',
          account: null,
          entitlements: null,
          latestRequest: null,
          activeSession: null,
          errorText:
            data.error ?? 'No se pudo verificar el estado de acceso a Sitto ERP.',
        });
        return;
      }
      const gateData =
        gateRes && gateRes.ok
          ? ((await gateRes.json().catch(() => null)) as {
              activeSession?: {
                companyId: number;
                companyCode: string;
                legalName: string;
                roleCode?: string | null;
                fromCurrentBrowser?: boolean;
              } | null;
            } | null)
          : null;
      const activeSession = gateData?.activeSession
        ? {
            companyId: gateData.activeSession.companyId,
            companyCode: gateData.activeSession.companyCode,
            legalName: gateData.activeSession.legalName,
            roleCode: gateData.activeSession.roleCode ?? null,
            fromCurrentBrowser: Boolean(gateData.activeSession.fromCurrentBrowser),
          }
        : null;
      setAccessState({
        status: 'READY',
        account: data.account,
        entitlements: data.entitlements,
        latestRequest: data.latestRequest ?? null,
        activeSession,
        errorText: null,
      });
    } catch {
      setAccessState({
        status: 'ERROR',
        account: null,
        entitlements: null,
        latestRequest: null,
        activeSession: null,
        errorText: 'Sin conexión con el servidor para validar acceso a Sitto ERP.',
      });
    }
  }, []);

  useEffect(() => {
    void asegurarRehidratacionSitto();
  }, []);

  useEffect(() => {
    if (sesionAuthActiva) {
      void loadErpAccess();
    }
  }, [sesionAuthActiva, loadErpAccess]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(ERP_EXPERIENCE_MODE_STORAGE_KEY);
      if (saved === 'CORE_MIPYME' || saved === 'AVANZADO') {
        setExperienceMode(saved);
      }
    } catch {
      // Sin acceso a localStorage
    }
  }, []);

  const handleModeChange = (nextMode: ErpExperienceMode) => {
    setExperienceMode(nextMode);
    try {
      window.localStorage.setItem(ERP_EXPERIENCE_MODE_STORAGE_KEY, nextMode);
    } catch {
      // Sin acceso a localStorage
    }
  };

  const reloadCompanyModules = React.useCallback(async () => {
    try {
      const res = await sittoErpFetch<{ modules: CompanyModuleStatusDto[] }>(
        '/api/v1/admin/modules'
      );
      if (Array.isArray(res.modules)) {
        setCompanyModules(res.modules);
      }
    } catch {
      // Silencioso en rutas sin empresa seleccionada
    }
  }, []);

  useEffect(() => {
    if (accessState.activeSession?.companyId) {
      void reloadCompanyModules();
    }
  }, [accessState.activeSession?.companyId, reloadCompanyModules]);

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

  const navGroups: StudioNavGroup[] = useMemo(() => {
    const isHome = cleanPathname === '/erp';
    const moduleMap = new Map(companyModules.map((m) => [m.moduleCode, m]));
    const visibleModules = filterErpModulesByMode(ERP_16_MODULES_TREE, experienceMode).filter(
      (mod) => {
        if (moduleMap.size === 0) return true;
        const st = moduleMap.get(mod.moduleCode);
        return st ? st.isEnabled : true;
      }
    );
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
            id: 'erp-quick-pos',
            label: 'Caja PDV',
            href: '/erp/pos',
            active: cleanPathname.startsWith('/erp/pos'),
            icon: <Store className="w-4 h-4" />,
          },
          {
            id: 'erp-quick-tax-close',
            label: 'Portal Contador RG 90',
            href: '/erp/accounting/tax-close',
            active: cleanPathname.startsWith('/erp/accounting/tax-close'),
            icon: <FileSpreadsheet className="w-4 h-4" />,
          },
          {
            id: 'erp-quick-guides',
            label: 'Guías de uso',
            href: '/docs/guides',
            active: cleanPathname.startsWith('/docs/guides'),
            icon: <BookOpen className="w-4 h-4" />,
          },
        ],
      },
      {
        title:
          experienceMode === 'CORE_MIPYME'
            ? 'Módulos Core MiPyME (7)'
            : `Módulos ERP (${visibleModules.length})`,
        items: visibleModules.map((mod) => mapSidebarNode(mod, cleanPathname)),
      },
    ];
  }, [cleanPathname, companyModules, experienceMode]);

  if (!isSittoErpRouteAccessible()) {
    return <SittoErpComingSoonView />;
  }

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

  if (accessState.status === 'IDLE' || accessState.status === 'LOADING') {
    return (
      <div className="min-h-screen studio-canvas flex items-center justify-center p-6">
        <div className="max-w-sm w-full studio-card rounded-[14px] p-6 text-center space-y-2">
          <div className="flex justify-center">
            <SittoLogo variant="color" className="h-5 w-auto" />
          </div>
          <p className="text-[13px] text-[var(--studio-muted)]">
            Verificando acceso y suscripción de Sitto ERP...
          </p>
        </div>
      </div>
    );
  }

  if (accessState.status === 'ERROR' || !accessState.entitlements || !accessState.account) {
    return (
      <div className="min-h-screen studio-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full studio-card rounded-[16px] p-6 space-y-4 text-center">
          <div className="flex justify-center">
            <SittoLogo variant="color" className="h-6 w-auto" />
          </div>
          <div className="w-11 h-11 rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200 mx-auto flex items-center justify-center">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[18px] font-bold text-[var(--studio-ink)]">
              No se pudo verificar tu acceso a ERP
            </h1>
            <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
              {accessState.errorText ?? 'Reintentá en unos segundos o verificá tu sesión Sitto ID.'}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void loadErpAccess()}
              className="flex-1 min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#5E7810] text-white text-[12.5px] font-semibold transition-colors"
            >
              Reintentar
            </button>
            <Link
              href="/overview"
              className="min-h-[40px] px-4 py-2 rounded-[10px] studio-elevated text-[var(--studio-ink)] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1"
            >
              <span>Volver a Overview</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!accessState.entitlements.erpAccess) {
    return (
      <ErpAccessRequestView
        account={accessState.account}
        entitlements={accessState.entitlements}
        latestRequest={accessState.latestRequest}
        onRefresh={loadErpAccess}
      />
    );
  }

  if (!accessState.activeSession || !accessState.activeSession.fromCurrentBrowser) {
    return <SittoErpGateView onEnteredErp={() => void loadErpAccess()} />;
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
      id: 'erp-mob-sales',
      label: 'Ventas',
      href: '/erp/sales/invoices',
      active: cleanPathname.startsWith('/erp/sales'),
      icon: <ShoppingBag className="w-4 h-4" />,
    },
    {
      id: 'erp-mob-pos',
      label: 'PDV',
      href: '/erp/pos',
      active: cleanPathname.startsWith('/erp/pos'),
      icon: <Store className="w-4 h-4" />,
    },
    {
      id: 'erp-mob-inv',
      label: 'Stock',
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
      onOpenProfile={() => {
        if (typeof window !== 'undefined') {
          window.location.assign('/id');
        }
      }}
      sidebarPrimaryAction={{
        label: 'Nueva factura',
        href: '/erp/sales/invoices',
        icon: <Plus className="w-3.5 h-3.5" />,
      }}
      headerActions={
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div
            role="group"
            aria-label="Modo de navegación ERP"
            className="hidden md:inline-flex items-center rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5"
          >
            <button
              type="button"
              onClick={() => handleModeChange('CORE_MIPYME')}
              aria-pressed={experienceMode === 'CORE_MIPYME'}
              className={`min-h-[30px] px-2.5 rounded-[6px] text-[11.5px] font-semibold transition-colors ${
                experienceMode === 'CORE_MIPYME'
                  ? 'bg-[#6E8B14] text-white'
                  : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
              }`}
            >
              Core MiPyME
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('AVANZADO')}
              aria-pressed={experienceMode === 'AVANZADO'}
              className={`min-h-[30px] px-2.5 rounded-[6px] text-[11.5px] font-semibold transition-colors ${
                experienceMode === 'AVANZADO'
                  ? 'bg-[#6E8B14] text-white'
                  : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
              }`}
            >
              Avanzado (16)
            </button>
          </div>

          <button
            type="button"
            onClick={() => setOnboardingOpen((prev) => !prev)}
            aria-label="Mostrar u ocultar guía de inicio ERP"
            aria-expanded={onboardingOpen}
            className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] transition-colors"
          >
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Guía</span>
          </button>

          {accessState.activeSession?.companyCode && (
            <span className="hidden lg:inline-flex items-center min-h-[34px] px-2.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[11px] font-semibold text-[var(--studio-ink)]">
              {accessState.activeSession.companyCode}
            </span>
          )}

          <Link
            href="/erp/gate"
            className="inline-flex items-center min-h-[34px] px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] transition-colors whitespace-nowrap"
          >
            <span className="hidden sm:inline">Portal ERP</span>
            <span className="sm:hidden">Portal</span>
          </Link>
        </div>
      }
      sidebarFooterCard={
        isSittoCrmRouteAccessible() ? (
          <Link
            href="/crm"
            className="flex items-center justify-between gap-2 w-full min-h-[38px] px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] transition-colors"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Target className="w-3.5 h-3.5 shrink-0 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
              <span className="truncate">Ir a CRM Comercial</span>
            </span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[var(--studio-muted)]" aria-hidden="true" />
          </Link>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div
          role="group"
          aria-label="Modo de navegación ERP móvil"
          className="md:hidden inline-flex w-full items-center rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-1"
        >
          <button
            type="button"
            onClick={() => handleModeChange('CORE_MIPYME')}
            aria-pressed={experienceMode === 'CORE_MIPYME'}
            className={`flex-1 min-h-[36px] px-2 rounded-[7px] text-[12px] font-semibold transition-colors ${
              experienceMode === 'CORE_MIPYME'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
            }`}
          >
            Core MiPyME (7)
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('AVANZADO')}
            aria-pressed={experienceMode === 'AVANZADO'}
            className={`flex-1 min-h-[36px] px-2 rounded-[7px] text-[12px] font-semibold transition-colors ${
              experienceMode === 'AVANZADO'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
            }`}
          >
            Avanzado (16)
          </button>
        </div>

        {onboardingOpen && (() => {
          const activeMod = findErpRouteNode(cleanPathname)?.module;
          return (
            <InAppOnboardingCard
              scope="erp"
              title="Primeros pasos en Sitto ERP"
              subtitle="Activá lo esencial de tu MiPyME en minutos. Podés ocultar esta guía cuando quieras."
              steps={ERP_ONBOARDING_STEPS}
              guideHref={getErpModuleDocHref(activeMod?.moduleCode)}
              guideLabel={
                activeMod
                  ? `Guía de ${activeMod.label}`
                  : 'Manual de 16 módulos'
              }
              forceOpen={onboardingOpen}
              onDismiss={() => setOnboardingOpen(false)}
            />
          );
        })()}

        <ErpShellContext.Provider
          value={{
            experienceMode,
            setExperienceMode: handleModeChange,
            companyModules,
            reloadCompanyModules,
            activeSession: accessState.activeSession,
          }}
        >
          {children}
        </ErpShellContext.Provider>
      </div>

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
