'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ErpResponsiveTable } from '@/components/erp/core/ErpResponsiveTable';

function mod15TodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function mod15AddDaysIso(days: number): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}
import { FolderPlus, Plus, RefreshCw } from 'lucide-react';
import {
  fmtMod15Num,
  fmtMod15Pyg,
  MOD15_BTN_PRIMARY,
  MOD15_BTN_SECONDARY,
  MOD15_INPUT,
  mod15FetchJson,
  Mod15Notice,
  type Mod15OverviewData,
} from './mod15-client';

export function Mod15OverviewHub() {
  const [overview, setOverview] = useState<Mod15OverviewData | null>(null);
  const [activeCatalog, setActiveCatalog] = useState<'stages' | 'tasks' | 'issue-areas'>('stages');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const ov = await mod15FetchJson<Mod15OverviewData>('/api/v1/projects/overview');
      setOverview(ov);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando centro de proyectos');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    setOk(null);
    try {
      await mod15FetchJson(`/api/v1/projects/setup/${activeCatalog}`, {
        method: 'POST',
        body: JSON.stringify({ code, name }),
      });
      setCode('');
      setName('');
      setOk(`Catálogo '${activeCatalog}' actualizado.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando en catálogo');
    }
  };

  const rows: Array<Record<string, unknown>> = overview
    ? ((
        {
          stages: overview.stageCatalog,
          tasks: overview.taskCatalog,
          'issue-areas': overview.issueAreas,
        }[activeCatalog] ?? []
      ) as Array<Record<string, unknown>>)
    : [];

  return (
    <div className="space-y-4">
      <Mod15Notice error={error} ok={ok} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] p-3.5 border border-[var(--studio-border)]">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Proyectos Activos</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] mt-1">
            {overview?.kpis.activeProjects ?? 0} / {overview?.kpis.rootProjects ?? 0}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] mt-0.5">
            Subproyectos WBS: {overview?.kpis.subprojectsCount ?? 0}
          </p>
        </div>

        <div className="studio-card rounded-[12px] p-3.5 border border-[var(--studio-border)]">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Presupuesto Contractual</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] mt-1">
            {fmtMod15Pyg(overview?.kpis.portfolioRevenueLc)} Gs.
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] mt-0.5">
            Costo BAC: {fmtMod15Pyg(overview?.kpis.portfolioPlannedCostLc)} Gs.
          </p>
        </div>

        <div className="studio-card rounded-[12px] p-3.5 border border-[var(--studio-border)]">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Costo Real vs Facturado</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] mt-1">
            {fmtMod15Pyg(overview?.kpis.portfolioActualCostLc)} Gs.
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] mt-0.5">
            Facturado: {fmtMod15Pyg(overview?.kpis.portfolioInvoicedLc)} Gs.
          </p>
        </div>

        <div className="studio-card rounded-[12px] p-3.5 border border-[var(--studio-border)]">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Asuntos Abiertos</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] mt-1">
            {overview?.kpis.openIssues ?? 0}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] mt-0.5">
            Cerrados: {overview?.kpis.closedIssues ?? 0}
          </p>
        </div>
      </div>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Catálogos de proyectos
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Etapas estándar, tareas y áreas reutilizables en tus proyectos.
            </p>
          </div>
          <div className="flex gap-1.5">
            {(
              [
                ['stages', 'Etapas Estándar'],
                ['tasks', 'Tareas Estándar'],
                ['issue-areas', 'Áreas de Asuntos'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActiveCatalog(k)}
                className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold border cursor-pointer transition-colors ${
                  activeCatalog === k
                    ? 'studio-pill-active'
                    : 'border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label htmlFor="prj-cat-code" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Código
            </label>
            <input id="prj-cat-code" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="Ej. PRU-SAT" className={MOD15_INPUT} />
          </div>
          <div>
            <label htmlFor="prj-cat-name" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Nombre / Descripción
            </label>
            <input id="prj-cat-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Nombre del catálogo" className={MOD15_INPUT} />
          </div>
          <div className="flex items-end">
            <button type="submit" className={MOD15_BTN_PRIMARY + ' w-full justify-center'}>
              <Plus className="w-3.5 h-3.5" />
              <span>Guardar en Catálogo</span>
            </button>
          </div>
        </form>

        <ErpResponsiveTable
          rows={rows}
          rowKey={(r, i) => `${String(r.code ?? i)}-${i}`}
          emptyText="No hay registros en este catálogo."
          mobileTitle={(r) => <span className="font-medium text-[var(--studio-ink)]">{String(r.name ?? '')}</span>}
          mobileSubtitle={(r) => <span className="font-mono text-[11px]">{String(r.code ?? '')}</span>}
          columns={[
            {
              key: 'code',
              header: 'Código',
              cellClassName: 'font-mono text-[12px]',
              render: (r) => String(r.code ?? ''),
            },
            {
              key: 'name',
              header: 'Nombre',
              cellClassName: 'font-medium text-[var(--studio-ink)]',
              render: (r) => String(r.name ?? ''),
            },
          ]}
        />
      </section>
    </div>
  );
}

export function Mod15FinancialProjectsView() {
  const [rows, setRows] = useState<Mod15OverviewData['financialProjects']>([]);
  const [projectCode, setProjectCode] = useState('');
  const [name, setName] = useState('');
  const [validFrom, setValidFrom] = useState(mod15TodayIso);
  const [validTo, setValidTo] = useState(() => mod15AddDaysIso(365));
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod15FetchJson<{ rows: Mod15OverviewData['financialProjects'] }>(
        '/api/v1/projects/setup/financial-projects'
      );
      setRows(res.rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando proyectos financieros');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    setOk(null);
    try {
      await mod15FetchJson('/api/v1/projects/setup/financial-projects', {
        method: 'POST',
        body: JSON.stringify({ projectCode, name, validFrom, validTo }),
      });
      setOk(`Proyecto financiero '${projectCode}' guardado.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando proyecto financiero');
    }
  };

  return (
    <div className="space-y-4">
      <Mod15Notice error={error} ok={ok} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Nuevo Proyecto Financiero
          </h2>
          <form onSubmit={handleSave} className="space-y-2.5">
            <div>
              <label htmlFor="fp-code" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Código Analítico (project_code)
              </label>
              <input id="fp-code" value={projectCode} onChange={(e) => setProjectCode(e.target.value)} required className={MOD15_INPUT} />
            </div>
            <div>
              <label htmlFor="fp-name" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Nombre del Proyecto Financiero
              </label>
              <input id="fp-name" value={name} onChange={(e) => setName(e.target.value)} required className={MOD15_INPUT} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="fp-from" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Válido Desde
                </label>
                <input id="fp-from" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className={MOD15_INPUT} />
              </div>
              <div>
                <label htmlFor="fp-to" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Válido Hasta
                </label>
                <input id="fp-to" type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} className={MOD15_INPUT} />
              </div>
            </div>
            <button type="submit" className={MOD15_BTN_PRIMARY + ' w-full justify-center'}>
              <Plus className="w-3.5 h-3.5" />
              <span>Registrar Código Financiero</span>
            </button>
          </form>
        </section>

        <section className="lg:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Catálogo de Proyectos Financieros ({rows.length})
          </h2>
          <ErpResponsiveTable
            rows={rows}
            rowKey={(r) => r.project_code}
            emptyText="Sin códigos de proyecto financiero registrados."
            mobileTitle={(r) => <span className="font-medium text-[var(--studio-ink)]">{r.name}</span>}
            mobileSubtitle={(r) => (
              <span className="font-mono text-[11px] tabular-nums">
                {r.project_code} · {r.valid_from ?? '—'} .. {r.valid_to ?? '—'}
              </span>
            )}
            mobileBadge={(r) => (
              <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] text-[11px] font-semibold">
                {r.is_active ? 'Activo' : 'Inactivo'}
              </span>
            )}
            columns={[
              {
                key: 'code',
                header: 'Código',
                cellClassName: 'font-mono font-semibold text-[var(--studio-ink)]',
                render: (r) => r.project_code,
              },
              {
                key: 'name',
                header: 'Nombre',
                cellClassName: 'font-medium',
                render: (r) => r.name,
              },
              {
                key: 'validity',
                header: 'Vigencia',
                cellClassName: 'font-mono text-[12px] tabular-nums',
                render: (r) => `${r.valid_from ?? '—'} .. ${r.valid_to ?? '—'}`,
              },
              {
                key: 'status',
                header: 'Estado',
                render: (r) => (
                  <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] text-[11px] font-semibold">
                    {r.is_active ? 'Activo' : 'Inactivo'}
                  </span>
                ),
              },
            ]}
          />
        </section>
      </div>
    </div>
  );
}

