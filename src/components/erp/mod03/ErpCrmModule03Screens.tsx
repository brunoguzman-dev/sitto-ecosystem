'use client';

import React, { useEffect } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, BarChart3, Megaphone, Sparkles, Users } from 'lucide-react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { isSittoCrmRouteAccessible } from '@/lib/sitto-public-flags';
import { MOD03_BTN_PRIMARY, MOD03_BTN_SECONDARY, Mod03SubNav } from './mod03-client';

const Mod03CampaignWizardScreen = dynamic(
  () => import('./Mod03CampaignsAndReportsViews').then((m) => m.Mod03CampaignWizardScreen),
  { ssr: false }
);
const Mod03CampaignsScreen = dynamic(
  () => import('./Mod03CampaignsAndReportsViews').then((m) => m.Mod03CampaignsScreen),
  { ssr: false }
);
const Mod03TargetGroupsScreen = dynamic(
  () => import('./Mod03CampaignsAndReportsViews').then((m) => m.Mod03TargetGroupsScreen),
  { ssr: false }
);
const Mod03CrmReportsScreen = dynamic(
  () => import('./Mod03CampaignsAndReportsViews').then((m) => m.Mod03CrmReportsScreen),
  { ssr: false }
);

function Mod03RedirectToStandaloneCrm({
  targetHref,
  label,
}: {
  targetHref: string;
  label: string;
}) {
  const router = useRouter();
  const crmAccessible = isSittoCrmRouteAccessible();

  useEffect(() => {
    if (crmAccessible) {
      router.replace(targetHref);
    }
  }, [crmAccessible, router, targetHref]);

  return (
    <div className="studio-card rounded-[14px] p-6 border border-[var(--studio-border)] space-y-3 max-w-xl">
      <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
        {crmAccessible ? 'Redirigiendo a CRM Comercial' : 'Agenda comercial en CRM'}
      </h2>
      <p className="text-[13px] text-[var(--studio-body)]">
        Las actividades y agenda comercial se gestionan directamente en la aplicación dedicada de Sitto CRM.
      </p>
      {crmAccessible && (
        <Link href={targetHref} className={MOD03_BTN_PRIMARY}>
          <span>{label}</span>
          <ArrowUpRight className="w-4 h-4" />
        </Link>
      )}
    </div>
  );
}

function Mod03MarketingHub() {
  const cards = [
    {
      href: '/erp/crm/campaigns',
      title: 'Campañas de Marketing',
      desc: 'Lanzamiento, seguimiento de respuestas y atribución comercial.',
      icon: Megaphone,
    },
    {
      href: '/erp/crm/campaigns/wizard',
      title: 'Asistente de Campañas',
      desc: 'Creación guiada paso a paso con segmentación de destinatarios.',
      icon: Sparkles,
    },
    {
      href: '/erp/crm/target-groups',
      title: 'Grupos Objetivo',
      desc: 'Segmentos dinámicos de clientes y prospectos para campañas.',
      icon: Users,
    },
    {
      href: '/erp/crm/reports',
      title: 'Informes CRM y ROI',
      desc: 'Embudo, conversión y retorno sobre campañas comerciales.',
      icon: BarChart3,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Marketing y campañas
          </h2>
          <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
            Gestioná campañas y audiencias, o abrí CRM Comercial para embudos y agenda.
          </p>
        </div>
        {isSittoCrmRouteAccessible() && (
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link href="/crm" className={MOD03_BTN_PRIMARY}>
              <span>Abrir CRM Comercial</span>
              <ArrowUpRight className="w-4 h-4" />
            </Link>
            <Link href="/crm/activities" className={MOD03_BTN_SECONDARY}>
              <span>Agenda y Actividades</span>
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link
              key={c.href}
              href={c.href}
              className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] hover:border-[#6E8B14] transition-colors space-y-2"
            >
              <Icon className="w-4 h-4 text-[#6E8B14]" />
              <p className="text-[14px] font-bold text-[var(--studio-ink)]">{c.title}</p>
              <p className="text-[12.5px] text-[var(--studio-body)] leading-snug">{c.desc}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export function ErpCrmModule03Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');
  let content: React.ReactNode;

  switch (clean) {
    case '/erp/crm':
      content = <Mod03MarketingHub />;
      break;
    case '/erp/crm/activities':
    case '/erp/crm/calendar':
      content = (
        <Mod03RedirectToStandaloneCrm
          targetHref="/crm/activities"
          label="Abrir Agenda en CRM Comercial"
        />
      );
      break;
    case '/erp/crm/campaigns/wizard':
      content = <Mod03CampaignWizardScreen />;
      break;
    case '/erp/crm/campaigns':
      content = <Mod03CampaignsScreen />;
      break;
    case '/erp/crm/target-groups':
      content = <Mod03TargetGroupsScreen />;
      break;
    case '/erp/crm/reports':
      content = <Mod03CrmReportsScreen />;
      break;
    default:
      content = <Mod03MarketingHub />;
      break;
  }

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule.label}
        subtitle="Campañas de marketing, audiencias, informes e integración con CRM."
      >
        <Mod03SubNav pathname={clean} />
      </ErpModuleHeader>

      {content}
    </div>
  );
}
