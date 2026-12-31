'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderKanban,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  User,
  Wallet,
  XCircle,
} from 'lucide-react';
import { formatearGuaranies } from '@/lib/formatters';
import type {
  LedgerEntryType,
  WalletDashboardDto,
  WalletLedgerEntryDto,
  WalletLedgerIntegrityDto,
} from '@/modules/workspaces/workspaces-wallet-pg.service';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  WorkspaceSubTabs,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';
import { WorkspacesWalletPanel } from './WorkspacesWalletPanel';

export interface WorkspacesWalletDualPanelProps {
  onBalanceChanged?: () => void;
}

type WalletTab = 'RECARGAS' | 'ASIGNACIONES' | 'MOVIMIENTOS';

const ENTRY_TYPE_LABELS: Record<LedgerEntryType, string> = {
  TOPUP_CREDIT: 'Recarga acreditada',
  TRANSFER_IN: 'Transferencia recibida',
  TRANSFER_OUT: 'Transferencia enviada',
  HOLD_LOCK: 'Retención en garantía',
  HOLD_SETTLE: 'Liquidación de reserva',
  HOLD_RELEASE: 'Garantía liberada',
  ADJUSTMENT: 'Ajuste administrativo',
};

const QUICK_TOPUP_AMOUNTS = [100_000, 250_000, 500_000, 1_500_000];

function isSafeExternalLink(url: string): boolean {
  const t = url.trim().toLowerCase();
  return t.startsWith('https://') || t.startsWith('http://') || t.startsWith('mailto:');
}

