'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Download, Play, RotateCcw } from 'lucide-react';
import { parseParaguayBankStatementCsv } from '@/modules/banking/py-bank-csv-domain';
import type {
  BnkBankStatementDto,
  BnkPaymentWizardRunDto,
} from '@/modules/banking/mod08-shared';
import {
  fmtMod08Num,
  MOD08_BTN_PRIMARY,
  MOD08_BTN_SECONDARY,
  MOD08_INPUT,
  mod08FetchJson,
  Mod08Notice,
  type Mod08OverviewPayload,
} from './mod08-client';

export function Mod08ChecksView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const actReceived = async (checkKey: number) => {
    try {
      setErr(null);
      await mod08FetchJson(`/api/v1/banking/checks/received/${checkKey}/bounce`, {
        method: 'POST',
        body: JSON.stringify({ postingDate: new Date().toISOString().slice(0, 10), reason: 'Sin fondos' }),
      });
      setMsg(`Cheque recibido #${checkKey} marcado BOUNCED y CxC reabierta.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error');
    }
  };

  const actIssued = async (checkKey: number, action: 'PRINT' | 'VOID' | 'REISSUE') => {
    try {
      setErr(null);
      await mod08FetchJson(`/api/v1/banking/checks/issued/${checkKey}`, {
        method: 'POST',
        body: JSON.stringify({ action, postingDate: new Date().toISOString().slice(0, 10) }),
      });
      setMsg(`Acción '${action}' aplicada al cheque emitido #${checkKey}.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error');
    }
  };

  return (
    <div className="space-y-4">
      <Mod08Notice error={err} ok={msg} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
          <h2 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Cheques Recibidos en Cartera</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-2">Nro.</th>
                  <th className="py-2 pr-2">Pago / Pres. (30d)</th>
                  <th className="py-2 pr-2">Estado Legal</th>
                  <th className="py-2 pr-2 text-right">Monto</th>
                  <th className="py-2 text-right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {data.receivedChecks.map((c) => (
                  <tr key={c.checkKey} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-2 font-semibold font-mono">#{c.checkNumber}</td>
                    <td className="py-2 pr-2 font-mono text-[11.5px] tabular-nums">
                      {c.dueDate} · Lim. {c.presentationDeadline ?? c.dueDate}
                    </td>
                    <td className="py-2 pr-2 font-mono text-[11.5px]">
                      {c.status} {c.legalStatus ? `· ${c.legalStatus}` : ''}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">{fmtMod08Num(c.checkSumLc, 0)}</td>
                    <td className="py-2 text-right">
                      {['IN_HAND', 'DEPOSITED', 'DEPOSITED_POSTDATED'].includes(c.status) && (
                        <button type="button" onClick={() => void actReceived(c.checkKey)} className={MOD08_BTN_SECONDARY}>
                          Rechazar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
          <h2 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Cheques Emitidos</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-2">Nro.</th>
                  <th className="py-2 pr-2">Beneficiario</th>
                  <th className="py-2 pr-2">Pres. (30d) / Estado</th>
                  <th className="py-2 pr-2 text-right">Monto</th>
                  <th className="py-2 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {data.issuedChecks.map((c) => (
                  <tr key={c.checkKey} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-2 font-semibold tabular-nums">#{c.checkNumber}</td>
                    <td className="py-2 pr-2">{c.payeeName}</td>
                    <td className="py-2 pr-2 font-mono text-[11.5px] tabular-nums">
                      {c.presentationDeadline ?? c.dueDate} · {c.status}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">{fmtMod08Num(c.checkSumLc, 0)}</td>
                    <td className="py-2 text-right flex justify-end gap-1">
                      {c.status === 'ISSUED' && (
                        <button type="button" onClick={() => void actIssued(c.checkKey, 'PRINT')} className={MOD08_BTN_SECONDARY}>
                          Imprimir
                        </button>
                      )}
                      {(c.status === 'ISSUED' || c.status === 'PRINTED') && (
                        <button type="button" onClick={() => void actIssued(c.checkKey, 'REISSUE')} className={MOD08_BTN_SECONDARY}>
                          <RotateCcw className="w-3 h-3" /> Reemitir
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Mod08WizardView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [runName, setRunName] = useState<string>(`Lote Pagos ${new Date().toISOString().slice(0, 10)}`);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const recommend = async () => {
    try {
      setErr(null);
      const r = await mod08FetchJson<BnkPaymentWizardRunDto>('/api/v1/banking/payment-wizard/recommend', {
        method: 'POST',
        body: JSON.stringify({
          runName,
          direction: 'OUTGOING',
          paymentDate: new Date().toISOString().slice(0, 10),
        }),
      });
      setMsg(`Corrida #${r.runId} recomendada con ${r.totalPaymentOrders} órdenes (${fmtMod08Num(r.totalAmountLc, 0)}).`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error recomendando corrida');
    }
  };

  const execute = async (runId: number) => {
    try {
      setErr(null);
      const r = await mod08FetchJson<{ run: BnkPaymentWizardRunDto }>(`/api/v1/banking/payment-wizard/${runId}/execute`, {
        method: 'POST',
      });
      setMsg(`Corrida #${runId} ejecutada (${r.run.totalPaymentOrders} pagos ISO 20022 generados).`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error ejecutando corrida');
    }
  };

  return (
    <div className="space-y-4">
      <Mod08Notice error={err} ok={msg} />
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[240px]">
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Nombre Corrida Asistente</label>
          <input className={MOD08_INPUT} value={runName} onChange={(e) => setRunName(e.target.value)} />
        </div>
        <button type="button" onClick={() => void recommend()} className={MOD08_BTN_PRIMARY}>
          Generar Recomendación CxP
        </button>
      </div>

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Corridas del Asistente de Pagos</h3>
        {data.wizardRuns.map((w) => (
          <div key={w.runId} className="p-3 rounded-[10px] border border-[var(--studio-border)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold text-[13.5px]">{w.runName}</span>
                <span className="ml-2 text-[12px] text-[var(--studio-muted)]">
                  #{w.runId} · {w.status} · {w.totalPaymentOrders} órdenes · Total {fmtMod08Num(w.totalAmountLc, 0)}
                </span>
              </div>
              <div className="flex gap-2">
                {w.status === 'RECOMMENDED' && (
                  <button type="button" onClick={() => void execute(w.runId)} className={MOD08_BTN_PRIMARY}>
                    <Play className="w-3.5 h-3.5" /> Ejecutar y Generar pain.001 XML
                  </button>
                )}
                {w.status === 'EXECUTED' && (
                  <>
                    <a
                      href={`/api/v1/banking/payment-wizard/${w.runId}/bank-file`}
                      className={MOD08_BTN_SECONDARY}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download className="w-3.5 h-3.5" /> Descargar ISO 20022 XML
                    </a>
                    <a
                      href={`/api/v1/banking/payment-wizard/${w.runId}/bank-file?format=SIPAP_CSV`}
                      className={MOD08_BTN_SECONDARY}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download className="w-3.5 h-3.5" /> Descargar Lote SIPAP/SPI (CSV)
                    </a>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Mod08StatementsView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [houseBankId, setHouseBankId] = useState<number>(data.setup.houseBankAccounts[0]?.houseBankId ?? 1);
  const [rawContent, setRawContent] = useState<string>('date,reference,memo,debit,credit,opCode\n2026-11-20,COM-01,COMISION MANTENIMIENTO,25000,0,BANK_FEE');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const previewLines = parseParaguayBankStatementCsv(rawContent);

  const handleFileUpload = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawContent(reader.result);
        setMsg(`Archivo "${file.name}" cargado. Revisá las líneas detectadas y confirmá la importación.`);
        setErr(null);
      }
    };
    reader.readAsText(file);
  };

  const doImportCsvPy = async () => {
    try {
      setErr(null);
      const res = await mod08FetchJson<{ statement: BnkBankStatementDto; parsedLinesCount: number }>(
        '/api/v1/banking/statements/import-csv',
        {
          method: 'POST',
          body: JSON.stringify({
            houseBankId,
            statementDate: new Date().toISOString().slice(0, 10),
            csvText: rawContent,
          }),
        }
      );
      setMsg(
        `Extracto CSV PY #${res.statement.statementNum} importado con ${res.parsedLinesCount} movimientos.`
      );
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error importando CSV paraguayo');
    }
  };

  const doImport = async () => {
    try {
      setErr(null);
      const st = await mod08FetchJson<BnkBankStatementDto>('/api/v1/banking/statements/import', {
        method: 'POST',
        body: JSON.stringify({
          houseBankId,
          statementDate: new Date().toISOString().slice(0, 10),
          fileFormat: 'CSV',
          rawContent,
        }),
      });
      setMsg(`Extracto #${st.statementNum} importado con ${st.lines.length} líneas.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error importando extracto');
    }
  };

  const finalize = async (statementId: number) => {
    try {
      setErr(null);
      const st = await mod08FetchJson<BnkBankStatementDto>(`/api/v1/banking/statements/${statementId}/finalize`, {
        method: 'POST',
      });
      setMsg(`Extracto #${st.statementNum} finalizado. Saldo final: ${fmtMod08Num(st.endingBalanceDoc, 0)}.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error finalizando extracto');
    }
  };

  return (
    <div className="space-y-4">
      <Mod08Notice error={err} ok={msg} />
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Cuenta Bancaria</label>
            <select className={MOD08_INPUT} value={houseBankId} onChange={(e) => setHouseBankId(Number(e.target.value))}>
              {data.setup.houseBankAccounts.map((h) => (
                <option key={h.houseBankId} value={h.houseBankId}>
                  {h.accountName}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Contenido CSV / MT940 (Deduplicación SHA-256)</label>
            <textarea rows={3} className={MOD08_INPUT} value={rawContent} onChange={(e) => setRawContent(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void doImportCsvPy()} className={MOD08_BTN_PRIMARY}>
            Importar Extracto CSV PY ({previewLines.length})
          </button>
          <button type="button" onClick={() => void doImport()} className={MOD08_BTN_SECONDARY}>
            Importar y Auto-Emparejar Extracto
          </button>
          <label className={`${MOD08_BTN_SECONDARY} cursor-pointer`}>
            <span>Subir archivo .CSV</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleFileUpload}
            />
          </label>
        </div>
        {previewLines.length > 0 && (
          <div className="text-[12px] text-[var(--studio-muted)] tabular-nums">
            Vista previa PY detectada: {previewLines.length} línea(s) válida(s) (primer movimiento:{' '}
            {previewLines[0].date} · {previewLines[0].memo}).
          </div>
        )}
      </div>

      {data.statements.map((st) => (
        <div key={st.statementId} className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
          <div className="flex items-center justify-between">
            <div className="font-bold text-[13.5px]">
              Extracto #{st.statementNum} ({st.fileFormat}) — {st.status}
            </div>
            {st.status === 'DRAFT' && (
              <button type="button" onClick={() => void finalize(st.statementId)} className={MOD08_BTN_PRIMARY}>
                Finalizar y Contabilizar BSP
              </button>
            )}
          </div>
          <div className="text-[12px] text-[var(--studio-muted)]">
            Saldo Inicial {fmtMod08Num(st.startingBalanceDoc, 0)} → Final {fmtMod08Num(st.endingBalanceDoc, 0)} · {st.lines.length} líneas
          </div>
        </div>
      ))}
    </div>
  );
}

export function Mod08ExternalReconAndBoeView({
  mode,
  data,
  reload,
}: {
  mode: 'recon' | 'boe' | 'vouchers' | 'reports';
  data: Mod08OverviewPayload;
  reload: () => Promise<void>;
}) {
  const [level, setLevel] = useState<number>(5);
  const [forecast, setForecast] = useState<Record<string, unknown> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadForecast = useCallback(async (lv: number) => {
    const res = await mod08FetchJson<Record<string, unknown>>(
      `/api/v1/banking/reports?type=cash-flow-forecast&securityLevel=${lv}`
    );
    setForecast(res);
  }, []);

  useEffect(() => {
    if (mode === 'reports') {
      void loadForecast(level);
    }
  }, [mode, level, loadForecast]);

  if (mode === 'vouchers') {
    return (
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2">Vouchers de tarjeta</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Tarjeta</th>
                <th className="py-2 pr-3">Últ. 4</th>
                <th className="py-2 pr-3">Voucher</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 text-right">Monto</th>
              </tr>
            </thead>
            <tbody>
              {data.vouchers.map((v) => (
                <tr key={v.voucherId} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold">{v.creditCardName}</td>
                  <td className="py-2 pr-3 font-mono">**** {v.cardLast4 ?? '0000'}</td>
                  <td className="py-2 pr-3">{v.voucherNumber}</td>
                  <td className="py-2 pr-3">{v.status}</td>
                  <td className="py-2 text-right tabular-nums">{fmtMod08Num(v.voucherSumLc, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'recon') {
    return (
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <Mod08Notice error={null} ok={msg} />
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Conciliación bancaria</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Nro. Concil</th>
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3 text-right">Total Conciliado</th>
                <th className="py-2 text-right">Estado</th>
              </tr>
            </thead>
            <tbody>
              {data.externalRecons.map((r) => (
                <tr key={r.extReconNum} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold">REC-{r.extReconNum}</td>
                  <td className="py-2 pr-3">{r.reconDate}</td>
                  <td className="py-2 pr-3">{r.reconType}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod08Num(r.totalReconciledDoc, 0)}</td>
                  <td className="py-2 text-right">
                    {r.isCancelled ? (
                      'Cancelada'
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await mod08FetchJson(`/api/v1/banking/external-reconciliations/${r.extReconNum}/cancel`, {
                            method: 'POST',
                          });
                          setMsg(`Conciliación #${r.extReconNum} revertida.`);
                          await reload();
                        }}
                        className={MOD08_BTN_SECONDARY}
                      >
                        Cancelar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'boe') {
    return (
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2">Letras de cambio</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Letra</th>
                <th className="py-2 pr-3">Dirección</th>
                <th className="py-2 pr-3">Socio</th>
                <th className="py-2 pr-3">Vence</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 text-right">Importe</th>
              </tr>
            </thead>
            <tbody>
              {data.billsOfExchange.map((b) => (
                <tr key={b.boeKey} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold">BOE-{b.boeNum}</td>
                  <td className="py-2 pr-3">{b.direction}</td>
                  <td className="py-2 pr-3">{b.bpName ?? '-'}</td>
                  <td className="py-2 pr-3 tabular-nums">{b.dueDate}</td>
                  <td className="py-2 pr-3">{b.status}</td>
                  <td className="py-2 text-right tabular-nums">{fmtMod08Num(b.amountLc, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const rows = Array.isArray(forecast?.rows)
    ? (forecast!.rows as Array<{ level: number; source: string; inflowLc: string; outflowLc: string }>)
    : [];

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Flujo de caja</h2>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[var(--studio-muted)]">Nivel Seguridad (1..7):</span>
          <select className={MOD08_INPUT} value={level} onChange={(e) => setLevel(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 7].map((l) => (
              <option key={l} value={l}>
                Nivel {l}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Nivel</th>
              <th className="py-2 pr-3">Origen de Liquidez</th>
              <th className="py-2 pr-3 text-right">Entradas Proyectadas</th>
              <th className="py-2 text-right">Salidas Proyectadas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.level} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-semibold">N{r.level}</td>
                <td className="py-2 pr-3">{r.source}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{fmtMod08Num(r.inflowLc, 0)}</td>
                <td className="py-2 text-right tabular-nums">{fmtMod08Num(r.outflowLc, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {forecast?.netProjectedLiquidityLc !== undefined && (
        <div className="text-right text-[14px] font-bold tabular-nums text-[var(--studio-ink)]">
          Liquidez Neta Proyectada: Gs. {fmtMod08Num(String(forecast.netProjectedLiquidityLc), 0)}
        </div>
      )}
    </div>
  );
}
