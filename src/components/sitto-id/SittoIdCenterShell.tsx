'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  CreditCard,
  Eye,
  LayoutDashboard,
  Lock,
  Receipt,
  RefreshCw,
  ShieldAlert,
  UserCircle2,
} from 'lucide-react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
} from '@/components/studio/StudioAppShell';
import type { SittoIdOverviewDto } from '@/iam/sitto-id-domain';
import { SittoIdClientError, sittoIdFetch } from '@/lib/sitto-id-client';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';
import { SittoIdBillingKycPanel } from './SittoIdBillingKycPanel';
import { SittoIdOrganizationsPanel } from './SittoIdOrganizationsPanel';
import {
  SittoIdOverviewPanel,
  type SittoIdSectionKey,
} from './SittoIdOverviewPanel';
import { SittoIdPlatformAdminPanel } from './SittoIdPlatformAdminPanel';
import { SittoIdProfileCustomPanel } from './SittoIdProfileCustomPanel';
import { SittoIdSecurityPanel } from './SittoIdSecurityPanel';
import { SittoIdSharingPrivacyPanel } from './SittoIdSharingPrivacyPanel';
import { SittoIdSubscriptionsPanel } from './SittoIdSubscriptionsPanel';

const SECTION_TITLES: Record<SittoIdSectionKey, string> = {
  OVERVIEW: 'Resumen de Identidad',
  PROFILE: 'Perfil y Customización',
  BILLING_KYC: 'Facturación PY y KYC',
  SECURITY: 'Seguridad, 2FA y Sesiones',
  ORGANIZATIONS: 'Organizaciones y Roles',
  SUBSCRIPTIONS: 'Suscripciones y Planes',
  SHARING: 'Privacidad y 3 Ejes',
  PLATFORM_ADMIN: 'Gobernanza de Plataforma',
};

