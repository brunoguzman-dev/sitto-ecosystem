'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PlusCircle, Save } from 'lucide-react';
import type {
  BlanketAgreementDto,
  BpCatalogNumberDto,
  BpDunningRunDto,
  BpDunningTermDto,
  BpReconOpenItemDto,
  HistoricalAgingReportDto,
} from '@/modules/mdm/mod07-shared';
import {
  fmtMod07Num,
  MOD07_BTN_PRIMARY,
  MOD07_BTN_SECONDARY,
  MOD07_INPUT,
  mod07FetchJson,
  Mod07Notice,
} from './mod07-client';


export function Mod07CatalogView() {
  const [items, setItems] = useState<BpCatalogNumberDto[]>([]);
  const [bpCode, setBpCode] = useState('CF-0001');
  const [itemCode, setItemCode] = useState('ART-1001');
  const [bpCatalogNo, setBpCatalogNo] = useState('');
  const [desc, setDesc] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod07FetchJson<{ items: BpCatalogNumberDto[] }>('/api/v1/business-partners/catalog-numbers');
      setItems(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando catálogo SN');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      setOk(null);
      await mod07FetchJson('/api/v1/business-partners/catalog-numbers', {
        method: 'POST',
        body: JSON.stringify({ bpCode, itemCode, bpCatalogNo, bpItemDescription: desc }),
      });
      setOk(`Mapeo '${bpCatalogNo}' <-> '${itemCode}' guardado.`);
      setBpCatalogNo('');
      setDesc('');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error guardando catálogo');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
        Catálogo de Números de Artículo por Socio de Negocios
      </h2>
      <Mod07Notice error={err} ok={ok} />
      <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Código SN</label>
          <input className={MOD07_INPUT} value={bpCode} onChange={(e) => setBpCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Artículo Interno</label>
          <input className={MOD07_INPUT} value={itemCode} onChange={(e) => setItemCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">SKU Externo SN</label>
          <input className={MOD07_INPUT} value={bpCatalogNo} onChange={(e) => setBpCatalogNo(e.target.value)} placeholder="SKU-CLI-900" required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Descripción Externa</label>
          <input className={MOD07_INPUT} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Descripción cliente" />
        </div>
        <div className="sm:col-span-4 flex justify-end">
          <button type="submit" className={MOD07_BTN_PRIMARY}>
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Vincular SKU de SN</span>
          </button>
        </div>
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Socio</th>
              <th className="py-2 pr-3">SKU Externo (SN)</th>
              <th className="py-2 pr-3">Artículo Interno</th>
              <th className="py-2 pr-3">Descripción</th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.catalogId} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 text-[var(--studio-ink)]">{c.bpCode} — {c.bpName}</td>
                <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">{c.bpCatalogNo}</td>
                <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">{c.itemCode}</td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">{c.bpItemDescription ?? c.itemName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Mod07BlanketAgreementsView() {
  const [items, setItems] = useState<BlanketAgreementDto[]>([]);
  const [bpCode, setBpCode] = useState('CF-0001');
  const [itemCode, setItemCode] = useState('ART-1001');
  const [plannedQty, setPlannedQty] = useState('100');
  const [unitPriceDoc, setUnitPriceDoc] = useState('3150000');
  const [agreementType, setAgreementType] = useState<'GENERAL' | 'SPECIFIC'>('SPECIFIC');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod07FetchJson<{ items: BlanketAgreementDto[] }>('/api/v1/business-partners/blanket-agreements');
      setItems(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando acuerdos');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      await mod07FetchJson('/api/v1/business-partners/blanket-agreements', {
        method: 'POST',
        body: JSON.stringify({
          agreementScope: 'SALES',
          agreementType,
          agreementMethod: 'ITEM',
          bpCode,
          currencyCode: 'PYG',
          description: 'Acuerdo comercial anual',
          startDate: '2026-01-01',
          endDate: '2026-12-31',
          status: 'APPROVED',
          lines: [{ itemCode, plannedQty, unitPriceDoc }],
        }),
      });
      setOk('Acuerdo Global creado y aprobado.');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error creando acuerdo');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
        Acuerdos Globales de Ventas y Compras
      </h2>
      <Mod07Notice error={err} ok={ok} />
      <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Socio</label>
          <input className={MOD07_INPUT} value={bpCode} onChange={(e) => setBpCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Tipo</label>
          <select className={MOD07_INPUT} value={agreementType} onChange={(e) => setAgreementType(e.target.value as 'GENERAL' | 'SPECIFIC')}>
            <option value="SPECIFIC">Específico (Estricto)</option>
            <option value="GENERAL">General</option>
          </select>
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Artículo</label>
          <input className={MOD07_INPUT} value={itemCode} onChange={(e) => setItemCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cantidad Planificada</label>
          <input className={MOD07_INPUT} value={plannedQty} onChange={(e) => setPlannedQty(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Precio Pactado</label>
          <input className={MOD07_INPUT} value={unitPriceDoc} onChange={(e) => setUnitPriceDoc(e.target.value)} required />
        </div>
        <div className="sm:col-span-5 flex justify-end">
          <button type="submit" className={MOD07_BTN_PRIMARY}>
            <Save className="w-3.5 h-3.5" />
            <span>Crear y Aprobar Acuerdo</span>
          </button>
        </div>
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Nro</th>
              <th className="py-2 pr-3">Socio</th>
              <th className="py-2 pr-3">Tipo / Método</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 pr-3 text-right">Planificado / Abierto</th>
            </tr>
          </thead>
          <tbody>
            {items.map((a) => (
              <tr key={a.agreementId} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">#{a.agreementNum}</td>
                <td className="py-2 pr-3 text-[var(--studio-ink)]">{a.bpCode} — {a.bpName}</td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">{a.agreementType} / {a.agreementMethod}</td>
                <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{a.status}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-ink)]">
                  {a.lines[0] ? `${fmtMod07Num(a.lines[0].plannedQty)} / ${fmtMod07Num(a.lines[0].openQty)}` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Mod07ReconciliationsView() {
  const [openItems, setOpenItems] = useState<BpReconOpenItemDto[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod07FetchJson<{ items: BpReconOpenItemDto[] }>('/api/v1/business-partners/reconciliations/open-items');
      setOpenItems(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando partidas abiertas');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReconcile = async () => {
    const picked = openItems.filter((i) => selected[`${i.transId}:${i.lineId}`]);
    if (picked.length < 2) {
      setErr('Seleccione al menos 2 partidas equilibradas para reconciliar.');
      return;
    }
    try {
      setErr(null);
      const res = await mod07FetchJson<{ reconNum: number; transferTransId: number | null }>(
        '/api/v1/business-partners/reconciliations',
        {
          method: 'POST',
          body: JSON.stringify({
            reconDate: new Date().toISOString().slice(0, 10),
            lines: picked.map((p) => ({
              transId: p.transId,
              lineId: p.lineId,
              amountToReconcileLc: p.openBalanceLc,
            })),
          }),
        }
      );
      setOk(`Reconciliación #${res.reconNum} ejecutada correctamente.`);
      setSelected({});
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error al reconciliar');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Reconciliaciones Internas (Individual y Multi-SN Transacción 321)
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Compense partidas abiertas de clientes, proveedores o subsidiarias en moneda local/extranjera.
          </p>
        </div>
        <button type="button" onClick={() => void handleReconcile()} className={MOD07_BTN_PRIMARY}>
          <span>Ejecutar Reconciliación Seleccionada</span>
        </button>
      </div>
      <Mod07Notice error={err} ok={ok} />
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Sel</th>
              <th className="py-2 pr-3">Asiento</th>
              <th className="py-2 pr-3">Socio</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3">Naturaleza</th>
              <th className="py-2 pr-3 text-right">Saldo Abierto LC</th>
            </tr>
          </thead>
          <tbody>
            {openItems.map((it) => {
              const key = `${it.transId}:${it.lineId}`;
              return (
                <tr key={key} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3">
                    <input
                      type="checkbox"
                      checked={Boolean(selected[key])}
                      onChange={(e) =>
                        setSelected((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                    />
                  </td>
                  <td className="py-2 pr-3 font-mono text-[var(--studio-ink)]">#{it.transId}.{it.lineId}</td>
                  <td className="py-2 pr-3 text-[var(--studio-ink)]">{it.bpCode} ({it.bpType})</td>
                  <td className="py-2 pr-3 text-[var(--studio-muted)]">{it.postingDate}</td>
                  <td className="py-2 pr-3 text-[var(--studio-muted)]">{it.isCredit ? 'Crédito (Haber)' : 'Débito (Debe)'}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold text-[var(--studio-ink)]">
                    {fmtMod07Num(it.openBalanceLc)}
                  </td>
                </tr>
              );
            })}
            {openItems.length === 0 && (
              <tr>
                <td colSpan={6} className="py-4 text-center text-[var(--studio-muted)]">
                  Sin partidas abiertas pendientes de reconciliación en este momento.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Mod07DunningView() {
  const [terms, setTerms] = useState<BpDunningTermDto[]>([]);
  const [run, setRun] = useState<BpDunningRunDto | null>(null);
  const [runDate, setRunDate] = useState(new Date().toISOString().slice(0, 10));
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadTerms = useCallback(async () => {
    try {
      const r = await mod07FetchJson<{ items: BpDunningTermDto[] }>('/api/v1/business-partners/dunning/terms');
      setTerms(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando condiciones de reclamación');
    }
  }, []);

  useEffect(() => {
    void loadTerms();
  }, [loadTerms]);

  const handleRecommend = async () => {
    try {
      setErr(null);
      const res = await mod07FetchJson<{ run: BpDunningRunDto }>(
        '/api/v1/business-partners/dunning/runs/recommend',
        { method: 'POST', body: JSON.stringify({ runDate }) }
      );
      setRun(res.run);
      setOk(`Asistente generó recomendación '${res.run.runCode}' (${res.run.lines.length} cuotas elegibles).`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error simulando reclamaciones');
    }
  };

  const handleExecute = async () => {
    if (!run) return;
    try {
      setErr(null);
      const res = await mod07FetchJson<{ run: BpDunningRunDto }>(
        `/api/v1/business-partners/dunning/runs/${run.runId}/execute`,
        { method: 'POST' }
      );
      setRun(res.run);
      setOk(`Corrida '${res.run.runCode}' ejecutada con emisión de avisos.`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error ejecutando reclamaciones');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Asistente de Reclamaciones y Cobranzas (Dunning Wizard)
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Cálculo exacto de mora por cuota vencida, niveles 1..10 y auto-facturación de intereses/gastos.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input type="date" className={MOD07_INPUT} value={runDate} onChange={(e) => setRunDate(e.target.value)} />
          <button type="button" onClick={() => void handleRecommend()} className={MOD07_BTN_PRIMARY}>
            Simular Cuotas Vencidas
          </button>
          {run && run.status !== 'EXECUTED' && (
            <button type="button" onClick={() => void handleExecute()} className={MOD07_BTN_SECONDARY}>
              Ejecutar Corrida
            </button>
          )}
        </div>
      </div>
      <Mod07Notice error={err} ok={ok} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {terms.map((t) => (
          <div key={t.dunningTermId} className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)]">
            <div className="font-bold text-[13px] text-[var(--studio-ink)]">{t.code} — {t.name}</div>
            <div className="text-[12px] text-[var(--studio-muted)]">
              Interés anual {t.annualInterestPct}% ({t.daysInYear} días) · {t.levels.length} niveles · Auto-contabilización: {t.autoPostType}
            </div>
          </div>
        ))}
      </div>
      {run && (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Cliente</th>
                <th className="py-2 pr-3">Factura / Cuota</th>
                <th className="py-2 pr-3">Días Mora</th>
                <th className="py-2 pr-3">Nivel</th>
                <th className="py-2 pr-3 text-right">Saldo</th>
                <th className="py-2 pr-3 text-right">Interés + Cargo</th>
              </tr>
            </thead>
            <tbody>
              {run.lines.map((l) => (
                <tr key={l.lineNum} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 text-[var(--studio-ink)]">{l.bpCode} — {l.bpName}</td>
                  <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">#{l.docNum} / C{l.installmentId}</td>
                  <td className="py-2 pr-3 tabular-nums text-[var(--studio-ink)]">{l.overdueDays} días</td>
                  <td className="py-2 pr-3 text-[var(--studio-ink)]">N{l.prevDunningLevel} → N{l.newDunningLevel}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(l.openAmountLc)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {fmtMod07Num(l.interestAmountLc)} + {fmtMod07Num(l.feeAmountLc)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function Mod07ReportsView() {
  const [agingDate, setAgingDate] = useState(new Date().toISOString().slice(0, 10));
  const [bpType, setBpType] = useState<'CUSTOMER' | 'VENDOR'>('CUSTOMER');
  const [report, setReport] = useState<HistoricalAgingReportDto | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const r = await mod07FetchJson<HistoricalAgingReportDto>(
        '/api/v1/business-partners/reports/aging',
        {
          method: 'POST',
          body: JSON.stringify({ bpType, agingDate, dateBasis: 'DUE_DATE' }),
        }
      );
      setReport(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error generando antigüedad');
    }
  }, [agingDate, bpType]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Antigüedad de Saldos Retroactiva (Historical Aging) y Cuadre Contable
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Reconstruye saldos abiertos exactos a la fecha de corte y verifica varianza 0.00 contra cuentas asociadas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select className={MOD07_INPUT} value={bpType} onChange={(e) => setBpType(e.target.value as 'CUSTOMER' | 'VENDOR')}>
            <option value="CUSTOMER">Clientes (CxC)</option>
            <option value="VENDOR">Proveedores (CxP)</option>
          </select>
          <input type="date" className={MOD07_INPUT} value={agingDate} onChange={(e) => setAgingDate(e.target.value)} />
          <button type="button" onClick={() => void load()} className={MOD07_BTN_PRIMARY}>
            Calcular Corte
          </button>
        </div>
      </div>
      <Mod07Notice error={err} ok={null} />
      {report && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11.5px] text-[var(--studio-muted)]">Total Aging a {report.agingDate}</div>
              <div className="text-[18px] font-bold tabular-nums text-[var(--studio-ink)]">{fmtMod07Num(report.agingTotalLc)}</div>
            </div>
            <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11.5px] text-[var(--studio-muted)]">Saldo Mayor Cuenta Asociada</div>
              <div className="text-[18px] font-bold tabular-nums text-[var(--studio-ink)]">{fmtMod07Num(report.controlAccountBalanceLc)}</div>
            </div>
            <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11.5px] text-[var(--studio-muted)]">Diferencia Auditoría</div>
              <div className="text-[18px] font-bold tabular-nums text-[#556D10]">{fmtMod07Num(report.varianceLc)}</div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px] text-left">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Socio</th>
                  <th className="py-2 pr-3 text-right">Por Vencer</th>
                  <th className="py-2 pr-3 text-right">1-30 Días</th>
                  <th className="py-2 pr-3 text-right">31-60 Días</th>
                  <th className="py-2 pr-3 text-right">61-90 Días</th>
                  <th className="py-2 pr-3 text-right">&gt; 90 Días</th>
                  <th className="py-2 pr-3 text-right">Total Abierto</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.bpId} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 text-[var(--studio-ink)]">{r.bpCode} — {r.bpName}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.futureNotDueLc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.bucket1To30Lc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.bucket31To60Lc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.bucket61To90Lc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.bucketOver90Lc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums font-bold">{fmtMod07Num(r.totalOpenLc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

