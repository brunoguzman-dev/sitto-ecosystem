'use client';

import React, { useEffect } from 'react';
import { CheckCircle2, Scale, X, AlertTriangle } from 'lucide-react';
import { GoldenArrowLink } from './GoldenArrowLink';

export interface JournalPreviewLine {
  lineId: number;
  accountCode: string;
  accountName?: string;
  bpCode?: string;
  debitLc: string;
  creditLc: string;
  debitSc: string;
  creditSc: string;
  fcCurrency?: string;
  debitFc?: string;
  creditFc?: string;
  memo?: string;
}

export interface JournalPreviewData {
  postingDateIso: string;
  dueDateIso: string;
  taxDateIso?: string;
  memo: string;
  localCurrency: string;
  systemCurrency: string;
  totalDebitLc: string;
  totalCreditLc: string;
  totalDebitSc: string;
  totalCreditSc: string;
  lines: JournalPreviewLine[];
}

export interface JournalPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  preview: JournalPreviewData | null;
}

export function JournalPreviewModal({
  open,
  onClose,
  title = 'Vista previa de asiento contable trimoneda',
  preview,
}: JournalPreviewModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isBalancedLc = preview
    ? preview.totalDebitLc === preview.totalCreditLc
    : true;
  const isBalancedSc = preview
    ? preview.totalDebitSc === preview.totalCreditSc
    : true;
  const isBalanced = isBalancedLc && isBalancedSc;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl studio-card rounded-[16px] shadow-pop overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--studio-border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Scale className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" aria-hidden="true" />
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)] truncate">
              {title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {preview && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11.5px] font-bold ${
                  isBalanced ? 'bg-[#556D10] text-white' : 'bg-[#B42318] text-white'
                }`}
              >
                {isBalanced ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                <span>{isBalanced ? 'Asiento cuadrado 0.0000' : 'Asiento descuadrado'}</span>
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar vista previa de asiento"
              className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {!preview || preview.lines.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[var(--studio-border)] p-6 text-center text-[13px] text-[var(--studio-muted)]">
              Sin apuntes contables generados para este documento en el estado actual.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px]">
                <div className="rounded-[10px] studio-elevated p-3">
                  <span className="block text-[var(--studio-muted)]">Fecha contabilización</span>
                  <span className="font-mono font-bold text-[var(--studio-ink)]">
                    {preview.postingDateIso}
                  </span>
                </div>
                <div className="rounded-[10px] studio-elevated p-3">
                  <span className="block text-[var(--studio-muted)]">Fecha vencimiento</span>
                  <span className="font-mono font-bold text-[var(--studio-ink)]">
                    {preview.dueDateIso}
                  </span>
                </div>
                <div className="rounded-[10px] studio-elevated p-3">
                  <span className="block text-[var(--studio-muted)]">Glosa contable</span>
                  <span className="font-semibold text-[var(--studio-ink)] truncate block">
                    {preview.memo || 'Asiento preliminar'}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)]">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">#</th>
                      <th className="px-3 py-2 font-semibold">Cuenta Contable</th>
                      <th className="px-3 py-2 font-semibold">Socio / Cuenta</th>
                      <th className="px-3 py-2 font-semibold text-right">
                        Debe ({preview.localCurrency})
                      </th>
                      <th className="px-3 py-2 font-semibold text-right">
                        Haber ({preview.localCurrency})
                      </th>
                      <th className="px-3 py-2 font-semibold text-right">
                        Debe ({preview.systemCurrency})
                      </th>
                      <th className="px-3 py-2 font-semibold text-right">
                        Haber ({preview.systemCurrency})
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--studio-border)]">
                    {preview.lines.map((line) => (
                      <tr key={line.lineId} className="hover:bg-[var(--studio-elevated)]/60">
                        <td className="px-3 py-2 font-mono text-[var(--studio-muted)]">
                          {line.lineId + 1}
                        </td>
                        <td className="px-3 py-2">
                          <GoldenArrowLink
                            code={line.accountCode}
                            label={
                              line.accountName
                                ? `${line.accountCode} · ${line.accountName}`
                                : line.accountCode
                            }
                            entityType="ACCOUNT"
                          />
                        </td>
                        <td className="px-3 py-2">
                          {line.bpCode ? (
                            <GoldenArrowLink code={line.bpCode} entityType="BP" />
                          ) : (
                            <span className="text-[var(--studio-muted)]">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-right tabular-nums text-[var(--studio-ink)]">
                          {line.debitLc}
                        </td>
                        <td className="px-3 py-2 font-mono text-right tabular-nums text-[var(--studio-ink)]">
                          {line.creditLc}
                        </td>
                        <td className="px-3 py-2 font-mono text-right tabular-nums text-[var(--studio-body)]">
                          {line.debitSc}
                        </td>
                        <td className="px-3 py-2 font-mono text-right tabular-nums text-[var(--studio-body)]">
                          {line.creditSc}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-[var(--studio-elevated)] font-mono font-bold text-[var(--studio-ink)]">
                    <tr>
                      <td colSpan={3} className="px-3 py-2.5 text-right">
                        Totales verificados:
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{preview.totalDebitLc}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{preview.totalCreditLc}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{preview.totalDebitSc}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{preview.totalCreditSc}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