export function WorkspacesWalletDualPanel({
  onBalanceChanged,
}: WorkspacesWalletDualPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();

  const [mode, setMode] = useState<'LOADING' | 'PG' | 'LOCAL'>('LOADING');
  const [dashboard, setDashboard] = useState<WalletDashboardDto | null>(null);
  const [subTab, setSubTab] = useState<WalletTab>('RECARGAS');
  const [selectedWalletId, setSelectedWalletId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  // Recarga
  const [topupWalletId, setTopupWalletId] = useState('');
  const [topupAmount, setTopupAmount] = useState('250000');
  const [topupRef, setTopupRef] = useState('');
  const [topupReceipt, setTopupReceipt] = useState('');
  const [lastWhatsappPrompt, setLastWhatsappPrompt] = useState<{
    topupId: string;
    whatsappUrl: string;
    amountPyg: number;
  } | null>(null);
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});

  // Transferencias
  const [sourceWalletId, setSourceWalletId] = useState('');
  const [targetMode, setTargetMode] = useState<'HANDLE' | 'WALLET'>('HANDLE');
  const [targetHandle, setTargetHandle] = useState('');
  const [targetWalletId, setTargetWalletId] = useState('');
  const [transferAmount, setTransferAmount] = useState('150000');
  const [transferMemo, setTransferMemo] = useState('Asignación de saldo para espacios');

  // Movimientos & verificación SHA-256
  const [ledgerFilter, setLedgerFilter] = useState<'ALL' | LedgerEntryType>('ALL');
  const [ledgerEntries, setLedgerEntries] = useState<WalletLedgerEntryDto[]>([]);
  const [integrity, setIntegrity] = useState<WalletLedgerIntegrityDto | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/workspaces/wallet', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.status === 401) {
        setMode('LOCAL');
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.dashboard) {
        setMode('LOCAL');
        return;
      }
      const dash = data.dashboard as WalletDashboardDto;
      setMode('PG');
      setDashboard(dash);

      const wallets = dash.wallets;
      if (wallets.length > 0) {
        setSelectedWalletId((prev) =>
          prev && wallets.some((w) => w.walletId === prev)
            ? prev
            : wallets[0].walletId
        );
        const firstReq = wallets.find((w) => w.canRequestTopup) ?? wallets[0];
        setTopupWalletId((prev) =>
          prev && wallets.some((w) => w.walletId === prev && w.canRequestTopup)
            ? prev
            : firstReq.walletId
        );
        const firstTx =
          wallets.find(
            (w) => w.canTransferOut && w.ownerType === 'ORGANIZATION'
          ) ??
          wallets.find((w) => w.canTransferOut) ??
          wallets[0];
        setSourceWalletId((prev) =>
          prev && wallets.some((w) => w.walletId === prev && w.canTransferOut)
            ? prev
            : firstTx.walletId
        );
      }
    } catch {
      setMode('LOCAL');
    }
  }, []);

  const loadSelectedLedger = useCallback(
    async (walletId: string, filter: 'ALL' | LedgerEntryType) => {
      if (!walletId) return;
      try {
        const qs =
          filter !== 'ALL' ? `?entryType=${encodeURIComponent(filter)}` : '';
        const res = await fetch(
          `/api/v1/workspaces/wallet/${walletId}/ledger${qs}`,
          { credentials: 'include', cache: 'no-store' }
        );
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setLedgerEntries(Array.isArray(data.entries) ? data.entries : []);
          setIntegrity(data.integrity ?? null);
        }
      } catch {
        setMensaje({
          tipo: 'error',
          texto: 'No se pudo consultar el libro mayor de la wallet.',
        });
      }
    },
    [setMensaje]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (mode === 'PG' && selectedWalletId) {
      void loadSelectedLedger(selectedWalletId, ledgerFilter);
    }
  }, [mode, selectedWalletId, ledgerFilter, loadSelectedLedger]);

  const requestableWallets = useMemo(
    () => (dashboard?.wallets ?? []).filter((w) => w.canRequestTopup),
    [dashboard]
  );

  const transferableWallets = useMemo(
    () => (dashboard?.wallets ?? []).filter((w) => w.canTransferOut),
    [dashboard]
  );

  const selectedWallet = useMemo(
    () =>
      (dashboard?.wallets ?? []).find((w) => w.walletId === selectedWalletId) ??
      null,
    [dashboard, selectedWalletId]
  );

  const handleCopyAlias = async () => {
    if (!dashboard) return;
    try {
      await navigator.clipboard.writeText(dashboard.bankInstructions.alias);
      setMensaje({
        tipo: 'ok',
        texto: `Alias "${dashboard.bankInstructions.alias}" copiado al portapapeles.`,
      });
    } catch {
      setMensaje({
        tipo: 'ok',
        texto: `Alias SIPAP: ${dashboard.bankInstructions.alias}`,
      });
    }
  };

  const handleCreateTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topupWalletId) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/workspaces/wallet/topups', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletId: topupWalletId,
          amountPyg: Number(topupAmount),
          bankReference: topupRef.trim(),
          receiptUrl: topupReceipt.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.topup) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo registrar la solicitud de recarga.',
        });
        return;
      }
      setLastWhatsappPrompt({
        topupId: data.topup.topupId,
        whatsappUrl: data.whatsappUrl,
        amountPyg: data.topup.amountPyg,
      });
      setTopupRef('');
      setTopupReceipt('');
      setMensaje({
        tipo: 'ok',
        texto:
          'Solicitud de recarga registrada. Envía el comprobante por correo oficial (sittoadministracion@gmail.com) para su validación.',
      });
      await loadDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleNotifyWhatsApp = async (topupId: string) => {
    await fetch(`/api/v1/workspaces/wallet/topups/${topupId}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'NOTIFY_WHATSAPP' }),
    });
    await loadDashboard();
  };

  const handleReviewTopup = async (
    topupId: string,
    decision: 'APPROVE' | 'REJECT'
  ) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/workspaces/wallet/topups/${topupId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: decision,
          reviewNote: rejectNotes[topupId]?.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo procesar la solicitud.',
        });
        return;
      }
      setMensaje({
        tipo: 'ok',
        texto:
          decision === 'APPROVE'
            ? 'Recarga aprobada y acreditada en el libro mayor SHA-256.'
            : 'Solicitud de recarga rechazada.',
      });
      await loadDashboard();
      if (selectedWalletId) {
        await loadSelectedLedger(selectedWalletId, ledgerFilter);
      }
      onBalanceChanged?.();
    } finally {
      setBusy(false);
    }
  };

  const handleEnsureProjectWallet = async (projectId: string) => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/workspaces/wallet', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ENSURE_PROJECT_WALLET', projectId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo habilitar la wallet del proyecto.',
        });
        return;
      }
      setMensaje({
        tipo: 'ok',
        texto: `Wallet habilitada: ${data.wallet.label}`,
      });
      await loadDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceWalletId) return;
    setBusy(true);
    try {
      const idempotencyKey = `ui-tx-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      const res = await fetch('/api/v1/workspaces/wallet/transfer', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceWalletId,
          targetWalletId: targetMode === 'WALLET' ? targetWalletId : undefined,
          targetHandle: targetMode === 'HANDLE' ? targetHandle.trim() : undefined,
          amountPyg: Number(transferAmount),
          memo: transferMemo.trim(),
          idempotencyKey,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo completar la transferencia.',
        });
        return;
      }
      setTargetHandle('');
      setMensaje({
        tipo: 'ok',
        texto: `Transferencia ejecutada atómicamente (Ref. ${data.transferRefId.slice(
          0,
          8
        )}).`,
      });
      await loadDashboard();
      if (selectedWalletId) {
        await loadSelectedLedger(selectedWalletId, ledgerFilter);
      }
      onBalanceChanged?.();
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'LOADING') {
    return (
      <WorkspaceLoadingCard text="Sincronizando Sitto Wallet Dual desde PostgreSQL..." />
    );
  }

  if (mode === 'LOCAL') {
    return (
      <div className="space-y-4 max-w-6xl mx-auto">
        <div className="studio-card rounded-2xl border border-[#6E8B14]/30 bg-[#B4D927]/10 px-4 py-3 text-xs text-[var(--studio-ink)]">
          <span className="font-bold">Sitto Wallet Dual (vista previa):</span>{' '}
          Inicia sesión con <strong>Sitto ID</strong> para operar wallets reales en Guaraníes (PYG), recargas SIPAP vía comprobante a correo oficial y libro mayor SHA-256 en PostgreSQL.
        </div>
        <WorkspacesWalletPanel activeTab="WALLET" hideInternalSubTabs={true} />
      </div>
    );
  }

  if (!dashboard) return null;

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {mensaje && (
        <WorkspaceFeedbackBanner
          mensaje={mensaje}
          onClose={() => setMensaje(null)}
        />
      )}

      {/* Encabezado Resumen Dual */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--studio-muted)]">
            <span>Wallet Personal</span>
            <User className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
          </div>
          <div className="mt-1.5 text-xl font-bold text-[var(--studio-ink)] tabular-nums">
            {formatearGuaranies(dashboard.summary.personalAvailablePyg)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--studio-muted)]">
            Disponible inmediato PYG
          </div>
        </div>

        <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--studio-muted)]">
            <span>Wallet Corporativa</span>
            <Building2 className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
          </div>
          <div className="mt-1.5 text-xl font-bold text-[var(--studio-ink)] tabular-nums">
            {formatearGuaranies(dashboard.summary.corporateAvailablePyg)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--studio-muted)]">
            Fondos de empresa y asignación
          </div>
        </div>

        <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--studio-muted)]">
            <span>Wallets de Proyecto</span>
            <FolderKanban className="h-4 w-4 text-[#495F08] dark:text-[#B4D927]" />
          </div>
          <div className="mt-1.5 text-xl font-bold text-[var(--studio-ink)] tabular-nums">
            {formatearGuaranies(dashboard.summary.projectAvailablePyg)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--studio-muted)]">
            Presupuesto operativo en espacios
          </div>
        </div>

        <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--studio-muted)]">
            <span>Retenido en Garantía</span>
            <Lock className="h-4 w-4 text-[#B45309] dark:text-amber-400" />
          </div>
          <div className="mt-1.5 text-xl font-bold text-[var(--studio-ink)] tabular-nums">
            {formatearGuaranies(dashboard.summary.totalHeldPyg)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--studio-muted)]">
            Reservas activas pendientes de check-out
          </div>
        </div>
      </div>

      {/* Tarjetas de Cuentas Habilitadas */}
      <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
            <h2 className="text-sm font-bold text-[var(--studio-ink)]">
              Mis Cuentas Sitto Wallet (PYG)
            </h2>
          </div>
          {integrity && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                integrity.valid
                  ? 'border-[#C5DE7A] bg-[#ECF4CE] text-[#495F08] dark:border-[#6E8B14]/35 dark:bg-[#6E8B14]/10 dark:text-[#CBE766]'
                  : 'border-[#FDA29B] bg-[#FEE4E2] text-[#B42318] dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {integrity.valid
                ? `Cadena SHA-256 íntegra · ${integrity.entriesChecked} asientos`
                : integrity.mismatchReason || 'Cadena con inconsistencias'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {dashboard.wallets.map((w) => {
            const active = w.walletId === selectedWalletId;
            return (
              <button
                key={w.walletId}
                type="button"
                onClick={() => setSelectedWalletId(w.walletId)}
                className={`text-left rounded-xl border p-3.5 transition cursor-pointer ${
                  active
                    ? 'border-[#6E8B14] bg-[#B4D927]/12'
                    : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-[6px] px-2 py-0.5 text-[10.5px] font-bold bg-[#ECF4CE] text-[#3B4F08] dark:bg-[#19210E] dark:text-[#DDF38B]">
                    {w.ownerType === 'USER'
                      ? 'Personal'
                      : w.ownerType === 'ORGANIZATION'
                      ? 'Corporativa'
                      : 'Proyecto'}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--studio-muted)] tabular-nums">
                    v{w.version}
                  </span>
                </div>
                <p className="mt-1.5 text-xs font-bold text-[var(--studio-ink)] truncate">
                  {w.label}
                </p>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="text-base font-bold text-[var(--studio-ink)] tabular-nums">
                    {formatearGuaranies(w.balanceAvailablePyg)}
                  </span>
                  {w.balanceHeldPyg > 0 && (
                    <span className="text-[10px] font-medium text-[#B45309] dark:text-amber-300 tabular-nums">
                      Ret.: {formatearGuaranies(w.balanceHeldPyg)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Subpestañas funcionales */}
      <WorkspaceSubTabs
        tabs={[
          {
            id: 'RECARGAS',
            label:
              dashboard.summary.pendingTopupCount > 0
                ? `Recargas SIPAP (${dashboard.summary.pendingTopupCount})`
                : 'Recargas SIPAP',
          },
          { id: 'ASIGNACIONES', label: 'Asignar y Transferir Saldo' },
          { id: 'MOVIMIENTOS', label: 'Libro Mayor SHA-256' },
        ]}
        active={subTab}
        onSelect={setSubTab}
      />

      {/* 1. RECARGAS PARAGUAY + WHATSAPP */}
      {subTab === 'RECARGAS' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Datos Bancarios Paraguay */}
            <div className="relative overflow-hidden lg:col-span-5 studio-card rounded-2xl border border-[var(--studio-border)] p-5 space-y-3">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 sitto-dot-grid opacity-35"
              />
              <div className="relative space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[var(--studio-ink)]">
                    Transferencia Bancaria Paraguay (SIPAP 24/7)
                  </h3>
                  <span className="rounded bg-[#243016] px-2 py-0.5 font-mono text-[10px] font-bold text-[#EBF1DC]">
                    PYG
                  </span>
                </div>

                <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3.5 space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--studio-muted)]">Banco</span>
                    <strong className="text-[var(--studio-ink)]">
                      {dashboard.bankInstructions.bankName}
                    </strong>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[var(--studio-muted)]">Alias SIPAP</span>
                    <div className="flex items-center gap-1.5">
                      <strong className="font-mono text-[#495F08] dark:text-[#CBE766]">
                        {dashboard.bankInstructions.alias}
                      </strong>
                      <button
                        type="button"
                        onClick={handleCopyAlias}
                        aria-label="Copiar alias SIPAP"
                        className="rounded border border-[var(--studio-border)] p-1 text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--studio-muted)]">Cuenta Nº</span>
                    <strong className="font-mono text-[var(--studio-ink)] tabular-nums">
                      {dashboard.bankInstructions.accountNumber}
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--studio-muted)]">Titular</span>
                    <strong className="text-[var(--studio-ink)]">
                      {dashboard.bankInstructions.holderName}
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--studio-muted)]">RUC</span>
                    <strong className="font-mono text-[var(--studio-ink)] tabular-nums">
                      {dashboard.bankInstructions.ruc}
                    </strong>
                  </div>
                  <div className="flex justify-between gap-2 pt-1.5 border-t border-[var(--studio-border)]">
                    <span className="text-[var(--studio-muted)]">
                      Correo Tesorería
                    </span>
                    <strong className="font-mono text-[#495F08] dark:text-[#CBE766]">
                      {dashboard.bankInstructions.supportEmail}
                    </strong>
                  </div>
                </div>

                {!dashboard.bankInstructions.isBankConfigured ? (
                  <p className="text-[11px] font-medium text-amber-600 dark:text-amber-300 leading-relaxed">
                    Cuenta bancaria SIPAP pendiente de configuración en producción. Contactá a{' '}
                    <span className="font-mono">{dashboard.bankInstructions.supportEmail}</span> para acreditaciones asistidas.
                  </p>
                ) : (
                  <p className="text-[11px] text-[var(--studio-muted)] leading-relaxed">
                    1. Realizá la transferencia por SIPAP o app bancaria al alias{' '}
                    <strong className="font-mono">{dashboard.bankInstructions.alias}</strong>. 2. Registrá la referencia en el formulario y enviá tu comprobante a{' '}
                    <strong className="font-mono">{dashboard.bankInstructions.supportEmail}</strong>.
                  </p>
                )}
              </div>
            </div>

            {/* Formulario de Recarga */}
            <form
              onSubmit={handleCreateTopup}
              className="lg:col-span-7 studio-card rounded-2xl border border-[var(--studio-border)] p-5 space-y-4"
            >
              <h3 className="text-sm font-bold text-[var(--studio-ink)]">
                Solicitar Acreditación de Saldo
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Wallet destino
                  </label>
                  <select
                    aria-label="Wallet destino de recarga"
                    value={topupWalletId}
                    onChange={(e) => setTopupWalletId(e.target.value)}
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                  >
                    {requestableWallets.map((w) => (
                      <option key={w.walletId} value={w.walletId}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Monto en Guaraníes (PYG)
                  </label>
                  <input
                    type="number"
                    min={10000}
                    step={5000}
                    required
                    value={topupAmount}
                    onChange={(e) => setTopupAmount(e.target.value)}
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)] tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_TOPUP_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setTopupAmount(String(amt))}
                    className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14] tabular-nums"
                  >
                    {formatearGuaranies(amt)}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Nº de Boleta / Referencia SIPAP
                  </label>
                  <input
                    type="text"
                    required
                    value={topupRef}
                    onChange={(e) => setTopupRef(e.target.value)}
                    placeholder="Ej. SIPAP-882410"
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Enlace a comprobante (opcional)
                  </label>
                  <input
                    type="text"
                    value={topupReceipt}
                    onChange={(e) => setTopupReceipt(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="submit"
                  disabled={busy || !topupWalletId || !dashboard.bankInstructions.isBankConfigured}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#6E8B14] px-4 py-2 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Registrar Solicitud de Recarga
                </button>
              </div>

              {lastWhatsappPrompt &&
                isSafeExternalLink(lastWhatsappPrompt.whatsappUrl) && (
                  <div className="studio-elevated rounded-xl border border-[#C5DE7A] bg-[#ECF4CE] dark:border-[#6E8B14]/40 dark:bg-[#6E8B14]/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[var(--studio-ink)]">
                      <p className="font-bold tabular-nums">
                        Recarga por {formatearGuaranies(lastWhatsappPrompt.amountPyg)} lista para confirmación
                      </p>
                      <p className="text-[11px] text-[var(--studio-body)]">
                        Abrí tu correo hacia {dashboard.bankInstructions.supportEmail} y adjuntá tu captura SIPAP.
                      </p>
                    </div>
                    <a
                      href={lastWhatsappPrompt.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        void handleNotifyWhatsApp(lastWhatsappPrompt.topupId)
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#243016] border border-[#364720] px-3.5 py-2 text-xs font-semibold text-[#EBF1DC] hover:bg-[#1B2410]"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Enviar comprobante por correo
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
            </form>
          </div>

          {/* Bandeja de Validación Corporativa (si tiene permisos) */}
          {dashboard.pendingReviewTopups.length > 0 && (
            <div className="studio-card rounded-2xl border border-[#6E8B14]/40 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--studio-ink)]">
                  Bandeja de Validación de Recargas ({dashboard.pendingReviewTopups.length})
                </h3>
                <span className="text-[11px] text-[var(--studio-muted)]">
                  Verificación de comprobantes bancarios / correo oficial
                </span>
              </div>

              <div className="space-y-2.5">
                {dashboard.pendingReviewTopups.map((t) => (
                  <div
                    key={t.topupId}
                    className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                          {formatearGuaranies(t.amountPyg)}
                        </span>
                        <span className="text-xs font-semibold text-[var(--studio-ink)]">
                          {t.walletLabel}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                          · por @{t.requestedByHandle}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--studio-muted)]">
                        Ref SIPAP: <strong className="font-mono">{t.bankReference}</strong>
                        {t.whatsappNotifiedAt ? ' · Comprobante notificado por correo' : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={rejectNotes[t.topupId] ?? ''}
                        onChange={(e) =>
                          setRejectNotes((prev) => ({
                            ...prev,
                            [t.topupId]: e.target.value,
                          }))
                        }
                        placeholder="Nota / motivo si rechaza"
                        className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)] w-44"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewTopup(t.topupId, 'REJECT')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-xs font-semibold text-[#B42318] dark:text-rose-300 hover:bg-rose-500/10"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Rechazar
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewTopup(t.topupId, 'APPROVE')}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Aprobar y Acreditar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Historial de Solicitudes */}
          <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-5 space-y-3">
            <h3 className="text-sm font-bold text-[var(--studio-ink)]">
              Solicitudes de Recarga Recientes
            </h3>
            {dashboard.myTopups.length === 0 ? (
              <WorkspaceEmptyState
                title="Aún no hay solicitudes de recarga"
                description="Cuando registres una transferencia bancaria aparecerá aquí con su estado y envío de comprobante por correo."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                    <tr>
                      <th className="py-2 pr-3 font-semibold">Wallet</th>
                      <th className="py-2 pr-3 font-semibold">Monto</th>
                      <th className="py-2 pr-3 font-semibold">Referencia</th>
                      <th className="py-2 pr-3 font-semibold">Estado</th>
                      <th className="py-2 font-semibold">Confirmación por correo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--studio-border)]">
                    {dashboard.myTopups.map((t) => (
                      <tr key={t.topupId}>
                        <td className="py-2.5 pr-3 font-medium text-[var(--studio-ink)]">
                          {t.walletLabel}
                        </td>
                        <td className="py-2.5 pr-3 font-bold tabular-nums text-[var(--studio-ink)]">
                          {formatearGuaranies(t.amountPyg)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[var(--studio-muted)]">
                          {t.bankReference}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                              t.status === 'APPROVED'
                                ? 'border-[#C5DE7A] bg-[#ECF4CE] text-[#495F08] dark:border-[#6E8B14]/40 dark:bg-[#6E8B14]/10 dark:text-[#CBE766]'
                                : t.status === 'REJECTED'
                                ? 'border-[#FDA29B] bg-[#FEE4E2] text-[#B42318] dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300'
                                : 'border-[#FCD34D] bg-[#FEF3C7] text-[#B45309] dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300'
                            }`}
                          >
                            {t.status === 'APPROVED'
                              ? 'Acreditada'
                              : t.status === 'REJECTED'
                              ? 'Rechazada'
                              : 'Pendiente'}
                          </span>
                          {t.reviewNote && (
                            <span className="ml-2 text-[10px] text-[var(--studio-muted)]">
                              ({t.reviewNote})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5">
                          {t.status === 'PENDING' &&
                          isSafeExternalLink(t.whatsappUrl) ? (
                            <a
                              href={t.whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => void handleNotifyWhatsApp(t.topupId)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                            >
                              <Mail className="h-3 w-3" />
                              {t.whatsappNotifiedAt ? 'Reenviar comprobante' : 'Enviar comprobante'}
                            </a>
                          ) : (
                            <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                              {t.reviewedByHandle ? `@${t.reviewedByHandle}` : '—'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. ASIGNACIONES Y TRANSFERENCIAS */}
      {subTab === 'ASIGNACIONES' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleTransfer}
            className="lg:col-span-7 studio-card rounded-2xl border border-[var(--studio-border)] p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
              <h3 className="text-sm font-bold text-[var(--studio-ink)]">
                Transferir o Asignar Fondos Entre Wallets
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Wallet de origen
                </label>
                <select
                  aria-label="Wallet origen transferencia"
                  value={sourceWalletId}
                  onChange={(e) => setSourceWalletId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                >
                  {transferableWallets.map((w) => (
                    <option key={w.walletId} value={w.walletId}>
                      {w.label} ({formatearGuaranies(w.balanceAvailablePyg)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Modo de destino
                </label>
                <select
                  value={targetMode}
                  onChange={(e) =>
                    setTargetMode(e.target.value as 'HANDLE' | 'WALLET')
                  }
                  className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                >
                  <option value="HANDLE">Miembro Sitto ID (@handle)</option>
                  <option value="WALLET">Wallet de Proyecto / Cuenta</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {targetMode === 'HANDLE' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Usuario destino (@handle)
                  </label>
                  <input
                    type="text"
                    required
                    value={targetHandle}
                    onChange={(e) => setTargetHandle(e.target.value)}
                    placeholder="Ej. @diego.ventas"
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Wallet destino
                  </label>
                  <select
                    value={targetWalletId}
                    onChange={(e) => setTargetWalletId(e.target.value)}
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                  >
                    <option value="">Selecciona una wallet...</option>
                    {dashboard.wallets
                      .filter((w) => w.walletId !== sourceWalletId)
                      .map((w) => (
                        <option key={w.walletId} value={w.walletId}>
                          {w.label}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Monto a asignar (Gs.)
                </label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  required
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)] tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Concepto / Motivo
              </label>
              <input
                type="text"
                required
                value={transferMemo}
                onChange={(e) => setTransferMemo(e.target.value)}
                className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
              />
            </div>

            <button
              type="submit"
              disabled={busy || transferableWallets.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#243016] px-4 py-2 text-xs font-semibold text-white hover:bg-[#194d3a] disabled:opacity-50"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Ejecutar Transferencia Atómica
            </button>
          </form>

          {/* Wallets de Proyecto */}
          <div className="lg:col-span-5 studio-card rounded-2xl border border-[var(--studio-border)] p-5 space-y-3">
            <h3 className="text-sm font-bold text-[var(--studio-ink)]">
              Habilitar Wallets por Proyecto
            </h3>
            <p className="text-xs text-[var(--studio-muted)]">
              Permite que un proyecto tenga presupuesto dedicado en Sitto Wallet para reservas de su equipo.
            </p>
            <div className="space-y-2">
              {dashboard.projectCandidates.map((p) => (
                <div
                  key={p.projectId}
                  className="studio-elevated rounded-xl border border-[var(--studio-border)] px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-[10px] font-bold text-[#495F08] dark:text-[#CBE766]">
                      {p.code}
                    </span>
                    <p className="text-xs font-semibold text-[var(--studio-ink)] truncate">
                      {p.name}
                    </p>
                  </div>
                  {p.hasWallet ? (
                    <span className="rounded-md border border-[#C5DE7A] bg-[#ECF4CE] text-[#495F08] dark:border-[#6E8B14]/35 dark:bg-[#6E8B14]/10 px-2 py-0.5 text-[10px] font-bold dark:text-[#CBE766]">
                      Activa
                    </span>
                  ) : p.myRole === 'LEAD' ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleEnsureProjectWallet(p.projectId)}
                      className="rounded-lg bg-[#6E8B14] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#556D10]"
                    >
                      Habilitar
                    </button>
                  ) : (
                    <span className="text-[10px] text-[var(--studio-muted)]">
                      Solo Líder
                    </span>
                  )}
                </div>
              ))}
              {dashboard.projectCandidates.length === 0 && (
                <p className="text-xs text-[var(--studio-muted)]">
                  No tienes proyectos activos vinculados aún.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. LIBRO MAYOR INMUTABLE */}
      {subTab === 'MOVIMIENTOS' && (
        <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[var(--studio-ink)]">
                Movimientos · {selectedWallet?.label ?? 'Wallet'}
              </h3>
              {integrity && (
                <p className="text-[11px] text-[var(--studio-muted)] mt-0.5 tabular-nums">
                  Último hash encadenado: <code className="font-mono">{integrity.latestHash.slice(0, 18)}...</code>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filtrar tipo de asiento"
                value={ledgerFilter}
                onChange={(e) =>
                  setLedgerFilter(e.target.value as 'ALL' | LedgerEntryType)
                }
                className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              >
                <option value="ALL">Todos los movimientos</option>
                {Object.entries(ENTRY_TYPE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  if (selectedWalletId) {
                    void loadSelectedLedger(selectedWalletId, ledgerFilter);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14]"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                Verificar cadena SHA-256
              </button>
            </div>
          </div>

          {ledgerEntries.length === 0 ? (
            <WorkspaceEmptyState
              title="Sin movimientos en esta cuenta"
              description="Las recargas aprobadas, transferencias entre wallets y retenciones en garantía quedarán encadenadas aquí."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">#</th>
                    <th className="py-2 pr-3 font-semibold">Tipo</th>
                    <th className="py-2 pr-3 font-semibold">Detalle</th>
                    <th className="py-2 pr-3 font-semibold">Monto</th>
                    <th className="py-2 pr-3 font-semibold">Saldo Disp.</th>
                    <th className="py-2 pr-3 font-semibold">Retenido</th>
                    <th className="py-2 font-semibold">Hash SHA-256</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--studio-border)]">
                  {ledgerEntries.map((entry) => (
                    <tr key={entry.entryId}>
                      <td className="py-2.5 pr-3 font-mono text-[var(--studio-muted)] tabular-nums">
                        #{entry.entryId}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-[var(--studio-ink)]">
                        {ENTRY_TYPE_LABELS[entry.entryType]}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--studio-body)] max-w-xs truncate">
                        {entry.memo}{' '}
                        <span className="font-mono text-[var(--studio-muted)]">
                          (@{entry.actorHandle})
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-bold tabular-nums text-[var(--studio-ink)]">
                        {formatearGuaranies(entry.amountPyg)}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-[var(--studio-ink)]">
                        {formatearGuaranies(entry.balanceAfterPyg)}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-[var(--studio-muted)]">
                        {formatearGuaranies(entry.heldAfterPyg)}
                      </td>
                      <td className="py-2.5 font-mono text-[10px] text-[#495F08] dark:text-[#CBE766] tabular-nums">
                        <code>{entry.entryHashSha256.slice(0, 12)}…</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
