'use client';

import React, { useState } from 'react';
import { KeyRound, UserCheck, UserPlus, X } from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import type { PosOperatorDto } from '@/modules/sales/mod05-shared';

const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const INPUT_CLS =
  'w-full min-h-[40px] px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14]';

export function PosOperatorPinModal({
  open,
  onClose,
  operators,
  activeOperator,
  sessionId,
  canManageOperators,
  onOperatorVerified,
  onOperatorSaved,
}: {
  open: boolean;
  onClose: () => void;
  operators: PosOperatorDto[];
  activeOperator: { operatorId: number | null; userId: number; displayName: string; role: string };
  sessionId: number | null;
  canManageOperators: boolean;
  onOperatorVerified: (op: PosOperatorDto, operatorToken: string | null) => void;
  onOperatorSaved: (op: PosOperatorDto) => void;
}) {
  const [tab, setTab] = useState<'SWITCH' | 'MANAGE'>('SWITCH');
  const [selectedOpId, setSelectedOpId] = useState<string>(
    () => (operators[0] ? String(operators[0].operatorId) : '')
  );
  const [pinInput, setPinInput] = useState('');
  const [busy, setBusy] = useState(false);

  // Alta/Edición de operador
  const [opCode, setOpCode] = useState('');
  const [opName, setOpName] = useState('');
  const [opRole, setOpRole] = useState<'CASHIER' | 'ATC_SELLER' | 'SUPERVISOR'>('CASHIER');
  const [opPin, setOpPin] = useState('');

  if (!open) return null;

  const handleVerifyPin = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const chosenId = selectedOpId
      ? Number(selectedOpId)
      : operators[0]?.operatorId;
    if (!chosenId) {
      emitSittoToast({
        titulo: 'Primero registrá un operador con PIN',
        nivel: 'info',
      });
      return;
    }
    setBusy(true);
    try {
      const res = await sittoErpFetch<{ operator: PosOperatorDto; operatorToken?: string | null }>(
        '/api/v1/sales/pos-operators/verify-pin',
        {
          method: 'POST',
          body: JSON.stringify({
            operatorId: chosenId,
            pin: pinInput.trim(),
            sessionId,
          }),
        }
      );
      setPinInput('');
      onOperatorVerified(res.operator, res.operatorToken ?? res.operator.operatorToken ?? null);
      onClose();
      emitSittoToast({
        titulo: `Operador activo: ${res.operator.displayName}`,
        nivel: 'success',
      });
    } catch (err) {
      emitSittoToast({
        titulo: 'PIN incorrecto',
        mensaje: err instanceof Error ? err.message : 'Verificá tu PIN de 4 a 6 dígitos.',
        nivel: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOperator = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    try {
      const res = await sittoErpFetch<{ operator: PosOperatorDto }>(
        '/api/v1/sales/pos-operators',
        {
          method: 'POST',
          body: JSON.stringify({
            operatorCode: opCode.trim().toUpperCase(),
            displayName: opName.trim(),
            operatorRole: opRole,
            pin: opPin.trim(),
          }),
        }
      );
      setOpCode('');
      setOpName('');
      setOpPin('');
      setSelectedOpId(String(res.operator.operatorId));
      onOperatorSaved(res.operator);
      setTab('SWITCH');
      emitSittoToast({
        titulo: `Operador ${res.operator.displayName} guardado`,
        nivel: 'success',
      });
    } catch (err) {
      emitSittoToast({
        titulo: 'No se pudo guardar el operador',
        mensaje: err instanceof Error ? err.message : 'Revisá los datos.',
        nivel: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Operadores de mostrador y cambio rápido por PIN"
    >
      <div className="w-full sm:max-w-md rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="w-4 h-4 text-[#6E8B14] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-[16.5px] font-bold truncate">Operador de caja y PIN rápido</h2>
              <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                Activo: {activeOperator.displayName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar operadores"
            className="min-w-[34px] min-h-[34px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {canManageOperators && (
          <div className="grid grid-cols-2 gap-1 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('SWITCH')}
              className={`min-h-[34px] rounded-[7px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'SWITCH'
                  ? 'bg-[#6E8B14] text-white'
                  : 'text-[var(--studio-ink)]'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cambiar por PIN</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('MANAGE')}
              className={`min-h-[34px] rounded-[7px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'MANAGE'
                  ? 'bg-[#6E8B14] text-white'
                  : 'text-[var(--studio-ink)]'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Registrar operador</span>
            </button>
          </div>
        )}

        {tab === 'SWITCH' ? (
          <form onSubmit={handleVerifyPin} className="space-y-3">
            {operators.length === 0 ? (
              <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3.5 text-[12.5px] text-[var(--studio-muted)] space-y-2">
                <p>No hay operadores con PIN registrados todavía para esta empresa.</p>
                {canManageOperators && (
                  <button
                    type="button"
                    onClick={() => setTab('MANAGE')}
                    className="text-[12px] font-semibold text-[#6E8B14] hover:underline cursor-pointer"
                  >
                    Crear primer cajero / vendedor ATC →
                  </button>
                )}
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="pos-op-select" className="block text-[12px] font-semibold mb-1">
                    Operador de mostrador
                  </label>
                  <select
                    id="pos-op-select"
                    value={selectedOpId || String(operators[0]?.operatorId ?? '')}
                    onChange={(e) => setSelectedOpId(e.target.value)}
                    className={INPUT_CLS}
                  >
                    {operators.map((op) => (
                      <option key={op.operatorId} value={op.operatorId}>
                        {op.displayName} ({op.operatorCode}) ·{' '}
                        {op.operatorRole === 'ATC_SELLER'
                          ? 'ATC / Vendedor'
                          : op.operatorRole === 'SUPERVISOR'
                            ? 'Supervisor'
                            : 'Cajero'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="pos-op-pin" className="block text-[12px] font-semibold mb-1">
                    PIN corto (4 a 6 dígitos)
                  </label>
                  <input
                    id="pos-op-pin"
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{4,6}"
                    maxLength={6}
                    required
                    autoFocus
                    placeholder="••••"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className={`${INPUT_CLS} font-mono text-center tracking-[0.35em] text-[16px]`}
                  />
                </div>

                <button type="submit" disabled={busy} className={`${BTN_PRIMARY} w-full`}>
                  {busy ? 'Validando PIN...' : 'Cambiar operador activo'}
                </button>
              </>
            )}
          </form>
        ) : (
          <form onSubmit={handleSaveOperator} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[12px] font-semibold mb-1">Código</label>
                <input
                  type="text"
                  required
                  placeholder="CAJ-02"
                  value={opCode}
                  onChange={(e) => setOpCode(e.target.value)}
                  className={`${INPUT_CLS} font-mono uppercase`}
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">Rol PDV</label>
                <select
                  value={opRole}
                  onChange={(e) =>
                    setOpRole(e.target.value as 'CASHIER' | 'ATC_SELLER' | 'SUPERVISOR')
                  }
                  className={INPUT_CLS}
                >
                  <option value="CASHIER">Cajero PDV</option>
                  <option value="ATC_SELLER">ATC / Vendedor</option>
                  <option value="SUPERVISOR">Supervisor</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1">Nombre completo</label>
              <input
                type="text"
                required
                placeholder="Ej. María González"
                value={opName}
                onChange={(e) => setOpName(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1">PIN rápido (4–6 dígitos)</label>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4,6}"
                maxLength={6}
                required
                placeholder="Ej. 2580"
                value={opPin}
                onChange={(e) => setOpPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>

            <button type="submit" disabled={busy} className={`${BTN_PRIMARY} w-full`}>
              {busy ? 'Guardando...' : 'Guardar operador y PIN'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
