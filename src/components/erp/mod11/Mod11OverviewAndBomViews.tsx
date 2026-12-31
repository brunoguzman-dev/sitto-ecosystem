'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  GitFork,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  fmtMod11Num,
  fmtMod11Pyg,
  MOD11_BTN_DANGER,
  MOD11_BTN_PRIMARY,
  MOD11_BTN_SECONDARY,
  MOD11_INPUT,
  mod11FetchJson,
  Mod11Notice,
  mod11StopSubmit,
  type Mod11OverviewData,
} from './mod11-client';

export function Mod11OverviewHub() {
  const [data, setData] = useState<Mod11OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [stageCode, setStageCode] = useState('');
  const [stageDesc, setStageDesc] = useState('');
  const [stageWait, setStageWait] = useState('0');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ov = await mod11FetchJson<Mod11OverviewData>('/api/v1/production/overview');
      setData(ov);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando Centro de Producción.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreateStage = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod11FetchJson('/api/v1/production/setup/route-stages', {
        method: 'POST',
        body: JSON.stringify({
          code: stageCode,
          description: stageDesc || stageCode,
          defaultWaitingDays: Number(stageWait) || 0,
        }),
      });
      setStageCode('');
      setStageDesc('');
      setStageWait('0');
      setOk('Etapa de ruta guardada.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando etapa de ruta.');
    } finally {
      setBusy(false);
    }
  };

  const onQuickCloseOrder = async (docEntry: number) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod11FetchJson(`/api/v1/production/orders/${docEntry}/close`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setOk(`Orden #${docEntry} cerrada y saldo WIP liquidado a cero.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cerrando orden.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod11Notice error={error} ok={ok} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'BOMs activas', val: data ? String(data.kpis.bomsCount) : '—' },
          { label: 'Órdenes planificadas', val: data ? String(data.kpis.plannedOrders) : '—' },
          { label: 'Órdenes liberadas', val: data ? String(data.kpis.releasedOrders) : '—' },
          {
            label: 'Saldo WIP vivo (PYG)',
            val: data ? fmtMod11Pyg(data.kpis.totalWipBalanceLc) : '—',
          },
        ].map((k) => (
          <div key={k.label} className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
            <p className="text-[12px] text-[var(--studio-muted)] font-medium">{k.label}</p>
            <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums mt-1">{k.val}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Etapas de Ruta de Planta</h2>
            <button type="button" onClick={load} className={MOD11_BTN_SECONDARY} disabled={loading}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualizar</span>
            </button>
          </div>

          <form onSubmit={mod11StopSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              value={stageCode}
              onChange={(e) => setStageCode(e.target.value)}
              placeholder="Código (ej. SOLDADURA)"
              className={MOD11_INPUT}
            />
            <input
              value={stageDesc}
              onChange={(e) => setStageDesc(e.target.value)}
              placeholder="Descripción"
              className={`${MOD11_INPUT} sm:col-span-2`}
            />
            <div className="flex gap-1.5">
              <input
                value={stageWait}
                onChange={(e) => setStageWait(e.target.value)}
                type="number"
                min={0}
                title="Días de espera"
                className={MOD11_INPUT}
              />
              <button
                type="button"
                disabled={busy || !stageCode.trim()}
                onClick={onCreateStage}
                className={MOD11_BTN_PRIMARY}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Guardar</span>
              </button>
            </div>
          </form>

          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] studio-elevated">
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Código</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Descripción</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Espera (d)</th>
                </tr>
              </thead>
              <tbody>
                {(data?.routeStages ?? []).map((st) => (
                  <tr key={st.route_stage_id} className="border-b border-[var(--studio-border)] last:border-0">
                    <td className="py-2 px-3 font-semibold text-[var(--studio-ink)]">{st.code}</td>
                    <td className="py-2 px-3 text-[var(--studio-body)]">{st.description}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{st.default_waiting_days}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Órdenes activas</h2>
            <span className="text-[12px] text-[var(--studio-muted)] tabular-nums">
              Varianzas cerradas: {data ? fmtMod11Pyg(data.kpis.totalVarianceLc) : '0'} PYG
            </span>
          </div>

          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] studio-elevated">
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Orden</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Producto</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Estado</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">WIP (PYG)</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {(data?.orders ?? []).slice(0, 8).map((o) => (
                  <tr key={String(o.doc_entry)} className="border-b border-[var(--studio-border)] last:border-0">
                    <td className="py-2 px-3 font-semibold text-[var(--studio-ink)]">{String(o.doc_num_formatted)}</td>
                    <td className="py-2 px-3 text-[var(--studio-body)]">{String(o.parent_item_code)}</td>
                    <td className="py-2 px-3 text-[12px] font-medium">{String(o.status)}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{fmtMod11Pyg(o.wip_balance_lc as string)}</td>
                    <td className="py-2 px-3 text-right">
                      {String(o.status) === 'RELEASED' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onQuickCloseOrder(Number(o.doc_entry))}
                          className={MOD11_BTN_SECONDARY}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Cerrar WIP</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

interface BomLineDraft {
  lineType: 'ITEM' | 'RESOURCE' | 'ROUTE_STAGE' | 'TEXT';
  code: string;
  quantity: string;
  scrapPct: string;
  issueMethod: 'BACKFLUSH' | 'MANUAL';
}

export function Mod11BomMasterView() {
  const [boms, setBoms] = useState<Array<Record<string, unknown>>>([]);
  const [items, setItems] = useState<Mod11OverviewData['items']>([]);
  const [resources, setResources] = useState<Mod11OverviewData['resources']>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [parentItemCode, setParentItemCode] = useState('IND-001');
  const [bomType, setBomType] = useState<'PRODUCTION' | 'SALES' | 'ASSEMBLY' | 'TEMPLATE'>('PRODUCTION');
  const [baseQty, setBaseQty] = useState('1');
  const [draftLines, setDraftLines] = useState<BomLineDraft[]>([
    { lineType: 'ROUTE_STAGE', code: 'ENSAMBLE', quantity: '1', scrapPct: '0', issueMethod: 'BACKFLUSH' },
    { lineType: 'ITEM', code: 'MP-CARCASA-01', quantity: '1', scrapPct: '0', issueMethod: 'BACKFLUSH' },
  ]);

  const [explodeCode, setExplodeCode] = useState('IND-001');
  const [explodeResult, setExplodeResult] = useState<Record<string, unknown> | null>(null);
  const [whereUsedCode, setWhereUsedCode] = useState('MP-CARCASA-01');
  const [whereUsedRows, setWhereUsedRows] = useState<Array<Record<string, unknown>>>([]);

  const load = useCallback(async () => {
    try {
      const [bomRes, ov] = await Promise.all([
        mod11FetchJson<{ boms: Array<Record<string, unknown>> }>('/api/v1/production/boms'),
        mod11FetchJson<Mod11OverviewData>('/api/v1/production/overview'),
      ]);
      setBoms(bomRes.boms);
      setItems(ov.items);
      setResources(ov.resources);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando BOMs.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onSaveBom = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod11FetchJson('/api/v1/production/boms', {
        method: 'POST',
        body: JSON.stringify({
          parentItemCode,
          bomType,
          baseQuantity: baseQty,
          lines: draftLines.map((d) => ({
            lineType: d.lineType,
            itemCode: d.lineType === 'ITEM' ? d.code : undefined,
            resourceCode: d.lineType === 'RESOURCE' ? d.code : undefined,
            routeStageCode: d.lineType === 'ROUTE_STAGE' ? d.code : undefined,
            description: d.lineType === 'TEXT' ? d.code : undefined,
            quantity: d.quantity,
            scrapPct: d.scrapPct,
            issueMethod: d.issueMethod,
          })),
        }),
      });
      setOk(`Lista de materiales ${parentItemCode} guardada con validación de ciclos.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando BOM.');
    } finally {
      setBusy(false);
    }
  };

  const onExplode = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await mod11FetchJson<Record<string, unknown>>(
        `/api/v1/production/boms/${encodeURIComponent(explodeCode)}/explode?qty=1`
      );
      setExplodeResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando explosión multinivel.');
    } finally {
      setBusy(false);
    }
  };

  const onWhereUsed = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await mod11FetchJson<{ rows: Array<Record<string, unknown>> }>(
        `/api/v1/production/boms/where-used/${encodeURIComponent(whereUsedCode)}`
      );
      setWhereUsedRows(res.rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error consultando implosión Where-Used.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod11Notice error={error} ok={ok} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Editor de Lista de Materiales</h2>
            <button
              type="button"
              onClick={() =>
                setDraftLines((prev) => [
                  ...prev,
                  { lineType: 'ITEM', code: '', quantity: '1', scrapPct: '0', issueMethod: 'BACKFLUSH' },
                ])
              }
              className={MOD11_BTN_SECONDARY}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Línea</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Producto Padre</label>
              <input
                value={parentItemCode}
                onChange={(e) => setParentItemCode(e.target.value)}
                list="mod11-items-list"
                className={MOD11_INPUT}
              />
            </div>
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Tipo BOM</label>
              <select
                value={bomType}
                onChange={(e) => setBomType(e.target.value as 'PRODUCTION' | 'SALES' | 'ASSEMBLY' | 'TEMPLATE')}
                className={MOD11_INPUT}
              >
                <option value="PRODUCTION">Producción</option>
                <option value="SALES">Ventas</option>
                <option value="ASSEMBLY">Montaje</option>
                <option value="TEMPLATE">Plantilla</option>
              </select>
            </div>
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Cantidad Base</label>
              <input
                value={baseQty}
                onChange={(e) => setBaseQty(e.target.value)}
                className={MOD11_INPUT}
              />
            </div>
          </div>

          <div className="space-y-2">
            {draftLines.map((ln, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                <select
                  aria-label={`Tipo de línea ${idx + 1}`}
                  value={ln.lineType}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, lineType: e.target.value as BomLineDraft['lineType'] } : p))
                    )
                  }
                  className={`${MOD11_INPUT} sm:col-span-3`}
                >
                  <option value="ITEM">Artículo</option>
                  <option value="RESOURCE">Recurso</option>
                  <option value="ROUTE_STAGE">Etapa</option>
                  <option value="TEXT">Texto</option>
                </select>
                <input
                  aria-label={`Código o nota de línea ${idx + 1}`}
                  value={ln.code}
                  onChange={(e) =>
                    setDraftLines((prev) => prev.map((p, i) => (i === idx ? { ...p, code: e.target.value } : p)))
                  }
                  list={ln.lineType === 'RESOURCE' ? 'mod11-rsc-list' : 'mod11-items-list'}
                  placeholder="Código / Nota"
                  className={`${MOD11_INPUT} sm:col-span-4`}
                />
                <input
                  aria-label={`Cantidad de línea ${idx + 1}`}
                  value={ln.quantity}
                  onChange={(e) =>
                    setDraftLines((prev) => prev.map((p, i) => (i === idx ? { ...p, quantity: e.target.value } : p)))
                  }
                  placeholder="Cant."
                  className={`${MOD11_INPUT} sm:col-span-2`}
                />
                <select
                  aria-label={`Método de emisión de línea ${idx + 1}`}
                  value={ln.issueMethod}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, issueMethod: e.target.value as 'BACKFLUSH' | 'MANUAL' } : p))
                    )
                  }
                  className={`${MOD11_INPUT} sm:col-span-2`}
                >
                  <option value="BACKFLUSH">Consumo automático al fabricar</option>
                  <option value="MANUAL">Manual</option>
                </select>
                <button
                  type="button"
                  onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 inline-flex justify-center text-[#B42318] p-1"
                  aria-label="Quitar línea"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <button type="button" disabled={busy} onClick={onSaveBom} className={MOD11_BTN_PRIMARY}>
            <Layers className="w-4 h-4" />
            <span>Guardar Lista de Materiales</span>
          </button>

          <datalist id="mod11-items-list">
            {items.map((it) => (
              <option key={it.item_id} value={it.item_code}>
                {it.name}
              </option>
            ))}
          </datalist>
          <datalist id="mod11-rsc-list">
            {resources.map((r) => (
              <option key={r.resource_id} value={r.resource_code}>
                {r.resource_name}
              </option>
            ))}
          </datalist>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Estructura y usos</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex gap-1.5">
              <input
                value={explodeCode}
                onChange={(e) => setExplodeCode(e.target.value)}
                placeholder="Padre para explotar"
                className={MOD11_INPUT}
              />
              <button type="button" disabled={busy} onClick={onExplode} className={MOD11_BTN_SECONDARY}>
                <GitFork className="w-3.5 h-3.5" />
                <span>Explotar</span>
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                value={whereUsedCode}
                onChange={(e) => setWhereUsedCode(e.target.value)}
                placeholder="Componente para implosión"
                className={MOD11_INPUT}
              />
              <button type="button" disabled={busy} onClick={onWhereUsed} className={MOD11_BTN_SECONDARY}>
                <span>Dónde se usa</span>
              </button>
            </div>
          </div>

          {explodeResult && (
            <div className="rounded-[10px] border border-[var(--studio-border)] p-3 space-y-2">
              <p className="text-[12.5px] font-bold text-[var(--studio-ink)]">
                Explosión {String(explodeResult.parentItemCode)} — Costo estimado:{' '}
                {fmtMod11Pyg(explodeResult.estimatedTotalCostLc as string)} PYG
              </p>
              <div className="max-h-48 overflow-y-auto space-y-1 text-[12px]">
                {((explodeResult.nodes as Array<Record<string, unknown>>) ?? []).map((n, i) => (
                  <div key={i} className="flex justify-between py-1 border-b border-[var(--studio-border)] last:border-0">
                    <span>
                      Nivel {String(n.level)} · {String(n.code)} ({String(n.lineType)})
                    </span>
                    <span className="tabular-nums font-semibold">
                      {fmtMod11Num(n.effectiveQty as string)} · {fmtMod11Pyg(n.extendedCostLc as string)} PYG
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {whereUsedRows.length > 0 && (
            <div className="rounded-[10px] border border-[var(--studio-border)] p-3 space-y-1 text-[12px]">
              <p className="font-bold text-[var(--studio-ink)]">Resultados Where-Used ({whereUsedCode}):</p>
              {whereUsedRows.map((w, i) => (
                <div key={i} className="flex justify-between py-1 border-b border-[var(--studio-border)] last:border-0">
                  <span>
                    {String(w.parent_item_code)} — {String(w.parent_item_name)}
                  </span>
                  <span className="tabular-nums">Nivel {String(w.level)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Listas registradas ({boms.length})</h2>
        <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] studio-elevated">
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Producto Padre</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Nombre</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Tipo</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Base</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Componentes</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {boms.map((b) => (
                <tr key={String(b.bom_id)} className="border-b border-[var(--studio-border)] last:border-0">
                  <td className="py-2 px-3 font-bold text-[var(--studio-ink)]">{String(b.parent_item_code)}</td>
                  <td className="py-2 px-3 text-[var(--studio-body)]">{String(b.parent_item_name)}</td>
                  <td className="py-2 px-3">{String(b.bom_type)}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{fmtMod11Num(b.base_quantity as string)}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{((b.lines as unknown[]) ?? []).length}</td>
                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await mod11FetchJson(
                            `/api/v1/production/boms?parentItemId=${Number(b.parent_item_id)}`,
                            { method: 'DELETE' }
                          );
                          await load();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className={MOD11_BTN_DANGER}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Eliminar</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function Mod11BomManagementView() {
  const [action, setAction] = useState<'REPLACE' | 'ADD' | 'REMOVE'>('REPLACE');
  const [targetCode, setTargetCode] = useState('');
  const [replacementCode, setReplacementCode] = useState('');
  const [addQty, setAddQty] = useState('1');
  const [dryRun, setDryRun] = useState(true);
  const [rollupItems, setRollupItems] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const onBulkComponents = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod11FetchJson<{ updatedBomsCount: number; affectedParents: string[] }>(
        '/api/v1/production/boms/component-management',
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            targetItemCode: targetCode || undefined,
            replacementItemCode: replacementCode || undefined,
            quantity: addQty,
          }),
        }
      );
      setOk(`Gestión masiva aplicada sobre ${res.updatedBomsCount} BOM(s): ${res.affectedParents.join(', ')}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando gestión global de componentes.');
    } finally {
      setBusy(false);
    }
  };

  const onRollupPrices = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod11FetchJson<{ dryRun: boolean; items: Array<Record<string, unknown>> }>(
        '/api/v1/production/boms/update-parent-prices',
        {
          method: 'POST',
          body: JSON.stringify({ dryRun }),
        }
      );
      setRollupItems(res.items);
      setOk(
        res.dryRun
          ? `Simulación Roll-Up completada (${res.items.length} artículos analizados).`
          : `Precios padre actualizados globalmente en ${res.items.length} artículo(s).`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error en actualización global de precios.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod11Notice error={error} ok={ok} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Gestión de componentes</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Acción masiva</label>
              <select
                value={action}
                onChange={(e) => setAction(e.target.value as 'REPLACE' | 'ADD' | 'REMOVE')}
                className={MOD11_INPUT}
              >
                <option value="REPLACE">Reemplazar componente</option>
                <option value="ADD">Agregar componente</option>
                <option value="REMOVE">Eliminar componente</option>
              </select>
            </div>
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Artículo actual</label>
              <input
                value={targetCode}
                onChange={(e) => setTargetCode(e.target.value)}
                placeholder="Ej. MP-ROTOR-01"
                className={MOD11_INPUT}
              />
            </div>
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Artículo nuevo / reemplazo</label>
              <input
                value={replacementCode}
                onChange={(e) => setReplacementCode(e.target.value)}
                placeholder="Ej. MP-MOTOR-15HP"
                className={MOD11_INPUT}
              />
            </div>
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Cantidad (para ADD)</label>
              <input value={addQty} onChange={(e) => setAddQty(e.target.value)} className={MOD11_INPUT} />
            </div>
          </div>

          <button type="button" disabled={busy} onClick={onBulkComponents} className={MOD11_BTN_PRIMARY}>
            <Layers className="w-4 h-4" />
            <span>Aplicar en todas las BOMs afectadas</span>
          </button>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Actualización de precios</h2>
            <label className="inline-flex items-center gap-2 text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
              <span>Solo simulación (Dry Run)</span>
            </label>
          </div>

          <button type="button" disabled={busy} onClick={onRollupPrices} className={MOD11_BTN_PRIMARY}>
            <TrendingUp className="w-4 h-4" />
            <span>{dryRun ? 'Simular Roll-Up de Precios' : 'Ejecutar Roll-Up de Precios'}</span>
          </button>

          {rollupItems.length > 0 && (
            <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] studio-elevated">
                    <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Artículo Padre</th>
                    <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Precio Anterior</th>
                    <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Precio Roll-Up</th>
                    <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {rollupItems.map((it) => (
                    <tr key={String(it.parentItemCode)} className="border-b border-[var(--studio-border)] last:border-0">
                      <td className="py-2 px-3 font-semibold">{String(it.parentItemCode)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{fmtMod11Pyg(it.oldPriceLc as string)}</td>
                      <td className="py-2 px-3 text-right tabular-nums font-bold">{fmtMod11Pyg(it.newPriceLc as string)}</td>
                      <td className="py-2 px-3 text-[12px]">{it.updated ? 'Actualizado' : 'Simulado'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
