import React from 'react';
import Link from 'next/link';
import type {
  OverviewConnectSummary,
  OverviewWorkSummary,
} from '@/components/overview/overview-types';

export function OverviewPulseMetrics({
  workSummary,
  connectSummary,
}: {
  workSummary: OverviewWorkSummary;
  connectSummary: OverviewConnectSummary;
}) {
  const urgentTasks = workSummary.dueTodayCount + workSummary.overdueCount;
  const pendingTotal =
    connectSummary.pendingAllyConfirmations + connectSummary.allyPendingInbox;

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
      label: 'Pendientes de confirmar',
      value: pendingTotal,
      note:
        connectSummary.allyPendingInbox > 0
          ? `${connectSummary.allyPendingInbox} en bandeja de aliado`
          : 'Doble confirmación al día',
      href: '/connect/actividad',
      highlight: pendingTotal > 0,
    },
  ] as const;

  return (
    <section aria-label="Indicadores operativos">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="sitto-motion-card rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-border-strong)] p-4 sm:p-5 flex flex-col justify-between gap-2"
          >
            <span className="text-xs font-medium text-[var(--studio-muted)]">
              {card.label}
            </span>
            <span
              className={`text-2xl sm:text-3xl font-bold tracking-tight tabular-nums ${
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
