'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Calculator,
  CheckSquare,
  Download,
  FileText,
  Play,
  Printer,
  Sliders,
} from 'lucide-react';
import { GoldenArrowLink } from '@/components/erp/core';
import {
  MOD02_BTN_PRIMARY,
  MOD02_BTN_SECONDARY,
  MOD02_INPUT,
  Mod02Notice,
  mod02FetchJson,
} from './mod02-client';

export function Mod02ReconciliationsScreen() {
  const [recs, setRecs] = useState<Array<{ recon_num: number; entity_type: string; recon_date: string; total_reconciled_lc: string; is_cancelled: boolean }>>([]);
  const [openLines, setOpenLines] = useState<Array<{ trans_id: number; line_id: number; account_code: string; account_name: string; bal_due_debit_lc: string; bal_due_credit_lc: string }>>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [autoAdjust, setAutoAdjust] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<{ reconciliations: typeof recs; openGlLines: typeof openLines }>('/api/v1/finance/reconciliations/gl');
      setRecs(res.reconciliations);
      setOpenLines(res.openGlLines);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando reconciliaciones');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleReconcile = async () => {
    setError(null);
    setOk(null);
    try {
      const chosen = openLines.filter((l) => selectedKeys.includes(`${l.trans_id}:${l.line_id}`));
      const res = await mod02FetchJson<{ reconNum: number; totalReconciledLc: string }>(
        '/api/v1/finance/reconciliations/gl',
        {
          method: 'POST',
          body: JSON.stringify({
            entityType: 'GL',
            reconDate: '2026-06-30',
            autoAdjustDiff: autoAdjust,
            lines: chosen.map((l) => ({
              transId: l.trans_id,
              lineId: l.line_id,
              amountToReconcileLc: Number(l.bal_due_debit_lc) > 0 ? l.bal_due_debit_lc : l.bal_due_credit_lc,
            })),
          }),
        }
      );
      setSelectedKeys([]);
      setOk(`Reconciliación interna #${res.reconNum} completada (${res.totalReconciledLc} LC).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error reconciliando líneas');
    }
  };

  const handleCancel = async (reconNum: number) => {
    setError(null);
    setOk(null);
    try {
      await mod02FetchJson(`/api/v1/finance/reconciliations/${reconNum}/cancel`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setOk(`Reconciliación #${reconNum} cancelada y saldos restaurados.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cancelando reconciliación');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-[#556D10]" />
            <span>Partidas abiertas ({openLines.length})</span>
          </h2>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-[12.5px] cursor-pointer">
              <input type="checkbox" checked={autoAdjust} onChange={(e) => setAutoAdjust(e.target.checked)} />
              <span>Ajuste FX automático</span>
            </label>
            <button type="button" onClick={handleReconcile} className={MOD02_BTN_PRIMARY}>Reconciliar selección</button>
          </div>
        </div>
        <div className="overflow-x-auto max-h-64">
          <table className="w-full text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-2">Sel.</th>
                <th className="py-2 pr-3">Asiento</th>
                <th className="py-2 pr-3">Cuenta</th>
                <th className="py-2 pr-3 text-right">Saldo Debe LC</th>
                <th className="py-2 text-right">Saldo Haber LC</th>
              </tr>
            </thead>
            <tbody>
              {openLines.slice(0, 20).map((l) => {
                const k = `${l.trans_id}:${l.line_id}`;
                return (
                  <tr key={k} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-2"><input type="checkbox" checked={selectedKeys.includes(k)} onChange={() => toggle(k)} /></td>
                    <td className="py-2 pr-3 font-mono">JDT-{l.trans_id}:{l.line_id}</td>
                    <td className="py-2 pr-3 font-mono">{l.account_code} — {l.account_name}</td>
                    <td className="py-2 pr-3 font-mono text-right">{l.bal_due_debit_lc}</td>
                    <td className="py-2 font-mono text-right">{l.bal_due_credit_lc}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="studio-card rounded-[14px] p-5">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2">Historial de reconciliaciones</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Recon #</th>
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3 text-right">Importe Reconciliado</th>
                <th className="py-2 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {recs.map((r) => (
                <tr key={r.recon_num} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 font-mono font-bold">ITR-{r.recon_num}</td>
                  <td className="py-2 pr-3 font-mono">{String(r.recon_date).slice(0, 10)}</td>
                  <td className="py-2 pr-3 font-mono text-right">{r.total_reconciled_lc}</td>
                  <td className="py-2 text-right">
                    {r.is_cancelled ? (
                      <span className="text-[12px] text-[var(--studio-muted)]">Cancelada</span>
                    ) : (
                      <button type="button" onClick={() => handleCancel(r.recon_num)} className={MOD02_BTN_SECONDARY}>Cancelar</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function Mod02FxDifferencesScreen() {
  const [executionDate, setExecutionDate] = useState('2026-11-30');
  const [autoStornoDate, setAutoStornoDate] = useState('2026-12-01');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [adjustments, setAdjustments] = useState<Array<{ accountCode: string; fcCurrency: string; openFc: string; historicalLc: string; revaluedLc: string; diffLc: string; transId?: number }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const run = async (dryRun: boolean) => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ adjustments: typeof adjustments }>(
        '/api/v1/finance/valuation/exchange-rate-differences',
        {
          method: 'POST',
          body: JSON.stringify({
            executionDate,
            currencyCode,
            autoStornoDate: autoStornoDate || null,
            dryRun,
          }),
        }
      );
      setAdjustments(res.adjustments);
      setOk(dryRun ? `Simulación NIC 21: ${res.adjustments.length} cuenta(s) con diferencia.` : `Diferencias FX contabilizadas (${res.adjustments.length} ajustes).`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando diferencias FX');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Fecha de valuación</span>
          <input type="date" value={executionDate} onChange={(e) => setExecutionDate(e.target.value)} className={MOD02_INPUT} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Moneda extranjera</span>
          <input value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())} className={MOD02_INPUT} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Fecha reversión automática</span>
          <input type="date" value={autoStornoDate} onChange={(e) => setAutoStornoDate(e.target.value)} className={MOD02_INPUT} />
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={() => run(true)} className={MOD02_BTN_SECONDARY}>Simular NIC 21</button>
          <button type="button" onClick={() => run(false)} className={MOD02_BTN_PRIMARY}>Contabilizar</button>
        </div>
      </div>
      {adjustments.length > 0 && (
        <div className="studio-card rounded-[14px] p-5 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Cuenta</th>
                <th className="py-2 pr-3 text-right">Saldo ME</th>
                <th className="py-2 pr-3 text-right">Histórico LC</th>
                <th className="py-2 pr-3 text-right">Revaluado LC</th>
                <th className="py-2 text-right">Diferencia LC</th>
              </tr>
            </thead>
            <tbody>
              {adjustments.map((a, i) => (
                <tr key={i} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 font-mono font-bold">{a.accountCode}</td>
                  <td className="py-2 pr-3 font-mono text-right">{a.openFc} {a.fcCurrency}</td>
                  <td className="py-2 pr-3 font-mono text-right">{a.historicalLc}</td>
                  <td className="py-2 pr-3 font-mono text-right">{a.revaluedLc}</td>
                  <td className="py-2 font-mono font-bold text-right">{a.diffLc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function Mod02ConversionDifferencesScreen() {
  const [executionDate, setExecutionDate] = useState('2026-11-30');
  const [adjustments, setAdjustments] = useState<Array<{ accountCode: string; diffSc: string; transId?: number }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const run = async (dryRun: boolean) => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ adjustments: typeof adjustments }>(
        '/api/v1/finance/valuation/conversion-differences',
        { method: 'POST', body: JSON.stringify({ executionDate, dryRun }) }
      );
      setAdjustments(res.adjustments);
      setOk(`Ajuste Moneda Sistema (SC): ${res.adjustments.length} cuenta(s) evaluadas.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando conversión SC');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 flex flex-wrap gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Fecha de cierre</span>
          <input type="date" value={executionDate} onChange={(e) => setExecutionDate(e.target.value)} className={`${MOD02_INPUT} w-48`} />
        </label>
        <button type="button" onClick={() => run(true)} className={MOD02_BTN_SECONDARY}>Simular ajuste SC</button>
        <button type="button" onClick={() => run(false)} className={MOD02_BTN_PRIMARY}>
          <ArrowLeftRight className="w-4 h-4" />
          <span>Contabilizar diferencias SC</span>
        </button>
      </div>
      {adjustments.length > 0 && (
        <div className="studio-card rounded-[14px] p-5">
          <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
            {adjustments.map((a, i) => (
              <li key={i} className="py-2 flex justify-between font-mono">
                <span>{a.accountCode}</span>
                <span>Diferencia SC: {a.diffSc}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Mod02PeriodClosingScreen() {
  const [periodFrom, setPeriodFrom] = useState('2026-01-01');
  const [periodTo, setPeriodTo] = useState('2026-12-31');
  const [postingDate, setPostingDate] = useState('2026-12-31');
  const [applyLegalReserve5Pct, setApplyLegalReserve5Pct] = useState(true);
  const [result, setResult] = useState<{
    closedAccountsCount: number;
    netIncomeLc: string;
    netIncomeSc: string;
    legalReserveAllocatedLc?: string;
    retainedEarningsAllocatedLc?: string;
    transferTransId: number | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const runClosing = async (dryRun: boolean) => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<NonNullable<typeof result>>('/api/v1/finance/period-end-closing', {
        method: 'POST',
        body: JSON.stringify({
          periodFrom,
          periodTo,
          postingDate,
          applyLegalReserve5Pct,
          dryRun,
        }),
      });
      setResult(res);
      setOk(dryRun ? `Simulación: ${res.closedAccountsCount} cuentas de resultados a cerrar.` : `Cierre de período contable ejecutado correctamente.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando cierre');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Desde fecha</span>
            <input type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} className={MOD02_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Hasta fecha</span>
            <input type="date" value={periodTo} onChange={(e) => setPeriodTo(e.target.value)} className={MOD02_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Fecha asiento cierre</span>
            <input type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className={MOD02_INPUT} />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={() => runClosing(true)} className={MOD02_BTN_SECONDARY}>Previsualizar</button>
            <button type="button" onClick={() => runClosing(false)} className={MOD02_BTN_PRIMARY}>Ejecutar Cierre</button>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--studio-body)] cursor-pointer">
          <input
            type="checkbox"
            checked={applyLegalReserve5Pct}
            onChange={(e) => setApplyLegalReserve5Pct(e.target.checked)}
            className="rounded border-[var(--studio-border)]"
          />
          <span>Aplicar Reserva Legal 5% (Art. 91 Ley N.° 1.034/83, tope 20% del Capital Social)</span>
        </label>
      </div>
      {result && (
        <div className="studio-card rounded-[14px] p-5 space-y-1.5 text-[13px]">
          <p><strong>Cuentas de Resultados cerradas:</strong> <span className="tabular-nums">{result.closedAccountsCount}</span></p>
          <p className="font-mono tabular-nums"><strong>Resultado Neto LC:</strong> {result.netIncomeLc} · <strong>SC:</strong> {result.netIncomeSc}</p>
          {result.legalReserveAllocatedLc !== undefined && (
            <p className="font-mono tabular-nums">
              <strong>Reserva Legal 5% asignada (3.1.02.001):</strong> Gs. {Number(result.legalReserveAllocatedLc).toLocaleString('es-PY')} ·{' '}
              <strong>Resultados Acumulados (3.2.01.001):</strong> Gs. {Number(result.retainedEarningsAllocatedLc ?? 0).toLocaleString('es-PY')}
            </p>
          )}
          {result.transferTransId && (
            <p><GoldenArrowLink code={`JDT-${result.transferTransId}`} label={`Asiento traslado #${result.transferTransId}`} entityType="DOCUMENT" /></p>
          )}
        </div>
      )}
    </div>
  );
}

export function Mod02CostAccountingScreen() {
  const [tab, setTab] = useState<'DIMS' | 'CENTERS' | 'RULES' | 'REPORT'>('DIMS');
  const [overview, setOverview] = useState<{
    dimensions: Array<{ dim_code: number; dim_name: string; is_active: boolean }>;
    costCenters: Array<{ cost_center_id: number; dim_code: number; code: string; name: string }>;
    distributionRules: Array<{ rule_id: number; dim_code: number; rule_code: string; description: string; is_direct: boolean }>;
  }>({ dimensions: [], costCenters: [], distributionRules: [] });
  const [ccCode, setCcCode] = useState('PROD');
  const [ccName, setCcName] = useState('Planta Producción');
  const [reportRows, setReportRows] = useState<Array<{ costCenterCode: string; costCenterName: string; netExpenseLc: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<typeof overview>('/api/v1/finance/cost-accounting/dimensions');
      setOverview(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando contabilidad de costos');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateCenter = async () => {
    setError(null);
    setOk(null);
    try {
      await mod02FetchJson('/api/v1/finance/cost-accounting/cost-centers', {
        method: 'POST',
        body: JSON.stringify({ dimCode: 1, code: ccCode, name: ccName }),
      });
      setOk(`Centro de costo '${ccCode}' y su norma directa creados.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando centro de costo');
    }
  };

  const handleLoadReport = async () => {
    setError(null);
    try {
      const res = await mod02FetchJson<{ rows: typeof reportRows }>('/api/v1/finance/reports/cost-center', {
        method: 'POST',
        body: JSON.stringify({ dimCode: 1, fromDate: '2026-01-01', toDate: '2026-12-31' }),
      });
      setReportRows(res.rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error generando informe de costos');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => setTab('DIMS')} className={tab === 'DIMS' ? MOD02_BTN_PRIMARY : MOD02_BTN_SECONDARY}>5 Dimensiones</button>
        <button type="button" onClick={() => setTab('CENTERS')} className={tab === 'CENTERS' ? MOD02_BTN_PRIMARY : MOD02_BTN_SECONDARY}>Centros de Costo</button>
        <button type="button" onClick={() => setTab('RULES')} className={tab === 'RULES' ? MOD02_BTN_PRIMARY : MOD02_BTN_SECONDARY}>Normas de Reparto</button>
        <button type="button" onClick={() => { setTab('REPORT'); handleLoadReport(); }} className={tab === 'REPORT' ? MOD02_BTN_PRIMARY : MOD02_BTN_SECONDARY}>Informe Centros de Costo</button>
      </div>

      {tab === 'DIMS' && (
        <div className="studio-card rounded-[14px] p-5">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#556D10]" />
            <span>Dimensiones de costo</span>
          </h2>
          <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
            {overview.dimensions.map((d) => (
              <li key={d.dim_code} className="py-2 flex justify-between">
                <span className="font-mono font-bold">Dimensión {d.dim_code}</span>
                <span>{d.dim_name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'CENTERS' && (
        <div className="studio-card rounded-[14px] p-5 space-y-4">
          <div className="flex flex-wrap gap-2 items-end">
            <input aria-label="Código del centro de costo" value={ccCode} onChange={(e) => setCcCode(e.target.value)} className={`${MOD02_INPUT} w-36`} />
            <input aria-label="Nombre del centro de costo" value={ccName} onChange={(e) => setCcName(e.target.value)} className={`${MOD02_INPUT} w-64`} />
            <button type="button" onClick={handleCreateCenter} className={MOD02_BTN_PRIMARY}>Crear Centro de Costo</button>
          </div>
          <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
            {overview.costCenters.map((c) => (
              <li key={c.cost_center_id} className="py-2 flex justify-between">
                <span className="font-mono font-bold">Dim {c.dim_code} · {c.code}</span>
                <span>{c.name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'RULES' && (
        <div className="studio-card rounded-[14px] p-5">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Norma</th>
                  <th className="py-2 pr-3">Descripción</th>
                  <th className="py-2">Tipo</th>
                </tr>
              </thead>
              <tbody>
                {overview.distributionRules.map((r) => (
                  <tr key={r.rule_id} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 font-mono font-bold">{r.rule_code}</td>
                    <td className="py-2 pr-3">{r.description}</td>
                    <td className="py-2">{r.is_direct ? 'Directa 1:1' : 'Porcentual con historial'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'REPORT' && (
        <div className="studio-card rounded-[14px] p-5">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Centro de Costo</th>
                  <th className="py-2 pr-3">Nombre</th>
                  <th className="py-2 text-right">Resultado Neto LC</th>
                </tr>
              </thead>
              <tbody>
                {reportRows.map((r) => (
                  <tr key={r.costCenterCode} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 font-mono font-bold">{r.costCenterCode}</td>
                    <td className="py-2 pr-3">{r.costCenterName}</td>
                    <td className="py-2 font-mono text-right">{r.netExpenseLc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export function Mod02BudgetsScreen() {
  const [data, setData] = useState<{
    scenarios: Array<{ scenario_id: number; name: string; fiscal_year: number; is_main_scenario: boolean }>;
    budgets: Array<{ budget_id: number; account_code: string; account_name: string; annual_debit_lc: string }>;
  }>({ scenarios: [], budgets: [] });
  const [accountCode, setAccountCode] = useState('6.1.01.001');
  const [annualDebitLc, setAnnualDebitLc] = useState('60000000');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<typeof data>('/api/v1/finance/budgets');
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando presupuestos');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async () => {
    setError(null);
    setOk(null);
    try {
      const scId = data.scenarios[0]?.scenario_id;
      if (!scId) throw new Error('Debe existir un escenario presupuestario.');
      await mod02FetchJson('/api/v1/finance/budgets', {
        method: 'PUT',
        body: JSON.stringify({ scenarioId: scId, accountCode, annualDebitLc }),
      });
      setOk(`Presupuesto anual distribuido en 12 meses para ${accountCode}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando presupuesto');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Cuenta presupuestable</span>
          <input value={accountCode} onChange={(e) => setAccountCode(e.target.value)} className={MOD02_INPUT} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Presupuesto Anual LC</span>
          <input value={annualDebitLc} onChange={(e) => setAnnualDebitLc(e.target.value)} className={MOD02_INPUT} />
        </label>
        <button type="button" onClick={handleSave} className={MOD02_BTN_PRIMARY}>
          <Calculator className="w-4 h-4" />
          <span>Definir y distribuir</span>
        </button>
      </div>
      <div className="studio-card rounded-[14px] p-5">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2">Presupuestos definidos ({data.budgets.length})</h2>
        <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
          {data.budgets.map((b) => (
            <li key={b.budget_id} className="py-2 flex justify-between font-mono">
              <span>{b.account_code} — {b.account_name}</span>
              <span className="font-bold">{b.annual_debit_lc}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function Mod02ReportTemplatesScreen() {
  const [templates, setTemplates] = useState<Array<{ template_id: number; report_type: string; name: string }>>([]);
  const [name, setName] = useState('Balance Estándar NIIF');
  const [reportType, setReportType] = useState<'BALANCE_SHEET' | 'PROFIT_AND_LOSS'>('BALANCE_SHEET');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<{ templates: typeof templates }>('/api/v1/finance/report-templates');
      setTemplates(res.templates);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando modelos');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async () => {
    setError(null);
    setOk(null);
    try {
      await mod02FetchJson('/api/v1/finance/report-templates', {
        method: 'POST',
        body: JSON.stringify({
          reportType,
          name,
          nodes: [
            { nodeCode: 'ACT', title: 'Activo Total', nodeType: 'TITLE', sortOrder: 1 },
            { nodeCode: 'PAS', title: 'Pasivo + Patrimonio', nodeType: 'TITLE', sortOrder: 2 },
          ],
        }),
      });
      setOk(`Modelo de informe '${name}' creado.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando modelo');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 flex flex-wrap gap-3 items-end">
        <select aria-label="Tipo de modelo financiero" value={reportType} onChange={(e) => setReportType(e.target.value as 'BALANCE_SHEET' | 'PROFIT_AND_LOSS')} className={`${MOD02_INPUT} w-52`}>
          <option value="BALANCE_SHEET">BALANCE_SHEET</option>
          <option value="PROFIT_AND_LOSS">PROFIT_AND_LOSS</option>
        </select>
        <input aria-label="Nombre del modelo de reporte" value={name} onChange={(e) => setName(e.target.value)} className={`${MOD02_INPUT} w-64`} />
        <button type="button" onClick={handleCreate} className={MOD02_BTN_PRIMARY}>
          <FileText className="w-4 h-4" />
          <span>Guardar modelo</span>
        </button>
      </div>
      <div className="studio-card rounded-[14px] p-5">
        <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
          {templates.map((t) => (
            <li key={t.template_id} className="py-2 flex justify-between">
              <span className="font-bold">{t.name}</span>
              <span className="font-mono text-[var(--studio-muted)]">{t.report_type}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function Mod02FinancialReportsScreen() {
  const [reportType, setReportType] = useState<
    | 'trial-balance'
    | 'balance-sheet'
    | 'profit-loss'
    | 'equity-changes'
    | 'cash-flow'
    | 'diario-legal'
    | 'general-ledger'
    | 'libro-inventario'
    | 'obligacion-948'
    | 'fiscal-reconciliation'
    | 'consolidation'
  >('trial-balance');
  const [fromDate, setFromDate] = useState('2026-01-01');
  const [toDate, setToDate] = useState('2026-12-31');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [summary, setSummary] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const runReport = useCallback(
    async (type: typeof reportType) => {
      setError(null);
      try {
        const res = await mod02FetchJson<{
          rows: Array<Record<string, unknown>>;
          summary: Record<string, string>;
        }>(`/api/v1/finance/reports/${type}`, {
          method: 'POST',
          body: JSON.stringify({ fromDate, toDate }),
        });
        setRows(res.rows);
        setSummary(res.summary);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Error generando informe');
      }
    },
    [fromDate, toDate]
  );

  useEffect(() => {
    void runReport(reportType);
  }, [reportType, runReport]);

  const fmtRep = (val: unknown): string => {
    if (val === '***') return '***';
    const n = Number(val ?? 0);
    if (!Number.isFinite(n)) return String(val ?? '0');
    return n.toLocaleString('es-PY', { maximumFractionDigits: 2 });
  };

  const exportCsv = () => {
    const header = ['CUENTA', 'DESCRIPCION', 'SALDO_INICIAL', 'DEBE_LC', 'HABER_LC', 'SALDO_NETO'].join(';');
    const lines = rows.map((r) =>
      [
        `"${String(r.accountCode ?? r.account_code ?? '')}"`,
        `"${String(r.name ?? r.account_name ?? r.memo ?? '').replace(/"/g, '""')}"`,
        String(r.openingBalanceLc ?? '0'),
        String(r.totalDebitLc ?? r.debit_lc ?? '0'),
        String(r.totalCreditLc ?? r.credit_lc ?? '0'),
        String(r.netLc ?? r.credit_lc ?? '0'),
      ].join(';')
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `informe-${reportType}-${fromDate}-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportJson948 = () => {
    const payload = {
      reportType,
      fromDate,
      toDate,
      summary,
      rows,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dnit-obligacion-948-${fromDate}-${toDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={null} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['trial-balance', 'Sumas y Saldos'],
              ['balance-sheet', 'Balance General'],
              ['profit-loss', 'Estado de Resultados'],
              ['equity-changes', 'EEPN (Patrimonio Neto)'],
              ['cash-flow', 'Flujo de Efectivo (NIC 7)'],
              ['diario-legal', 'Libro Diario Legal'],
              ['general-ledger', 'Libro Mayor'],
              ['libro-inventario', 'Libro Inventario'],
              ['obligacion-948', 'Obligación 948 DNIT'],
              ['fiscal-reconciliation', 'Conciliación Fiscal'],
              ['consolidation', 'Consolidación y Trazabilidad'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setReportType(key)}
              className={reportType === key ? MOD02_BTN_PRIMARY : MOD02_BTN_SECONDARY}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Fecha desde"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className={`${MOD02_INPUT} w-36`}
          />
          <input
            type="date"
            aria-label="Fecha hasta"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className={`${MOD02_INPUT} w-36`}
          />
          <button type="button" onClick={() => void runReport(reportType)} className={MOD02_BTN_SECONDARY}>
            <Play className="w-3.5 h-3.5" />
            <span>Recalcular</span>
          </button>
          <button type="button" onClick={exportCsv} className={MOD02_BTN_SECONDARY}>
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          {reportType === 'obligacion-948' && (
            <button type="button" onClick={exportJson948} className={MOD02_BTN_SECONDARY}>
              <Download className="w-3.5 h-3.5" />
              <span>JSON 948</span>
            </button>
          )}
          <button type="button" onClick={() => window.print()} className={MOD02_BTN_SECONDARY}>
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      <div className="studio-card rounded-[14px] p-5 overflow-x-auto space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <span className="font-bold flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-[#556D10]" /> Resultado Financiero ({fromDate} a {toDate})
          </span>
          <span className="font-mono tabular-nums text-[var(--studio-muted)]">
            {reportType === 'consolidation'
              ? `Operaciones=${summary.totalOperationalCount ?? 0} · Enlazadas=${summary.linkedCount ?? 0} · Sin Asiento=${summary.unlinkedCount ?? 0}`
              : reportType === 'balance-sheet' && summary.assetsTotalLc
                ? `Activo=${fmtRep(summary.assetsTotalLc)} (Cte ${fmtRep(summary.currentAssetsTotalLc)} / No Cte ${fmtRep(summary.nonCurrentAssetsTotalLc)}) · P+PN=${fmtRep(summary.liabilitiesPlusEquityLc)} · ${summary.equationBalanced === 'true' ? 'Cuadrada' : 'Revisar'}`
                : reportType === 'equity-changes' && summary.closingEquityLc
                  ? `PN Inicial=${fmtRep(summary.openingEquityLc)} · Variación=${fmtRep(summary.periodNetVariationLc)} · PN Cierre=${fmtRep(summary.closingEquityLc)} · ${summary.reconciled === 'true' ? 'Cuadrado' : 'Revisar'}`
                  : reportType === 'libro-inventario' && summary.assetsTotalLc
                    ? `Activo=${fmtRep(summary.assetsTotalLc)} · Existencias=${fmtRep(summary.inventoryValuationLc)} · Activos Fijos=${fmtRep(summary.fixedAssetsNbvLc)}`
                    : reportType === 'obligacion-948' && summary.checksumSha256
                      ? `Balance=${summary.balanceBalanced === 'true' ? 'OK' : 'Revisar'} · EEPN=${summary.eepnReconciled === 'true' ? 'OK' : 'Revisar'} · Flujo=${summary.cashFlowReconciled === 'true' ? 'OK' : 'Revisar'} · Hash=${summary.checksumSha256.slice(0, 12)}`
                      : reportType === 'fiscal-reconciliation' && summary.reconciliationStatus
                        ? `Estado=${summary.reconciliationStatus} · Delta SIFEN/RG90=${fmtRep(summary.deltaSifenVsRg90SalesLc)} · Delta IVA Déb=${fmtRep(summary.deltaRg90VsGlIvaDebitLc)} · Delta IVA Créd=${fmtRep(summary.deltaRg90VsGlIvaCreditLc)}`
                        : reportType === 'cash-flow' && summary.endingCashLc
                          ? `Inicio=${fmtRep(summary.openingCashLc)} · Oper=${fmtRep(summary.operatingNetLc)} · Inv=${fmtRep(summary.investingNetLc)} · Fin=${fmtRep(summary.financingNetLc)} · Cierre=${fmtRep(summary.endingCashLc)}`
                          : reportType === 'profit-loss' && summary.netIncomeBeforeTaxLc
                            ? `Ingresos=${fmtRep(summary.grossRevenueLc)} · Resultado=${fmtRep(summary.netIncomeBeforeTaxLc)} · No Ded GL=${fmtRep(summary.nonDeductibleExpensesGlLc ?? '0')} · IRE Est. 10%=${fmtRep(summary.estimatedIre10Lc)}`
                            : summary.totalDebitLc
                              ? `Debe=${fmtRep(summary.totalDebitLc)} · Haber=${fmtRep(summary.totalCreditLc)} · Resultado=${fmtRep(summary.netResultLc ?? '0')}`
                              : `Movimientos: ${summary.lineCount ?? 0}`}
          </span>
        </div>

        {reportType === 'consolidation' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                <div className="text-[11px] font-semibold text-[var(--studio-muted)]">Partida Doble</div>
                <div className="text-[15px] font-bold text-[var(--studio-ink)]">
                  {summary.doubleEntryBalanced === 'true' ? 'Cuadrada (Debe = Haber)' : 'Revisar diferencia'}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                  Debe Gs. {fmtRep(summary.totalDebitLc)}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                <div className="text-[11px] font-semibold text-[var(--studio-muted)]">Ecuación Patrimonial</div>
                <div className="text-[15px] font-bold text-[var(--studio-ink)]">
                  {summary.balanceEquationBalanced === 'true' ? 'Cuadrada (A = P + PN)' : 'Revisar diferencia'}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                  Activo Gs. {fmtRep(summary.assetsTotalLc)}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                <div className="text-[11px] font-semibold text-[var(--studio-muted)]">Saldo Cuentas de Caja</div>
                <div className="text-[15px] font-bold tabular-nums text-[var(--studio-ink)]">
                  Gs. {fmtRep(summary.cashAccountsBalanceLc)}
                </div>
                <div className="text-[11px] text-[var(--studio-muted)]">Caja, Bancos, Cheques y Tránsito</div>
              </div>
              <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                <div className="text-[11px] font-semibold text-[var(--studio-muted)]">Trazabilidad PDV y Ventas</div>
                <div className="text-[15px] font-bold tabular-nums text-[var(--studio-ink)]">
                  {summary.unlinkedCount === '0' ? '100% enlazada' : `${summary.unlinkedCount ?? 0} sin asiento`}
                </div>
                <div className="text-[11px] tabular-nums text-[var(--studio-muted)]">
                  {summary.linkedCount ?? 0} de {summary.totalOperationalCount ?? 0} operaciones
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                    <th className="py-2 pr-3">Origen</th>
                    <th className="py-2 pr-3">Documento</th>
                    <th className="py-2 pr-3">Fecha</th>
                    <th className="py-2 pr-3">Asiento GL</th>
                    <th className="py-2 pr-3 text-right">Monto LC</th>
                    <th className="py-2 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-[var(--studio-muted)]">
                        No hay transacciones operativas registradas en el rango seleccionado.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r, i) => (
                      <tr key={i} className="border-b border-[var(--studio-border)]/50">
                        <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{String(r.sourceType ?? '')}</td>
                        <td className="py-2 pr-3 font-mono">{String(r.docRef ?? '')}</td>
                        <td className="py-2 pr-3 tabular-nums text-[var(--studio-muted)]">{String(r.postingDate ?? '')}</td>
                        <td className="py-2 pr-3 font-mono tabular-nums">
                          {r.journalEntryId ? `#${String(r.journalEntryId)}` : '—'}
                        </td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-right">Gs. {fmtRep(r.amountLc)}</td>
                        <td className="py-2 text-right">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-[6px] border text-[11px] font-bold ${
                              r.status === 'CONSOLIDADO'
                                ? 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 border-[#C5DE7A] dark:border-[#6E8B14]/45 text-[#243016] dark:text-[#CBE766]'
                                : 'bg-[#FEF3F2] dark:bg-rose-950/50 border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200'
                            }`}
                          >
                            {String(r.status ?? '')}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Cuenta</th>
                  <th className="py-2 pr-3">Descripción</th>
                  {(reportType === 'trial-balance' || reportType === 'equity-changes') && (
                    <th className="py-2 pr-3 text-right">Saldo Inicial</th>
                  )}
                  <th className="py-2 pr-3 text-right">Debe LC</th>
                  {(reportType === 'trial-balance' || reportType === 'equity-changes') && (
                    <th className="py-2 pr-3 text-right">Haber LC</th>
                  )}
                  <th className="py-2 text-right">
                    {reportType === 'trial-balance' || reportType === 'equity-changes'
                      ? 'Saldo Cierre'
                      : 'Haber LC / Saldo'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-3 font-mono font-bold">{String(r.accountCode ?? r.account_code)}</td>
                    <td className="py-2 pr-3">{String(r.name ?? r.accountName ?? r.account_name ?? r.memo ?? '')}</td>
                    {(reportType === 'trial-balance' || reportType === 'equity-changes') && (
                      <td className="py-2 pr-3 font-mono tabular-nums text-right">{fmtRep(r.openingBalanceLc)}</td>
                    )}
                    <td className="py-2 pr-3 font-mono tabular-nums text-right">{fmtRep(r.totalDebitLc ?? r.debit_lc ?? '0')}</td>
                    {(reportType === 'trial-balance' || reportType === 'equity-changes') && (
                      <td className="py-2 pr-3 font-mono tabular-nums text-right">{fmtRep(r.totalCreditLc ?? '0')}</td>
                    )}
                    <td className="py-2 font-mono tabular-nums text-right">{fmtRep(r.netLc ?? r.credit_lc ?? '0')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
