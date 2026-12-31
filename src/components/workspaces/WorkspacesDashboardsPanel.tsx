'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Eye,
  EyeOff,
  FolderKanban,
  Plus,
  SlidersHorizontal,
  Target,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { PlaneToolbarHeader } from '@/components/studio/PlaneOperatePrimitives';
import {
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from '@/components/workspaces/WorkspacesUiPrimitives';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';
import type {
  DashboardAnalyticsDto,
  DashboardDto,
  DashboardWidgetDto,
} from '@/modules/workspaces/workspaces-dashboards-pg.service';
import type { InitiativeSummaryDto } from '@/modules/workspaces/workspaces-initiatives-pg.service';
import type { ProjectSummaryDto } from '@/modules/workspaces/workspaces-projects-pg.service';
import type { StateGroup, TaskPriority } from '@/modules/workspaces/workspaces-rbac';

interface WorkspacesDashboardsPanelProps {
  onOpenProject: (projectId: string) => void;
  onOpenInitiatives: () => void;
  onOpenTask: (taskId: string, projectId: string) => void;
  refreshNonce?: number;
}

const STATE_GROUP_LABELS: Record<StateGroup, { label: string; color: string }> = {
  BACKLOG: { label: 'Backlog', color: '#94A3B8' },
  UNSTARTED: { label: 'Por iniciar', color: '#0EA5E9' },
  STARTED: { label: 'En curso', color: '#6E8B14' },
  COMPLETED: { label: 'Completado', color: '#16A34A' },
  CANCELLED: { label: 'Cancelado', color: '#64748B' },
};

const PRIORITY_LABELS: Record<TaskPriority, { label: string; color: string }> = {
  URGENT: { label: 'Urgente', color: '#DC2626' },
  HIGH: { label: 'Alta', color: '#D97706' },
  MEDIUM: { label: 'Media', color: '#6E8B14' },
  LOW: { label: 'Baja', color: '#94A3B8' },
};

export function WorkspacesDashboardsPanel({
  onOpenProject,
  onOpenInitiatives,
  onOpenTask,
  refreshNonce = 0,
}: WorkspacesDashboardsPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const [loading, setLoading] = useState(true);
  const [dashboards, setDashboards] = useState<DashboardDto[]>([]);
  const [selectedDashId, setSelectedDashId] = useState('');
  const [analytics, setAnalytics] = useState<DashboardAnalyticsDto | null>(null);
  const [projects, setProjects] = useState<ProjectSummaryDto[]>([]);
  const [initiatives, setInitiatives] = useState<InitiativeSummaryDto[]>([]);

  const [periodDays, setPeriodDays] = useState<7 | 30 | 90>(30);
  const [projectFilter, setProjectFilter] = useState('');
  const [initiativeFilter, setInitiativeFilter] = useState('');

  // Modal nuevo tablero
  const [createOpen, setCreateOpen] = useState(false);
  const [newDashName, setNewDashName] = useState('');
  const [newDashDesc, setNewDashDesc] = useState('');

  // Modal personalizar widgets
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [draftWidgets, setDraftWidgets] = useState<DashboardWidgetDto[]>([]);
  const [savingWidgets, setSavingWidgets] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      sp.set('periodDays', String(periodDays));
      if (projectFilter) sp.set('projectId', projectFilter);
      if (initiativeFilter) sp.set('initiativeId', initiativeFilter);

      const [dashRes, anaRes, projRes, iniRes] = await Promise.all([
        workspacesFetch<{ dashboards: DashboardDto[] }>('/api/v1/workspaces/dashboards'),
        workspacesFetch<{ analytics: DashboardAnalyticsDto }>(
          `/api/v1/workspaces/dashboards/analytics?${sp.toString()}`
        ),
        workspacesFetch<{ projects: ProjectSummaryDto[] }>(
          '/api/v1/workspaces/projects?limit=60'
        ),
        workspacesFetch<{ initiatives: InitiativeSummaryDto[] }>(
          '/api/v1/workspaces/initiatives'
        ),
      ]);

      const dList = dashRes.data.dashboards ?? [];
      setDashboards(dList);
      setSelectedDashId((prev) =>
        prev && dList.some((d) => d.dashboardId === prev)
          ? prev
          : dList[0]?.dashboardId ?? ''
      );
      setAnalytics(anaRes.data.analytics);
      setProjects(projRes.data.projects ?? []);
      setInitiatives(iniRes.data.initiatives ?? []);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo cargar analítica de Dashboards.',
      });
    } finally {
      setLoading(false);
    }
  }, [periodDays, projectFilter, initiativeFilter, setMensaje]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshNonce]);

  const activeDashboard =
    dashboards.find((d) => d.dashboardId === selectedDashId) ?? dashboards[0] ?? null;

  const openCustomize = () => {
    if (!activeDashboard) return;
    setDraftWidgets(activeDashboard.widgets.map((w) => ({ ...w })));
    setCustomizeOpen(true);
  };

  const handleSaveWidgets = async () => {
    if (!activeDashboard) return;
    setSavingWidgets(true);
    try {
      const res = await workspacesFetch<{ dashboard: DashboardDto }>(
        `/api/v1/workspaces/dashboards/${activeDashboard.dashboardId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            widgets: draftWidgets.map((w, idx) => ({
              widgetKey: w.widgetKey,
              title: w.title,
              widthSpan: w.widthSpan,
              position: idx,
              isVisible: w.isVisible,
            })),
          }),
        }
      );
      setDashboards((prev) =>
        prev.map((d) =>
          d.dashboardId === res.data.dashboard.dashboardId ? res.data.dashboard : d
        )
      );
      setCustomizeOpen(false);
      emitSittoToast({ nivel: 'success', titulo: 'Diseño del dashboard guardado' });
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudieron guardar los widgets.',
      });
    } finally {
      setSavingWidgets(false);
    }
  };

  const handleCreateDashboard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newDashName.trim().length < 2) return;
    try {
      const res = await workspacesFetch<{ dashboard: DashboardDto }>(
        '/api/v1/workspaces/dashboards',
        {
          method: 'POST',
          body: JSON.stringify({ name: newDashName.trim(), description: newDashDesc.trim() }),
        }
      );
      setCreateOpen(false);
      setNewDashName('');
      setNewDashDesc('');
      setSelectedDashId(res.data.dashboard.dashboardId);
      emitSittoToast({ nivel: 'success', titulo: 'Dashboard creado' });
      await loadAll();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo crear el dashboard.',
      });
    }
  };

  if (loading && !analytics) {
    return <WorkspaceLoadingCard text="Calculando métricas ejecutivas y métricas por widget..." />;
  }

  const visibleWidgets = (activeDashboard?.widgets ?? []).filter((w) => w.isVisible);

  const renderWidget = (w: DashboardWidgetDto) => {
    if (!analytics) return null;
    const spanClass =
      w.widthSpan === 12
        ? 'lg:col-span-12 min-w-0'
        : w.widthSpan === 4
        ? 'lg:col-span-4 min-w-0'
        : 'lg:col-span-6 min-w-0';

    switch (w.widgetKey) {
      case 'KPI_SUMMARY': {
        const cards = [
          { label: 'Total Elementos', val: analytics.kpis.totalTasks, sub: `${analytics.kpis.totalEstimatePoints} pts` },
          { label: 'Completados', val: analytics.kpis.completedTasks, sub: `${analytics.kpis.completionRatePct}% avance` },
          { label: 'En Curso', val: analytics.kpis.inProgressTasks, sub: `${analytics.kpis.activeProjectsCount} proyectos` },
          { label: 'Vencidos / Riesgo', val: analytics.kpis.overdueTasks, sub: `${analytics.kpis.blockedTasks} bloqueadas` },
        ];
        return (
          <div key={w.widgetId} className={`${spanClass} grid grid-cols-2 lg:grid-cols-4 gap-3`}>
            {cards.map((c) => (
              <div
                key={c.label}
                className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-1"
              >
                <p className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                  {c.label}
                </p>
                <p className="text-[24px] font-bold text-[var(--studio-ink)] tabular-nums tracking-[-0.02em]">
                  {c.val}
                </p>
                <p className="text-[11px] font-mono text-[var(--studio-muted)] tabular-nums">
                  {c.sub}
                </p>
              </div>
            ))}
          </div>
        );
      }

      case 'STATE_DISTRIBUTION': {
        return (
          <section
            key={w.widgetId}
            className={`${spanClass} rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3 overflow-hidden`}
          >
            <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">{w.title}</h2>
            <div className="h-3 rounded-full bg-[var(--studio-elevated)] overflow-hidden flex">
              {analytics.byStateGroup.map((sg) =>
                sg.pct > 0 ? (
                  <div
                    key={sg.stateGroup}
                    style={{
                      width: `${sg.pct}%`,
                      backgroundColor: STATE_GROUP_LABELS[sg.stateGroup].color,
                    }}
                    title={`${STATE_GROUP_LABELS[sg.stateGroup].label}: ${sg.count}`}
                  />
                ) : null
              )}
            </div>
            <div className="space-y-1.5">
              {analytics.byStateGroup.map((sg) => (
                <div
                  key={sg.stateGroup}
                  className="flex items-center justify-between text-[12px] tabular-nums"
                >
                  <span className="inline-flex items-center gap-2 text-[var(--studio-body)]">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: STATE_GROUP_LABELS[sg.stateGroup].color }}
                    />
                    {STATE_GROUP_LABELS[sg.stateGroup].label}
                  </span>
                  <span className="font-mono font-semibold text-[var(--studio-ink)]">
                    {sg.count} ({sg.pct}%)
                  </span>
                </div>
              ))}
            </div>
          </section>
        );
      }

      case 'THROUGHPUT_TREND': {
        const series = analytics.throughputSeries.slice(-14);
        const maxVal = Math.max(
          1,
          ...series.map((s) => Math.max(s.createdCount, s.completedCount))
        );
        return (
          <section
            key={w.widgetId}
            className={`${spanClass} rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3 overflow-hidden`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">{w.title}</h2>
              <div className="flex items-center gap-3 text-[11px] text-[var(--studio-muted)]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#94A3B8]" /> Creadas
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#6E8B14]" /> Completadas
                </span>
              </div>
            </div>
            <div className="h-36 flex items-end gap-1.5 pt-2">
              {series.map((pt) => (
                <div
                  key={pt.bucketLabel}
                  className="flex-1 flex flex-col items-center gap-1 min-w-0"
                  title={`${pt.bucketLabel}: ${pt.createdCount} creadas, ${pt.completedCount} completadas`}
                >
                  <div className="w-full flex items-end justify-center gap-0.5 h-24">
                    <div
                      className="w-2 rounded-t bg-[#94A3B8]/60"
                      style={{ height: `${Math.round((pt.createdCount / maxVal) * 100)}%` }}
                    />
                    <div
                      className="w-2 rounded-t bg-[#6E8B14]"
                      style={{ height: `${Math.round((pt.completedCount / maxVal) * 100)}%` }}
                    />
                  </div>
                  <span className="text-[9.5px] font-mono tabular-nums text-[var(--studio-muted)] truncate">
                    {pt.bucketLabel}
                  </span>
                </div>
              ))}
            </div>
          </section>
        );
      }

      case 'INITIATIVE_HEALTH': {
        return (
          <section
            key={w.widgetId}
            className={`${spanClass} rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3 overflow-hidden`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-bold text-[var(--studio-ink)] truncate">{w.title}</h2>
              <button
                type="button"
                onClick={onOpenInitiatives}
                className="text-[11.5px] font-semibold text-[#6E8B14] hover:underline cursor-pointer shrink-0"
              >
                Ver todas
              </button>
            </div>
            {analytics.initiativesHealth.length === 0 ? (
              <p className="text-[12px] text-[var(--studio-muted)]">
                Sin iniciativas activas en este workspace.
              </p>
            ) : (
              <div className="space-y-2 min-w-0">
                {analytics.initiativesHealth.slice(0, 5).map((ini) => (
                  <button
                    key={ini.initiativeId}
                    type="button"
                    onClick={onOpenInitiatives}
                    className="w-full min-w-0 overflow-hidden p-2.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] text-left space-y-1.5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="min-w-0 flex-1 text-[12.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 overflow-hidden">
                        <Target className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />
                        <span className="font-mono text-[11px] text-[var(--studio-muted)] shrink-0">
                          {ini.code}
                        </span>
                        <span className="min-w-0 truncate">{ini.name}</span>
                      </span>
                      <span className="font-mono text-[11.5px] font-bold tabular-nums text-[var(--studio-ink)] shrink-0">
                        {ini.progressPct}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#6E8B14]"
                        style={{ width: `${ini.progressPct}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      }

      case 'PROJECTS_PROGRESS': {
        return (
          <section
            key={w.widgetId}
            className={`${spanClass} rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3 overflow-hidden`}
          >
            <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">{w.title}</h2>
            <div className="space-y-2 min-w-0">
              {analytics.projectsProgress.slice(0, 5).map((p) => (
                <button
                  key={p.projectId}
                  type="button"
                  onClick={() => onOpenProject(p.projectId)}
                  className="w-full min-w-0 overflow-hidden p-2.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] text-left space-y-1.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="min-w-0 flex-1 text-[12.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 overflow-hidden">
                      <FolderKanban className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />
                      <span className="font-mono text-[11px] text-[var(--studio-muted)] shrink-0">
                        {p.code}
                      </span>
                      <span className="min-w-0 truncate">{p.name}</span>
                    </span>
                    <span className="font-mono text-[11.5px] font-bold tabular-nums text-[var(--studio-ink)] shrink-0">
                      {p.doneCount}/{p.taskCount} ({p.progressPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${p.progressPct}%`, backgroundColor: p.color || '#6E8B14' }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </section>
        );
      }

      case 'PRIORITY_BREAKDOWN': {
        const maxP = Math.max(1, ...analytics.byPriority.map((p) => p.count));
        return (
          <section
            key={w.widgetId}
            className={`${spanClass} rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3 overflow-hidden`}
          >
            <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">{w.title}</h2>
            <div className="space-y-2">
              {analytics.byPriority.map((pr) => (
                <div key={pr.priority} className="space-y-1">
                  <div className="flex justify-between text-[12px] tabular-nums">
                    <span className="text-[var(--studio-body)]">
                      {PRIORITY_LABELS[pr.priority].label}
                    </span>
                    <span className="font-mono font-semibold text-[var(--studio-ink)]">
                      {pr.count}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.round((pr.count / maxP) * 100)}%`,
                        backgroundColor: PRIORITY_LABELS[pr.priority].color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      }

      case 'TYPE_BREAKDOWN': {
        const maxT = Math.max(1, ...analytics.byWorkItemType.map((t) => t.count));
        return (
          <section
            key={w.widgetId}
            className={`${spanClass} rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3 overflow-hidden`}
          >
            <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">{w.title}</h2>
            <div className="space-y-2">
              {analytics.byWorkItemType.map((tp) => (
                <div key={tp.typeKey} className="space-y-1">
                  <div className="flex justify-between text-[12px] tabular-nums">
                    <span className="text-[var(--studio-body)]">{tp.name}</span>
                    <span className="font-mono font-semibold text-[var(--studio-ink)]">
                      {tp.count}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.round((tp.count / maxT) * 100)}%`,
                        backgroundColor: tp.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      }

      case 'TEAM_WORKLOAD': {
        return (
          <section
            key={w.widgetId}
            className={`${spanClass} rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3 overflow-hidden`}
          >
            <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">{w.title}</h2>
            {analytics.teamWorkload.length === 0 ? (
              <p className="text-[12px] text-[var(--studio-muted)]">
                Sin tareas asignadas al equipo aún.
              </p>
            ) : (
              <div className="space-y-2">
                {analytics.teamWorkload.slice(0, 5).map((m) => (
                  <div
                    key={m.sittoAccountId}
                    className="flex items-center justify-between gap-2 text-[12px] tabular-nums"
                  >
                    <span className="truncate text-[var(--studio-body)]">
                      {m.fullName}{' '}
                      <span className="font-mono text-[10.5px] text-[var(--studio-muted)]">
                        @{m.handle}
                      </span>
                    </span>
                    <span className="font-mono font-semibold text-[var(--studio-ink)] shrink-0">
                      {m.openCount} ab. / {m.completedCount} hec.
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      }

      case 'OVERDUE_WATCHLIST': {
        return (
          <section
            key={w.widgetId}
            className={`${spanClass} rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3 overflow-hidden`}
          >
            <h2 className="text-[14px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
              <span>{w.title}</span>
            </h2>
            {analytics.overdueWatchlist.length === 0 ? (
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                Sin elementos vencidos en este alcance.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 min-w-0">
                {analytics.overdueWatchlist.map((t) => (
                  <button
                    key={t.taskId}
                    type="button"
                    onClick={() => onOpenTask(t.taskId, t.projectId)}
                    className="w-full min-w-0 overflow-hidden p-2.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] text-left flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="min-w-0 flex-1 flex items-center gap-2 overflow-hidden">
                      <span className="font-mono text-[11px] font-bold text-rose-500 shrink-0">
                        {t.code}
                      </span>
                      <span className="min-w-0 flex-1 text-[12.5px] font-medium text-[var(--studio-ink)] truncate">
                        {t.title}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--studio-muted)] shrink-0">
                      {t.dueAt.slice(0, 10)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      }
    }
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <PlaneToolbarHeader
        headingLevel="h1"
        icon={BarChart3}
        title={activeDashboard?.name ?? 'Dashboards Ejecutivos'}
        subtitle="Métricas en tiempo real sobre elementos de trabajo, iniciativas estratégicas y carga de equipo."
        extraActions={
          <div className="flex flex-wrap items-center gap-2">
            {dashboards.length > 0 && (
              <select
                aria-label="Seleccionar dashboard"
                value={selectedDashId}
                onChange={(e) => setSelectedDashId(e.target.value)}
                className="px-2.5 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] font-semibold text-[var(--studio-ink)] min-h-[38px]"
              >
                {dashboards.map((d) => (
                  <option key={d.dashboardId} value={d.dashboardId}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={openCustomize}
              className="px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer min-h-[38px]"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Widgets</span>
            </button>
          </div>
        }
        primaryAction={{
          label: 'Nuevo dashboard',
          icon: Plus,
          onClick: () => setCreateOpen(true),
        }}
      />

      {mensaje && <WorkspaceFeedbackBanner mensaje={mensaje} onClose={() => setMensaje(null)} />}

      {/* Filtros en vivo */}
      <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 flex flex-wrap items-center gap-2.5">
        <div
          role="group"
          aria-label="Rango temporal del dashboard"
          className="inline-flex items-center rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-0.5 min-h-[36px]"
        >
          {([7, 30, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              aria-pressed={periodDays === days}
              onClick={() => setPeriodDays(days)}
              className={`min-w-[40px] h-7 px-2.5 rounded-[6px] text-[12px] font-semibold cursor-pointer tabular-nums transition-colors ${
                periodDays === days
                  ? 'bg-[#6E8B14] text-white shadow-xs'
                  : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
              }`}
            >
              {days}d
            </button>
          ))}
        </div>

        <select
          aria-label="Filtrar por iniciativa"
          value={initiativeFilter}
          onChange={(e) => setInitiativeFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12px] text-[var(--studio-ink)] min-h-[36px]"
        >
          <option value="">Todas las iniciativas ({initiatives.length})</option>
          {initiatives.map((i) => (
            <option key={i.initiativeId} value={i.initiativeId}>
              [{i.code}] {i.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar por proyecto"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12px] text-[var(--studio-ink)] min-h-[36px]"
        >
          <option value="">Todos los proyectos ({projects.length})</option>
          {projects.map((p) => (
            <option key={p.projectId} value={p.projectId}>
              [{p.code}] {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Grilla de widgets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {visibleWidgets.map((w) => renderWidget(w))}
      </div>

      {/* Modal Nuevo Dashboard */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nuevo Dashboard"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateDashboard}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Nuevo Dashboard
              </h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              aria-label="Nombre del dashboard"
              value={newDashName}
              onChange={(e) => setNewDashName(e.target.value)}
              placeholder="Nombre (ej. Seguimiento Ingeniería Q1)"
              className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] min-h-[40px]"
            />
            <textarea
              rows={2}
              aria-label="Descripción del dashboard"
              value={newDashDesc}
              onChange={(e) => setNewDashDesc(e.target.value)}
              placeholder="Descripción opcional..."
              className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)]"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-3.5 py-2 rounded-[9px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] cursor-pointer min-h-[40px]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
              >
                Crear Dashboard
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Personalizar Widgets */}
      {customizeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Personalizar Widgets"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Personalizar Widgets
              </h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setCustomizeOpen(false)}
                className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {draftWidgets.map((w, idx) => (
                <div
                  key={w.widgetId}
                  className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between gap-2"
                >
                  <span className="text-[12.5px] font-semibold text-[var(--studio-ink)] truncate">
                    {w.title}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <select
                      aria-label={`Ancho de ${w.title}`}
                      value={w.widthSpan}
                      onChange={(e) => {
                        const span = Number(e.target.value) as 4 | 6 | 12;
                        setDraftWidgets((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, widthSpan: span } : item
                          )
                        );
                      }}
                      className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11px] font-mono"
                    >
                      <option value={4}>1/3</option>
                      <option value={6}>1/2</option>
                      <option value={12}>Ancho</option>
                    </select>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() =>
                        setDraftWidgets((prev) => {
                          const copy = [...prev];
                          [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                          return copy;
                        })
                      }
                      aria-label="Subir"
                      className="p-1 rounded border border-[var(--studio-border)] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draftWidgets.length - 1}
                      onClick={() =>
                        setDraftWidgets((prev) => {
                          const copy = [...prev];
                          [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                          return copy;
                        })
                      }
                      aria-label="Bajar"
                      className="p-1 rounded border border-[var(--studio-border)] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftWidgets((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, isVisible: !item.isVisible } : item
                          )
                        )
                      }
                      aria-label={w.isVisible ? 'Ocultar' : 'Mostrar'}
                      className="p-1 rounded border border-[var(--studio-border)] cursor-pointer"
                    >
                      {w.isVisible ? (
                        <Eye className="w-3.5 h-3.5 text-[#6E8B14]" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-[var(--studio-muted)]" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                className="px-3.5 py-2 rounded-[9px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] cursor-pointer min-h-[40px]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingWidgets}
                onClick={() => void handleSaveWidgets()}
                className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
              >
                {savingWidgets ? 'Guardando...' : 'Guardar diseño'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
