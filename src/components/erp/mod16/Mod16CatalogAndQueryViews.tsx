'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Download,
  FileSpreadsheet,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type {
  KpiEvalDto,
  QueryCategoryDto,
  QueryExecResultDto,
  QueryExecutionLogDto,
  SavedQueryDto,
  SearchResultDto,
  SemanticModelDto,
} from '@/modules/reporting/reporting-shared';
import type { StandardReportMeta } from '@/modules/reporting/reporting-semantic-catalog';
import {
  formatMod16DocType,
  MOD16_BTN_PRIMARY,
  MOD16_BTN_SECONDARY,
  MOD16_INPUT,
  Mod16Notice,
  mod16DownloadBlob,
  mod16FetchJson,
  mod16StopSubmit,
} from './mod16-client';

interface OperationalPulseDto {
  activeItemsCount: number;
  lowStockItemsCount: number;
  monthInvoicesCount: number;
  monthSalesLc: number;
  activeProductionOrdersCount: number;
  openServiceCallsCount: number;
  activeEmployeesCount: number;
  activeProjectsCount: number;
}

interface OverviewResponse {
  companyId: number;
  catalog: StandardReportMeta[];
  categories: QueryCategoryDto[];
  savedQueries: SavedQueryDto[];
  executionLogs: QueryExecutionLogDto[];
  evaluatedKpis: KpiEvalDto[];
  semanticModels: SemanticModelDto[];
  operationalPulse?: OperationalPulseDto;
}

