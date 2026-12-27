'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Check,
  Download,
  Layers,
  Play,
  Plus,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import type {
  LayoutDefaultDto,
  LayoutTemplateDto,
  PrintSequenceDto,
  ScheduleDto,
  ScheduleRunDto,
} from '@/modules/reporting/reporting-shared';
import {
  formatMod16DocType,
  MOD16_BTN_PRIMARY,
  MOD16_BTN_SECONDARY,
  MOD16_INPUT,
  Mod16Notice,
  mod16FetchJson,
  mod16StopSubmit,
} from './mod16-client';

export function Mod16LayoutsScreen() {
  const [layouts, setLayouts] = useState<LayoutTemplateDto[]>([]);
  const [defaults, setDefaults] = useState<LayoutDefaultDto[]>([]);
  const [sequences, setSequences] = useState<PrintSequenceDto[]>([]);

  const [layoutCode, setLayoutCode] = useState('LAY_INV_SIFEN_CUSTOM');
  const [layoutName, setLayoutName] = useState('Factura Electrónica KuDE Personalizada');
  const [targetObjType, setTargetObjType] = useState(13);
  const [engineType, setEngineType] = useState<'HTML_PDF' | 'ZPL_LABEL'>('HTML_PDF');
  const [templateSource, setTemplateSource] = useState(
    '<article><h1>{{companyName}}</h1><p>RUC: {{taxId}}</p><p>Doc: {{docNumber}}</p><p>Cliente: {{bpName}}</p><p>Total: {{totalDisplay}}</p></article>'
  );

  // Precedence mapping state
  const [scopeType, setScopeType] = useState<'COMPANY' | 'BRANCH' | 'USER' | 'BUSINESS_PARTNER'>(
    'COMPANY'
  );
  const [scopeEntityId, setScopeEntityId] = useState(1);
  const [selectedLayoutId, setSelectedLayoutId] = useState<number>(0);

  // Live render test state
  const [renderObjType, setRenderObjType] = useState(13);
  const [renderDocEntry, setRenderDocEntry] = useState('O2C-0001');
  const [renderBpId, setRenderBpId] = useState('');
  const [renderBranchId, setRenderBranchId] = useState('');
  const [renderFormat, setRenderFormat] = useState<'PDF' | 'ZPL' | 'HTML'>('PDF');
  const [rendered, setRendered] = useState<{
    resolvedLayoutId: number;
    resolvedLayoutCode: string;
    resolvedScope: string;
    engineType: string;
    mimeType: string;
    pdfBase64?: string;
    renderedText: string;
  } | null>(null);

  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const loadAll = useCallback(async () => {
    try {
      const d = await mod16FetchJson<{
        layouts: LayoutTemplateDto[];
        defaults: LayoutDefaultDto[];
        printSequences: PrintSequenceDto[];
      }>('/api/v1/reporting/layouts');
      setLayouts(d.layouts);
      setDefaults(d.defaults);
      setSequences(d.printSequences);
      if (d.layouts.length > 0 && selectedLayoutId === 0) {
        setSelectedLayoutId(d.layouts[0].layoutId);
      }
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando gestores de impresión.',
        ok: null,
      });
    }
  }, [selectedLayoutId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateLayout = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod16FetchJson<{ layout: LayoutTemplateDto }>(
        '/api/v1/reporting/layouts',
        {
          method: 'POST',
          body: JSON.stringify({
            layoutCode,
            name: layoutName,
            targetObjType,
            engineType,
            templateSource,
          }),
        }
      );
      setSelectedLayoutId(res.layout.layoutId);
      setNotice({
        error: null,
        ok: `Plantilla ${res.layout.layoutCode} validada contra SSRF y guardada.`,
      });
      await loadAll();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error guardando plantilla.',
        ok: null,
      });
    }
  };

  const handleSaveDefault = async () => {
    if (!selectedLayoutId) return;
    setNotice({ error: null, ok: null });
    try {
      await mod16FetchJson('/api/v1/reporting/layouts/defaults', {
        method: 'PUT',
        body: JSON.stringify({
          targetObjType,
          scopeType,
          scopeEntityId: Number(scopeEntityId) || 0,
          layoutId: selectedLayoutId,
        }),
      });
      setNotice({
        error: null,
        ok: `Precedencia asignada para ${scopeType} #${scopeEntityId}.`,
      });
      await loadAll();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error guardando precedencia.',
        ok: null,
      });
    }
  };

  const handleCreateDefaultSequence = async () => {
    if (layouts.length === 0) return;
    setNotice({ error: null, ok: null });
    try {
      const steps = layouts.slice(0, 2).map((l, idx) => ({
        order: idx + 1,
        layoutId: l.layoutId,
        copies: 1,
      }));
      const res = await mod16FetchJson<{ sequence: PrintSequenceDto }>(
        '/api/v1/reporting/print-sequences',
        {
          method: 'POST',
          body: JSON.stringify({
            name: `Juego Factura + Etiqueta (${new Date().toISOString().slice(11, 16)})`,
            targetObjType: 13,
            steps,
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Secuencia de impresión "${res.sequence.name}" creada con ${res.sequence.steps.length} pasos.`,
      });
      await loadAll();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error creando secuencia.',
        ok: null,
      });
    }
  };

  const handleRender = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod16FetchJson<NonNullable<typeof rendered>>(
        `/api/v1/reporting/documents/${renderObjType}/${encodeURIComponent(renderDocEntry)}/render`,
        {
          method: 'POST',
          body: JSON.stringify({
            bpId: renderBpId.trim() ? Number(renderBpId) : null,
            branchId: renderBranchId.trim() ? Number(renderBranchId) : null,
            format: renderFormat,
          }),
        }
      );
      setRendered(res);
      setNotice({
        error: null,
        ok: `Resuelto por precedencia "${res.resolvedScope}" -> ${res.resolvedLayoutCode}`,
      });
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error al renderizar documento.',
        ok: null,
      });
    }
  };

  const downloadPdfBase64 = () => {
    if (!rendered?.pdfBase64) return;
    const raw = atob(rendered.pdfBase64);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) arr[i] = raw.charCodeAt(i);
    const blob = new Blob([arr], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rendered.resolvedLayoutCode}_${renderDocEntry}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <Mod16Notice error={notice.error} ok={notice.ok} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-6 studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Diseñador de Plantillas (SSRF Protected)
            </h2>
            <ShieldCheck className="w-4 h-4 text-[#556D10]" />
          </div>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Bloquea esquemas locales (file://, 169.254.169.254, 127.0.0.1) y ejecuta placeholders seguros.
          </p>

          <form
            onSubmit={(e) => {
              mod16StopSubmit(e);
              void handleCreateLayout();
            }}
            className="space-y-2.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                value={layoutCode}
                onChange={(e) => setLayoutCode(e.target.value)}
                placeholder="Código plantilla"
                className={MOD16_INPUT}
              />
              <input
                value={layoutName}
                onChange={(e) => setLayoutName(e.target.value)}
                placeholder="Nombre plantilla"
                className={MOD16_INPUT}
              />
              <select
                value={targetObjType}
                onChange={(e) => setTargetObjType(Number(e.target.value))}
                className={MOD16_INPUT}
              >
                <option value={13}>Factura de Clientes</option>
                <option value={15}>Nota de Remisión / Entrega</option>
                <option value={17}>Pedido de Cliente</option>
                <option value={23}>Cotización</option>
                <option value={4}>Etiqueta de Artículo (ZPL)</option>
              </select>
              <select
                value={engineType}
                onChange={(e) => setEngineType(e.target.value as 'HTML_PDF' | 'ZPL_LABEL')}
                className={MOD16_INPUT}
              >
                <option value="HTML_PDF">HTML a PDF vectorial</option>
                <option value="ZPL_LABEL">Etiqueta térmica ZPL II</option>
              </select>
            </div>
            <textarea
              rows={4}
              value={templateSource}
              onChange={(e) => setTemplateSource(e.target.value)}
              className={`${MOD16_INPUT} font-mono text-[12px]`}
            />
            <button type="submit" className={MOD16_BTN_PRIMARY}>
              <Plus className="w-3.5 h-3.5" /> Guardar plantilla segura
            </button>
          </form>

          <div className="pt-2 border-t border-[var(--studio-border)] space-y-2">
            <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
              Plantillas activas ({layouts.length})
            </h3>
            <div className="space-y-1.5 max-h-[180px] overflow-y-auto">
              {layouts.map((l) => (
                <div
                  key={l.layoutId}
                  className="flex items-center justify-between text-[12px] px-2.5 py-1.5 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)]"
                >
                  <span className="font-semibold text-[var(--studio-ink)] truncate">
                    {l.name}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--studio-muted)] shrink-0">
                    {formatMod16DocType(l.targetObjType)} · {l.engineType}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 space-y-4">
          <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Precedencia Jerárquica de Impresión
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Resolución automática: Socio de Negocio &gt; Usuario &gt; Sucursal &gt; Empresa &gt; Sistema.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={scopeType}
                onChange={(e) =>
                  setScopeType(
                    e.target.value as 'COMPANY' | 'BRANCH' | 'USER' | 'BUSINESS_PARTNER'
                  )
                }
                className={MOD16_INPUT}
              >
                <option value="BUSINESS_PARTNER">Socio de Negocio</option>
                <option value="USER">Usuario</option>
                <option value="BRANCH">Sucursal</option>
                <option value="COMPANY">Empresa (Default)</option>
              </select>
              <input
                type="number"
                value={scopeEntityId}
                onChange={(e) => setScopeEntityId(Number(e.target.value))}
                placeholder="ID entidad"
                className={MOD16_INPUT}
              />
              <select
                value={selectedLayoutId}
                onChange={(e) => setSelectedLayoutId(Number(e.target.value))}
                className={MOD16_INPUT}
              >
                {layouts.map((l) => (
                  <option key={l.layoutId} value={l.layoutId}>
                    {l.layoutCode}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleSaveDefault} className={MOD16_BTN_SECONDARY}>
                <Check className="w-3.5 h-3.5" /> Asignar regla por defecto
              </button>
              <button type="button" onClick={handleCreateDefaultSequence} className={MOD16_BTN_SECONDARY}>
                <Layers className="w-3.5 h-3.5" /> Nueva secuencia multi-copia ({sequences.length})
              </button>
            </div>
            {defaults.length > 0 && (
              <div className="text-[11px] font-mono text-[var(--studio-muted)] space-y-1">
                {defaults.slice(0, 4).map((d) => (
                  <div key={d.defaultId}>
                    {formatMod16DocType(d.targetObjType)} · {d.scopeType} #{d.scopeEntityId} -&gt; {d.layoutCode}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Previsualización y Renderizado en Vivo
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <select
                aria-label="Tipo de documento a previsualizar"
                value={renderObjType}
                onChange={(e) => setRenderObjType(Number(e.target.value))}
                className={MOD16_INPUT}
              >
                <option value={13}>Factura de Venta</option>
                <option value={15}>Nota de Remisión / Entrega</option>
                <option value={17}>Pedido de Venta</option>
                <option value={23}>Cotización</option>
                <option value={4}>Etiqueta Artículo</option>
              </select>
              <input
                value={renderDocEntry}
                onChange={(e) => setRenderDocEntry(e.target.value)}
                placeholder="DocEntry / O2C"
                className={MOD16_INPUT}
              />
              <input
                value={renderBpId}
                onChange={(e) => setRenderBpId(e.target.value)}
                placeholder="BP ID (opc)"
                className={MOD16_INPUT}
              />
              <select
                value={renderFormat}
                onChange={(e) => setRenderFormat(e.target.value as 'PDF' | 'ZPL' | 'HTML')}
                className={MOD16_INPUT}
              >
                <option value="PDF">PDF</option>
                <option value="ZPL">ZPL Térmica</option>
                <option value="HTML">HTML</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleRender} className={MOD16_BTN_PRIMARY}>
                <Printer className="w-3.5 h-3.5" /> Resolver e Imprimir
              </button>
              {rendered?.pdfBase64 && (
                <button type="button" onClick={downloadPdfBase64} className={MOD16_BTN_SECONDARY}>
                  <Download className="w-3.5 h-3.5" /> Descargar PDF generado
                </button>
              )}
            </div>
            {rendered && (
              <div className="p-3 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] space-y-1.5">
                <p className="text-[12px] font-semibold text-[var(--studio-ink)]">
                  Plantilla: <span className="font-mono">{rendered.resolvedLayoutCode}</span> ·
                  Alcance: <span className="font-mono">{rendered.resolvedScope}</span>
                </p>
                <pre className="text-[11px] font-mono text-[var(--studio-muted)] whitespace-pre-wrap break-all max-h-[140px] overflow-y-auto">
                  {rendered.renderedText}
                </pre>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export function Mod16SchedulesScreen() {
  const [schedules, setSchedules] = useState<ScheduleDto[]>([]);
  const [runs, setRuns] = useState<ScheduleRunDto[]>([]);

  const [name, setName] = useState('Cierre Mensual Balance y Ventas');
  const [reportCode, setReportCode] = useState('FIN_BALANCE_SHEET');
  const [cronExpression, setCronExpression] = useState('0 7 * * 1');
  const [outputFormat, setOutputFormat] = useState<'PDF' | 'XLSX' | 'CSV'>('PDF');
  const [fromMacro, setFromMacro] = useState('$PREVIOUS_MONTH_START');
  const [toMacro, setToMacro] = useState('$PREVIOUS_MONTH_END');
  const [recipients, setRecipients] = useState('gerencia@grupoindustrialsur.com.py');
  const [refDateIso, setRefDateIso] = useState('2026-03-01');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const loadAll = useCallback(async () => {
    try {
      const data = await mod16FetchJson<{ schedules: ScheduleDto[]; runs: ScheduleRunDto[] }>(
        '/api/v1/reporting/schedules'
      );
      setSchedules(data.schedules);
      setRuns(data.runs);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando programación de informes.',
        ok: null,
      });
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreate = async () => {
    setNotice({ error: null, ok: null });
    try {
      await mod16FetchJson('/api/v1/reporting/schedules', {
        method: 'POST',
        body: JSON.stringify({
          name,
          reportSourceType: 'STANDARD_REPORT',
          reportCode,
          cronExpression,
          outputFormat,
          parameters: { fromDate: fromMacro, toDate: toMacro },
          recipientEmails: recipients
            .split(',')
            .map((e) => e.trim())
            .filter(Boolean),
          sendIfEmpty: true,
        }),
      });
      setNotice({ error: null, ok: 'Informe programado creado.' });
      await loadAll();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error creando programación.',
        ok: null,
      });
    }
  };

  const handleRunNow = async (scheduleId: number) => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod16FetchJson<{
        run: ScheduleRunDto;
        resolvedParameters: Record<string, unknown>;
        artifactSizeBytes: number;
        outboxEnqueued: boolean;
      }>(`/api/v1/reporting/schedules/${scheduleId}/run-now`, {
        method: 'POST',
        body: JSON.stringify({ referenceDateIso: refDateIso }),
      });
      setNotice({
        error: null,
        ok: `Ejecutado (${res.run.status}) · Macros resueltas: ${JSON.stringify(
          res.resolvedParameters
        )} · Artefacto ${res.artifactSizeBytes} bytes`,
      });
      await loadAll();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error al ejecutar informe programado.',
        ok: null,
      });
    }
  };

  const handleToggle = async (s: ScheduleDto) => {
    try {
      await mod16FetchJson('/api/v1/reporting/schedules', {
        method: 'PATCH',
        body: JSON.stringify({ scheduleId: s.scheduleId, isActive: !s.isActive }),
      });
      await loadAll();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cambiando estado.',
        ok: null,
      });
    }
  };

  return (
    <div className="space-y-5">
      <Mod16Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Programación Automática con Macros de Fecha Calendario
          </h2>
          <CalendarClock className="w-4 h-4 text-[#556D10]" />
        </div>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Soporta macros determinísticas ($CURRENT_MONTH_START, $PREVIOUS_MONTH_START, $PREVIOUS_MONTH_END) exactas para años bisiestos y envíos transaccionales.
        </p>

        <form
          onSubmit={(e) => {
            mod16StopSubmit(e);
            void handleCreate();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
        >
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Nombre</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className={MOD16_INPUT} />
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Informe</label>
            <select
              value={reportCode}
              onChange={(e) => setReportCode(e.target.value)}
              className={MOD16_INPUT}
            >
              <option value="FIN_BALANCE_SHEET">FIN_BALANCE_SHEET — Balance General</option>
              <option value="FIN_PROFIT_AND_LOSS">FIN_PROFIT_AND_LOSS — Estado Resultados</option>
              <option value="SLS_ANALYSIS">SLS_ANALYSIS — Ventas</option>
              <option value="BP_AGING">BP_AGING — Antigüedad Saldos</option>
            </select>
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Cron</label>
            <input
              value={cronExpression}
              onChange={(e) => setCronExpression(e.target.value)}
              className={`${MOD16_INPUT} font-mono`}
            />
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Formato</label>
            <select
              value={outputFormat}
              onChange={(e) => setOutputFormat(e.target.value as 'PDF' | 'XLSX' | 'CSV')}
              className={MOD16_INPUT}
            >
              <option value="PDF">PDF</option>
              <option value="XLSX">Excel (.xlsx)</option>
              <option value="CSV">CSV</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <button type="submit" className={`${MOD16_BTN_PRIMARY} w-full justify-center`}>
              <Plus className="w-3.5 h-3.5" /> Programar
            </button>
          </div>

          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Macro Desde
            </label>
            <input
              value={fromMacro}
              onChange={(e) => setFromMacro(e.target.value)}
              className={`${MOD16_INPUT} font-mono`}
            />
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Macro Hasta
            </label>
            <input
              value={toMacro}
              onChange={(e) => setToMacro(e.target.value)}
              className={`${MOD16_INPUT} font-mono`}
            />
          </div>
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Destinatarios
            </label>
            <input
              value={recipients}
              onChange={(e) => setRecipients(e.target.value)}
              className={MOD16_INPUT}
            />
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Fecha ref. prueba
            </label>
            <input
              value={refDateIso}
              onChange={(e) => setRefDateIso(e.target.value)}
              className={`${MOD16_INPUT} font-mono`}
            />
          </div>
        </form>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
            Tareas Programadas ({schedules.length})
          </h3>
          <div className="space-y-2">
            {schedules.map((s) => (
              <div
                key={s.scheduleId}
                className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)] flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-[var(--studio-ink)]">{s.name}</p>
                  <p className="text-[11px] font-mono text-[var(--studio-muted)]">
                    {s.reportCode ?? `Query #${s.savedQueryId}`} · {s.outputFormat} · Cron{' '}
                    {s.cronExpression}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggle(s)}
                    className={MOD16_BTN_SECONDARY}
                  >
                    {s.isActive ? 'Activo' : 'Pausado'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunNow(s.scheduleId)}
                    className={MOD16_BTN_PRIMARY}
                  >
                    <Play className="w-3.5 h-3.5" /> Ejecutar ahora
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
            Historial de Envíos ({runs.length})
          </h3>
          <div className="space-y-1.5 max-h-[300px] overflow-y-auto">
            {runs.length === 0 ? (
              <p className="text-[12px] text-[var(--studio-muted)]">
                Aún no se registraron ejecuciones programadas.
              </p>
            ) : (
              runs.map((r) => (
                <div
                  key={r.runId}
                  className="text-[12px] p-2.5 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] flex items-center justify-between"
                >
                  <div>
                    <span className="font-mono font-bold text-[#556D10] dark:text-[#D9F99D]">
                      {r.status}
                    </span>
                    <span className="text-[11px] text-[var(--studio-muted)] ml-2">
                      {r.rowsCount} filas
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--studio-muted)] truncate max-w-[160px]">
                    {r.artifactStorageKey ?? '-'}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
