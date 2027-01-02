'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Building,
  CalendarPlus,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { simulateFixedAssetSchedule } from '@/modules/finance/mod02-shared';
import {
  MOD02_BTN_PRIMARY,
  MOD02_BTN_SECONDARY,
  MOD02_INPUT,
  Mod02Notice,
  mod02FetchJson,
} from './mod02-client';

type FaScreenTab =
  | 'MASTER'
  | 'SETUP'
  | 'CAPITALIZATION'
  | 'RETIREMENT'
  | 'TRANSFER_REVAL'
  | 'MANUAL_DEP'
  | 'DEP_RUN'
  | 'RG77_PY';

export function Mod02FixedAssetsScreen() {
  const [tab, setTab] = useState<FaScreenTab>('MASTER');
  const [overview, setOverview] = useState<{
    areas: Array<{ area_id: number; code: string; name: string; area_type: string; retirement_posting_mode: string }>;
    depTypes: Array<{ dep_type_id: number; code: string; name: string; method: string }>;
    classes: Array<{ asset_class_id: number; code: string; name: string }>;
    assets: Array<{ asset_id: number; asset_code: string; description: string; status: string; class_code: string; fiscal_values: Array<{ net_book_value_lc: string; ordinary_dep_fy_lc: string }> }>;
    runs: Array<{ run_id: number; period_to_date: string; status: string; total_depreciated_lc: string; assets_count: number }>;
  }>({ areas: [], depTypes: [], classes: [], assets: [], runs: [] });
  const [rg77Year, setRg77Year] = useState<number>(2026);
  const [ipcCoeffInput, setIpcCoeffInput] = useState<string>('1.000000');
  const [applyRevalInput, setApplyRevalInput] = useState<boolean>(false);
  const [rg77, setRg77] = useState<{
    fiscalYear: number;
    legalReference: string;
    revalCoefficient?: string;
    applyRevaluation?: boolean;
    rows: Array<{
      assetId: number;
      assetCode: string;
      description: string;
      classCode: string;
      acquisitionDate: string | null;
      apcLc: string;
      revaluedApcLc?: string;
      revaluationDeltaLc?: string;
      salvagePct: string;
      salvageValueLc: string;
      depreciableBaseLc: string;
      usefulLifeMonths: number;
      fiscalMonthsInYear?: number;
      ordinaryDepFyLc: string;
      fiscalOrdinaryDepFyLc?: string;
      fiscalVsAccountingDeltaLc?: string;
      accumulatedDepLc: string;
      netBookValueLc: string;
      fiscalNbvLc?: string;
      status: string;
    }>;
    totals: {
      totalApcLc: string;
      totalRevaluedApcLc?: string;
      totalSalvageLc: string;
      totalDepreciableBaseLc: string;
      totalOrdinaryDepFyLc: string;
      totalFiscalOrdinaryDepFyLc?: string;
      totalFiscalVsAccountingDeltaLc?: string;
      totalAccumulatedDepLc: string;
      totalNetBookValueLc: string;
      totalFiscalNbvLc?: string;
    };
  } | null>(null);

  const [assetCode, setAssetCode] = useState('AF-VEH-01');
  const [description, setDescription] = useState('Camión Logístico Hino 2026');
  const [classCode, setClassCode] = useState('RODADOS');
  const [apcAmount, setApcAmount] = useState('120000000');
  const [salesProceeds, setSalesProceeds] = useState('115000000');
  const [runToDate, setRunToDate] = useState('2026-06-30');
  const [manualAmt, setManualAmt] = useState('1000000');
  const [revalDelta, setRevalDelta] = useState('5000000');
  const [targetClassCode, setTargetClassCode] = useState('RODADOS');
  const [previewSched] = useState(() =>
    simulateFixedAssetSchedule({
      apcLc: '10000',
      salvageValueLc: '0',
      usefulLifeMonths: 60,
      method: 'DECLINING_BALANCE',
      decliningFactor: '2.0',
      switchToStraightLine: true,
      decimals: 2,
    }).slice(0, 12)
  );
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [res, rgRes] = await Promise.all([
        mod02FetchJson<typeof overview>('/api/v1/finance/fixed-assets/assets'),
        mod02FetchJson<NonNullable<typeof rg77>>(
          `/api/v1/finance/fixed-assets/rg77-schedule?fiscalYear=${rg77Year}`
        ).catch(() => null),
      ]);
      setOverview(res);
      if (rgRes) {
        setRg77(rgRes);
        if (rgRes.revalCoefficient) setIpcCoeffInput(rgRes.revalCoefficient);
        if (typeof rgRes.applyRevaluation === 'boolean') setApplyRevalInput(rgRes.applyRevaluation);
      }
      if (res.classes[0]) {
        setClassCode(res.classes[0].code);
        setTargetClassCode(res.classes[0].code);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando Activos Fijos');
    }
  }, [rg77Year]);

  useEffect(() => {
    load();
  }, [load]);

  const execAction = async (fn: () => Promise<string>) => {
    setError(null);
    setOk(null);
    try {
      const msg = await fn();
      setOk(msg);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando operación de Activos Fijos');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ['MASTER', 'Maestro y Simulación 60m'],
            ['SETUP', 'Definiciones (Áreas / Clases)'],
            ['CAPITALIZATION', 'Capitalización y NC Cap.'],
            ['RETIREMENT', 'Baja (Venta / Desguace)'],
            ['TRANSFER_REVAL', 'Transferencia y Revalorización'],
            ['MANUAL_DEP', 'Amortización Manual / Apreciación'],
            ['DEP_RUN', 'Depreciation Run y Cambio Ejercicio'],
            ['RG77_PY', 'Cuadro RG 77/2020 (PY)'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={tab === k ? MOD02_BTN_PRIMARY : MOD02_BTN_SECONDARY}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'MASTER' && (
        <div className="space-y-4">
          <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Código Activo</span>
              <input value={assetCode} onChange={(e) => setAssetCode(e.target.value)} className={MOD02_INPUT} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] md:col-span-2">
              <span>Descripción del Activo Fijo</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} className={MOD02_INPUT} />
            </label>
            <button
              type="button"
              onClick={() =>
                execAction(async () => {
                  await mod02FetchJson('/api/v1/finance/fixed-assets/assets', {
                    method: 'POST',
                    body: JSON.stringify({ assetCode, description, assetClassCode: classCode }),
                  });
                  return `Activo '${assetCode}' registrado en estado NEW.`;
                })
              }
              className={MOD02_BTN_PRIMARY}
            >
              <Plus className="w-4 h-4" />
              <span>Crear Activo</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="studio-card rounded-[14px] p-5">
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2 flex items-center gap-2">
                <Building className="w-4 h-4 text-[#556D10]" />
                <span>Activos Fijos ({overview.assets.length})</span>
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                      <th className="py-2 pr-2">Código</th>
                      <th className="py-2 pr-2">Descripción</th>
                      <th className="py-2 pr-2">Estado</th>
                      <th className="py-2 text-right">NBV Actual</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.assets.map((a) => (
                      <tr key={a.asset_id} className="border-b border-[var(--studio-border)]/50">
                        <td className="py-2 pr-2 font-mono font-bold">{a.asset_code}</td>
                        <td className="py-2 pr-2">{a.description}</td>
                        <td className="py-2 pr-2 font-mono">{a.status}</td>
                        <td className="py-2 font-mono text-right">{a.fiscal_values?.[0]?.net_book_value_lc ?? '0'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="studio-card rounded-[14px] p-5">
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2">Simulación de depreciación (12 meses)</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px] font-mono">
                  <thead>
                    <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                      <th className="py-1.5">Mes</th>
                      <th className="py-1.5 text-right">Deprec.</th>
                      <th className="py-1.5 text-right">Acumulada</th>
                      <th className="py-1.5 text-right">NBV</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewSched.map((r) => (
                      <tr key={r.monthIndex} className="border-b border-[var(--studio-border)]/40">
                        <td className="py-1">{r.monthIndex}</td>
                        <td className="py-1 text-right">{r.depreciationAmountLc}</td>
                        <td className="py-1 text-right">{r.accumulatedDepLc}</td>
                        <td className="py-1 text-right font-bold">{r.netBookValueLc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'SETUP' && (
        <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <h2 className="text-[14px] font-bold mb-2">Áreas de Valoración</h2>
            <ul className="text-[12.5px] space-y-1 font-mono">
              {overview.areas.map((a) => <li key={a.area_id}>{a.code} — {a.name} ({a.retirement_posting_mode})</li>)}
            </ul>
          </div>
          <div>
            <h2 className="text-[14px] font-bold mb-2">Clases de Amortización</h2>
            <ul className="text-[12.5px] space-y-1 font-mono">
              {overview.depTypes.map((d) => <li key={d.dep_type_id}>{d.code} — {d.method}</li>)}
            </ul>
          </div>
          <div>
            <h2 className="text-[14px] font-bold mb-2">Clases de Activo</h2>
            <ul className="text-[12.5px] space-y-1 font-mono">
              {overview.classes.map((c) => <li key={c.asset_class_id}>{c.code} — {c.name}</li>)}
            </ul>
          </div>
        </div>
      )}

      {tab === 'CAPITALIZATION' && (
        <div className="studio-card rounded-[14px] p-5 flex flex-wrap gap-3 items-end">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Código Activo</span>
            <input value={assetCode} onChange={(e) => setAssetCode(e.target.value)} className={`${MOD02_INPUT} w-40`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Importe Capitalización / NC (LC)</span>
            <input value={apcAmount} onChange={(e) => setApcAmount(e.target.value)} className={`${MOD02_INPUT} w-44`} />
          </label>
          <button
            type="button"
            onClick={() =>
              execAction(async () => {
                const res = await mod02FetchJson<{ faDocEntry: number }>(
                  '/api/v1/finance/fixed-assets/transactions/CAPITALIZATION',
                  { method: 'POST', body: JSON.stringify({ assetCode, postingDate: '2026-01-01', apcAmountLc: apcAmount }) }
                );
                return `Capitalización AF #${res.faDocEntry} contabilizada.`;
              })
            }
            className={MOD02_BTN_PRIMARY}
          >
            Capitalizar Activo
          </button>
          <button
            type="button"
            onClick={() =>
              execAction(async () => {
                const res = await mod02FetchJson<{ faDocEntry: number }>(
                  '/api/v1/finance/fixed-assets/transactions/CAPITALIZATION_CREDIT_MEMO',
                  { method: 'POST', body: JSON.stringify({ assetCode, postingDate: '2026-01-15', creditAmountLc: '1000000' }) }
                );
                return `Nota de Crédito de Capitalización #${res.faDocEntry} contabilizada.`;
              })
            }
            className={MOD02_BTN_SECONDARY}
          >
            Nota de Crédito Capitalización
          </button>
        </div>
      )}

      {tab === 'RETIREMENT' && (
        <div className="studio-card rounded-[14px] p-5 flex flex-wrap gap-3 items-end">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Código Activo</span>
            <input value={assetCode} onChange={(e) => setAssetCode(e.target.value)} className={`${MOD02_INPUT} w-40`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Precio Venta (LC)</span>
            <input value={salesProceeds} onChange={(e) => setSalesProceeds(e.target.value)} className={`${MOD02_INPUT} w-44`} />
          </label>
          <button
            type="button"
            onClick={() =>
              execAction(async () => {
                const res = await mod02FetchJson<{ gainLossLc: string }>(
                  '/api/v1/finance/fixed-assets/transactions/RETIREMENT_SALES',
                  { method: 'POST', body: JSON.stringify({ assetCode, postingDate: '2026-07-01', salesProceedsLc: salesProceeds }) }
                );
                return `Baja por venta contabilizada (Ganancia/Pérdida: ${res.gainLossLc} LC).`;
              })
            }
            className={MOD02_BTN_PRIMARY}
          >
            Baja por Venta
          </button>
          <button
            type="button"
            onClick={() =>
              execAction(async () => {
                await mod02FetchJson('/api/v1/finance/fixed-assets/transactions/RETIREMENT_SCRAPPING', {
                  method: 'POST',
                  body: JSON.stringify({ assetCode, postingDate: '2026-07-01' }),
                });
                return `Baja por Desguace contabilizada.`;
              })
            }
            className={MOD02_BTN_SECONDARY}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Baja por Desguace</span>
          </button>
        </div>
      )}

      {tab === 'TRANSFER_REVAL' && (
        <div className="studio-card rounded-[14px] p-5 flex flex-wrap gap-3 items-end">
          <input aria-label="Código de activo fijo a transferir o revalorizar" value={assetCode} onChange={(e) => setAssetCode(e.target.value)} className={`${MOD02_INPUT} w-36`} />
          <input aria-label="Clase destino de activo fijo" value={targetClassCode} onChange={(e) => setTargetClassCode(e.target.value)} className={`${MOD02_INPUT} w-36`} />
          <button
            type="button"
            onClick={() =>
              execAction(async () => {
                await mod02FetchJson('/api/v1/finance/fixed-assets/transactions/TRANSFER_CLASS', {
                  method: 'POST',
                  body: JSON.stringify({ assetCode, targetClassCode, postingDate: '2026-06-01' }),
                });
                return `Transferencia de clase ejecutada.`;
              })
            }
            className={MOD02_BTN_SECONDARY}
          >
            Transferir Clase
          </button>
          <input aria-label="Monto de revalorización" value={revalDelta} onChange={(e) => setRevalDelta(e.target.value)} className={`${MOD02_INPUT} w-40`} />
          <button
            type="button"
            onClick={() =>
              execAction(async () => {
                await mod02FetchJson('/api/v1/finance/fixed-assets/transactions/REVALUATION', {
                  method: 'POST',
                  body: JSON.stringify({ assetCode, areaCode: 'IFRS_MAIN', postingDate: '2026-06-01', revaluationDeltaLc: revalDelta }),
                });
                return `Revalorización NIC 16 contabilizada.`;
              })
            }
            className={MOD02_BTN_PRIMARY}
          >
            Revalorizar
          </button>
        </div>
      )}

      {tab === 'MANUAL_DEP' && (
        <div className="studio-card rounded-[14px] p-5 flex flex-wrap gap-3 items-end">
          <input aria-label="Código de activo fijo para amortización" value={assetCode} onChange={(e) => setAssetCode(e.target.value)} className={`${MOD02_INPUT} w-36`} />
          <input aria-label="Importe de amortización manual" value={manualAmt} onChange={(e) => setManualAmt(e.target.value)} className={`${MOD02_INPUT} w-40`} />
          <button
            type="button"
            onClick={() =>
              execAction(async () => {
                await mod02FetchJson('/api/v1/finance/fixed-assets/transactions/MANUAL_DEPRECIATION', {
                  method: 'POST',
                  body: JSON.stringify({ assetCode, areaCode: 'IFRS_MAIN', postingDate: '2026-06-01', amountLc: manualAmt }),
                });
                return `Amortización Manual contabilizada.`;
              })
            }
            className={MOD02_BTN_PRIMARY}
          >
            Contabilizar Amortización Manual
          </button>
          <button
            type="button"
            onClick={() =>
              execAction(async () => {
                await mod02FetchJson('/api/v1/finance/fixed-assets/transactions/APPRECIATION', {
                  method: 'POST',
                  body: JSON.stringify({ assetCode, areaCode: 'IFRS_MAIN', postingDate: '2026-06-01', amountLc: manualAmt }),
                });
                return `Apreciación (Write-Up) contabilizada.`;
              })
            }
            className={MOD02_BTN_SECONDARY}
          >
            Apreciación (Write-Up)
          </button>
        </div>
      )}

      {tab === 'DEP_RUN' && (
        <div className="space-y-4">
          <div className="studio-card rounded-[14px] p-5 flex flex-wrap gap-3 items-end justify-between">
            <div className="flex flex-wrap gap-2 items-end">
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Ejecutar depreciación hasta</span>
                <input type="date" value={runToDate} onChange={(e) => setRunToDate(e.target.value)} className={`${MOD02_INPUT} w-44`} />
              </label>
              <button
                type="button"
                onClick={() =>
                  execAction(async () => {
                    const res = await mod02FetchJson<{ runId: number; totalDepreciatedLc: string }>(
                      '/api/v1/finance/fixed-assets/depreciation-run',
                      { method: 'POST', body: JSON.stringify({ areaCode: 'IFRS_MAIN', fiscalYear: 2026, periodToDate: runToDate }) }
                    );
                    return `Corrida #${res.runId} ejecutada (${res.totalDepreciatedLc} LC).`;
                  })
                }
                className={MOD02_BTN_PRIMARY}
              >
                <Play className="w-4 h-4" />
                <span>Ejecutar Amortización</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                execAction(async () => {
                  const res = await mod02FetchJson<{ carriedAssetsCount: number; toFiscalYear: number }>(
                    '/api/v1/finance/fixed-assets/fiscal-year-change',
                    { method: 'POST', body: JSON.stringify({ fromFiscalYear: 2026 }) }
                  );
                  return `Cambio de ejercicio 2026 -> ${res.toFiscalYear} completado (${res.carriedAssetsCount} activos arrastrados).`;
                })
              }
              className={MOD02_BTN_SECONDARY}
            >
              <CalendarPlus className="w-4 h-4" />
              <span>Cambio de Ejercicio Fiscal (2026 -&gt; 2027)</span>
            </button>
          </div>

          <div className="studio-card rounded-[14px] p-5">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                    <th className="py-2 pr-3">Corrida #</th>
                    <th className="py-2 pr-3">Hasta Fecha</th>
                    <th className="py-2 pr-3">Estado</th>
                    <th className="py-2 pr-3 text-right">Total Depreciado</th>
                    <th className="py-2 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.runs.map((r) => (
                    <tr key={r.run_id} className="border-b border-[var(--studio-border)]/60">
                      <td className="py-2 pr-3 font-mono font-bold">RUN-{r.run_id}</td>
                      <td className="py-2 pr-3 font-mono">{String(r.period_to_date).slice(0, 10)}</td>
                      <td className="py-2 pr-3 font-mono">{r.status}</td>
                      <td className="py-2 pr-3 font-mono text-right">{r.total_depreciated_lc}</td>
                      <td className="py-2 text-right">
                        {r.status === 'EXECUTED' && (
                          <button
                            type="button"
                            onClick={() =>
                              execAction(async () => {
                                await mod02FetchJson(`/api/v1/finance/fixed-assets/depreciation-run/${r.run_id}/cancel`, {
                                  method: 'POST',
                                  body: JSON.stringify({}),
                                });
                                return `Corrida #${r.run_id} cancelada.`;
                              })
                            }
                            className={MOD02_BTN_SECONDARY}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Cancelar última corrida</span>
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
      )}

      {tab === 'RG77_PY' && (
        <div className="space-y-4">
          <div className="studio-card rounded-[14px] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                  Revalúo y depreciación fiscal
                </h2>
                <p className="text-[12.5px] text-[var(--studio-muted)]">
                  Valor residual hasta 20% y comparación entre depreciación contable y fiscal IRE.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  execAction(async () => {
                    const res = await mod02FetchJson<{ seededCount: number }>(
                      '/api/v1/finance/fixed-assets/rg77-schedule',
                      { method: 'POST' }
                    );
                    return `${res.seededCount} clases oficiales Paraguay (Decreto 3.182/2019) cargadas en Activos Fijos.`;
                  })
                }
                className={MOD02_BTN_PRIMARY}
              >
                <Plus className="w-4 h-4" />
                <span>Cargar Clases Decreto 3.182/2019</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end pt-2 border-t border-[var(--studio-border)]">
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Ejercicio Fiscal</span>
                <input
                  type="number"
                  value={rg77Year}
                  onChange={(e) => setRg77Year(Number(e.target.value) || 2026)}
                  className={`${MOD02_INPUT} tabular-nums`}
                />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Coeficiente Revalúo IPC (RG 77)</span>
                <input
                  value={ipcCoeffInput}
                  onChange={(e) => setIpcCoeffInput(e.target.value)}
                  className={`${MOD02_INPUT} font-mono tabular-nums`}
                  placeholder="1.000000"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--studio-body)] pb-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyRevalInput}
                  onChange={(e) => setApplyRevalInput(e.target.checked)}
                />
                <span>Aplicar revalúo fiscal</span>
              </label>
              <button
                type="button"
                onClick={() =>
                  execAction(async () => {
                    await mod02FetchJson('/api/v1/finance/fixed-assets/rg77-schedule', {
                      method: 'POST',
                      body: JSON.stringify({
                        action: 'SET_REVAL_COEFFICIENT',
                        fiscalYear: rg77Year,
                        ipcCoefficient: ipcCoeffInput,
                        applyRevaluation: applyRevalInput,
                      }),
                    });
                    return `Coeficiente RG 77 (${rg77Year}: ${ipcCoeffInput}) actualizado.`;
                  })
                }
                className={MOD02_BTN_SECONDARY}
              >
                Guardar coeficiente RG 77
              </button>
            </div>
          </div>

          <div className="studio-card rounded-[14px] p-5 overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-2">Activo</th>
                  <th className="py-2 pr-2">Clase</th>
                  <th className="py-2 pr-2 text-right">Valor Origen</th>
                  <th className="py-2 pr-2 text-right">Valor Revaluado</th>
                  <th className="py-2 pr-2 text-right">VR %</th>
                  <th className="py-2 pr-2 text-right">Meses Fiscal</th>
                  <th className="py-2 pr-2 text-right">Deprec. Contable</th>
                  <th className="py-2 pr-2 text-right">Deprec. Fiscal</th>
                  <th className="py-2 pr-2 text-right">Dif. Ctb/Fisc</th>
                  <th className="py-2 text-right">NBV Fiscal</th>
                </tr>
              </thead>
              <tbody>
                {(rg77?.rows ?? []).map((r) => (
                  <tr key={r.assetId} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-2 font-mono font-bold">
                      {r.assetCode} <span className="font-sans font-normal text-[var(--studio-body)]">· {r.description}</span>
                    </td>
                    <td className="py-2 pr-2 font-mono">{r.classCode}</td>
                    <td className="py-2 pr-2 text-right font-mono tabular-nums">{Number(r.apcLc).toLocaleString('es-PY')}</td>
                    <td className="py-2 pr-2 text-right font-mono tabular-nums">{Number(r.revaluedApcLc ?? r.apcLc).toLocaleString('es-PY')}</td>
                    <td className="py-2 pr-2 text-right font-mono tabular-nums">{r.salvagePct}%</td>
                    <td className="py-2 pr-2 text-right font-mono tabular-nums">{r.fiscalMonthsInYear ?? 12}</td>
                    <td className="py-2 pr-2 text-right font-mono tabular-nums">{Number(r.ordinaryDepFyLc).toLocaleString('es-PY')}</td>
                    <td className="py-2 pr-2 text-right font-mono tabular-nums">{Number(r.fiscalOrdinaryDepFyLc ?? r.ordinaryDepFyLc).toLocaleString('es-PY')}</td>
                    <td className="py-2 pr-2 text-right font-mono tabular-nums">{Number(r.fiscalVsAccountingDeltaLc ?? 0).toLocaleString('es-PY')}</td>
                    <td className="py-2 text-right font-mono tabular-nums font-bold">{Number(r.fiscalNbvLc ?? r.netBookValueLc).toLocaleString('es-PY')}</td>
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