export function Mod15ManageProjectsView() {
  const [overview, setOverview] = useState<Mod15OverviewData | null>(null);
  const [projects, setProjects] = useState<Array<Record<string, unknown>>>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [summary, setSummary] = useState<{
    project: Record<string, unknown> & {
      stages?: Array<Record<string, unknown>>;
      issues?: Array<Record<string, unknown>>;
      linkedDocuments?: Array<Record<string, unknown>>;
    };
    evm: Record<string, unknown>;
  } | null>(null);

  const [name, setName] = useState('');
  const [finCode, setFinCode] = useState('');
  const [projectType, setProjectType] = useState<'EXTERNAL' | 'INTERNAL'>('EXTERNAL');
  const [bpCode, setBpCode] = useState('');
  const [plannedRev, setPlannedRev] = useState('');
  const [plannedCost, setPlannedCost] = useState('');
  const [stageDesc, setStageDesc] = useState('');
  const [issueRemarks, setIssueRemarks] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const ov = await mod15FetchJson<Mod15OverviewData>('/api/v1/projects/overview');
      setOverview(ov);
      if (!bpCode && ov.businessPartners.length > 0) {
        const cust = ov.businessPartners.find((b) => b.bp_type === 'CUSTOMER') ?? ov.businessPartners[0];
        if (cust) setBpCode(cust.bp_code);
      }
      const pRes = await mod15FetchJson<{ projects: Array<Record<string, unknown>> }>('/api/v1/projects');
      setProjects(pRes.projects);
      const targetId = selectedId ?? (pRes.projects[0] ? Number(pRes.projects[0].project_id) : null);
      if (targetId) {
        if (!selectedId) setSelectedId(targetId);
        const det = await mod15FetchJson<typeof summary>(`/api/v1/projects/${targetId}/summary`);
        setSummary(det);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando proyectos');
    }
  }, [bpCode, selectedId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateProject = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    setOk(null);
    const startIso = mod15TodayIso();
    const midStartIso = mod15AddDaysIso(31);
    const midCloseIso = mod15AddDaysIso(30);
    const dueIso = mod15AddDaysIso(120);
    const revNum = Number(plannedRev || 0);
    const costNum = Number(plannedCost || 0);
    try {
      const res = await mod15FetchJson<{ project: { project_id: number; name: string } }>('/api/v1/projects', {
        method: 'POST',
        body: JSON.stringify({
          name,
          financialProjectCode: finCode || undefined,
          projectType,
          bpCode: projectType === 'EXTERNAL' ? bpCode : null,
          startDate: startIso,
          dueDate: dueIso,
          plannedRevenueLc: String(revNum),
          plannedCostLc: String(costNum),
          stages: [
            {
              stageOrder: 1,
              description: 'Etapa Inicial',
              startDate: startIso,
              closeDate: midCloseIso,
              plannedCostLc: String(Math.round(costNum * 0.4)),
              plannedRevenueLc: String(Math.round(revNum * 0.4)),
              isMilestone: true,
            },
            {
              stageOrder: 2,
              description: 'Ejecución y Cierre',
              startDate: midStartIso,
              closeDate: dueIso,
              plannedCostLc: String(Math.round(costNum * 0.6)),
              plannedRevenueLc: String(Math.round(revNum * 0.6)),
              isMilestone: true,
            },
          ],
        }),
      });
      setSelectedId(res.project.project_id);
      setOk(`Proyecto '${res.project.name}' creado con WBS inicial.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando proyecto');
    }
  };

  const handleAddStage = async () => {
    if (!selectedId) return;
    setError(null);
    setOk(null);
    const desc = stageDesc.trim() || 'Nueva Etapa';
    try {
      await mod15FetchJson(`/api/v1/projects/${selectedId}/stages`, {
        method: 'POST',
        body: JSON.stringify({
          description: desc,
          startDate: mod15TodayIso(),
          closeDate: mod15AddDaysIso(30),
          plannedCostLc: '0',
          plannedRevenueLc: '0',
          isMilestone: true,
        }),
      });
      setOk(`Etapa '${desc}' agregada al proyecto #${selectedId}.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando etapa');
    }
  };

  const handleAddIssue = async () => {
    if (!selectedId || !summary?.project.stages?.length) return;
    setError(null);
    setOk(null);
    const sid = Number(summary.project.stages[0].stage_id);
    try {
      await mod15FetchJson(`/api/v1/projects/${selectedId}/stages/${sid}/issues`, {
        method: 'POST',
        body: JSON.stringify({
          priority: 'HIGH',
          remarks: issueRemarks,
          effortHours: '8',
        }),
      });
      setOk('Asunto abierto registrado en la etapa.');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando asunto');
    }
  };

  const handleRecalc = async () => {
    if (!selectedId) return;
    setError(null);
    setOk(null);
    try {
      await mod15FetchJson(`/api/v1/projects/${selectedId}/recalculate`, { method: 'POST' });
      setOk(`Roll-Up y consolidación EVM recalculados para proyecto #${selectedId}.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error recalculando proyecto');
    }
  };

  return (
    <div className="space-y-4">
      <Mod15Notice error={error} ok={ok} />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-[#556D10]" />
            <span>Crear Proyecto</span>
          </h2>
          <form onSubmit={handleCreateProject} className="space-y-2.5">
            <div>
              <label htmlFor="prj-name" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Nombre del Proyecto
              </label>
              <input id="prj-name" value={name} onChange={(e) => setName(e.target.value)} required className={MOD15_INPUT} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="prj-fcode" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Proyecto Financiero
                </label>
                <input id="prj-fcode" value={finCode} onChange={(e) => setFinCode(e.target.value)} className={MOD15_INPUT} />
              </div>
              <div>
                <label htmlFor="prj-type" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Modalidad
                </label>
                <select
                  id="prj-type"
                  value={projectType}
                  onChange={(e) => setProjectType(e.target.value as 'EXTERNAL' | 'INTERNAL')}
                  className={MOD15_INPUT}
                >
                  <option value="EXTERNAL">Externo (Cliente)</option>
                  <option value="INTERNAL">Interno (CAPEX / I+D)</option>
                </select>
              </div>
            </div>
            {projectType === 'EXTERNAL' && (
              <div>
                <label htmlFor="prj-bp" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Cliente (Código SN)
                </label>
                <select id="prj-bp" value={bpCode} onChange={(e) => setBpCode(e.target.value)} className={MOD15_INPUT}>
                  {(overview?.businessPartners ?? []).map((b) => (
                    <option key={b.bp_id} value={b.bp_code}>
                      {b.bp_code} — {b.bp_name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="prj-rev" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Ingreso Planificado
                </label>
                <input id="prj-rev" value={plannedRev} onChange={(e) => setPlannedRev(e.target.value)} className={MOD15_INPUT} />
              </div>
              <div>
                <label htmlFor="prj-cost" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Costo Planificado (BAC)
                </label>
                <input id="prj-cost" value={plannedCost} onChange={(e) => setPlannedCost(e.target.value)} className={MOD15_INPUT} />
              </div>
            </div>
            <button type="submit" className={MOD15_BTN_PRIMARY + ' w-full justify-center'}>
              <Plus className="w-3.5 h-3.5" />
              <span>Crear Proyecto WBS</span>
            </button>
          </form>
        </section>

        <section className="xl:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Portafolio de Proyectos ({projects.length})
            </h2>
            {selectedId && (
              <button type="button" onClick={() => void handleRecalc()} className={MOD15_BTN_SECONDARY}>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Recalcular Roll-Up & EVM</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {projects.map((p) => {
              const pid = Number(p.project_id);
              const active = selectedId === pid;
              const plannedCostN = Number(p.planned_cost_lc ?? 0);
              const actualCostN = Number(p.actual_total_cost_lc ?? 0);
              const plannedRevN = Number(p.planned_revenue_lc ?? 0);
              const invoicedRevN = Number(p.invoiced_revenue_lc ?? 0);
              const budgetPct = plannedCostN > 0 ? Math.min(100, Math.round((actualCostN / plannedCostN) * 100)) : 0;
              const marginN = (invoicedRevN > 0 ? invoicedRevN : plannedRevN) - actualCostN;
              const barColor =
                budgetPct > 100
                  ? 'bg-[#B42318]'
                  : budgetPct >= 85
                    ? 'bg-amber-500'
                    : 'bg-[#6E8B14]';
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => setSelectedId(pid)}
                  className={`text-left rounded-[12px] p-3.5 border transition-colors cursor-pointer space-y-2.5 ${
                    active
                      ? 'border-[#6E8B14] bg-[#556D10]/8'
                      : 'border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14]/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-[13.5px] text-[var(--studio-ink)] truncate">
                        {String(p.name)}
                      </p>
                      <p className="text-[11px] font-mono text-[var(--studio-muted)] truncate">
                        {String(p.wbs_code)}
                        {p.financial_project_code ? ` · ${String(p.financial_project_code)}` : ''}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] text-[10.5px] font-semibold shrink-0">
                      {String(p.status)}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="text-[var(--studio-muted)]">Consumo presupuestario</span>
                      <span className="tabular-nums font-bold text-[var(--studio-ink)]">
                        {budgetPct}% · Avance {fmtMod15Num(p.completion_pct as string)}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[var(--studio-border)] overflow-hidden">
                      <div className={`h-full ${barColor} transition-all`} style={{ width: `${budgetPct}%` }} />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[var(--studio-border)]/70 text-[11px]">
                    <div>
                      <span className="text-[var(--studio-muted)] block">Presupuesto</span>
                      <span className="tabular-nums font-semibold text-[var(--studio-ink)]">
                        {fmtMod15Pyg(plannedCostN)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--studio-muted)] block">Ejecutado</span>
                      <span className="tabular-nums font-semibold text-[var(--studio-ink)]">
                        {fmtMod15Pyg(actualCostN)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--studio-muted)] block">Margen est.</span>
                      <span
                        className={`tabular-nums font-bold ${
                          marginN >= 0 ? 'text-[#495F08] dark:text-[#CBE766]' : 'text-[#B42318]'
                        }`}
                      >
                        {fmtMod15Pyg(marginN)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {summary && (
            <div className="space-y-3 pt-2 border-t border-[var(--studio-border)]">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
                <div className="p-2.5 rounded-[9px] border border-[var(--studio-border)]">
                  <span className="text-[var(--studio-muted)] block">Valor Ganado (EV)</span>
                  <span className="font-mono font-bold text-[14px] text-[var(--studio-ink)]">
                    {fmtMod15Pyg(summary.evm.evLc as string)} Gs.
                  </span>
                </div>
                <div className="p-2.5 rounded-[9px] border border-[var(--studio-border)]">
                  <span className="text-[var(--studio-muted)] block">Índice CPI</span>
                  <span className="font-mono font-bold text-[14px] text-[var(--studio-ink)]">
                    {String(summary.evm.cpi ?? '—')}
                  </span>
                </div>
                <div className="p-2.5 rounded-[9px] border border-[var(--studio-border)]">
                  <span className="text-[var(--studio-muted)] block">Índice SPI</span>
                  <span className="font-mono font-bold text-[14px] text-[var(--studio-ink)]">
                    {String(summary.evm.spi ?? '—')}
                  </span>
                </div>
                <div className="p-2.5 rounded-[9px] border border-[var(--studio-border)]">
                  <span className="text-[var(--studio-muted)] block">Etapas / Asuntos</span>
                  <span className="font-mono font-bold text-[14px] text-[var(--studio-ink)]">
                    {summary.project.stages?.length ?? 0} / {summary.project.issues?.length ?? 0}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex gap-1.5">
                  <input
                    aria-label="Nueva etapa rápida"
                    value={stageDesc}
                    onChange={(e) => setStageDesc(e.target.value)}
                    className={MOD15_INPUT}
                  />
                  <button type="button" onClick={() => void handleAddStage()} className={MOD15_BTN_SECONDARY + ' shrink-0'}>
                    + Etapa
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    aria-label="Nuevo asunto abierto rápido"
                    value={issueRemarks}
                    onChange={(e) => setIssueRemarks(e.target.value)}
                    className={MOD15_INPUT}
                  />
                  <button type="button" onClick={() => void handleAddIssue()} className={MOD15_BTN_SECONDARY + ' shrink-0'}>
                    + Asunto
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
