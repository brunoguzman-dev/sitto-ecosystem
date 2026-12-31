'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import type { SittoIdOverviewDto } from '@/iam/sitto-id-domain';
import {
  SITTO_ADMIN_SUBSCRIPTION_EMAIL,
  buildSubscriptionRequestEmail,
} from '@/lib/sitto-subscription-mail';
import { SITTO_PRICING_PLANS } from '@/lib/sitto-pricing-catalog';

const SUB_STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Activa',
  TRIAL: 'Prueba',
  PAST_DUE: 'Pago pendiente',
  SUSPENDED: 'Suspendida',
  CANCELLED: 'Cancelada',
};

export function SittoIdSubscriptionsPanel({
  overview,
}: {
  overview: SittoIdOverviewDto;
}) {
  const { personal, organizations } = overview.subscriptions;
  const { entitlements } = overview;

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
          Suscripciones, Planes y Cobertura de Cuenta
        </h1>
        <p className="text-[13px] text-[var(--studio-muted)]">
          Estado consolidado de tu cuenta Sitto ID, asientos contratados por organización y límites operativos (activación comercial directa vía chat Sitto).
        </p>
      </div>

      {/* Suscripción / Entitlement Personal Sitto ID */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Identidad Sitto ID · Plan efectivo {entitlements.effectivePlanCode}</span>
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              {entitlements.erpBlockedReason ||
                personal.notes ||
                'Plan activo habilitado en todo el ecosistema Sitto.'}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-[7px] border border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766] text-[11px] font-semibold">
            {SUB_STATUS_LABEL[entitlements.effectivePlanStatus] ?? entitlements.effectivePlanStatus} · {entitlements.paidOrgIds.length > 0 ? 'Plan Organizacional' : 'Cuenta Personal'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]">
          <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between">
            <span className="text-[var(--studio-body)]">Acceso Sitto ERP</span>
            {entitlements.erpAccess ? (
              <span className="font-semibold text-[#495F08] dark:text-[#CBE766] inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Habilitado</span>
              </span>
            ) : (
              <span className="font-semibold text-[var(--studio-muted)] inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Requiere plan pago</span>
              </span>
            )}
          </div>
          <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between">
            <span className="text-[var(--studio-body)]">Acceso Sitto Workspaces</span>
            <span className="font-semibold text-[#495F08] dark:text-[#CBE766] inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{entitlements.workspacesAccess ? 'Habilitado' : 'Restringido'}</span>
            </span>
          </div>
          <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between">
            <span className="text-[var(--studio-muted)]">Canal de activación</span>
            <span className="font-mono text-[11.5px] text-[var(--studio-ink)]">
              {personal.activationChannel}
            </span>
          </div>
        </div>

        <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3.5 py-2.5 text-[12px] text-[var(--studio-body)]">
          Regla de acceso: toda cuenta Sitto ID sin suscripción paga inicia en plan <strong>FREE</strong> con acceso a <strong>Sitto Workspaces</strong>. Los planes pagos (<strong>CORE</strong>, <strong>PRO</strong> o <strong>ENTERPRISE</strong>, personales o por organización activa) habilitan simultáneamente <strong>Sitto ERP</strong> y <strong>Sitto Workspaces</strong>.
        </div>
      </section>

      {/* Suscripciones por Organización */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            <span>Suscripciones por Organización ({organizations.length})</span>
          </h2>
          <Link
            href="/workspaces"
            className="text-[12px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
          >
            Gestionar asientos en Workspaces →
          </Link>
        </div>

        {organizations.length === 0 ? (
          <div className="rounded-[16px] border border-dashed border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center text-[13px] text-[var(--studio-muted)]">
            No estás vinculado a organizaciones con suscripción activa aún.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {organizations.map((org) => {
              const seatPct = Math.min(
                100,
                Math.round((org.usedSeatsCount / Math.max(1, org.seatLimit)) * 100)
              );
              const projPct = Math.min(
                100,
                Math.round((org.activeProjectsCount / Math.max(1, org.maxProjects)) * 100)
              );
              return (
                <div
                  key={org.orgId}
                  className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-[15.5px] font-bold text-[var(--studio-ink)] truncate">
                        {org.orgName}
                      </h3>
                      <p className="text-[11.5px] font-mono text-[var(--studio-muted)]">
                        {org.companyCode} · Tu rol: {org.roleInCompany}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="inline-block px-2.5 py-0.5 rounded-[6px] bg-[#243016] text-[#EBF1DC] border border-[#364720] text-[11px] font-bold">
                        Plan {org.planCode}
                      </span>
                      <p className="text-[11px] text-[var(--studio-muted)] mt-1">
                        {SUB_STATUS_LABEL[org.status] ?? org.status}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-[12px]">
                    <div className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-[var(--studio-muted)]">Asientos activos</span>
                        <span className="font-mono font-bold text-[var(--studio-ink)] tabular-nums">
                          {org.usedSeatsCount}/{org.seatLimit}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                        <div
                          className="h-full bg-[#6E8B14]"
                          style={{ width: `${seatPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-[var(--studio-muted)]">Proyectos</span>
                        <span className="font-mono font-bold text-[var(--studio-ink)] tabular-nums">
                          {org.activeProjectsCount}/{org.maxProjects}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                        <div
                          className="h-full bg-[#B4D927]"
                          style={{ width: `${projPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)] text-[12px]">
                    <span className="text-[var(--studio-muted)]">
                      Arancel por asiento:{' '}
                      <strong className="font-mono text-[var(--studio-ink)] tabular-nums">
                        Gs. {org.pricePerSeatPyg.toLocaleString('es-PY')}
                      </strong>
                    </span>
                    <a
                      href={
                        buildSubscriptionRequestEmail({
                          orgName: org.orgName,
                          orgId: org.orgId,
                          companyCode: org.companyCode,
                          currentPlan: org.planCode,
                          requestedPlan: org.planCode === 'FREE' ? 'CORE' : 'PRO',
                          usedSeats: org.usedSeatsCount,
                          seatLimit: org.seatLimit,
                          activeProjects: org.activeProjectsCount,
                          maxProjects: org.maxProjects,
                          accountId: overview.account.sittoAccountId,
                          accountHandle: overview.account.handle,
                          accountName: overview.account.fullName,
                          accountEmail: overview.account.email,
                        }).gmailUrl
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                    >
                      <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Solicitar mejora por Gmail</span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Catálogo estratégico de planes y tarifas Paraguay 2026 */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Planes y tarifas de referencia (Paraguay 2026)
          </h2>
          <span className="text-[12px] text-[var(--studio-muted)]">
            Ahorro del 15% anual en Core y Pro · 20% anual en Enterprise
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {SITTO_PRICING_PLANS.map((plan) => (
            <div
              key={plan.planCode}
              className={`rounded-[16px] border p-4 flex flex-col justify-between gap-3 ${
                plan.highlighted
                  ? 'border-[#6E8B14] bg-[var(--studio-surface)]'
                  : 'border-[var(--studio-border)] bg-[var(--studio-surface)]'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14.5px] font-bold text-[var(--studio-ink)]">
                    {plan.name}
                  </h3>
                  <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[10.5px] font-semibold text-[var(--studio-ink)]">
                    {plan.planCode}
                  </span>
                </div>

                <div>
                  <p className="text-[20px] font-bold tracking-[-0.02em] text-[var(--studio-ink)] tabular-nums">
                    {plan.pricePerSeatPyg === 0
                      ? 'Gs. 0'
                      : `Gs. ${plan.pricePerSeatPyg.toLocaleString('es-PY')}`}
                    <span className="text-[11.5px] font-normal text-[var(--studio-muted)]">
                      {plan.pricePerSeatPyg === 0 ? ' / mes' : ' / usuario / mes'}
                    </span>
                  </p>
                  <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                    {plan.minMonthlyBasePyg === 0
                      ? 'Sin cargo inicial · hasta 5 asientos'
                      : `Base ${plan.includedBaseSeats} usuarios: Gs. ${plan.minMonthlyBasePyg.toLocaleString('es-PY')}/mes`}
                  </p>
                </div>

                <p className="text-[12px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                  {plan.erpScopeLabel}
                </p>

                <ul className="space-y-1 text-[11.5px] text-[var(--studio-body)] pt-1">
                  {plan.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-1.5">
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-[#6E8B14] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {plan.planCode !== 'FREE' && (
                <a
                  href={
                    buildSubscriptionRequestEmail({
                      currentPlan: entitlements.effectivePlanCode,
                      requestedPlan: plan.planCode,
                      accountId: overview.account.sittoAccountId,
                      accountHandle: overview.account.handle,
                      accountName: overview.account.fullName,
                      accountEmail: overview.account.email,
                    }).gmailUrl
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3 py-1.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
                  <span>Solicitar {plan.planCode}</span>
                </a>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Solicitud directa de suscripción a sittoadministracion@gmail.com */}
      {(() => {
        const primaryOrg = organizations[0] ?? null;
        const mail = buildSubscriptionRequestEmail({
          orgName: primaryOrg?.orgName ?? null,
          orgId: primaryOrg?.orgId ?? null,
          companyCode: primaryOrg?.companyCode ?? null,
          currentPlan: primaryOrg?.planCode ?? entitlements.effectivePlanCode,
          requestedPlan:
            (primaryOrg?.planCode ?? entitlements.effectivePlanCode) === 'FREE'
              ? 'CORE'
              : 'PRO',
          usedSeats: primaryOrg?.usedSeatsCount ?? null,
          seatLimit: primaryOrg?.seatLimit ?? null,
          activeProjects: primaryOrg?.activeProjectsCount ?? null,
          maxProjects: primaryOrg?.maxProjects ?? null,
          accountId: overview.account.sittoAccountId,
          accountHandle: overview.account.handle,
          accountName: overview.account.fullName,
          accountEmail: overview.account.email,
        });
        return (
          <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <Mail className="w-5 h-5 text-[#6E8B14] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                  Ampliación de plan y suscripciones ({SITTO_ADMIN_SUBSCRIPTION_EMAIL})
                </p>
                <p className="text-[12px] text-[var(--studio-body)]">
                  Enviá tu solicitud directamente por correo con tus datos identificatorios para activar tu plan en la base de datos.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={mail.gmailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-3.5 py-1.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Solicitar por Gmail</span>
              </a>
              <a
                href={mail.mailtoUrl}
                className="min-h-[38px] px-3 py-1.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1"
              >
                <span>Correo local</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          </section>
        );
      })()}
    </div>
  );
}