export function Mod16OverviewHub() {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [searchResults, setSearchResults] = useState<SearchResultDto[]>([]);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const loadOverview = useCallback(async () => {
    try {
      const data = await mod16FetchJson<OverviewResponse>('/api/v1/reporting/overview');
      setOverview(data);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'No se pudo cargar el centro de BI.',
        ok: null,
      });
    }
  }, []);

  const runSearch = useCallback(
    async (q: string, objTypeFilter: string) => {
      if (!q.trim()) {
        setSearchResults([]);
        return;
      }
      setLoadingSearch(true);
      try {
        const params = new URLSearchParams({ q: q.trim(), top: '12' });
        if (objTypeFilter !== 'ALL') {
          params.set('types', objTypeFilter);
        }
        const res = await mod16FetchJson<{ results: SearchResultDto[] }>(
          `/api/v1/reporting/search?${params.toString()}`
        );
        setSearchResults(res.results);
      } catch (e) {
        setNotice({
          error: e instanceof Error ? e.message : 'Error en Enterprise Search.',
          ok: null,
        });
      } finally {
        setLoadingSearch(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleReindex = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod16FetchJson<{ indexed: number }>('/api/v1/reporting/search', {
        method: 'POST',
      });
      setNotice({
        error: null,
        ok: `Índice de búsqueda actualizado (${res.indexed} entidades indexadas con pg_trgm + FTS).`,
      });
      await runSearch(searchQuery, typeFilter);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error al reindexar.',
        ok: null,
      });
    }
  };

  const quickLinks = [
    {
      href: '/erp/reports/catalog',
      title: 'Catálogo de informes estándar',
      desc: 'Balance General cuadrado con resultado en curso, PyG, Sumas y Saldos, Libro Mayor y RG 90.',
    },
    {
      href: '/erp/reports/query-manager',
      title: 'Query Manager SQL & Visual Builder',
      desc: 'Consultas parametrizadas [%0] bajo sandbox de 7 barreras AST y exportación streaming XLSX/CSV/PDF.',
    },
    {
      href: '/erp/reports/layouts',
      title: 'Layouts y secuencias de impresión',
      desc: 'Precedencia Socio > Usuario > Sucursal > Empresa y generación de PDF / etiquetas térmicas ZPL.',
    },
    {
      href: '/erp/reports/dashboards',
      title: 'KPIs y Dashboards ejecutivos',
      desc: 'Tarjetas de indicadores con semáforos determinísticos y gráficos sobre modelos semánticos.',
    },
    {
      href: '/erp/reports/pivot',
      title: 'Análisis interactivo Pivot / Cubos',
      desc: 'Cruces multidimensionales dinámicos con regla estricta de no-suma heterogénea por moneda.',
    },
    {
      href: '/erp/reports/schedules',
      title: 'Informes programados y macros',
      desc: 'Programación cron con macros calendarios exactas ($PREVIOUS_MONTH_END) y envío automático.',
    },
    {
      href: '/erp/reports/ai-copilot',
      title: 'Copiloto IA Analítico & Anomalías',
      desc: 'Preguntas en lenguaje natural convertidas a SQL validado por AST y detección de desvíos.',
    },
  ];

  const kpis = overview?.evaluatedKpis ?? [];
  const pulse = overview?.operationalPulse;

  return (
    <div className="space-y-6">
      <Mod16Notice error={notice.error} ok={notice.ok} />

      {pulse && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Pulso Operativo ERP (Datos en Tiempo Real)
            </h2>
            <Link href="/erp/reports/dashboards" className={MOD16_BTN_SECONDARY}>
              Ver Tablero Ejecutivo PY
            </Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              {
                href: '/erp/sales',
                label: 'Ventas del mes',
                val: `Gs. ${Number(pulse.monthSalesLc ?? 0).toLocaleString('es-PY')}`,
                sub: `${pulse.monthInvoicesCount} factura(s)`,
              },
              {
                href: '/erp/inventory',
                label: 'Artículos bajo mínimo',
                val: String(pulse.lowStockItemsCount),
                sub: `De ${pulse.activeItemsCount} activos`,
              },
              {
                href: '/erp/production/orders',
                label: 'Órdenes de producción',
                val: String(pulse.activeProductionOrdersCount),
                sub: 'Planificadas / Liberadas',
              },
              {
                href: '/erp/service/calls',
                label: 'Tickets abiertos',
                val: String(pulse.openServiceCallsCount),
                sub: 'Mesa de ayuda SLA',
              },
              {
                href: '/erp/hr/employees',
                label: 'Colaboradores activos',
                val: String(pulse.activeEmployeesCount),
                sub: 'Nómina y RRHH',
              },
              {
                href: '/erp/projects/manage',
                label: 'Proyectos activos',
                val: String(pulse.activeProjectsCount),
                sub: 'En ejecución',
              },
            ].map((card) => (
              <Link
                key={card.label}
                href={card.href}
                className="studio-card rounded-[12px] p-3.5 border border-[var(--studio-border)] hover:border-[#6E8B14] transition-colors space-y-1"
              >
                <p className="text-[11.5px] font-medium text-[var(--studio-muted)]">{card.label}</p>
                <p className="text-[18px] font-bold text-[var(--studio-ink)] tabular-nums">{card.val}</p>
                <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">{card.sub}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="studio-card rounded-[13px] p-5 space-y-4 border border-[var(--studio-border)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
              Búsqueda Empresarial (Enterprise Search)
            </h2>
            <p className="text-[13px] text-[var(--studio-muted)]">
              Localizá socios de negocio, artículos, facturas electrónicas y cuentas contables respetando RLS y confidencialidad.
            </p>
          </div>
          <button type="button" onClick={handleReindex} className={MOD16_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" />
            Reindexar catálogo
          </button>
        </div>

        <form
          onSubmit={(e) => {
            mod16StopSubmit(e);
            void runSearch(searchQuery, typeFilter);
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5"
        >
          <div className="md:col-span-7 relative">
            <Search className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por código, razón social, factura CDC o cuenta (soporta errores de tipeo)..."
              className={`${MOD16_INPUT} pl-9`}
            />
          </div>
          <div className="md:col-span-3">
            <select
              aria-label="Filtrar por tipo de objeto"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                void runSearch(searchQuery, e.target.value);
              }}
              className={MOD16_INPUT}
            >
              <option value="ALL">Todos los registros</option>
              <option value="2">Socios de Negocio</option>
              <option value="4">Artículos e Inventario</option>
              <option value="13">Facturas y Ventas</option>
              <option value="1">Cuentas Contables</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={loadingSearch}
              className={`${MOD16_BTN_PRIMARY} w-full justify-center`}
            >
              <Search className="w-3.5 h-3.5" />
              {loadingSearch ? 'Buscando...' : 'Buscar'}
            </button>
          </div>
        </form>

        {searchResults.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
            {searchResults.map((hit) => (
              <Link
                key={`${hit.objType}-${hit.entityKey}`}
                href={hit.href}
                className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#556D10] transition-colors flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-[#556D10]/15 text-[#556D10] dark:text-[#D9F99D] text-[10px] font-bold">
                      {formatMod16DocType(hit.objType)}
                    </span>
                    <span className="text-[11px] font-mono text-[var(--studio-muted)] truncate">
                      {hit.displayCode}
                    </span>
                  </div>
                  <p className="text-[13px] font-bold text-[var(--studio-ink)] truncate mt-1">
                    {hit.displayTitle}
                  </p>
                  {hit.subtitle && (
                    <p className="text-[11px] text-[var(--studio-muted)] truncate">
                      {hit.subtitle}
                    </p>
                  )}
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--studio-muted)] shrink-0 mt-1" />
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Indicadores Clave (KPIs en tiempo real)
          </h2>
          <Link href="/erp/reports/dashboards" className={MOD16_BTN_SECONDARY}>
            Abrir Diseñador de Dashboards
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {kpis.length === 0 ? (
            <div className="md:col-span-3 studio-card rounded-[12px] p-4 text-[13px] text-[var(--studio-muted)] border border-[var(--studio-border)]">
              Calculando métricas desde los modelos semánticos en PostgreSQL...
            </div>
          ) : (
            kpis.map((kpi) => {
              const badgeColor =
                kpi.statusLight === 'GREEN'
                  ? 'bg-[#556D10]/15 text-[#3B4D0B] dark:text-[#D9F99D]'
                  : kpi.statusLight === 'RED'
                    ? 'bg-[#B42318]/15 text-[#B42318] dark:text-[#FCA5A5]'
                    : 'bg-[#B45309]/15 text-[#B45309] dark:text-[#FCD34D]';
              return (
                <div
                  key={kpi.kpiId}
                  className="studio-card rounded-[12px] p-4 space-y-2 border border-[var(--studio-border)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[var(--studio-muted)]">
                      {kpi.name}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badgeColor}`}>
                      {kpi.statusLight}
                    </span>
                  </div>
                  <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
                    {kpi.unitFormat === 'CURRENCY'
                      ? `Gs. ${Number(kpi.currentValue).toLocaleString('es-PY')}`
                      : kpi.currentValue}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-[var(--studio-muted)]">
                    <span>
                      Meta:{' '}
                      {kpi.goalValue
                        ? Number(kpi.goalValue).toLocaleString('es-PY')
                        : 'Sin meta'}
                    </span>
                    {kpi.deltaPct && (
                      <span className="font-mono font-bold">
                        Variación: {Number(kpi.deltaPct) >= 0 ? '+' : ''}
                        {kpi.deltaPct}%
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
          Herramientas del Módulo de Informes, BI e IA
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {quickLinks.map((card) => (
            <Link
              key={card.href}
              href={card.href}
              className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] hover:border-[#556D10] transition-colors flex flex-col justify-between gap-3"
            >
              <div className="space-y-1">
                <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">{card.title}</h3>
                <p className="text-[12.5px] text-[var(--studio-muted)] leading-relaxed">
                  {card.desc}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#556D10] dark:text-[#A3E635]">
                Abrir pantalla <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

export function Mod16StandardCatalogScreen() {
  const [catalog, setCatalog] = useState<StandardReportMeta[]>([]);
  const [reportCode, setReportCode] = useState('FIN_BALANCE_SHEET');
  const [fromDate, setFromDate] = useState('2026-01-01');
  const [toDate, setToDate] = useState('2026-12-31');
  const [dim1Code, setDim1Code] = useState('');
  const [excludeClosing, setExcludeClosing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{
    reportCode: string;
    title: string;
    fromDate: string;
    toDate: string;
    columns: string[];
    rows: Array<Record<string, unknown>>;
    summary: Record<string, string | boolean>;
  } | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const runReport = useCallback(
    async (codeOverride?: string) => {
      const target = codeOverride ?? reportCode;
      setLoading(true);
      setNotice({ error: null, ok: null });
      try {
        const res = await mod16FetchJson<NonNullable<typeof result>>(
          '/api/v1/reporting/catalog',
          {
            method: 'POST',
            body: JSON.stringify({
              reportCode: target,
              fromDate,
              toDate,
              dim1Code: dim1Code.trim() || null,
              excludeClosingEntries: excludeClosing,
            }),
          }
        );
        setResult(res);
      } catch (e) {
        setNotice({
          error: e instanceof Error ? e.message : 'Error ejecutando el informe.',
          ok: null,
        });
      } finally {
        setLoading(false);
      }
    },
    [reportCode, fromDate, toDate, dim1Code, excludeClosing]
  );

  useEffect(() => {
    mod16FetchJson<{ catalog: StandardReportMeta[] }>('/api/v1/reporting/catalog')
      .then((d) => setCatalog(d.catalog))
      .catch(() => undefined);
    void runReport('FIN_BALANCE_SHEET');
  }, [runReport]);

  const exportCsvLocal = () => {
    if (!result || result.columns.length === 0) return;
    const header = result.columns.join(',');
    const body = result.rows.map((r) =>
      result.columns
        .map((c) => `"${String(r[c] ?? '').replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([`\uFEFF${header}\n${body.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.reportCode}_${result.toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <Mod16Notice error={notice.error} ok={notice.ok} />

      <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Catálogo de Informes Estándar y Financieros
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Estados contables roll-up, Libro Mayor, Ventas, Libro IVA RG 90, Antigüedad y Valoración de Inventario.
            </p>
          </div>
          {result && (
            <button type="button" onClick={exportCsvLocal} className={MOD16_BTN_SECONDARY}>
              <Download className="w-3.5 h-3.5" /> Descargar CSV
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            mod16StopSubmit(e);
            void runReport();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-4 space-y-1">
            <label className="text-[12px] font-semibold text-[var(--studio-muted)]">
              Informe estándar
            </label>
            <select
              value={reportCode}
              onChange={(e) => {
                setReportCode(e.target.value);
                void runReport(e.target.value);
              }}
              className={MOD16_INPUT}
            >
              {(catalog.length > 0
                ? catalog
                : [{ reportCode: 'FIN_BALANCE_SHEET', name: 'Balance General', moduleArea: 'Finanzas' }]
              ).map((item) => (
                <option key={item.reportCode} value={item.reportCode}>
                  [{item.moduleArea}] {item.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[12px] font-semibold text-[var(--studio-muted)]">
              Desde (fecha o macro)
            </label>
            <input
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className={MOD16_INPUT}
            />
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[12px] font-semibold text-[var(--studio-muted)]">
              Hasta (fecha o macro)
            </label>
            <input
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className={MOD16_INPUT}
            />
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[12px] font-semibold text-[var(--studio-muted)]">
              Centro Costo (Dim1)
            </label>
            <input
              value={dim1Code}
              onChange={(e) => setDim1Code(e.target.value)}
              placeholder="Ej. ADM"
              className={MOD16_INPUT}
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={loading}
              className={`${MOD16_BTN_PRIMARY} w-full justify-center`}
            >
              <Play className="w-3.5 h-3.5" /> {loading ? 'Generando...' : 'Ejecutar'}
            </button>
          </div>
        </form>

        <label className="inline-flex items-center gap-2 text-[12px] text-[var(--studio-muted)] cursor-pointer">
          <input
            type="checkbox"
            checked={excludeClosing}
            onChange={(e) => setExcludeClosing(e.target.checked)}
          />
          Excluir asientos de cierre de período (TransType -3)
        </label>
      </div>

      {result && (
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">{result.title}</h3>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Período resuelto: {result.fromDate} al {result.toDate} · {result.rows.length} filas
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(result.summary).map(([k, v]) => (
                <span
                  key={k}
                  className={`px-2.5 py-1 rounded-[7px] text-[11px] font-mono font-bold border ${
                    k === 'balanceSheetOutOfBalance' && v === false
                      ? 'bg-[#556D10]/15 border-[#556D10]/40 text-[#3B4D0B] dark:text-[#D9F99D]'
                      : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-ink)]'
                  }`}
                >
                  {k}: {String(v)}
                </span>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                  {result.columns.map((c) => (
                    <th key={c} className="py-2 px-2.5 font-semibold whitespace-nowrap">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={Math.max(1, result.columns.length)}
                      className="py-6 text-center text-[var(--studio-muted)]"
                    >
                      Sin registros para el rango seleccionado.
                    </td>
                  </tr>
                ) : (
                  result.rows.map((row, idx) => (
                    <tr
                      key={idx}
                      className="border-b border-[var(--studio-border)]/50 hover:bg-[var(--studio-surface)]"
                    >
                      {result.columns.map((col) => (
                        <td
                          key={col}
                          className="py-2 px-2.5 font-mono text-[12px] text-[var(--studio-ink)] tabular-nums whitespace-nowrap"
                        >
                          {String(row[col] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export function Mod16QueryManagerScreen() {
  const [categories, setCategories] = useState<QueryCategoryDto[]>([]);
  const [queries, setQueries] = useState<SavedQueryDto[]>([]);
  const [logs, setLogs] = useState<QueryExecutionLogDto[]>([]);
  const [selectedQueryId, setSelectedQueryId] = useState<number | null>(null);
  const [mode, setMode] = useState<'SQL' | 'VISUAL'>('SQL');

  const [queryCode, setQueryCode] = useState('QRY_CUSTOM_01');
  const [queryName, setQueryName] = useState('Consulta personalizada');
  const [categoryId, setCategoryId] = useState<number>(0);
  const [sqlText, setSqlText] = useState(
    `SELECT bp_code, bp_name, currency_code, balance_lc FROM bp_master WHERE bp_type = '[%0]' ORDER BY balance_lc DESC LIMIT 20`
  );
  const [paramValues, setParamValues] = useState<Record<string, string>>({ '[%0]': 'CUSTOMER' });

  // Visual builder state
  const [vbSource, setVbSource] = useState('analytics.sem_sales_analysis');
  const [vbColumns, setVbColumns] = useState('bp_code, bp_name, currency_code, total_lc');
  const [vbFilterField, setVbFilterField] = useState('currency_code');
  const [vbFilterOp, setVbFilterOp] = useState<'=' | '>' | '<' | 'ILIKE'>('=');
  const [vbFilterValue, setVbFilterValue] = useState('PYG');

  const [execResult, setExecResult] = useState<QueryExecResultDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const detectedTokens = useMemo(() => {
    const matches = sqlText.match(/\[%\d+\]/g) ?? [];
    return Array.from(new Set(matches));
  }, [sqlText]);

  const loadAll = useCallback(async () => {
    try {
      const data = await mod16FetchJson<{
        queries: SavedQueryDto[];
        categories: QueryCategoryDto[];
        executionLogs: QueryExecutionLogDto[];
      }>('/api/v1/reporting/queries');
      setQueries(data.queries);
      setCategories(data.categories);
      setLogs(data.executionLogs);
      if (data.categories.length > 0 && categoryId === 0) {
        setCategoryId(data.categories[0].categoryId);
      }
      if (data.queries.length > 0 && selectedQueryId === null) {
        const first = data.queries[0];
        setSelectedQueryId(first.queryId);
        setSqlText(first.sqlText);
        setQueryName(first.name);
        setQueryCode(first.queryCode);
      }
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando Query Manager.',
        ok: null,
      });
    }
  }, [categoryId, selectedQueryId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectSavedQuery = (q: SavedQueryDto) => {
    setSelectedQueryId(q.queryId);
    setQueryCode(q.queryCode);
    setQueryName(q.name);
    setCategoryId(q.categoryId);
    setSqlText(q.sqlText);
    const nextParams: Record<string, string> = {};
    for (const p of q.parametersSchema) {
      if (p.defaultValue) nextParams[p.token] = p.defaultValue;
    }
    if (Object.keys(nextParams).length > 0) {
      setParamValues(nextParams);
    }
    setNotice({ error: null, ok: null });
  };

  const handleExecuteSql = async () => {
    setBusy(true);
    setNotice({ error: null, ok: null });
    try {
      const res = await mod16FetchJson<QueryExecResultDto>(
        '/api/v1/reporting/queries/ad-hoc/execute',
        {
          method: 'POST',
          body: JSON.stringify({
            sqlText,
            parameters: paramValues,
            limit: 200,
          }),
        }
      );
      setExecResult(res);
      setNotice({
        error: null,
        ok: `Ejecutada bajo sandbox AST en ${res.durationMs} ms · ${res.rowCount} filas.`,
      });
      await loadAll();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Consulta rechazada por el sandbox.',
        ok: null,
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveQuery = async () => {
    setBusy(true);
    setNotice({ error: null, ok: null });
    try {
      const payload =
        mode === 'VISUAL'
          ? {
              categoryId: categoryId || undefined,
              queryCode,
              name: queryName,
              queryType: 'VISUAL_BUILDER' as const,
              visualSpec: {
                sourceTable: vbSource,
                columns: vbColumns
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
                filterField: vbFilterField.trim() || undefined,
                filterOperator: vbFilterOp,
                filterValue: vbFilterValue,
                limit: 100,
              },
            }
          : {
              categoryId: categoryId || undefined,
              queryCode,
              name: queryName,
              queryType: 'USER_SQL' as const,
              sqlText,
              parametersSchema: detectedTokens.map((t, i) => ({
                token: t,
                name: `param_${i}`,
                label: `Parámetro ${t}`,
                type: 'STRING' as const,
                defaultValue: paramValues[t] ?? '',
              })),
            };
      const res = await mod16FetchJson<{ query: SavedQueryDto }>('/api/v1/reporting/queries', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSqlText(res.query.sqlText);
      setSelectedQueryId(res.query.queryId);
      setNotice({ error: null, ok: `Consulta guardada (${res.query.queryCode}).` });
      await loadAll();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'No se pudo guardar la consulta.',
        ok: null,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (format: 'XLSX' | 'CSV' | 'PDF') => {
    setBusy(true);
    setNotice({ error: null, ok: null });
    try {
      const url = selectedQueryId
        ? `/api/v1/reporting/queries/${selectedQueryId}/export`
        : `/api/v1/reporting/queries/ad-hoc/execute`;
      const res = await mod16DownloadBlob(
        url,
        {
          sqlText,
          parameters: paramValues,
          format,
          sheetName: queryCode,
        },
        `${queryCode}.${format.toLowerCase()}`
      );
      setNotice({
        error: null,
        ok: `Exportado ${res.filename} (${res.rowCount} filas vía cursor streaming).`,
      });
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error al exportar.',
        ok: null,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Mod16Notice error={notice.error} ok={notice.ok} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <aside className="lg:col-span-4 studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Consultas Guardadas ({queries.length})
            </h2>
            <FileSpreadsheet className="w-4 h-4 text-[var(--studio-muted)]" />
          </div>
          <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
            {queries.map((q) => (
              <button
                key={q.queryId}
                type="button"
                onClick={() => selectSavedQuery(q)}
                className={`w-full text-left rounded-[9px] p-2.5 border transition-colors cursor-pointer ${
                  selectedQueryId === q.queryId
                    ? 'border-[#556D10] bg-[#556D10]/10'
                    : 'border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#556D10]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-bold text-[var(--studio-ink)] truncate">
                    {q.name}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--studio-muted)] shrink-0">
                    {q.queryType}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-[var(--studio-muted)] truncate mt-0.5">
                  {q.queryCode} · {q.categoryName ?? 'General'}
                </p>
              </button>
            ))}
          </div>
        </aside>

        <section className="lg:col-span-8 studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Generador SQL Read-Only & Constructor Visual
              </h2>
              <p className="text-[12px] text-[var(--studio-muted)]">
                7 barreras AST activas: bloquea mutaciones, comentarios maliciosos, tablas salariales y aplica vistas seguras.
              </p>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setMode('SQL')}
                className={mode === 'SQL' ? MOD16_BTN_PRIMARY : MOD16_BTN_SECONDARY}
              >
                Editor SQL
              </button>
              <button
                type="button"
                onClick={() => setMode('VISUAL')}
                className={mode === 'VISUAL' ? MOD16_BTN_PRIMARY : MOD16_BTN_SECONDARY}
              >
                Constructor Visual
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <input
              value={queryCode}
              onChange={(e) => setQueryCode(e.target.value)}
              placeholder="Código consulta"
              className={MOD16_INPUT}
            />
            <input
              value={queryName}
              onChange={(e) => setQueryName(e.target.value)}
              placeholder="Nombre descriptivo"
              className={MOD16_INPUT}
            />
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(Number(e.target.value))}
              className={MOD16_INPUT}
            >
              {categories.map((c) => (
                <option key={c.categoryId} value={c.categoryId}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {mode === 'SQL' ? (
            <div className="space-y-3">
              <textarea
                rows={5}
                value={sqlText}
                onChange={(e) => setSqlText(e.target.value)}
                aria-label="Consulta SQL de solo lectura"
                className={`${MOD16_INPUT} font-mono text-[12.5px]`}
              />
              {detectedTokens.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[var(--studio-surface)] p-3 rounded-[9px] border border-[var(--studio-border)]">
                  {detectedTokens.map((tok) => (
                    <div key={tok} className="space-y-1">
                      <label className="text-[11px] font-mono font-bold text-[var(--studio-muted)]">
                        Token {tok}
                      </label>
                      <input
                        value={paramValues[tok] ?? ''}
                        onChange={(e) =>
                          setParamValues((prev) => ({ ...prev, [tok]: e.target.value }))
                        }
                        className={MOD16_INPUT}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[var(--studio-surface)] p-3.5 rounded-[10px] border border-[var(--studio-border)]">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Vista / Tabla permitida
                </label>
                <select
                  value={vbSource}
                  onChange={(e) => setVbSource(e.target.value)}
                  className={MOD16_INPUT}
                >
                  <option value="analytics.sem_sales_analysis">analytics.sem_sales_analysis</option>
                  <option value="analytics.sem_gl_balances">analytics.sem_gl_balances</option>
                  <option value="analytics.sem_inventory_status">analytics.sem_inventory_status</option>
                  <option value="analytics.sem_bp_receivables">analytics.sem_bp_receivables</option>
                  <option value="bp_master">bp_master</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Columnas (separadas por coma)
                </label>
                <input
                  value={vbColumns}
                  onChange={(e) => setVbColumns(e.target.value)}
                  className={`${MOD16_INPUT} font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Campo de filtro
                </label>
                <input
                  value={vbFilterField}
                  onChange={(e) => setVbFilterField(e.target.value)}
                  className={`${MOD16_INPUT} font-mono`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                    Operador
                  </label>
                  <select
                    value={vbFilterOp}
                    onChange={(e) => setVbFilterOp(e.target.value as '=' | '>' | '<' | 'ILIKE')}
                    className={MOD16_INPUT}
                  >
                    <option value="=">=</option>
                    <option value=">">&gt;</option>
                    <option value="<">&lt;</option>
                    <option value="ILIKE">ILIKE</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                    Valor
                  </label>
                  <input
                    value={vbFilterValue}
                    onChange={(e) => setVbFilterValue(e.target.value)}
                    className={MOD16_INPUT}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleExecuteSql}
              className={MOD16_BTN_PRIMARY}
            >
              <Play className="w-3.5 h-3.5" /> Ejecutar Consulta (Read-Only)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveQuery}
              className={MOD16_BTN_SECONDARY}
            >
              <Plus className="w-3.5 h-3.5" /> Guardar Consulta
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExport('XLSX')}
              className={MOD16_BTN_SECONDARY}
            >
              <Download className="w-3.5 h-3.5" /> Exportar Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExport('CSV')}
              className={MOD16_BTN_SECONDARY}
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExport('PDF')}
              className={MOD16_BTN_SECONDARY}
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
          </div>

          {execResult && (
            <div className="space-y-2 pt-2 border-t border-[var(--studio-border)]">
              <div className="flex flex-wrap items-center justify-between text-[12px] text-[var(--studio-muted)]">
                <span>
                  Filas devueltas: <strong className="text-[var(--studio-ink)]">{execResult.rowCount}</strong>{' '}
                  · Duración: {execResult.durationMs} ms
                </span>
                <span className="font-mono text-[11px]">
                  SHA-256: {execResult.sqlHashSha256.slice(0, 14)}
                </span>
              </div>
              <div className="overflow-x-auto max-h-[320px]">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                      {execResult.columns.map((c) => (
                        <th key={c} className="py-1.5 px-2 font-semibold whitespace-nowrap">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {execResult.rows.map((r, i) => (
                      <tr key={i} className="border-b border-[var(--studio-border)]/40">
                        {execResult.columns.map((col) => (
                          <td key={col} className="py-1.5 px-2 font-mono tabular-nums whitespace-nowrap">
                            {String(r[col] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#556D10]" />
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
            Auditoría Forense de Consultas (rpt_query_execution_logs)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                <th className="py-1.5 px-2">Canal</th>
                <th className="py-1.5 px-2">Estado</th>
                <th className="py-1.5 px-2">Filas</th>
                <th className="py-1.5 px-2">Tiempo (ms)</th>
                <th className="py-1.5 px-2">Hash SQL</th>
                <th className="py-1.5 px-2">Código Error</th>
              </tr>
            </thead>
            <tbody>
              {logs.slice(0, 10).map((l) => (
                <tr key={l.execId} className="border-b border-[var(--studio-border)]/40">
                  <td className="py-1.5 px-2 font-mono">{l.sourceChannel}</td>
                  <td className="py-1.5 px-2 font-mono font-bold">
                    <span
                      className={
                        l.status === 'SUCCESS'
                          ? 'text-[#556D10] dark:text-[#D9F99D]'
                          : 'text-[#B42318] dark:text-[#FCA5A5]'
                      }
                    >
                      {l.status}
                    </span>
                  </td>
                  <td className="py-1.5 px-2 font-mono tabular-nums">{l.rowsReturned}</td>
                  <td className="py-1.5 px-2 font-mono tabular-nums">{l.durationMs}</td>
                  <td className="py-1.5 px-2 font-mono">{l.sqlHashSha256.slice(0, 12)}</td>
                  <td className="py-1.5 px-2 font-mono text-[var(--studio-muted)]">
                    {l.errorCode ?? '-'}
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
