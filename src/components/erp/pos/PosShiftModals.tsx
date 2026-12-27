'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  PackagePlus,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { sittoErpFetch, SittoHttpError } from '@/lib/sitto-http-client';
import type { Mod01CompanyDto } from '@/modules/administration/mod01-shared';
import type {
  PosLastClosedRegisterDto,
  PosOperatorDto,
  SlsPosCashMovementDto,
  SlsPosSessionDto,
} from '@/modules/sales/mod05-shared';
import {
  buildPosClosureZTicket80mmText,
  computePygDenominationsTotal,
  POS_PAYMENT_METHODS,
  POS_SHIFT_LABELS,
  type PosCashMovementDto,
  type PosCashMovementType,
  type PosCashReportSummary,
  type PosChannelReconciliationDto,
  type PosDenominationCounts,
  type PosShiftLabel,
} from '@/modules/sales/pos-agile-domain';
import { PosDenominationCounter } from './PosDenominationCounter';
import { printPosClosureZ80mm } from './pos-print-80mm';

const CARD_CLS =
  'rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xl';
const INPUT_CLS =
  'w-full min-h-[42px] sm:min-h-[40px] px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[13px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14]';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[38px] px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14]/60 text-[var(--studio-ink)] text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

function fmtGs(n: number | string | null | undefined): string {
  const num = Number(n ?? 0);
  if (!Number.isFinite(num)) return 'Gs. 0';
  return `Gs. ${Math.round(num).toLocaleString('es-PY')}`;
}

function fmtSignedGs(n: number): string {
  if (n > 0) return `+${fmtGs(n)}`;
  if (n < 0) return `−${fmtGs(Math.abs(n))}`;
  return fmtGs(0);
}

export interface PosShiftModalsProps {
  mode: 'OPEN_SESSION' | 'MOVEMENT' | 'REPORT_X' | 'REPORT_Z' | null;
  onClose: () => void;
  company: Mod01CompanyDto | null;
  session: SlsPosSessionDto | null;
  movements: SlsPosCashMovementDto[];
  operators: PosOperatorDto[];
  activeCashier: {
    operatorId: number | null;
    userId: number;
    displayName: string;
    role: string;
  };
  operatorToken: string | null;
  allowedPosRegisters: string[] | null;
  lastClosedByRegister: Record<string, PosLastClosedRegisterDto>;
  canSeeExpectedTotals: boolean;
  hasActiveSupervisors: boolean;
  paymentTotalsByMethod: Record<string, string>;
  onOpenOperatorModal: () => void;
  onOpenGoodsReceipt: () => void;
  onSessionOpened: (session: SlsPosSessionDto, newToken: string | null) => void;
  onMovementRecorded: (movement: SlsPosCashMovementDto, session: SlsPosSessionDto) => void;
  onSessionClosed: (closed: SlsPosSessionDto) => void;
}

