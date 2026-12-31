'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check, Copy, Eye, EyeOff } from 'lucide-react';
import { SittoSolutionMark } from '@/components/brand/SittoSolutionMarks';
import { SittoProfileGlassBanner } from '@/components/common/SittoProfileGlassBanner';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { type SittoIdOverviewDto } from '@/iam/sitto-id-domain';
import { calcularInicialesNombre } from '@/lib/ops-logic';
import {
  isSittoCrmRouteAccessible,
  isSittoErpEnabled,
} from '@/lib/sitto-public-flags';

export type SittoIdSectionKey =
  | 'OVERVIEW'
  | 'PROFILE'
  | 'SECURITY'
  | 'ORGANIZATIONS'
  | 'SHARING'
  | 'PLATFORM_ADMIN';

export function SittoIdOverviewPanel({
  overview,
  onNavigate,
}: {
  overview: SittoIdOverviewDto;
  onNavigate: (sec: SittoIdSectionKey) => void;
}) {
  const { account, profile, organizations, sessions } = overview;
  const [showEmail, setShowEmail] = useState(false);
  const initials = calcularInicialesNombre(account.fullName || account.handle);
  const erpEnabled = isSittoErpEnabled();
  const crmVisible = isSittoCrmRouteAccessible();
  const hasAvatarOrBio = Boolean(profile.avatarUrl || profile.bio.trim());
  const sessionLabel =
    sessions.length === 1 ? '1 sesión activa' : `${sessions.length} sesiones activas`;
  const inviteLabel =
    overview.pendingInvites.length === 0
      ? 'Sin invitaciones pendientes'
      : overview.pendingInvites.length === 1
      ? '1 invitación pendiente'
      : `${overview.pendingInvites.length} invitaciones pendientes`;

  return (
    <div className="sitto-fade-up space-y-5 max-w-6xl mx-auto">
      {/* Encabezado minimalista de identidad */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <SittoProfileGlassBanner
          avatarUrl={profile.avatarUrl}
          accentColor={profile.avatarAccent}
          heightClass="h-24"
        />
        <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 min-w-0">
            <div
              className="w-16 h-16 rounded-2xl border border-[var(--studio-border)] text-white font-bold text-[19px] flex items-center justify-center shrink-0 overflow-hidden"
              style={{
                backgroundColor: profile.avatarUrl
                  ? 'var(--studio-elevated)'
                  : profile.avatarAccent || '#6E8B14',
              }}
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
            <div className="space-y-1 min-w-0">
              <h1 className="text-[20px] sm:text-[24px] font-semibold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
                {account.fullName}
              </h1>
              <div className="text-[13px] text-[var(--studio-body)] flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-mono text-[#495F08] dark:text-[#B4D927] font-semibold">
                  @{account.handle}
                </span>
                <span>·</span>
                <span>{profile.displayTitle || profile.especialidad}</span>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setShowEmail((v) => !v)}
                  aria-label={showEmail ? 'Ocultar correo' : 'Mostrar correo'}
                  className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[12px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors"
                >
                  {showEmail ? (
                    <>
                      <span>{account.email}</span>
                      <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <span>Correo oculto</span>
                      <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('PROFILE')}
              className="sitto-motion-btn min-h-[40px] px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] text-[12.5px] font-semibold text-[var(--studio-ink)] cursor-pointer"
            >
              Personalizar perfil
            </button>
            <button
              type="button"
              onClick={() => onNavigate('SHARING')}
              className="sitto-motion-btn min-h-[40px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-white dark:text-zinc-950 text-[12.5px] font-semibold cursor-pointer"
            >
              Privacidad y accesos
            </button>
          </div>
        </div>
      </section>

      {/* KPIs Esenciales (Navegables + Tabular Nums) */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate('SECURITY')}
          className="sitto-motion-card rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-4 sm:p-5 space-y-1.5 text-left cursor-pointer"
        >
          <span className="block text-[12px] font-medium text-[var(--studio-muted)]">
            Seguridad y sesiones
          </span>
          <p className="text-[17px] sm:text-[18px] font-semibold text-[var(--studio-ink)] tracking-[-0.02em] tabular-nums">
            {account.mfaEnabled ? 'Protección activa' : 'Verificación pendiente'}
          </p>
          <p className="text-[12px] text-[var(--studio-muted)] tabular-nums">
            {sessionLabel} ·{' '}
            {account.isEmailVerified ? 'Correo verificado' : 'Correo pendiente'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ORGANIZATIONS')}
          className="sitto-motion-card rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-4 sm:p-5 space-y-1.5 text-left cursor-pointer"
        >
          <span className="block text-[12px] font-medium text-[var(--studio-muted)]">
            Organizaciones vinculadas
          </span>
          <p className="text-[17px] sm:text-[18px] font-semibold text-[var(--studio-ink)] tracking-[-0.02em] tabular-nums">
            {organizations.length}
          </p>
          <p className="text-[12px] text-[var(--studio-muted)] tabular-nums">
            {inviteLabel}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('SHARING')}
          className="sitto-motion-card rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-4 sm:p-5 space-y-1.5 text-left cursor-pointer"
        >
          <span className="block text-[12px] font-medium text-[var(--studio-muted)]">
            Privacidad y datos
          </span>
          <p className="text-[17px] sm:text-[18px] font-semibold text-[var(--studio-ink)] tracking-[-0.02em]">
            {profile.privacySettings.showEmailInProjects
              ? 'Visible en equipo'
              : 'Perfil discreto'}
          </p>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Visibilidad, consentimientos y exportación
          </p>
        </button>
      </section>

      {/* Accesos en Sitto Ecosystems + Estado de cuenta */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15.5px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                Accesos en Sitto Ecosystems
              </h2>
              <CopyIdPill accountId={account.sittoAccountId} />
            </div>

            <div
              className={`grid grid-cols-1 sm:grid-cols-2 ${
                erpEnabled && crmVisible
                  ? 'xl:grid-cols-4'
                  : erpEnabled || crmVisible
                    ? 'lg:grid-cols-3'
                    : ''
              } gap-3`}
            >
              {erpEnabled && (
                <Link
                  href="/erp/gate"
                  className="group sitto-motion-card rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between">
                    <SittoSolutionMark id="erp" size="sm" />
                    <ArrowUpRight
                      className="w-4 h-4 text-[var(--studio-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                      aria-hidden="true"
                    />
                  </div>
                  <div>
                    <p className="text-[14px] font-semibold text-[var(--studio-ink)]">
                      Sitto ERP
                    </p>
                    <p className="text-[12px] text-[var(--studio-muted)] mt-0.5 leading-relaxed">
                      Ingresá con tu empresa habilitada usando esta cuenta.
                    </p>
                  </div>
                </Link>
              )}

              <Link
                href="/workspaces"
                className="group sitto-motion-card rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between">
                  <SittoSolutionMark id="workspaces" size="sm" />
                  <ArrowUpRight
                    className="w-4 h-4 text-[var(--studio-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <p className="text-[14px] font-semibold text-[var(--studio-ink)]">
                    Workspace
                  </p>
                  <p className="text-[12px] text-[var(--studio-muted)] mt-0.5 leading-relaxed">
                    Proyectos, tableros Kanban y equipos activos.
                  </p>
                </div>
              </Link>

              {crmVisible && (
                <Link
                  href="/crm"
                  className="group sitto-motion-card rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between">
                    <SittoSolutionMark id="crm" size="sm" />
                    <ArrowUpRight
                      className="w-4 h-4 text-[var(--studio-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                      aria-hidden="true"
                    />
                  </div>
                  <div>
                    <p className="text-[14px] font-semibold text-[var(--studio-ink)]">
                      CRM
                    </p>
                    <p className="text-[12px] text-[var(--studio-muted)] mt-0.5 leading-relaxed">
                      Prospectos, pipeline comercial y seguimiento.
                    </p>
                  </div>
                </Link>
              )}

              <Link
                href="/connect"
                className="group sitto-motion-card rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between">
                  <SittoSolutionMark id="connect" size="sm" />
                  <ArrowUpRight
                    className="w-4 h-4 text-[var(--studio-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <p className="text-[14px] font-semibold text-[var(--studio-ink)]">
                    Connect
                  </p>
                  <p className="text-[12px] text-[var(--studio-muted)] mt-0.5 leading-relaxed">
                    Servicios auditados y espacios privados en Paraguay.
                  </p>
                </div>
              </Link>
            </div>
          </div>

          {!erpEnabled && (
            <div className="pt-3 border-t border-[var(--studio-border)] flex items-center justify-between gap-2 text-[11.5px] text-[var(--studio-muted)]">
              <span className="inline-flex items-center gap-2 font-medium">
                <SittoSolutionMark id="erp" size="xs" />
                <span>Sitto ERP · Próximamente</span>
              </span>
              <span>Planificado sobre tu misma cuenta</span>
            </div>
          )}
        </div>

        {/* Estado y completitud de cuenta */}
        <div className="lg:col-span-5 rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
          <AccountCompletenessHeader
            emailVerified={Boolean(account.isEmailVerified)}
            mfaEnabled={Boolean(account.mfaEnabled)}
            hasAvatarOrBio={hasAvatarOrBio}
          />

          <div className="space-y-2 text-[12.5px]">
            <button
              type="button"
              onClick={() => onNavigate('SECURITY')}
              className="sitto-motion-btn w-full px-3 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] flex items-center justify-between cursor-pointer text-left"
            >
              <span className="text-[var(--studio-ink)] font-medium">
                Correo electrónico
              </span>
              <span
                className={`text-[11.5px] font-semibold ${
                  account.isEmailVerified
                    ? 'text-[#495F08] dark:text-[#B4D927]'
                    : 'text-[var(--studio-muted)]'
                }`}
              >
                {account.isEmailVerified ? 'Verificado' : 'Pendiente'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('PROFILE')}
              className="sitto-motion-btn w-full px-3 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] flex items-center justify-between cursor-pointer text-left"
            >
              <span className="text-[var(--studio-ink)] font-medium">
                Perfil personalizado
              </span>
              <span
                className={`text-[11.5px] font-semibold ${
                  hasAvatarOrBio
                    ? 'text-[#495F08] dark:text-[#B4D927]'
                    : 'text-[var(--studio-muted)]'
                }`}
              >
                {hasAvatarOrBio ? 'Completo' : 'Completar'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('SECURITY')}
              className="sitto-motion-btn w-full px-3 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] flex items-center justify-between cursor-pointer text-left"
            >
              <span className="text-[var(--studio-ink)] font-medium">
                Verificación en dos pasos
              </span>
              <span
                className={`text-[11.5px] font-semibold ${
                  account.mfaEnabled
                    ? 'text-[#495F08] dark:text-[#B4D927]'
                    : 'text-[#B45309] dark:text-amber-300'
                }`}
              >
                {account.mfaEnabled ? 'Activa' : 'Activar'}
              </span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function CopyIdPill({ accountId }: { accountId: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(accountId);
      setCopied(true);
      emitSittoToast({
        nivel: 'info',
        titulo: 'ID de cuenta copiado',
      });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label="Copiar ID de cuenta"
      className="sitto-motion-btn inline-flex items-center gap-1.5 font-mono text-[11px] px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] text-[var(--studio-body)] cursor-pointer tabular-nums"
    >
      <span>ID: {accountId.slice(0, 8)}...</span>
      {copied ? (
        <Check className="w-3 h-3 text-[#6E8B14] dark:text-[#B4D927]" aria-hidden="true" />
      ) : (
        <Copy className="w-3 h-3 text-[var(--studio-muted)]" aria-hidden="true" />
      )}
    </button>
  );
}

function AccountCompletenessHeader({
  emailVerified,
  mfaEnabled,
  hasAvatarOrBio,
}: {
  emailVerified: boolean;
  mfaEnabled: boolean;
  hasAvatarOrBio: boolean;
}) {
  const doneCount = [emailVerified, mfaEnabled, hasAvatarOrBio].filter(
    Boolean
  ).length;
  const pct = Math.round((doneCount / 3) * 100);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-bold tracking-[-0.02em] text-[var(--studio-ink)]">
          Estado de tu cuenta
        </h2>
        <span className="text-[11.5px] font-semibold tabular-nums text-[#495F08] dark:text-[#B4D927]">
          {pct}% completado
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-[var(--studio-elevated)] overflow-hidden">
        <div
          className="h-full rounded-full bg-[#6E8B14] dark:bg-[#B4D927] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}