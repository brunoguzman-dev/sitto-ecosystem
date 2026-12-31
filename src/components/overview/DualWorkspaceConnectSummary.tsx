import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import {
  isSittoCrmRouteAccessible,
  isSittoErpRouteAccessible,
} from '@/lib/sitto-public-flags';
import type {
  OverviewConnectSummary,
  OverviewCrmSummary,
  OverviewErpSummary,
  OverviewWorkSummary,
} from '@/components/overview/overview-types';

const CONTACT_STATUS_LABELS: Record<string, string> = {
  CONTACTED: 'Pendiente',
  PENDING_ALLY: 'Por confirmar',
  VERIFIED: 'Confirmado',
  EXPIRED: 'Expirado',
};

export function DualWorkspaceConnectSummary({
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
  const crmAccessible = isSittoCrmRouteAccessible();
  const erpAccessible = isSittoErpRouteAccessible();

  return (
    <section
      aria-label="Resumen operativo"
      className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-5"
    >
      {/* Workspace */}
      <div className="rounded-2xl sm:rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-6 flex flex-col justify-between gap-4 sm:gap-5">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="sitto-h2 text-[var(--studio-ink)] truncate">
              Workspace
            </h2>
            <div className="flex items-center gap-3 shrink-0">
              {workSummary.recentProjects.length > 0 && (
                <Link
                  href="/workspaces?seccion=PROYECTOS&nuevoProyecto=1"
                  className="text-xs font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)]"
                >
                  Nuevo proyecto
                </Link>
              )}
              <Link
                href="/workspaces"
                className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
              >
                Ver todo
              </Link>
            </div>
          </div>

          {workSummary.recentProjects.length > 0 ? (
            <div className="divide-y divide-[var(--studio-border)] border-t border-[var(--studio-border)]">
              {workSummary.recentProjects.slice(0, 4).map((proj) => (
                <Link
                  key={proj.projectId}
                  href={`/workspaces?seccion=PROYECTOS&projectId=${encodeURIComponent(
                    proj.projectId
                  )}`}
                  className="py-3 flex items-center justify-between gap-3 text-xs hover:bg-[var(--studio-elevated)]/60 px-2 -mx-2 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[11px] text-[var(--studio-muted)] shrink-0">
                      {proj.identifier}
                    </span>
                    <span className="font-semibold text-[var(--studio-ink)] truncate">
                      {proj.name}
                    </span>
                  </div>
                  <span className="text-[var(--studio-muted)] tabular-nums shrink-0">
                    {proj.openCount} abiertas
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="border-t border-[var(--studio-border)] pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[var(--studio-body)]">
                Todavía no tenés proyectos activos en Workspace.
              </p>
              <Link
                href="/workspaces?seccion=PROYECTOS&nuevoProyecto=1"
                className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 transition-colors shrink-0"
              >
                Crear proyecto
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Connect */}
      <div className="rounded-2xl sm:rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-6 flex flex-col justify-between gap-4 sm:gap-5">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="sitto-h2 text-[var(--studio-ink)] truncate">
              Connect
            </h2>
            <Link
              href="/connect/actividad"
              className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline shrink-0"
            >
              Mi Actividad
            </Link>
          </div>

          {connectSummary.allyPendingInbox > 0 && (
            <Link
              href="/connect/actividad"
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#6E8B14]/40 bg-[#6E8B14]/10 px-4 py-3 text-xs text-[var(--studio-ink)] hover:bg-[#6E8B14]/15 transition-colors"
            >
              <span className="font-semibold tabular-nums">
                Tenés {connectSummary.allyPendingInbox} atención(es) por confirmar como aliado
              </span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </Link>
          )}

          {connectSummary.recentContacts.length > 0 ? (
            <div className="divide-y divide-[var(--studio-border)] border-t border-[var(--studio-border)]">
              {connectSummary.recentContacts.slice(0, 4).map((item) => (
                <Link
                  key={item.contactEventId}
                  href={`/connect/${encodeURIComponent(item.listingSlug)}`}
                  className="py-3 flex items-center justify-between gap-3 text-xs hover:bg-[var(--studio-elevated)]/60 px-2 -mx-2 rounded-xl transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--studio-ink)] truncate">
                      {item.listingTitle}
                    </p>
                    <p className="text-[11px] text-[var(--studio-muted)] truncate">
                      {item.allyName}
                    </p>
                  </div>
                  <span className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--studio-body)] shrink-0">
                    {CONTACT_STATUS_LABELS[item.status] ?? 'Registrado'}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="border-t border-[var(--studio-border)] pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[var(--studio-body)]">
                Aún no registraste contactos en el catálogo de Connect.
              </p>
              <Link
                href="/connect"
                className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-canvas)] hover:bg-[var(--studio-elevated)] px-4 py-1.5 text-xs font-semibold text-[var(--studio-ink)] transition-colors shrink-0"
              >
                Explorar catálogo
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* CRM */}
      {crmAccessible && (
      <div className="rounded-2xl sm:rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-6 flex flex-col justify-between gap-4 sm:gap-5">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="sitto-h2 text-[var(--studio-ink)] truncate">
              CRM
            </h2>
            <div className="flex items-center gap-3 shrink-0">
              <Link
                href="/crm/leads"
                className="text-xs font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)]"
              >
                Prospectos
              </Link>
              <Link
                href="/crm"
                className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
              >
                Ver pipeline
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 py-2.5">
              <span className="block text-[11px] text-[var(--studio-muted)]">Prospectos</span>
              <span className="block text-lg font-bold text-[var(--studio-ink)] tabular-nums">
                {crmSummary.leadsCount}
              </span>
            </div>
            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 py-2.5">
              <span className="block text-[11px] text-[var(--studio-muted)]">Abiertas</span>
              <span className="block text-lg font-bold text-[var(--studio-ink)] tabular-nums">
                {crmSummary.openOpportunitiesCount}
              </span>
            </div>
            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 py-2.5">
              <span className="block text-[11px] text-[var(--studio-muted)]">Agenda</span>
              <span className="block text-lg font-bold text-[var(--studio-ink)] tabular-nums">
                {crmSummary.urgentActivitiesCount}
              </span>
            </div>
          </div>

          {crmSummary.recentOpportunities.length > 0 ? (
            <div className="divide-y divide-[var(--studio-border)] border-t border-[var(--studio-border)]">
              {crmSummary.recentOpportunities.map((opp) => (
                <Link
                  key={opp.oppId}
                  href="/crm"
                  className="py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[var(--studio-elevated)]/60 px-2 -mx-2 rounded-xl transition-colors"
                >
                  <span className="font-semibold text-[var(--studio-ink)] truncate">
                    {opp.name}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--studio-muted)] tabular-nums shrink-0">
                    {opp.currencyCode} {Number(opp.potentialAmtDoc).toLocaleString('es-PY')}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="border-t border-[var(--studio-border)] pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[var(--studio-body)]">
                Capturá tu primer prospecto sin RUC y seguí cada oportunidad.
              </p>
              <Link
                href="/crm/leads"
                className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-canvas)] hover:bg-[var(--studio-elevated)] px-4 py-1.5 text-xs font-semibold text-[var(--studio-ink)] transition-colors shrink-0"
              >
                Abrir Prospectos
              </Link>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Sitto ERP */}
      {erpAccessible && (
      <div className="rounded-2xl sm:rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-6 flex flex-col justify-between gap-4 sm:gap-5">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="sitto-h2 text-[var(--studio-ink)] truncate">
              Sitto ERP
            </h2>
            <Link
              href={erpSummary.activeCompanyName ? erpSummary.landingRoute || '/erp' : '/erp/gate'}
              className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline shrink-0"
            >
              {erpSummary.activeCompanyName ? 'Ingresar' : 'Acceso ERP'}
            </Link>
          </div>

          {erpSummary.activeCompanyName ? (
            <div className="space-y-3.5">
              <div className="rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-bold text-[var(--studio-ink)] truncate">
                    {erpSummary.activeCompanyName}
                  </p>
                  <p className="text-[11.5px] font-mono text-[var(--studio-muted)] truncate">
                    {erpSummary.activeCompanyCode} · {erpSummary.isTaxReady ? 'RUC verificado' : 'RUC en borrador'}
                  </p>
                </div>
                <span className="self-start sm:self-center rounded-lg border border-[#6E8B14]/40 bg-[#6E8B14]/10 dark:bg-[#B4D927]/12 px-2.5 py-1 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] shrink-0">
                  {erpSummary.activeRoleLabel ?? 'Miembro'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link
                  href="/erp"
                  className="min-h-[36px] px-3.5 rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-xs font-semibold text-white dark:text-zinc-950 inline-flex items-center"
                >
                  Centro ERP
                </Link>
                <Link
                  href="/erp/pos"
                  className="min-h-[36px] px-3.5 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-xs font-semibold text-[var(--studio-ink)] inline-flex items-center"
                >
                  Caja PDV
                </Link>
                <Link
                  href="/erp/accounting/tax-close"
                  className="min-h-[36px] px-3.5 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-xs font-semibold text-[var(--studio-ink)] inline-flex items-center"
                >
                  Portal Contador
                </Link>
              </div>
            </div>
          ) : (
            <div className="border-t border-[var(--studio-border)] pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[var(--studio-body)]">
                {erpSummary.canCreateErpCompany
                  ? 'Creá tu sociedad ERP con RUC opcional en borrador.'
                  : 'Ingresá con invitación o solicitá acceso para administrar tu negocio.'}
              </p>
              <Link
                href="/erp/gate"
                className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 transition-colors shrink-0"
              >
                {erpSummary.canCreateErpCompany ? 'Crear empresa' : 'Canjear invitación'}
              </Link>
            </div>
          )}
        </div>
      </div>
      )}
    </section>
  );
}
