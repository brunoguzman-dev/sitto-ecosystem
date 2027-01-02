'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarClock,
  HelpCircle,
  Kanban,
  Plus,
  Settings,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
} from '@/components/studio/StudioAppShell';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';
import { InAppOnboardingCard } from '@/components/common/InAppOnboardingCard';
import { CRM_ONBOARDING_STEPS } from '@/erp/navigation/erp-experience-mode';
import { useCrmContext } from './CrmContextProvider';
import { CrmNewOpportunityModal } from './CrmNewOpportunityModal';
import { CrmOpportunitySidePeek } from './CrmOpportunitySidePeek';
import { CrmQualifyLeadModal } from './CrmQualifyLeadModal';
import { CrmQuickLeadDrawer } from './CrmQuickLeadDrawer';
import { CRM_BTN_PRIMARY, CRM_BTN_SECONDARY } from './crm-ui-styles';

const ROUTE_BREADCRUMBS: Record<string, string> = {
  '/crm': 'Pipeline',
  '/crm/leads': 'Prospectos',
  '/crm/activities': 'Agenda y Seguimiento',
  '/crm/contacts': 'Contactos y Empresas',
  '/crm/insights': 'Resultados',
  '/crm/settings': 'Ajustes CRM',
};

export function CrmShellLayout({
  children,
  activeCompany,
}: {
  children: React.ReactNode;
  activeCompany?: { companyId: number; companyCode: string; legalName: string } | null;
}) {
  const pathname = (usePathname() || '/crm').replace(/\/+$/, '') || '/crm';
  const {
    leadsCount,
    urgentActivitiesCount,
    isLocalFallback,
    setQuickLeadOpen,
  } = useCrmContext();
  const [guideOpen, setGuideOpen] = useState(false);

  const erpEnabled = isSittoErpRouteAccessible();
  const breadcrumb = ROUTE_BREADCRUMBS[pathname] ?? 'Pipeline';

  const navGroups: StudioNavGroup[] = useMemo(
    () => [
      {
        title: 'Comercial',
        items: [
          {
            id: 'crm-pipeline',
            label: 'Pipeline',
            href: '/crm',
            active: pathname === '/crm',
            icon: <Kanban className="w-4 h-4" />,
          },
          {
            id: 'crm-leads',
            label: 'Prospectos',
            href: '/crm/leads',
            active: pathname === '/crm/leads',
            badge: leadsCount > 0 ? leadsCount : undefined,
            icon: <UserPlus className="w-4 h-4" />,
          },
          {
            id: 'crm-activities',
            label: 'Agenda y Seguimiento',
            href: '/crm/activities',
            active: pathname === '/crm/activities',
            badge: urgentActivitiesCount > 0 ? urgentActivitiesCount : undefined,
            icon: <CalendarClock className="w-4 h-4" />,
          },
          {
            id: 'crm-contacts',
            label: 'Contactos y Empresas',
            href: '/crm/contacts',
            active: pathname === '/crm/contacts',
            icon: <Users className="w-4 h-4" />,
          },
          {
            id: 'crm-insights',
            label: 'Resultados',
            href: '/crm/insights',
            active: pathname === '/crm/insights',
            icon: <BarChart3 className="w-4 h-4" />,
          },
        ],
      },
      {
        title: 'Configuración',
        items: [
          {
            id: 'crm-settings',
            label: 'Ajustes CRM',
            href: '/crm/settings',
            active: pathname === '/crm/settings',
            icon: <Settings className="w-4 h-4" />,
          },
        ],
      },
    ],
    [pathname, leadsCount, urgentActivitiesCount]
  );

  // Mobile bottom nav exacto: Pipeline · Prospectos · + Nuevo · Agenda · Contactos
  const mobilePrimaryItems: StudioMobileNavItem[] = [
    {
      id: 'crm-mob-pipe',
      label: 'Pipeline',
      href: '/crm',
      active: pathname === '/crm',
      icon: <Kanban className="w-4 h-4" />,
    },
    {
      id: 'crm-mob-leads',
      label: 'Prospectos',
      href: '/crm/leads',
      active: pathname === '/crm/leads',
      badge: leadsCount,
      icon: <UserPlus className="w-4 h-4" />,
    },
    {
      id: 'crm-mob-new',
      label: 'Nuevo',
      primary: true,
      onClick: () => setQuickLeadOpen(true),
      icon: <Plus className="w-4 h-4" />,
    },
    {
      id: 'crm-mob-act',
      label: 'Agenda',
      href: '/crm/activities',
      active: pathname === '/crm/activities',
      badge: urgentActivitiesCount,
      icon: <CalendarClock className="w-4 h-4" />,
    },
    {
      id: 'crm-mob-contacts',
      label: 'Contactos',
      href: '/crm/contacts',
      active: pathname === '/crm/contacts',
      icon: <Users className="w-4 h-4" />,
    },
  ];

  return (
    <StudioAppShell
      product="CRM"
      breadcrumbCurrent={breadcrumb}
      navGroups={navGroups}
      mobilePrimaryItems={mobilePrimaryItems}
      hideMobileMore={true}
      sidebarPrimaryAction={{
        label: 'Nuevo prospecto',
        onClick: () => setQuickLeadOpen(true),
        icon: <Plus className="w-3.5 h-3.5" />,
      }}
      headerActions={
        <div className="relative flex items-center gap-2">
          <button
            type="button"
            onClick={() => setGuideOpen((v) => !v)}
            aria-label="Abrir guía rápida de CRM"
            aria-expanded={guideOpen}
            className={`${CRM_BTN_SECONDARY} min-h-[38px] sm:min-h-[34px] min-w-[38px] px-2.5 text-[12px]`}
          >
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Guía</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickLeadOpen(true)}
            className={`${CRM_BTN_PRIMARY} hidden sm:inline-flex min-h-[34px] px-3 text-[12px]`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Nuevo</span>
          </button>

          {activeCompany?.companyCode && (
            <span className="hidden lg:inline-flex items-center min-h-[34px] px-2.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[11px] font-semibold text-[var(--studio-ink)]">
              {activeCompany.companyCode}
            </span>
          )}

          {isSittoErpRouteAccessible() && (
            <Link
              href="/erp/gate"
              className="inline-flex items-center min-h-[38px] sm:min-h-[34px] px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] transition-colors whitespace-nowrap"
            >
              <span className="hidden sm:inline">Portal ERP</span>
              <span className="sm:hidden">Portal</span>
            </Link>
          )}

          {guideOpen && (
            <div
              role="dialog"
              aria-label="Guía rápida de Sitto CRM"
              className="absolute right-0 top-[calc(100%+8px)] z-40 w-[300px] max-w-[90vw] rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3 shadow-lg"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-[var(--studio-ink)]">
                  Cómo usar Sitto CRM
                </span>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  aria-label="Cerrar guía"
                  className="p-1 rounded-[6px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <ol className="space-y-2 text-[12.5px] text-[var(--studio-body)] leading-relaxed list-decimal list-inside">
                <li>Registrá prospectos sin RUC en menos de 10 segundos.</li>
                <li>Calificá y mové oportunidades por etapas en tu Pipeline.</li>
                <li>Seguí el semáforo de llamadas y reuniones desde Agenda.</li>
              </ol>
              <div className="pt-2 border-t border-[var(--studio-border)] flex flex-col gap-1.5">
                <Link
                  href="/docs/guides/sitto-crm"
                  onClick={() => setGuideOpen(false)}
                  className="text-[12px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
                >
                  Documentación completa de CRM (.md)
                </Link>
                <Link
                  href="/docs/guides/equipo-comercial-crm"
                  onClick={() => setGuideOpen(false)}
                  className="text-[12px] font-medium text-[var(--studio-ink)] hover:underline"
                >
                  Guía rápida para Equipo Comercial
                </Link>
                <Link
                  href="/docs/guides"
                  onClick={() => setGuideOpen(false)}
                  className="text-[12px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:underline"
                >
                  Todas las guías y documentos
                </Link>
              </div>
            </div>
          )}
        </div>
      }
      sidebarFooterCard={
        erpEnabled ? (
          <Link
            href="/erp"
            className="flex items-center justify-between gap-2 w-full min-h-[38px] px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] transition-colors"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Building2 className="w-3.5 h-3.5 shrink-0 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
              <span className="truncate">Ir a Sitto ERP</span>
            </span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[var(--studio-muted)]" aria-hidden="true" />
          </Link>
        ) : undefined
      }
    >
      <div className="max-w-[1440px] mx-auto w-full space-y-4 pb-6">
        {isLocalFallback && (
          <div
            role="status"
            className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3.5 py-2 text-[12px] text-[var(--studio-body)] flex items-center justify-between gap-2"
          >
            <span>
              Vista previa local activa con datos de ejemplo (sin conexión a PostgreSQL).
            </span>
          </div>
        )}
        {pathname === '/crm' && (
          <InAppOnboardingCard
            scope="crm"
            title="Primeros pasos en Sitto CRM"
            subtitle="Empezá a capturar prospectos sin fricción y seguí cada oportunidad."
            steps={CRM_ONBOARDING_STEPS}
            guideHref="/docs/guides/sitto-crm"
            guideLabel="Documentación de CRM (.md)"
          />
        )}
        {children}
      </div>

      <CrmQuickLeadDrawer />
      <CrmNewOpportunityModal />
      <CrmQualifyLeadModal />
      <CrmOpportunitySidePeek />
    </StudioAppShell>
  );
}
