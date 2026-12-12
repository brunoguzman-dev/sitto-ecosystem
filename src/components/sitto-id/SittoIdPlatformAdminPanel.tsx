'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, Search, ShieldAlert, X } from 'lucide-react';
import type {
  SittoAccountStatus,
  SittoIdPlatformAccountRowDto,
  SittoSubscriptionPlanCode,
} from '@/iam/sitto-id-domain';
import { sittoIdFetch } from '@/lib/sitto-id-client';
import {
  FIELD_INPUT_CLS,
  formatIsoDateTime,
  SittoIdFeedbackBanner,
  SittoIdKycBadge,
  SittoIdStatusBadge,
} from './SittoIdUiHelpers';

const ADMIN_STATUS_OPTIONS: SittoAccountStatus[] = [
  'ACTIVE',
  'PENDING_VERIFICATION',
  'LOCKED',
  'SUSPENDED',
  'DEACTIVATED',
  'DELETED',
];

const ADMIN_PLAN_OPTIONS: SittoSubscriptionPlanCode[] = [
  'FREE',
  'CORE',
  'PRO',
  'ENTERPRISE',
];

export function SittoIdPlatformAdminPanel({
  onReloadOverview,
}: {
  onReloadOverview: () => Promise<void>;
}) {
  const [accounts, setAccounts] = useState<SittoIdPlatformAccountRowDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [kycFilter, setKycFilter] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(
    null
  );

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (search.trim()) sp.set('search', search.trim());
      if (statusFilter) sp.set('status', statusFilter);
      if (kycFilter) sp.set('kycStatus', kycFilter);
      sp.set('limit', '50');
      const res = await sittoIdFetch<{ accounts: SittoIdPlatformAccountRowDto[] }>(
        `/api/v1/iam/id/admin/accounts?${sp.toString()}`
      );
      setAccounts(res.data.accounts ?? []);
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo cargar el padrón de cuentas de plataforma.',
      });
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, kycFilter]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const handleSetStatus = async (
    targetAccountId: string,
    nextStatus: SittoAccountStatus
  ) => {
    setFeedback(null);
    const reason =
      actionReason.trim() || `Cambio de estado a ${nextStatus} desde consola Plataforma`;
    setBusyId(targetAccountId);
    try {
      await sittoIdFetch('/api/v1/iam/id/admin/accounts', {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'SET_STATUS',
          targetAccountId,
          nextStatus,
          reason,
        }),
      });
      await loadAccounts();
      await onReloadOverview();
      setFeedback({
        tipo: 'ok',
        texto: `Estado de cuenta actualizado a ${nextStatus}.`,
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'Error al cambiar estado.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSetPlan = async (
    targetAccountId: string,
    planCode: SittoSubscriptionPlanCode
  ) => {
    setFeedback(null);
    setBusyId(targetAccountId);
    try {
      await sittoIdFetch('/api/v1/iam/id/admin/accounts', {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'SET_PLAN',
          targetAccountId,
          planCode,
          status: 'ACTIVE',
          notes:
            actionReason.trim() ||
            `Plan actualizado a ${planCode} desde consola Plataforma`,
        }),
      });
      await loadAccounts();
      await onReloadOverview();
      setFeedback({
        tipo: 'ok',
        texto: `Plan de cuenta actualizado a ${planCode}.`,
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'Error al actualizar el plan.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewKyc = async (
    targetAccountId: string,
    decision: 'VERIFIED' | 'REJECTED'
  ) => {
    setFeedback(null);
    setBusyId(targetAccountId);
    try {
      await sittoIdFetch('/api/v1/iam/id/admin/accounts', {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'REVIEW_KYC',
          targetAccountId,
          decision,
          rejectionReason:
            decision === 'REJECTED'
              ? actionReason.trim() || 'Documentación pendiente de subsanación'
              : undefined,
        }),
      });
      await loadAccounts();
      await onReloadOverview();
      setFeedback({
        tipo: 'ok',
        texto: `Revisión KYC registrada: ${decision}.`,
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'Error en revisión KYC.',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-[#6E8B14]" aria-hidden="true" />
            <span>Gobernanza de Plataforma Sitto ID</span>
          </h1>
          <p className="text-[13px] text-[var(--studio-muted)]">
            Administración transversal de cuentas, estados de ciclo de vida y aprobación/rechazo de expedientes KYC.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAccounts()}
          className="min-h-[40px] px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Actualizar padrón</span>
        </button>
      </div>

      <SittoIdFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Filtros y motivo de auditoría */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="relative">
          <Search
            className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar @handle, nombre o email..."
            aria-label="Buscar cuentas"
            className={`${FIELD_INPUT_CLS} pl-9`}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filtrar por estado de cuenta"
          className={FIELD_INPUT_CLS}
        >
          <option value="">Todos los estados</option>
          {ADMIN_STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          value={kycFilter}
          onChange={(e) => setKycFilter(e.target.value)}
          aria-label="Filtrar por estado KYC"
          className={FIELD_INPUT_CLS}
        >
          <option value="">Todo KYC</option>
          <option value="PENDING_REVIEW">KYC Pendiente revisión</option>
          <option value="VERIFIED">KYC Verificado</option>
          <option value="REJECTED">KYC Rechazado</option>
          <option value="UNVERIFIED">Sin enviar</option>
        </select>

        <input
          type="text"
          value={actionReason}
          onChange={(e) => setActionReason(e.target.value)}
          placeholder="Motivo auditado para acción..."
          aria-label="Motivo de acción administrativa"
          className={FIELD_INPUT_CLS}
        />
      </section>

      {/* Tabla de Cuentas */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-rail)] text-[var(--studio-muted)] text-[11.5px]">
                <th className="py-3 px-4 font-semibold">Identidad</th>
                <th className="py-3 px-3 font-semibold">Estado</th>
                <th className="py-3 px-3 font-semibold">Plan</th>
                <th className="py-3 px-3 font-semibold">KYC</th>
                <th className="py-3 px-3 font-semibold">Orgs / MFA</th>
                <th className="py-3 px-3 font-semibold">Último acceso</th>
                <th className="py-3 px-4 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[var(--studio-muted)]">
                    Cargando cuentas de Sitto ID...
                  </td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[var(--studio-muted)]">
                    No se encontraron cuentas con ese filtro.
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => (
                  <tr key={acc.sittoAccountId}>
                    <td className="py-3 px-4">
                      <p className="font-bold text-[var(--studio-ink)]">{acc.fullName}</p>
                      <p className="text-[11.5px] font-mono text-[var(--studio-muted)]">
                        @{acc.handle} · {acc.email}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <SittoIdStatusBadge status={acc.status} />
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[11px] font-semibold text-[var(--studio-ink)]">
                        {acc.planCode}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <SittoIdKycBadge status={acc.kycStatus} />
                    </td>
                    <td className="py-3 px-3 tabular-nums text-[var(--studio-body)]">
                      {acc.orgsCount} org(s) · {acc.mfaEnabled ? 'MFA On' : 'Sin MFA'}
                    </td>
                    <td className="py-3 px-3 tabular-nums text-[var(--studio-muted)]">
                      {formatIsoDateTime(acc.lastLoginAt)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                        <select
                          aria-label={`Cambiar plan de ${acc.handle}`}
                          disabled={busyId === acc.sittoAccountId}
                          value={acc.planCode}
                          onChange={(e) =>
                            void handleSetPlan(
                              acc.sittoAccountId,
                              e.target.value as SittoSubscriptionPlanCode
                            )
                          }
                          className="min-h-[34px] px-2 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[11.5px] font-mono font-semibold text-[var(--studio-ink)] cursor-pointer"
                        >
                          {ADMIN_PLAN_OPTIONS.map((pl) => (
                            <option key={pl} value={pl}>
                              {pl}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label={`Cambiar estado de ${acc.handle}`}
                          disabled={busyId === acc.sittoAccountId}
                          value={acc.status}
                          onChange={(e) =>
                            void handleSetStatus(
                              acc.sittoAccountId,
                              e.target.value as SittoAccountStatus
                            )
                          }
                          className="min-h-[34px] px-2 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[11.5px] font-semibold text-[var(--studio-ink)] cursor-pointer"
                        >
                          {ADMIN_STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>

                        {acc.kycStatus === 'PENDING_REVIEW' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === acc.sittoAccountId}
                              onClick={() =>
                                void handleReviewKyc(acc.sittoAccountId, 'VERIFIED')
                              }
                              title="Aprobar KYC"
                              className="min-h-[34px] px-2.5 py-1 rounded-[7px] bg-[#6E8B14] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Aprobar KYC</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === acc.sittoAccountId}
                              onClick={() =>
                                void handleReviewKyc(acc.sittoAccountId, 'REJECTED')
                              }
                              title="Rechazar KYC"
                              className="min-h-[34px] px-2.5 py-1 rounded-[7px] border border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Rechazar</span>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
