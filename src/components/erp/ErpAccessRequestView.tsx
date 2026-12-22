'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Layers,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import type {
  SittoProductEntitlementsDto,
  SittoSubscriptionPlanCode,
} from '@/iam/sitto-id-domain';
import type { ErpAccessRequestDto } from '@/modules/admin/erp-access-requests-pg.service';

export interface ErpAccessRequestViewProps {
  account: {
    handle: string;
    fullName: string;
    email: string;
  };
  entitlements: SittoProductEntitlementsDto;
  latestRequest: ErpAccessRequestDto | null;
  onRefresh: () => Promise<void> | void;
}

export function ErpAccessRequestView({
  account,
  entitlements,
  latestRequest,
  onRefresh,
}: ErpAccessRequestViewProps) {
  const [companyName, setCompanyName] = useState(latestRequest?.companyName ?? '');
  const [taxId, setTaxId] = useState(latestRequest?.taxId ?? '');
  const [teamSize, setTeamSize] = useState(latestRequest?.teamSize ?? '1-10');
  const [requestedPlan, setRequestedPlan] = useState<SittoSubscriptionPlanCode>(
    latestRequest?.requestedPlan && latestRequest.requestedPlan !== 'FREE'
      ? latestRequest.requestedPlan
      : 'CORE'
  );
  const [notes, setNotes] = useState(latestRequest?.notes ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [localRequest, setLocalRequest] = useState<ErpAccessRequestDto | null>(latestRequest);

  const activeReq = localRequest ?? latestRequest;
  const isPending = activeReq?.status === 'PENDING';
  const isRejected = activeReq?.status === 'REJECTED';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (companyName.trim().length < 2) {
      setError('Ingresá el nombre o razón social de tu empresa (mínimo 2 caracteres).');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/iam/id/erp-access-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          companyName: companyName.trim(),
          taxId: taxId.trim() || null,
          teamSize,
          requestedPlan,
          notes: notes.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        request?: ErpAccessRequestDto;
        error?: string;
        detail?: string;
      };
      if (!res.ok || !data.request) {
        setError(
          data.error ?? data.detail ?? 'No se pudo enviar la solicitud. Revisá los datos e intentá nuevamente.'
        );
        return;
      }
      setLocalRequest(data.request);
      setSuccessMsg('Solicitud enviada. Administración revisará tu acceso a Sitto ERP desde el panel.');
    } catch {
      setError('Error de conexión al enviar la solicitud de acceso ERP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckStatus = async () => {
    setRefreshing(true);
    setError(null);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen studio-canvas text-[var(--studio-ink)] flex flex-col">
      <header className="border-b border-[var(--studio-border)] bg-[var(--studio-rail)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link href="/overview" aria-label="Sitto Overview" className="shrink-0">
            <SittoLogo variant="color" className="h-5 w-auto" />
          </Link>
          <span className="font-mono text-[11.5px] px-2.5 py-1 rounded-full border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]">
            @{account.handle} · Plan {entitlements.effectivePlanCode}
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        <div className="space-y-2">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
            Solicitar acceso a Sitto ERP
          </h1>
          <p className="text-[14px] text-[var(--studio-body)] leading-relaxed">
            {entitlements.erpBlockedReason ??
              'Tu cuenta Sitto ID está activa en Workspaces. Para operar contabilidad, inventario, ventas, caja PDV y facturación en Sitto ERP, solicitá la habilitación explícita de tu empresa.'}
          </p>
        </div>

        <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-0.5 text-[13px]">
            <p className="font-semibold text-[var(--studio-ink)]">{account.fullName}</p>
            <p className="text-[var(--studio-muted)] font-mono text-[12px]">
              @{account.handle} · {account.email}
            </p>
          </div>
          <div className="flex items-center gap-2 text-[12px] font-mono">
            <span className="px-2.5 py-1 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)]">
              Plan {entitlements.effectivePlanCode}
            </span>
            <span className="px-2.5 py-1 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
              {entitlements.effectivePlanStatus}
            </span>
          </div>
        </div>

        {successMsg && (
          <div
            role="status"
            className="rounded-[12px] border border-[#6E8B14]/40 bg-[#6E8B14]/10 p-4 flex items-start gap-2.5 text-[13px] text-[var(--studio-ink)]"
          >
            <CheckCircle2 className="w-4 h-4 text-[#6E8B14] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{successMsg}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-[12px] border border-red-500/40 bg-red-500/10 p-4 flex items-start gap-2.5 text-[13px] text-red-400"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {isPending && activeReq ? (
          <section className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-[16px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-500" aria-hidden="true" />
                  Solicitud de acceso ERP en revisión
                </h2>
                <p className="text-[13px] text-[var(--studio-body)]">
                  Tu solicitud fue registrada y se encuentra pendiente de aprobación en el panel administrativo.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-500 text-[11.5px] font-semibold shrink-0">
                PENDING
              </span>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[var(--studio-border)] text-[13px]">
              <div>
                <dt className="text-[11.5px] text-[var(--studio-muted)]">Empresa / Razón Social</dt>
                <dd className="font-semibold text-[var(--studio-ink)]">{activeReq.companyName}</dd>
              </div>
              <div>
                <dt className="text-[11.5px] text-[var(--studio-muted)]">RUC / Documento</dt>
                <dd className="font-mono text-[var(--studio-ink)]">{activeReq.taxId ?? 'No informado'}</dd>
              </div>
              <div>
                <dt className="text-[11.5px] text-[var(--studio-muted)]">Plan solicitado</dt>
                <dd className="font-mono text-[var(--studio-ink)]">{activeReq.requestedPlan}</dd>
              </div>
              <div>
                <dt className="text-[11.5px] text-[var(--studio-muted)]">Tamaño de equipo</dt>
                <dd className="text-[var(--studio-ink)] tabular-nums">{activeReq.teamSize ?? 'No especificado'}</dd>
              </div>
            </dl>

            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCheckStatus}
                disabled={refreshing}
                className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#5E7810] text-white text-[13px] font-semibold transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                Verificar aprobación
              </button>
            </div>
          </section>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4"
          >
            {isRejected && activeReq && (
              <div className="rounded-[10px] border border-red-500/30 bg-red-500/10 p-3 text-[12.5px] text-red-400">
                Tu solicitud anterior para <strong>{activeReq.companyName}</strong> fue rechazada.
                {activeReq.reviewedByNote ? ` Motivo: ${activeReq.reviewedByNote}` : ''} Podés enviar una nueva solicitud actualizada.
              </div>
            )}

            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <h2 className="text-[16px] font-semibold text-[var(--studio-ink)]">
                Datos de tu empresa
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="erp-req-company" className="text-[12.5px] font-medium text-[var(--studio-body)]">
                  Razón social o nombre comercial *
                </label>
                <input
                  id="erp-req-company"
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ej: Distribuidora Central S.R.L."
                  className="w-full min-h-[40px] px-3 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13.5px] text-[var(--studio-ink)] focus:outline-none focus:ring-2 focus:ring-[#6E8B14]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="erp-req-ruc" className="text-[12.5px] font-medium text-[var(--studio-body)]">
                  RUC (opcional, validación Módulo 11)
                </label>
                <input
                  id="erp-req-ruc"
                  type="text"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  placeholder="80012345-0"
                  className="w-full min-h-[40px] px-3 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[13px] text-[var(--studio-ink)] focus:outline-none focus:ring-2 focus:ring-[#6E8B14]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="erp-req-size" className="text-[12.5px] font-medium text-[var(--studio-body)]">
                  Tamaño de equipo
                </label>
                <select
                  id="erp-req-size"
                  value={teamSize}
                  onChange={(e) => setTeamSize(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:ring-2 focus:ring-[#6E8B14]"
                >
                  <option value="1-5">1 a 5 personas</option>
                  <option value="6-20">6 a 20 personas</option>
                  <option value="21-50">21 a 50 personas</option>
                  <option value="50+">Más de 50 personas</option>
                </select>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="erp-req-plan" className="text-[12.5px] font-medium text-[var(--studio-body)]">
                  Plan solicitado
                </label>
                <select
                  id="erp-req-plan"
                  value={requestedPlan}
                  onChange={(e) => setRequestedPlan(e.target.value as SittoSubscriptionPlanCode)}
                  className="w-full min-h-[40px] px-3 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:ring-2 focus:ring-[#6E8B14]"
                >
                  <option value="CORE">CORE — MiPyME esencial (ERP + POS + RG 90)</option>
                  <option value="PRO">PRO — Multi-sucursal y CRM conectado</option>
                  <option value="ENTERPRISE">ENTERPRISE — 16 módulos completos y soporte prioritario</option>
                </select>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="erp-req-notes" className="text-[12.5px] font-medium text-[var(--studio-body)]">
                  ¿Qué procesos necesitás probar primero? (opcional)
                </label>
                <textarea
                  id="erp-req-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej: Facturación, Caja PDV, control de stock y exportación Libro IVA RG 90."
                  className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:ring-2 focus:ring-[#6E8B14]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto min-h-[42px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5E7810] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              <span>{submitting ? 'Enviando solicitud...' : 'Solicitar acceso a Sitto ERP'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        )}

        <div className="flex flex-wrap gap-2.5 pt-2">
          <Link
            href="/workspaces"
            className="min-h-[40px] px-4 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-2 transition-colors"
          >
            <Layers className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            Ir a Sitto Workspaces
          </Link>
          <Link
            href="/overview"
            className="min-h-[40px] px-4 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Volver a Overview</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </main>
    </div>
  );
}