export function SittoIdCenterShell({
  initialSection = 'OVERVIEW',
}: {
  initialSection?: SittoIdSectionKey;
}) {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);

  const [section, setSection] = useState<SittoIdSectionKey>(initialSection);
  const [overview, setOverview] = useState<SittoIdOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await sittoIdFetch<{ overview: SittoIdOverviewDto }>(
        '/api/v1/iam/id/overview'
      );
      setOverview(res.data.overview);
      setAuthRequired(false);
    } catch (err) {
      if (err instanceof SittoIdClientError && err.status === 401) {
        setAuthRequired(true);
        setOverview(null);
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar tu Centro Sitto ID.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const isOAuth =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('oauth') === 'google';
    void asegurarRehidratacionSitto()
      .then(() => sincronizarSesionServidorSiAplica(isOAuth))
      .then(() => {
        if (!active) return;
        if (typeof window !== 'undefined') {
          const sp = new URLSearchParams(window.location.search);
          const secParam = sp.get('seccion')?.toUpperCase() as
            | SittoIdSectionKey
            | undefined;
          if (secParam && secParam in SECTION_TITLES) {
            setSection(secParam);
          }
        }
        void loadOverview();
      });
    return () => {
      active = false;
    };
  }, [loadOverview]);

  const selectSection = useCallback((next: SittoIdSectionKey) => {
    setSection(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('seccion', next);
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const isPlatformAdmin =
    overview?.account.platformRole === 'PLATFORM_ADMIN' ||
    overview?.account.platformRole === 'PLATFORM_OPERATOR';

  const isOrgGroup =
    section === 'ORGANIZATIONS' ||
    section === 'SUBSCRIPTIONS' ||
    section === 'BILLING_KYC';
  const isSecurityGroup = section === 'SECURITY' || section === 'SHARING';

  const navGroups: StudioNavGroup[] = useMemo(() => {
    const base: StudioNavGroup[] = [
      {
        title: 'Centro Sitto ID',
        items: [
          {
            id: 'id-overview',
            label: 'Resumen',
            active: section === 'OVERVIEW',
            onClick: () => selectSection('OVERVIEW'),
            icon: <LayoutDashboard className="w-4 h-4" />,
          },
          {
            id: 'id-profile',
            label: 'Perfil y Preferencias',
            active: section === 'PROFILE',
            onClick: () => selectSection('PROFILE'),
            icon: <UserCircle2 className="w-4 h-4" />,
          },
          {
            id: 'id-orgs',
            label: 'Organizaciones y Plan',
            active: isOrgGroup,
            onClick: () => selectSection('ORGANIZATIONS'),
            badge: overview ? overview.organizations.length : undefined,
            icon: <Building2 className="w-4 h-4" />,
          },
          {
            id: 'id-security',
            label: 'Seguridad y Privacidad',
            active: isSecurityGroup,
            onClick: () => selectSection('SECURITY'),
            badge: overview?.account.mfaEnabled ? '2FA' : '!',
            icon: <Lock className="w-4 h-4" />,
          },
        ],
      },
    ];

    if (isPlatformAdmin) {
      base.push({
        title: 'Plataforma Sitto',
        items: [
          {
            id: 'id-platform-admin',
            label: 'Gobernanza y KYC',
            active: section === 'PLATFORM_ADMIN',
            onClick: () => selectSection('PLATFORM_ADMIN'),
            icon: <ShieldAlert className="w-4 h-4" />,
          },
        ],
      });
    }

    return base;
  }, [section, selectSection, overview, isPlatformAdmin, isOrgGroup, isSecurityGroup]);

  const mobilePrimaryItems: StudioMobileNavItem[] = [
    {
      id: 'id-mob-overview',
      label: 'Resumen',
      active: section === 'OVERVIEW',
      onClick: () => selectSection('OVERVIEW'),
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      id: 'id-mob-profile',
      label: 'Perfil',
      active: section === 'PROFILE',
      onClick: () => selectSection('PROFILE'),
      icon: <UserCircle2 className="w-4 h-4" />,
    },
    {
      id: 'id-mob-orgs',
      label: 'Orgs y Plan',
      active: isOrgGroup,
      onClick: () => selectSection('ORGANIZATIONS'),
      icon: <Building2 className="w-4 h-4" />,
    },
    {
      id: 'id-mob-sec',
      label: 'Seguridad',
      active: isSecurityGroup,
      onClick: () => selectSection('SECURITY'),
      icon: <Lock className="w-4 h-4" />,
    },
  ];

  // Bloqueo limpio a visitantes sin sesión verificada en PostgreSQL
  if (authRequired || (!overview && !sesionAuthActiva)) {
    return (
      <div className="min-h-dvh studio-canvas flex items-center justify-center p-4">
        <div className="max-w-lg w-full rounded-[18px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <SittoLogo variant="color" className="h-6 w-auto" />
            <span className="px-2.5 py-0.5 rounded-[6px] border border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766] text-[11px] font-semibold">
              Sitto ID
            </span>
          </div>

          <div className="space-y-2">
            <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
              Centro de Identidad Única Sitto ID
            </h1>
            <p className="text-[13.5px] text-[var(--studio-body)] leading-relaxed">
              Iniciá sesión con tus credenciales verificadas de Sitto ID para administrar tu perfil, facturación Paraguay, verificación KYC, 2FA TOTP, suscripciones y privacidad en 3 ejes.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Link
              href="/acceso?tab=login"
              className="min-h-[42px] px-4 py-2.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold inline-flex items-center transition-colors"
            >
              Iniciar sesión con Sitto ID
            </Link>
            <Link
              href="/acceso?tab=registro"
              className="min-h-[42px] px-4 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center transition-colors"
            >
              Crear cuenta Sitto ID
            </Link>
          </div>

          <div className="pt-3 border-t border-[var(--studio-border)] text-[12px] text-[var(--studio-muted)] flex items-center justify-between gap-2">
            <span>Autenticación nativa por credenciales + TOTP</span>
            <Link href="/" className="font-semibold text-[var(--studio-ink)] hover:underline">
              Sitto Home →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <StudioAppShell
      product="ID"
      breadcrumbCurrent={SECTION_TITLES[section]}
      navGroups={navGroups}
      mobilePrimaryItems={mobilePrimaryItems}
      disableCommandPalette={true}
      headerActions={
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="min-h-[34px] px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Sincronizar</span>
        </button>
      }
    >
      {loading && !overview ? (
        <div className="max-w-4xl mx-auto rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center text-[13.5px] text-[var(--studio-muted)]">
          Cargando Centro Sitto ID desde PostgreSQL...
        </div>
      ) : errorMsg ? (
        <div className="max-w-3xl mx-auto rounded-[16px] border border-rose-500/40 bg-rose-500/10 p-6 space-y-3">
          <h1 className="text-[18px] font-bold text-[#B42318] dark:text-rose-200">
            Error al cargar Sitto ID
          </h1>
          <p className="text-[13px] text-[var(--studio-body)]">{errorMsg}</p>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] text-white text-[12.5px] font-semibold cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      ) : overview ? (
        <div className="space-y-4">
          {isOrgGroup && (
            <div className="max-w-6xl mx-auto flex flex-wrap items-center gap-1.5 border-b border-[var(--studio-border)] pb-3">
              {(
                [
                  {
                    id: 'ORGANIZATIONS' as const,
                    label: 'Organizaciones y Proyectos',
                    icon: Building2,
                  },
                  {
                    id: 'SUBSCRIPTIONS' as const,
                    label: 'Plan y Suscripciones',
                    icon: CreditCard,
                  },
                  {
                    id: 'BILLING_KYC' as const,
                    label: 'Facturación PY y KYC',
                    icon: Receipt,
                  },
                ] as const
              ).map((tabItem) => {
                const TabIcon = tabItem.icon;
                const active = section === tabItem.id;
                return (
                  <button
                    key={tabItem.id}
                    type="button"
                    onClick={() => selectSection(tabItem.id)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-[9px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#6E8B14] text-white'
                        : 'border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                    }`}
                  >
                    <TabIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tabItem.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {isSecurityGroup && (
            <div className="max-w-6xl mx-auto flex flex-wrap items-center gap-1.5 border-b border-[var(--studio-border)] pb-3">
              {(
                [
                  {
                    id: 'SECURITY' as const,
                    label: 'Acceso, 2FA y Sesiones',
                    icon: Lock,
                  },
                  {
                    id: 'SHARING' as const,
                    label: 'Privacidad y Datos Compartidos',
                    icon: Eye,
                  },
                ] as const
              ).map((tabItem) => {
                const TabIcon = tabItem.icon;
                const active = section === tabItem.id;
                return (
                  <button
                    key={tabItem.id}
                    type="button"
                    onClick={() => selectSection(tabItem.id)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-[9px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#6E8B14] text-white'
                        : 'border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                    }`}
                  >
                    <TabIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tabItem.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {section === 'OVERVIEW' && (
            <SittoIdOverviewPanel overview={overview} onNavigate={selectSection} />
          )}
          {section === 'PROFILE' && (
            <SittoIdProfileCustomPanel overview={overview} onReload={loadOverview} />
          )}
          {section === 'BILLING_KYC' && (
            <SittoIdBillingKycPanel overview={overview} onReload={loadOverview} />
          )}
          {section === 'SECURITY' && (
            <SittoIdSecurityPanel overview={overview} onReload={loadOverview} />
          )}
          {section === 'ORGANIZATIONS' && (
            <SittoIdOrganizationsPanel overview={overview} onReload={loadOverview} />
          )}
          {section === 'SUBSCRIPTIONS' && (
            <SittoIdSubscriptionsPanel overview={overview} />
          )}
          {section === 'SHARING' && (
            <SittoIdSharingPrivacyPanel overview={overview} onReload={loadOverview} />
          )}
          {section === 'PLATFORM_ADMIN' && isPlatformAdmin && (
            <SittoIdPlatformAdminPanel onReloadOverview={loadOverview} />
          )}
        </div>
      ) : null}
    </StudioAppShell>
  );
}
