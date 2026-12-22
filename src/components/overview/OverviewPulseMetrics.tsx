import React from 'react';
import Link from 'next/link';
import type {
  OverviewConnectSummary,
  OverviewCrmSummary,
  OverviewErpSummary,
  OverviewWorkSummary,
} from '@/components/overview/overview-types';

export function OverviewPulseMetrics({
  workSummary,
  connectSummary,
  crmSummary,
  erpSummary,
}: {
  workSummary: OverviewWorkSummary;
  connectSummary: OverviewConnectSummary;
  crmSummary: OverviewCrmSummary;
  erpSummary: OverviewErpSummary;
}) {
  const urgentTasks = workSummary.dueTodayCount + workSummary.overdueCount;
  const pendingTotal =
    connectSummary.pendingAllyConfirmations + connectSummary.allyPendingInbox;

  const erpValue = erpSummary.membershipsCount > 0
    ? erpSummary.membershipsCount
    : erpSummary.canCreateErpCompany
      ? 'Listo'
      : 'Acceso';

  const erpNote = erpSummary.activeCompanyName
    ? `${erpSummary.activeRoleLabel ?? 'Miembro'} · ${erpSummary.isTaxReady ? 'RUC activo' : 'En borrador'}`
    : erpSummary.canCreateErpCompany
      ? 'Podés crear tu sociedad'
      : 'Ingresá con invitación o plan';

  const cards = [
    {
      label: 'Proyectos activos',
      value: workSummary.activeProjectCount,
      note:
        workSummary.activeProjectCount > 0
          ? 'En ejecución en Workspace'
          : 'Listo para crear tu primero',
      href: '/workspaces',
      highlight: false,
    },
    {
      label: 'Tareas asignadas',
      value: workSummary.assignedOpenCount,
      note:
        urgentTasks > 0
          ? `${urgentTasks} para hoy o atrasadas`
          : 'Sin vencimientos urgentes',
      href: '/workspaces',
      highlight: urgentTasks > 0,
    },
    {
      label: 'Contactos en Connect',
      value: connectSummary.totalContacts,
      note: `${connectSummary.verifiedClientUses} verificados`,
      href: '/connect/actividad',
      highlight: false,
    },
    {
      label: 'Oportunidades CRM',
      value: crmSummary.openOpportunitiesCount,
      note: crmSummary.accessible
        ? `${crmSummary.leadsCount} prospectos activos`
        : 'Vinculá una empresa ERP',
      href: '/crm',
      highlight: crmSummary.urgentActivitiesCount > 0,
    },
    {
      label: 'Sitto ERP',
      value: erpValue,
      note: erpNote,
      href: erpSummary.activeCompanyName ? erpSummary.landingRoute || '/erp' : '/erp/gate',
      highlight: pendingTotal > 0 || (erpSummary.canAccessErp && erpSummary.membershipsCount > 0),
    },
  ] as const;

  return (
    <section aria-label="Indicadores operativos">
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {cards.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="sitto-motion-card rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-border-strong)] p-4 sm:p-5 flex flex-col justify-between gap-2 min-w-0"
          >
            <span className="text-xs font-medium text-[var(--studio-muted)] truncate">
              {card.label}
            </span>
            <span
              className={`text-2xl sm:text-[1.75rem] font-bold tracking-tight tabular-nums truncate ${
                card.highlight
                  ? 'text-[#495F08] dark:text-[#B4D927]'
                  : 'text-[var(--studio-ink)]'
              }`}
            >
              {card.value}
            </span>
            <span className="text-[11.5px] text-[var(--studio-body)] tabular-nums truncate">
              {card.note}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
