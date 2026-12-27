'use client';

import React, { useMemo } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import {
  computePygDenominationsTotal,
  PYG_CASH_DENOMINATIONS,
  type PosDenominationCounts,
} from '@/modules/sales/pos-agile-domain';

export interface PosDenominationCounterProps {
  counts: PosDenominationCounts;
  onChange: (next: PosDenominationCounts) => void;
  title?: string;
  disabled?: boolean;
}

function fmtGs(n: number): string {
  return `Gs. ${Math.round(n).toLocaleString('es-PY')}`;
}

export function PosDenominationCounter({
  counts,
  onChange,
  title = 'Conteo por denominaciones (PYG)',
  disabled = false,
}: PosDenominationCounterProps) {
  const summary = useMemo(() => computePygDenominationsTotal(counts), [counts]);

  const setDenomQty = (denom: number, qty: number) => {
    const clean = Math.max(0, Math.floor(Number.isFinite(qty) ? qty : 0));
    onChange({
      ...counts,
      [String(denom)]: clean,
    });
  };

  return (
    <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)]/70 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-[var(--studio-ink)]">{title}</span>
        <button
          type="button"
          disabled={disabled || summary.totalPieces === 0}
          onClick={() => onChange({})}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] disabled:opacity-40 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          <span>Limpiar</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {PYG_CASH_DENOMINATIONS.map((denom) => {
          const key = String(denom);
          const qty = Math.max(0, Math.floor(Number(counts[key] ?? 0)));
          const lineTotal = denom * qty;
          return (
            <div
              key={denom}
              className="flex items-center justify-between gap-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <div className="text-[12px] font-bold tabular-nums text-[var(--studio-ink)]">
                  {denom.toLocaleString('es-PY')}
                </div>
                <div className="text-[10.5px] tabular-nums text-[var(--studio-muted)]">
                  {fmtGs(lineTotal)}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={disabled || qty <= 0}
                  aria-label={`Restar ${denom} guaraníes`}
                  onClick={() => setDenomQty(denom, qty - 1)}
                  className="min-w-[30px] min-h-[30px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center text-[var(--studio-ink)] disabled:opacity-40 cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  disabled={disabled}
                  aria-label={`Cantidad de billetes o monedas de ${denom}`}
                  value={qty === 0 ? '' : String(qty)}
                  placeholder="0"
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, '');
                    setDenomQty(denom, val ? Number(val) : 0);
                  }}
                  className="w-14 min-h-[32px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-1.5 text-center text-[16px] sm:text-[12.5px] font-mono font-semibold tabular-nums text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Sumar ${denom} guaraníes`}
                  onClick={() => setDenomQty(denom, qty + 1)}
                  className="min-w-[30px] min-h-[30px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center text-[var(--studio-ink)] disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)] text-[12.5px] font-bold tabular-nums">
        <span className="text-[var(--studio-muted)]">
          Total contado ({summary.totalPieces} pzs)
        </span>
        <span className="text-[14px] text-[#495F08] dark:text-[#CBE766]">
          {fmtGs(summary.totalPyg)}
        </span>
      </div>
    </div>
  );
}
