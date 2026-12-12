'use client';

import React from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  CreditCard,
  KeyRound,
  Layers,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  ACCOUNT_STATUS_META,
  type SittoIdOverviewDto,
} from '@/iam/sitto-id-domain';
import { calcularInicialesNombre } from '@/lib/ops-logic';
import {
  formatIsoDateTime,
  SittoIdKycBadge,
  SittoIdStatusBadge,
} from './SittoIdUiHelpers';

export type SittoIdSectionKey =
  | 'OVERVIEW'
  | 'PROFILE'
  | 'BILLING_KYC'
  | 'SECURITY'
  | 'ORGANIZATIONS'
  | 'SUBSCRIPTIONS'
  | 'SHARING'
  | 'PLATFORM_ADMIN';

export function SittoIdOverviewPanel({
  overview,
  onNavigate,
}: {
  overview: SittoIdOverviewDto;
  onNavigate: (sec: SittoIdSectionKey) => void;
}) {
  const {
    account,
    profile,
    organizations,
    subscriptions,
    entitlements,
    thirdPartyGrants,
    sessions,
  } = overview;
  const initials = calcularInicialesNombre(account.fullName || account.handle);
  const statusMeta = ACCOUNT_STATUS_META[account.status];
  const activeGrants = thirdPartyGrants.filter((g) => g.status === 'ACTIVE').length;

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      {/* Banner de Identidad Única */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <div
          className={`h-20 border-b border-[var(--studio-border)] ${
            profile.coverStyle === 'CYPRESS_BAND'
              ? 'bg-[#243016]'
              : profile.coverStyle === 'MOSS_MINIMAL'
                ? 'bg-[var(--studio-elevated)]'
                : 'bg-[var(--studio-rail)] sitto-dot-grid'
          }`}
        />
        <div className="p-5 sm:p-6 -mt-10 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-4 min-w-0">
            <div
              className="w-16 h-16 rounded-[16px] border-2 border-[var(--studio-surface)] text-white font-bold text-[19px] flex items-center justify-center shrink-0 overflow-hidden shadow-sm"
              style={{ backgroundColor: profile.avatarAccent || '#6E8B14' }}
            >
              {profile.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profile.avatarUrl}
                  alt={account.fullName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>{initials}</span>
              )}
            </div>
            <div className="space-y-1 min-w-0 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
                  {account.fullName}
                </h1>
                <SittoIdStatusBadge status={account.status} />
                <SittoIdKycBadge status={account.kycStatus} />
              </div>
              <p className="text-[13px] text-[var(--studio-body)] flex flex-wrap items-center gap-2">
                <span className="font-mono text-[#495F08] dark:text-[#B4D927] font-semibold">
                  @{account.handle}
                </span>
                <span>·</span>
                <span>{profile.displayTitle || profile.especialidad}</span>
                <span>·</span>
                <span>{account.email}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('PROFILE')}
              className="min-h-[40px] px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[12.5px] font-semibold text-[var(--studio-ink)] cursor-pointer transition-colors"
            >
              Personalizar perfil
            </button>
            <button
              type="button"
              onClick={() => onNavigate('SHARING')}
              className="min-h-[40px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold cursor-pointer transition-colors"
            >
              Privacidad y 3 ejes
            </button>
          </div>
        </div>
      </section>

      {/* 4 KPIs Superiores (Tabular Nums) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2">
          <div className="flex items-center justify-between text-[var(--studio-muted)]">
            <span className="text-[12px] font-medium">Seguridad 2FA / Sesiones</span>
            <KeyRound className="w-4 h-4" aria-hidden="true" />
          </div>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {account.mfaEnabled ? 'MFA TOTP Activo' : 'MFA Pendiente'}
          </p>
          <p className="text-[12px] text-[var(--studio-muted)] tabular-nums">
            {sessions.length} sesión(es) activa(s) · {account.isEmailVerified ? 'Email verificado' : 'Email sin verificar'}
          </p>
        </div>

        <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2">
          <div className="flex items-center justify-between text-[var(--studio-muted)]">
            <span className="text-[12px] font-medium">Organizaciones Vinculadas</span>
            <Building2 className="w-4 h-4" aria-hidden="true" />
          </div>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {organizations.length}
          </p>
          <p className="text-[12px] text-[var(--studio-muted)] tabular-nums">
            {overview.pendingInvites.length} invitación(es) pendiente(s)
          </p>
        </div>

        <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2">
          <div className="flex items-center justify-between text-[var(--studio-muted)]">
            <span className="text-[12px] font-medium">Plan y Cobertura</span>
            <CreditCard className="w-4 h-4" aria-hidden="true" />
          </div>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {entitlements.effectivePlanCode}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="px-2 py-0.5 rounded-[5px] bg-[#B4D927]/15 border border-[#6E8B14]/35 text-[#495F08] dark:text-[#CBE766] font-semibold">
              Workspaces: Incluido
            </span>
            <span
              className={`px-2 py-0.5 rounded-[5px] border font-semibold ${
                entitlements.erpAccess
                  ? 'bg-[#243016] border-[#364720] text-[#EBF1DC]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-muted)]'
              }`}
            >
              ERP: {entitlements.erpAccess ? 'Habilitado' : 'Requiere plan pago'}
            </span>
          </div>
        </div>

        <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2">
          <div className="flex items-center justify-between text-[var(--studio-muted)]">
            <span className="text-[12px] font-medium">Accesos a Terceros</span>
            <UserCheck className="w-4 h-4" aria-hidden="true" />
          </div>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {activeGrants}
          </p>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Facturación PY: {overview.billing.ruc ? overview.billing.ruc : 'Sin RUC'}
          </p>
        </div>
      </section>

      {/* Single Sign-On Unificado hacia Sitto ERP y Sitto Workspaces + Estado de Cuenta */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold tracking-[-0.02em] text-[var(--studio-ink)]">
              Acceso único SSO al ecosistema Sitto
            </h2>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-body)]">
              sub: {account.sittoAccountId.slice(0, 8)}...
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {entitlements.erpAccess ? (
              <Link
                href="/erp/gate"
                className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] p-4 flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="w-9 h-9 rounded-[9px] bg-[#243016] text-[#DDF38B] flex items-center justify-center">
                    <Building2 className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <ArrowUpRight className="w-4 h-4 text-[var(--studio-muted)]" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[14px] font-bold text-[var(--studio-ink)]">Sitto ERP Gate</p>
                  <p className="text-[12px] text-[var(--studio-muted)] mt-0.5">
                    Ingresá con tu empresa habilitada usando esta misma sesión Sitto ID.
                  </p>
                </div>
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('SUBSCRIPTIONS')}
                className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] p-4 flex flex-col justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="w-9 h-9 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-muted)] flex items-center justify-center">
                    <Lock className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[10.5px] font-semibold text-[var(--studio-muted)]">
                    Plan Pago
                  </span>
                </div>
                <div>
                  <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                    Sitto ERP (Plan superior requerido)
                  </p>
                  <p className="text-[12px] text-[var(--studio-muted)] mt-0.5">
                    Tu cuenta está en plan {entitlements.effectivePlanCode}. Activá un plan pago para operar Sitto ERP.
                  </p>
                </div>
              </button>
            )}

            <Link
              href="/workspaces"
              className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] p-4 flex flex-col justify-between gap-3 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="w-9 h-9 rounded-[9px] bg-[#6E8B14]/15 border border-[#6E8B14]/35 text-[#495F08] dark:text-[#CBE766] flex items-center justify-center">
                  <Layers className="w-4 h-4" aria-hidden="true" />
                </span>
                <ArrowUpRight className="w-4 h-4 text-[var(--studio-muted)]" aria-hidden="true" />
              </div>
              <div>
                <p className="text-[14px] font-bold text-[var(--studio-ink)]">Sitto Workspaces</p>
                <p className="text-[12px] text-[var(--studio-muted)] mt-0.5">
                  Proyectos, flujos de trabajo, equipos híbridos y espacios de trabajo.
                </p>
              </div>
            </Link>
          </div>

          <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3.5 space-y-1.5 text-[12px]">
            <p className="font-semibold text-[var(--studio-ink)]">
              Estado de cuenta: {statusMeta.label} ({account.platformRole})
            </p>
            <p className="text-[var(--studio-body)]">{statusMeta.description}</p>
            <p className="text-[var(--studio-muted)]">{statusMeta.recoveryHint}</p>
          </div>
        </div>

        {/* Checklist de Postura de Identidad + Actividad reciente */}
        <div className="lg:col-span-5 rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
          <h2 className="text-[16px] font-bold tracking-[-0.02em] text-[var(--studio-ink)]">
            Postura y actividad reciente
          </h2>

          <div className="space-y-2 text-[12.5px]">
            <button
              type="button"
              onClick={() => onNavigate('SECURITY')}
              className="w-full p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] flex items-center justify-between cursor-pointer text-left"
            >
              <span className="flex items-center gap-2 text-[var(--studio-ink)] font-medium">
                <Mail className="w-4 h-4 text-[var(--studio-muted)]" aria-hidden="true" />
                <span>Correo electrónico titular</span>
              </span>
              <span className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#B4D927]">
                {account.isEmailVerified ? 'Verificado' : 'Verificar'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('SECURITY')}
              className="w-full p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] flex items-center justify-between cursor-pointer text-left"
            >
              <span className="flex items-center gap-2 text-[var(--studio-ink)] font-medium">
                <ShieldCheck className="w-4 h-4 text-[var(--studio-muted)]" aria-hidden="true" />
                <span>Segundo factor TOTP (2FA)</span>
              </span>
              <span className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#B4D927]">
                {account.mfaEnabled ? 'Configurado' : 'Activar ahora'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('BILLING_KYC')}
              className="w-full p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] flex items-center justify-between cursor-pointer text-left"
            >
              <span className="flex items-center gap-2 text-[var(--studio-ink)] font-medium">
                <CheckCircle2 className="w-4 h-4 text-[var(--studio-muted)]" aria-hidden="true" />
                <span>Verificación KYC y Facturación PY</span>
              </span>
              <span className="text-[11.5px] font-semibold text-[var(--studio-body)]">
                {overview.kyc.status}
              </span>
            </button>
          </div>

          <div className="pt-2 border-t border-[var(--studio-border)] space-y-2">
            <p className="text-[12px] font-semibold text-[var(--studio-muted)] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Últimos eventos de seguridad</span>
            </p>
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {overview.recentSecurityEvents.slice(0, 6).map((ev) => (
                <div
                  key={ev.eventId}
                  className="px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between gap-2 text-[11.5px]"
                >
                  <span className="font-mono font-semibold text-[var(--studio-ink)] truncate">
                    {ev.eventType}
                  </span>
                  <span className="text-[var(--studio-muted)] tabular-nums shrink-0">
                    {formatIsoDateTime(ev.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