export function PosShiftModals({
  mode,
  onClose,
  company,
  session,
  movements,
  operators,
  activeCashier,
  operatorToken,
  allowedPosRegisters,
  lastClosedByRegister,
  canSeeExpectedTotals,
  hasActiveSupervisors,
  paymentTotalsByMethod,
  onOpenOperatorModal,
  onOpenGoodsReceipt,
  onSessionOpened,
  onMovementRecorded,
  onSessionClosed,
}: PosShiftModalsProps) {
  const [busy, setBusy] = useState(false);

  // --- Estado Apertura Segura ---
  const [registerCode, setRegisterCode] = useState('CAJA-001');
  const [shiftLabel, setShiftLabel] = useState<PosShiftLabel>('MANANA');
  const [openOpId, setOpenOpId] = useState('');
  const [openPin, setOpenPin] = useState('');
  const [openCashierFallback, setOpenCashierFallback] = useState(activeCashier.displayName);
  const [openDenoms, setOpenDenoms] = useState<PosDenominationCounts>({});
  const [openPosBatch, setOpenPosBatch] = useState('0');
  const [openTransfer, setOpenTransfer] = useState('0');
  const [openRemarks, setOpenRemarks] = useState('');

  // --- Estado Movimiento (Sangría / Ingreso) ---
  const [movType, setMovType] = useState<PosCashMovementType>('CASH_OUT');
  const [movAmount, setMovAmount] = useState('');
  const [movReason, setMovReason] = useState('');
  const [supOpId, setSupOpId] = useState('');
  const [supPin, setSupPin] = useState('');

  // --- Estado Corte X ---
  const [xReport, setXReport] = useState<{
    blindMode: boolean;
    movements: PosCashMovementDto[];
    summary: PosCashReportSummary | null;
  } | null>(null);
  const [loadingX, setLoadingX] = useState(false);

  // --- Estado Corte Z y Encuadre ---
  const [closeDenoms, setCloseDenoms] = useState<PosDenominationCounts>({});
  const [retainedFloatStr, setRetainedFloatStr] = useState('');
  const [countedPosStr, setCountedPosStr] = useState('0');
  const [countedTransferStr, setCountedTransferStr] = useState('0');
  const [countedCheckStr, setCountedCheckStr] = useState('0');
  const [closeRemarks, setCloseRemarks] = useState('');
  const [revealedReconciliation, setRevealedReconciliation] =
    useState<PosChannelReconciliationDto | null>(null);
  const [varianceAlertMsg, setVarianceAlertMsg] = useState<string | null>(null);
  const [closedConfirm, setClosedConfirm] = useState<{
    session: SlsPosSessionDto;
    reconciliation: PosChannelReconciliationDto;
    closingDenominations: PosDenominationCounts;
  } | null>(null);

  const supervisors = useMemo(
    () => operators.filter((o) => o.operatorRole === 'SUPERVISOR'),
    [operators]
  );

  // Reset contextual al abrir cada modal
  useEffect(() => {
    if (!mode) return;
    if (mode === 'OPEN_SESSION') {
      const defReg =
        allowedPosRegisters && allowedPosRegisters.length > 0
          ? allowedPosRegisters[0]
          : 'CAJA-001';
      setRegisterCode(defReg);
      const hr = new Date().getHours();
      setShiftLabel(hr < 13 ? 'MANANA' : hr < 19 ? 'TARDE' : 'NOCHE');
      setOpenOpId(
        activeCashier.operatorId
          ? String(activeCashier.operatorId)
          : operators[0]
            ? String(operators[0].operatorId)
            : ''
      );
      setOpenPin('');
      setOpenCashierFallback(activeCashier.displayName);
      setOpenDenoms({});
      const prev = lastClosedByRegister[defReg];
      setOpenPosBatch(prev?.countedPosTotalLc ? String(Math.round(Number(prev.countedPosTotalLc))) : '0');
      setOpenTransfer(
        prev?.countedTransferTotalLc ? String(Math.round(Number(prev.countedTransferTotalLc))) : '0'
      );
      setOpenRemarks('');
    } else if (mode === 'MOVEMENT') {
      setMovType('CASH_OUT');
      setMovAmount('');
      setMovReason('');
      setSupOpId(supervisors[0] ? String(supervisors[0].operatorId) : '');
      setSupPin('');
    } else if (mode === 'REPORT_X' && session) {
      setLoadingX(true);
      const headers: Record<string, string> = {};
      if (operatorToken) headers['x-pos-operator-token'] = operatorToken;
      void sittoErpFetch<{
        blindMode: boolean;
        movements: PosCashMovementDto[];
        summary: PosCashReportSummary | null;
      }>(`/api/v1/sales/pos-sessions/${session.sessionId}/movements`, { headers })
        .then((res) => setXReport(res))
        .catch(() => setXReport(null))
        .finally(() => setLoadingX(false));
    } else if (mode === 'REPORT_Z' && session) {
      setCloseDenoms({});
      setRetainedFloatStr(String(Math.round(Number(session.openingFloatLc || 0))));
      setCountedPosStr(String(Math.round(Number(session.openingPosBatchLc || 0))));
      setCountedTransferStr(String(Math.round(Number(session.openingTransferLc || 0))));
      setCountedCheckStr('0');
      setCloseRemarks('');
      setRevealedReconciliation(null);
      setVarianceAlertMsg(null);
      setClosedConfirm(null);
    }
  }, [
    mode,
    session,
    allowedPosRegisters,
    activeCashier.operatorId,
    activeCashier.displayName,
    operators,
    supervisors,
    lastClosedByRegister,
    operatorToken,
  ]);

  const openDenomSummary = useMemo(() => computePygDenominationsTotal(openDenoms), [openDenoms]);
  const closeDenomSummary = useMemo(() => computePygDenominationsTotal(closeDenoms), [closeDenoms]);

  const activeRegisterKey = registerCode.trim().toUpperCase();
  const prevClosedForRegister = lastClosedByRegister[activeRegisterKey] ?? null;
  const handoverExpected = prevClosedForRegister
    ? Math.round(Number(prevClosedForRegister.retainedFloatLc || 0))
    : null;
  const handoverDiff =
    handoverExpected !== null ? openDenomSummary.totalPyg - handoverExpected : 0;

  const retainedFloatNum = useMemo(() => {
    if (retainedFloatStr.trim() === '') return closeDenomSummary.totalPyg;
    return Math.max(0, Math.round(Number(retainedFloatStr) || 0));
  }, [retainedFloatStr, closeDenomSummary.totalPyg]);

  const cashToRemitNum = Math.max(0, closeDenomSummary.totalPyg - retainedFloatNum);
  const openingPosNum = Math.round(Number(session?.openingPosBatchLc || 0));
  const openingTransNum = Math.round(Number(session?.openingTransferLc || 0));
  const declaredPosTurnNum = Math.round(Number(countedPosStr || 0)) - openingPosNum;
  const declaredTransTurnNum = Math.round(Number(countedTransferStr || 0)) - openingTransNum;

  if (!mode) return null;

  const authHeaders = (): Record<string, string> =>
    operatorToken ? { 'x-pos-operator-token': operatorToken } : {};

  const handleOpenSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (handoverExpected !== null && handoverDiff !== 0 && openRemarks.trim().length < 5) {
      emitSittoToast({
        titulo: 'Motivo de traspaso requerido',
        mensaje: 'El fondo contado difiere del turno anterior. Indicá el motivo (mín. 5 caracteres).',
        nivel: 'warning',
      });
      return;
    }
    setBusy(true);
    try {
      const selectedOpId = openOpId ? Number(openOpId) : operators[0]?.operatorId;
      const res = await sittoErpFetch<{
        session: SlsPosSessionDto;
        operatorToken?: string | null;
      }>('/api/v1/sales/pos-sessions', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          registerCode: activeRegisterKey || 'CAJA-001',
          shiftLabel,
          operatorId: selectedOpId || undefined,
          operatorPin: operators.length > 0 ? openPin.trim() : undefined,
          cashierName:
            operators.length === 0 ? openCashierFallback.trim() || 'Cajero PDV' : undefined,
          openingDenominations: openDenomSummary.normalizedCounts,
          openingFloatLc: openDenomSummary.totalPyg,
          openingPosBatchLc: Math.max(0, Math.round(Number(openPosBatch || 0))),
          openingTransferLc: Math.max(0, Math.round(Number(openTransfer || 0))),
          remarks: openRemarks.trim() || null,
        }),
      });
      onSessionOpened(res.session, res.operatorToken ?? operatorToken);
      onClose();
      emitSittoToast({
        titulo: `Turno #${res.session.sessionId} abierto`,
        mensaje: `Cajero: ${res.session.cashierName} · Fondo ${fmtGs(res.session.openingFloatLc)}`,
        nivel: 'success',
      });
    } catch (err) {
      emitSittoToast({
        titulo: 'No se pudo abrir el turno',
        mensaje: err instanceof Error ? err.message : 'Verificá tu PIN y el fondo inicial.',
        nivel: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const needsSupervisorPinForCashOut =
    movType === 'CASH_OUT' &&
    activeCashier.role !== 'SUPERVISOR' &&
    (hasActiveSupervisors || supervisors.length > 0);

  const handleMovementSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!session) return;
    const amt = Math.round(Number(movAmount || 0));
    if (amt <= 0 || movReason.trim().length < 3) {
      emitSittoToast({
        titulo: 'Datos incompletos',
        mensaje: 'Ingresá un monto mayor a cero y un motivo (mín. 3 letras).',
        nivel: 'warning',
      });
      return;
    }
    if (needsSupervisorPinForCashOut && !/^\d{4,6}$/.test(supPin.trim())) {
      emitSittoToast({
        titulo: 'PIN de Supervisor requerido',
        mensaje: 'Para retirar efectivo (sangría) un Supervisor debe ingresar su PIN.',
        nivel: 'warning',
      });
      return;
    }
    setBusy(true);
    try {
      const res = await sittoErpFetch<{
        movement: SlsPosCashMovementDto;
        session: SlsPosSessionDto;
      }>(`/api/v1/sales/pos-sessions/${session.sessionId}/movements`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          movementType: movType,
          amountLc: amt,
          reason: movReason.trim(),
          ...(movType === 'CASH_OUT' && supPin.trim()
            ? {
                supervisorOperatorId: supOpId ? Number(supOpId) : undefined,
                supervisorPin: supPin.trim(),
              }
            : {}),
        }),
      });
      onMovementRecorded(res.movement, res.session);
      onClose();
      emitSittoToast({
        titulo: movType === 'CASH_IN' ? 'Ingreso registrado en caja' : 'Sangría autorizada',
        mensaje: res.movement.authorizedByName
          ? `Autorizó: ${res.movement.authorizedByName}`
          : undefined,
        nivel: 'success',
      });
    } catch (err) {
      emitSittoToast({
        titulo: 'Movimiento rechazado',
        mensaje: err instanceof Error ? err.message : 'Verificá la autorización.',
        nivel: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCloseZSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!session) return;
    if (retainedFloatNum > closeDenomSummary.totalPyg) {
      emitSittoToast({
        titulo: 'Fondo inválido',
        mensaje: 'El fondo para el siguiente turno no puede superar el efectivo contado.',
        nivel: 'warning',
      });
      return;
    }
    setBusy(true);
    setVarianceAlertMsg(null);
    try {
      const res = await sittoErpFetch<{
        session: SlsPosSessionDto;
        reconciliation: PosChannelReconciliationDto | null;
      }>(`/api/v1/sales/pos-sessions/${session.sessionId}/close`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          closingDenominations: closeDenomSummary.normalizedCounts,
          countedCashLc: closeDenomSummary.totalPyg,
          retainedFloatLc: retainedFloatNum,
          countedPosTotalLc: Math.max(0, Math.round(Number(countedPosStr || 0))),
          countedTransferTotalLc: Math.max(0, Math.round(Number(countedTransferStr || 0))),
          countedCheckTotalLc: Math.max(0, Math.round(Number(countedCheckStr || 0))),
          closingDate: new Date().toISOString().slice(0, 10),
          remarks: closeRemarks.trim() || null,
          enforceVarianceReason: true,
        }),
      });
      onSessionClosed(res.session);
      if (res.reconciliation) {
        setClosedConfirm({
          session: res.session,
          reconciliation: res.reconciliation,
          closingDenominations: closeDenomSummary.normalizedCounts,
        });
      } else {
        onClose();
      }
      emitSittoToast({
        titulo: `Corte Z #${res.session.sessionId} confirmado`,
        mensaje: `Efectivo a rendir: ${fmtGs(res.session.cashToRemitLc ?? cashToRemitNum)}`,
        nivel: 'success',
      });
    } catch (err) {
      if (err instanceof SittoHttpError && err.code === 'SLS_POS_VARIANCE_REMARKS_REQUIRED') {
        const rec = (err.details as { reconciliation?: PosChannelReconciliationDto } | undefined)
          ?.reconciliation;
        if (rec) setRevealedReconciliation(rec);
        setVarianceAlertMsg(err.message);
      } else {
        emitSittoToast({
          titulo: 'No se pudo cerrar el turno',
          mensaje: err instanceof Error ? err.message : 'Verificá los datos del arqueo.',
          nivel: 'error',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePrintClosureZ = async () => {
    if (!closedConfirm) return;
    const { session: closedSess, reconciliation, closingDenominations } = closedConfirm;
    const text = buildPosClosureZTicket80mmText({
      companyName: company?.legalName || company?.tradeName || 'Sitto ERP',
      companyRuc: company?.taxId ?? null,
      registerCode: closedSess.registerCode,
      sessionId: closedSess.sessionId,
      shiftLabel: closedSess.shiftLabel,
      cashierName: closedSess.cashierName,
      closedByName: closedSess.closedByName,
      openedAt: closedSess.openedAt,
      closedAt: closedSess.closedAt ?? new Date().toISOString(),
      salesCount: closedSess.salesCount,
      totalSalesPyg: Number(closedSess.totalSalesLc || 0),
      closingDenominations,
      reconciliation,
      remarks: closedSess.remarks,
    });
    await printPosClosureZ80mm(
      text,
      `Corte Z ${closedSess.registerCode} Turno #${closedSess.sessionId}`
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      {/* 1. MODAL APERTURA SEGURA */}
      {mode === 'OPEN_SESSION' && (
        <form
          onSubmit={handleOpenSubmit}
          className={`${CARD_CLS} w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-[18px] sm:rounded-[16px] p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--studio-border)] pb-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <h2 className="text-[17px] font-bold">Apertura segura de turno</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar apertura"
              className="min-w-[38px] min-h-[38px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pos-open-reg" className="block text-[12px] font-semibold mb-1">
                Caja / Terminal
              </label>
              {allowedPosRegisters && allowedPosRegisters.length > 0 ? (
                <select
                  id="pos-open-reg"
                  value={registerCode}
                  onChange={(e) => setRegisterCode(e.target.value)}
                  className={`${INPUT_CLS} font-mono`}
                >
                  {allowedPosRegisters.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="pos-open-reg"
                  className={`${INPUT_CLS} font-mono uppercase`}
                  value={registerCode}
                  onChange={(e) => setRegisterCode(e.target.value)}
                  required
                />
              )}
            </div>

            <div>
              <label htmlFor="pos-open-shift" className="block text-[12px] font-semibold mb-1">
                Franja horaria del turno
              </label>
              <select
                id="pos-open-shift"
                value={shiftLabel}
                onChange={(e) => setShiftLabel(e.target.value as PosShiftLabel)}
                className={INPUT_CLS}
              >
                {(Object.keys(POS_SHIFT_LABELS) as PosShiftLabel[]).map((k) => (
                  <option key={k} value={k}>
                    {POS_SHIFT_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {prevClosedForRegister && (
            <div
              className={`rounded-[11px] border p-3 text-[12px] space-y-1 ${
                handoverDiff === 0
                  ? 'border-[var(--studio-border)] bg-[var(--studio-elevated)]/60'
                  : 'border-amber-500/50 bg-amber-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>Traspaso turno anterior (#{prevClosedForRegister.sessionId})</span>
                <span className="tabular-nums font-bold">
                  Fondo dejado: {fmtGs(handoverExpected)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                <span>
                  Cerrado por: {prevClosedForRegister.closedByName ?? 'Cajero'}
                </span>
                {handoverDiff !== 0 && (
                  <span className="font-semibold text-[#B45309] dark:text-amber-300">
                    Diferencia traspaso: {fmtSignedGs(handoverDiff)} (requiere observación)
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Cajero y PIN obligatorio */}
          {operators.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-3">
              <div>
                <label htmlFor="pos-open-op" className="block text-[12px] font-semibold mb-1">
                  Cajero / Operador *
                </label>
                <select
                  id="pos-open-op"
                  value={openOpId || String(operators[0]?.operatorId ?? '')}
                  onChange={(e) => setOpenOpId(e.target.value)}
                  className={INPUT_CLS}
                >
                  {operators.map((op) => (
                    <option key={op.operatorId} value={op.operatorId}>
                      {op.displayName} ({op.operatorCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pos-open-pin" className="block text-[12px] font-semibold mb-1">
                  PIN del operador (4–6 díg.) *
                </label>
                <input
                  id="pos-open-pin"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{4,6}"
                  maxLength={6}
                  required
                  placeholder="••••"
                  value={openPin}
                  onChange={(e) => setOpenPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className={`${INPUT_CLS} font-mono text-center tracking-[0.35em]`}
                />
              </div>
            </div>
          ) : (
            <div className="rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="pos-open-cname" className="text-[12px] font-semibold">
                  Nombre del cajero activo
                </label>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOperatorModal();
                  }}
                  className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
                >
                  Configurar operadores con PIN →
                </button>
              </div>
              <input
                id="pos-open-cname"
                className={INPUT_CLS}
                value={openCashierFallback}
                onChange={(e) => setOpenCashierFallback(e.target.value)}
                required
              />
            </div>
          )}

          <PosDenominationCounter
            counts={openDenoms}
            onChange={setOpenDenoms}
            title="Efectivo inicial en caja (billetes y monedas PYG)"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pos-open-pos" className="block text-[12px] font-semibold mb-1">
                Lectura / Lote inicial POS Tarjetas (Gs.)
              </label>
              <input
                id="pos-open-pos"
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                className={`${INPUT_CLS} tabular-nums`}
                value={openPosBatch}
                onChange={(e) => setOpenPosBatch(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="pos-open-transf" className="block text-[12px] font-semibold mb-1">
                Saldo inicial Transferencia / QR (Gs.)
              </label>
              <input
                id="pos-open-transf"
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                className={`${INPUT_CLS} tabular-nums`}
                value={openTransfer}
                onChange={(e) => setOpenTransfer(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label htmlFor="pos-open-remarks" className="block text-[12px] font-semibold mb-1">
              Observaciones de apertura{' '}
              {handoverExpected !== null && handoverDiff !== 0 ? '(Obligatorio por desvío de traspaso)' : '(Opcional)'}
            </label>
            <input
              id="pos-open-remarks"
              type="text"
              required={handoverExpected !== null && handoverDiff !== 0}
              placeholder="Ej. Verificado con entrega de turno anterior"
              className={INPUT_CLS}
              value={openRemarks}
              onChange={(e) => setOpenRemarks(e.target.value)}
            />
          </div>

          <button type="submit" disabled={busy} className={`${BTN_PRIMARY} w-full`}>
            {busy
              ? 'Verificando PIN y abriendo caja...'
              : `Confirmar apertura (${fmtGs(openDenomSummary.totalPyg)})`}
          </button>
        </form>
      )}

      {/* 2. MODAL MOVIMIENTO DE CAJA (SANGRÍA CON PIN SUPERVISOR / INGRESO) */}
      {mode === 'MOVEMENT' && (
        <form
          onSubmit={handleMovementSubmit}
          className={`${CARD_CLS} w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[18px] sm:rounded-[16px] p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4`}
        >
          <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
            <h2 className="text-[17px] font-bold">Movimiento de caja</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar movimiento"
              className="min-w-[38px] min-h-[38px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'CASH_OUT', label: 'Sangría (Retiro)' },
                { id: 'CASH_IN', label: 'Ingreso cambio' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMovType(opt.id)}
                className={`min-h-[42px] rounded-[9px] border text-[12.5px] font-semibold cursor-pointer ${
                  movType === opt.id
                    ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                    : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="pos-mov-amt" className="block text-[12px] font-semibold mb-1">
              Monto (Gs.)
            </label>
            <input
              id="pos-mov-amt"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              required
              className={`${INPUT_CLS} tabular-nums`}
              value={movAmount}
              onChange={(e) => setMovAmount(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="pos-mov-reason" className="block text-[12px] font-semibold mb-1">
              Motivo
            </label>
            <input
              id="pos-mov-reason"
              type="text"
              required
              placeholder={
                movType === 'CASH_OUT'
                  ? 'Ej. Retiro de seguridad a bóveda'
                  : 'Ej. Ingreso de billetes chicos para vuelto'
              }
              className={INPUT_CLS}
              value={movReason}
              onChange={(e) => setMovReason(e.target.value)}
            />
          </div>

          {movType === 'CASH_OUT' && needsSupervisorPinForCashOut && (
            <div className="rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/60 p-3 space-y-2.5">
              <div className="flex items-center gap-2 text-[12px] font-bold text-[var(--studio-ink)]">
                <ShieldCheck className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                <span>Autorización obligatoria de Supervisor</span>
              </div>
              {supervisors.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="pos-mov-sup" className="block text-[11px] font-semibold mb-1">
                      Supervisor
                    </label>
                    <select
                      id="pos-mov-sup"
                      value={supOpId || String(supervisors[0]?.operatorId ?? '')}
                      onChange={(e) => setSupOpId(e.target.value)}
                      className={INPUT_CLS}
                    >
                      {supervisors.map((s) => (
                        <option key={s.operatorId} value={s.operatorId}>
                          {s.displayName} ({s.operatorCode})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="pos-mov-sup-pin" className="block text-[11px] font-semibold mb-1">
                      PIN de Supervisor *
                    </label>
                    <input
                      id="pos-mov-sup-pin"
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]{4,6}"
                      maxLength={6}
                      required
                      placeholder="••••"
                      value={supPin}
                      onChange={(e) => setSupPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className={`${INPUT_CLS} font-mono text-center tracking-[0.35em]`}
                    />
                  </div>
                </div>
              ) : (
                <p className="text-[11.5px] text-[var(--studio-muted)]">
                  No hay un operador con rol SUPERVISOR configurado. Creá uno en Operadores (F10) para autorizar sangrías.
                </p>
              )}
            </div>
          )}

          <button type="submit" disabled={busy} className={`${BTN_PRIMARY} w-full`}>
            {busy
              ? 'Registrando...'
              : movType === 'CASH_OUT'
                ? 'Autorizar y registrar sangría'
                : 'Registrar ingreso en caja'}
          </button>
        </form>
      )}

      {/* 3. MODAL CORTE X (PARCIAL — RESPETA ARQUEO CIEGO PARA CAJEROS) */}
      {mode === 'REPORT_X' && (
        <div
          className={`${CARD_CLS} w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[18px] sm:rounded-[16px] p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4`}
        >
          <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
            <h2 className="text-[17px] font-bold">Corte X (Arqueo parcial)</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Corte X"
              className="min-w-[38px] min-h-[38px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {loadingX ? (
            <div className="py-8 text-center text-[13px] text-[var(--studio-muted)]">
              Consultando estado del turno...
            </div>
          ) : xReport?.blindMode || !canSeeExpectedTotals ? (
            <div className="space-y-3">
              <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/60 p-4 space-y-2">
                <div className="flex items-center gap-2 text-[13px] font-bold">
                  <Lock className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                  <span>Arqueo ciego activo</span>
                </div>
                <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed">
                  Para resguardar la transparencia del conteo de cierre, los montos esperados por sistema solo están visibles para Supervisores o al confirmar tu declaración en Corte Z.
                </p>
                <div className="pt-2 border-t border-[var(--studio-border)] flex justify-between text-[12.5px] tabular-nums">
                  <span className="text-[var(--studio-muted)]">Comprobantes emitidos en el turno</span>
                  <span className="font-bold">{session?.salesCount ?? 0}</span>
                </div>
                <div className="flex justify-between text-[12.5px] tabular-nums">
                  <span className="text-[var(--studio-muted)]">Fondo inicial declarado</span>
                  <span className="font-bold">{fmtGs(session?.openingFloatLc)}</span>
                </div>
              </div>

              {(xReport?.movements ?? movements).length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-[12px] font-bold text-[var(--studio-muted)]">
                    Movimientos de caja del turno
                  </h3>
                  <ul className="divide-y divide-[var(--studio-border)] rounded-[10px] border border-[var(--studio-border)] text-[12px]">
                    {(xReport?.movements ?? movements).map((m) => (
                      <li key={m.movementId} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{m.reason}</div>
                          <div className="text-[11px] text-[var(--studio-muted)]">
                            {m.movementType === 'CASH_IN' ? 'Ingreso' : 'Sangría'}
                            {m.authorizedByName ? ` · Aut.: ${m.authorizedByName}` : ''}
                          </div>
                        </div>
                        <span className="font-mono font-bold tabular-nums shrink-0">
                          {m.movementType === 'CASH_IN' ? '+' : '−'}
                          {fmtGs(m.amountLc)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5 text-[12.5px] tabular-nums">
              <div className="flex justify-between">
                <span className="text-[var(--studio-muted)]">Fondo inicial</span>
                <span>{fmtGs(xReport?.summary?.openingFloatPyg ?? session?.openingFloatLc)}</span>
              </div>
              {POS_PAYMENT_METHODS.map((pm) => (
                <div key={pm.code} className="flex justify-between">
                  <span className="text-[var(--studio-muted)]">{pm.label}</span>
                  <span>{fmtGs(Number(paymentTotalsByMethod[pm.code] ?? 0))}</span>
                </div>
              ))}
              <div className="flex justify-between pt-1 border-t border-[var(--studio-border)]/60">
                <span className="text-[var(--studio-muted)]">Ingresos de caja</span>
                <span>{fmtGs(xReport?.summary?.totalCashInPyg ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--studio-muted)]">Sangrías / Retiros</span>
                <span>−{fmtGs(xReport?.summary?.totalCashOutPyg ?? 0)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[var(--studio-border)] font-bold text-[15px]">
                <span>Efectivo esperado en caja</span>
                <span>{fmtGs(xReport?.summary?.expectedDrawerCashPyg ?? 0)}</span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenGoodsReceipt}
            className={`${BTN_SECONDARY} w-full justify-between`}
          >
            <span className="inline-flex items-center gap-2">
              <PackagePlus className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Cargar recepción de mercaderías</span>
            </span>
            <span className="font-mono text-[11px] text-[var(--studio-muted)]">F6</span>
          </button>

          <button type="button" onClick={onClose} className={`${BTN_SECONDARY} w-full`}>
            Cerrar vista
          </button>
        </div>
      )}

      {/* 4. MODAL CORTE Z Y ENCUADRE MULTI-MEDIO + RENDICIÓN + TICKET 80MM */}
      {mode === 'REPORT_Z' && session && (
        <div
          className={`${CARD_CLS} w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-[18px] sm:rounded-[16px] p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4`}
        >
          <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold">
                {closedConfirm
                  ? `Corte Z confirmado · Turno #${closedConfirm.session.sessionId}`
                  : `Corte Z (Cierre de turno #${session.sessionId})`}
              </h2>
              <p className="text-[11.5px] text-[var(--studio-muted)]">
                {session.registerCode} · Cajero: {session.cashierName} ·{' '}
                {canSeeExpectedTotals ? 'Modo Supervisor visible' : 'Modo Arqueo Ciego'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Corte Z"
              className="min-w-[38px] min-h-[38px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {closedConfirm ? (
            <div className="space-y-4">
              <div className="rounded-[12px] border border-[#6E8B14]/50 bg-[#B4D927]/12 p-3.5 flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#495F08] dark:text-[#CBE766] shrink-0 mt-0.5" />
                <div className="text-[12.5px] space-y-0.5">
                  <div className="font-bold">Turno cerrado y contabilizado correctamente</div>
                  <div className="text-[var(--studio-muted)] tabular-nums">
                    Fondo dejado para prox. turno: {fmtGs(closedConfirm.reconciliation.retainedFloatPyg)} ·
                    Efectivo a rendir: {fmtGs(closedConfirm.reconciliation.cashToRemitPyg)}
                    {closedConfirm.session.zClosureJeId
                      ? ` · Asiento #${closedConfirm.session.zClosureJeId}`
                      : ''}
                  </div>
                </div>
              </div>

              <ReconciliationTable rec={closedConfirm.reconciliation} />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => void handlePrintClosureZ()}
                  className={BTN_PRIMARY}
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  <span>Imprimir Ticket Cierre Z (80mm)</span>
                </button>
                <button type="button" onClick={onClose} className={BTN_SECONDARY}>
                  Finalizar y volver a caja
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCloseZSubmit} className="space-y-4">
              <PosDenominationCounter
                counts={closeDenoms}
                onChange={setCloseDenoms}
                title="1. Conteo físico de efectivo (PYG)"
              />

              {/* Rendición de efectivo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-3">
                <div>
                  <label htmlFor="pos-z-retained" className="block text-[12px] font-semibold mb-1">
                    Fondo dejado para siguiente turno (Gs.)
                  </label>
                  <input
                    id="pos-z-retained"
                    type="number"
                    min="0"
                    max={closeDenomSummary.totalPyg}
                    step="1"
                    inputMode="numeric"
                    className={`${INPUT_CLS} tabular-nums`}
                    value={retainedFloatStr}
                    onChange={(e) => setRetainedFloatStr(e.target.value)}
                  />
                </div>
                <div className="flex flex-col justify-center rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2">
                  <span className="text-[11px] font-semibold text-[var(--studio-muted)]">
                    Efectivo a rendir a bóveda / tesorería
                  </span>
                  <span className="text-[16px] font-bold tabular-nums text-[#495F08] dark:text-[#CBE766]">
                    {fmtGs(cashToRemitNum)}
                  </span>
                </div>
              </div>

              {/* 2. Cierre de Medios Electrónicos y Cheques */}
              <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)]/70 p-3 space-y-3">
                <div className="text-[12px] font-bold text-[var(--studio-ink)]">
                  2. Cierre de POS Tarjetas, Transferencia/QR y Cheques
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="pos-z-pos" className="block text-[11.5px] font-semibold mb-1">
                      Lectura cierre POS (Gs.)
                    </label>
                    <input
                      id="pos-z-pos"
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      className={`${INPUT_CLS} tabular-nums`}
                      value={countedPosStr}
                      onChange={(e) => setCountedPosStr(e.target.value)}
                    />
                    <span className="text-[10.5px] text-[var(--studio-muted)] tabular-nums block mt-1">
                      Ini: {fmtGs(openingPosNum)} · Neto: {fmtGs(declaredPosTurnNum)}
                    </span>
                  </div>
                  <div>
                    <label htmlFor="pos-z-transf" className="block text-[11.5px] font-semibold mb-1">
                      Cierre Transf. / QR (Gs.)
                    </label>
                    <input
                      id="pos-z-transf"
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      className={`${INPUT_CLS} tabular-nums`}
                      value={countedTransferStr}
                      onChange={(e) => setCountedTransferStr(e.target.value)}
                    />
                    <span className="text-[10.5px] text-[var(--studio-muted)] tabular-nums block mt-1">
                      Ini: {fmtGs(openingTransNum)} · Neto: {fmtGs(declaredTransTurnNum)}
                    </span>
                  </div>
                  <div>
                    <label htmlFor="pos-z-check" className="block text-[11.5px] font-semibold mb-1">
                      Total Cheques (Gs.)
                    </label>
                    <input
                      id="pos-z-check"
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      className={`${INPUT_CLS} tabular-nums`}
                      value={countedCheckStr}
                      onChange={(e) => setCountedCheckStr(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Comparativo visible solo si es Supervisor o si el Arqueo Ciego reveló diferencias tras primer intento */}
              {(revealedReconciliation || canSeeExpectedTotals) && (
                <div className="space-y-2">
                  {varianceAlertMsg && (
                    <div
                      role="alert"
                      className="rounded-[10px] border border-amber-500/50 bg-amber-500/10 p-3 flex items-start gap-2 text-[12px] text-[#B45309] dark:text-amber-300"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{varianceAlertMsg}</span>
                    </div>
                  )}
                  {revealedReconciliation && (
                    <ReconciliationTable rec={revealedReconciliation} />
                  )}
                </div>
              )}

              <div>
                <label htmlFor="pos-z-remarks" className="block text-[12px] font-semibold mb-1">
                  Observaciones de cierre{' '}
                  {revealedReconciliation?.hasAnyVariance ? '(Obligatorio: mín. 5 caracteres)' : '(Opcional)'}
                </label>
                <input
                  id="pos-z-remarks"
                  type="text"
                  required={Boolean(revealedReconciliation?.hasAnyVariance)}
                  placeholder="Ej. Diferencia verificada o cierre sin novedades"
                  className={INPUT_CLS}
                  value={closeRemarks}
                  onChange={(e) => setCloseRemarks(e.target.value)}
                />
              </div>

              <button
                type="button"
                onClick={onOpenGoodsReceipt}
                className={`${BTN_SECONDARY} w-full justify-between`}
              >
                <span className="inline-flex items-center gap-2">
                  <PackagePlus className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                  <span>Cargar recepción de mercaderías antes de cerrar</span>
                </span>
                <span className="font-mono text-[11px] text-[var(--studio-muted)]">F6</span>
              </button>

              <button type="submit" disabled={busy} className={`${BTN_PRIMARY} w-full`}>
                {busy
                  ? 'Procesando Corte Z...'
                  : revealedReconciliation
                    ? 'Confirmar Cierre Z con observación'
                    : 'Declarar arqueo y cerrar turno (Corte Z)'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function ReconciliationTable({ rec }: { rec: PosChannelReconciliationDto }) {
  const rows = [
    {
      label: 'Efectivo en caja',
      expected: rec.expectedCashDrawerPyg,
      declared: rec.countedCashPyg,
      variance: rec.cashVariancePyg,
    },
    {
      label: 'POS Tarjetas (neto turno)',
      expected: rec.expectedPosSalesPyg,
      declared: rec.declaredPosTurnPyg,
      variance: rec.posVariancePyg,
    },
    {
      label: 'Transferencia / QR (neto)',
      expected: rec.expectedTransferSalesPyg,
      declared: rec.declaredTransferTurnPyg,
      variance: rec.transferVariancePyg,
    },
    {
      label: 'Cheques',
      expected: rec.expectedCheckPyg,
      declared: rec.countedCheckPyg,
      variance: rec.checkVariancePyg,
    },
  ];

  return (
    <div className="rounded-[12px] border border-[var(--studio-border)] overflow-x-auto">
      <table className="w-full text-[12px] tabular-nums">
        <thead>
          <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-elevated)] text-left text-[11px] text-[var(--studio-muted)]">
            <th className="py-2 px-3 font-semibold">Medio / Canal</th>
            <th className="py-2 px-3 font-semibold text-right">Sistema</th>
            <th className="py-2 px-3 font-semibold text-right">Declarado</th>
            <th className="py-2 px-3 font-semibold text-right">Diferencia</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--studio-border)]/70">
          {rows.map((r) => (
            <tr key={r.label}>
              <td className="py-2 px-3 font-semibold">{r.label}</td>
              <td className="py-2 px-3 text-right">{fmtGs(r.expected)}</td>
              <td className="py-2 px-3 text-right">{fmtGs(r.declared)}</td>
              <td
                className={`py-2 px-3 text-right font-bold ${
                  r.variance === 0
                    ? 'text-[#495F08] dark:text-[#CBE766]'
                    : r.variance > 0
                      ? 'text-amber-600 dark:text-amber-300'
                      : 'text-[#B42318] dark:text-rose-300'
                }`}
              >
                {fmtSignedGs(r.variance)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-[var(--studio-border)] bg-[var(--studio-elevated)]/60 font-bold">
            <td className="py-2 px-3">Total encuadre</td>
            <td className="py-2 px-3 text-right">{fmtGs(rec.totalExpectedPyg)}</td>
            <td className="py-2 px-3 text-right">{fmtGs(rec.totalDeclaredPyg)}</td>
            <td className="py-2 px-3 text-right">{fmtSignedGs(rec.totalVariancePyg)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
