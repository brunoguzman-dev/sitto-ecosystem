'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  FolderKanban,
  LayoutGrid,
  Link2,
  Plus,
  Search,
  Table2,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  PlaneSidePeekShell,
  PlaneToolbarHeader,
} from '@/components/studio/PlaneOperatePrimitives';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from '@/components/workspaces/WorkspacesUiPrimitives';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';
import type {
  InitiativeDetailDto,
  InitiativeSummaryDto,
} from '@/modules/workspaces/workspaces-initiatives-pg.service';
import type { ProjectSummaryDto } from '@/modules/workspaces/workspaces-projects-pg.service';
import type {
  InitiativeHealth,
  InitiativeState,
} from '@/modules/workspaces/workspaces-rbac';

interface WorkspacesInitiativesPanelProps {
  onOpenProject: (projectId: string) => void;
  refreshNonce?: number;
}

const STATE_LABEL: Record<InitiativeState, string> = {
  DRAFT: 'Borrador',
  PLANNED: 'Planificada',
  ACTIVE: 'Activa',
  COMPLETED: 'Completada',
  PAUSED: 'Pausada',
  CANCELLED: 'Cancelada',
};

const HEALTH_META: Record<
  InitiativeHealth,
  { label: string; cls: string; dot: string }
> = {
  ON_TRACK: {
    label: 'En curso',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
    dot: '#6E8B14',
  },
  AT_RISK: {
    label: 'En riesgo',
    cls: 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
    dot: '#D97706',
  },
  OFF_TRACK: {
    label: 'Desviada',
    cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
    dot: '#DC2626',
  },
  COMPLETED: {
    label: 'Completada',
    cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    dot: '#16A34A',
  },
};

export function WorkspacesInitiativesPanel({
  onOpenProject,
  refreshNonce = 0,
}: WorkspacesInitiativesPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const [loading, setLoading] = useState(true);
  const [initiatives, setInitiatives] = useState<InitiativeSummaryDto[]>([]);
  const [availableProjects, setAvailableProjects] = useState<ProjectSummaryDto[]>([]);
  const [layout, setLayout] = useState<'CARDS' | 'TABLE'>('CARDS');
  const [stateFilter, setStateFilter] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const [searchText, setSearchText] = useState('');

  // Modal nueva iniciativa
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newStart, setNewStart] = useState('');
  const [newTarget, setNewTarget] = useState('');
  const [newProjectIds, setNewProjectIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // Detalle side peek
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<InitiativeDetailDto | null>(null);
  const [detailTab, setDetailTab] = useState<'PROJECTS' | 'UPDATES' | 'EDIT'>('PROJECTS');
  const [linkProjectId, setLinkProjectId] = useState('');
  const [updTitle, setUpdTitle] = useState('');
  const [updBody, setUpdBody] = useState('');
  const [updHealth, setUpdHealth] = useState<InitiativeHealth>('ON_TRACK');
  const [editState, setEditState] = useState<InitiativeState>('ACTIVE');
  const [editHealth, setEditHealth] = useState<InitiativeHealth>('ON_TRACK');
  const [editName, setEditName] = useState('');
  const [busyDetail, setBusyDetail] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (stateFilter) sp.set('state', stateFilter);
      if (healthFilter) sp.set('health', healthFilter);
      if (searchText.trim()) sp.set('search', searchText.trim());

      const [initRes, projRes] = await Promise.all([
        workspacesFetch<{ initiatives: InitiativeSummaryDto[] }>(
          `/api/v1/workspaces/initiatives?${sp.toString()}`
        ),
        workspacesFetch<{ projects: ProjectSummaryDto[] }>(
          '/api/v1/workspaces/projects?limit=50'
        ),
      ]);
      setInitiatives(initRes.data.initiatives ?? []);
      setAvailableProjects(projRes.data.projects ?? []);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudieron cargar las iniciativas.',
      });
    } finally {
      setLoading(false);
    }
  }, [stateFilter, healthFilter, searchText, setMensaje]);

  const loadDetail = useCallback(async (initiativeId: string) => {
    try {
      const res = await workspacesFetch<{ initiative: InitiativeDetailDto }>(
        `/api/v1/workspaces/initiatives/${initiativeId}`
      );
      setDetail(res.data.initiative);
      setEditName(res.data.initiative.name);
      setEditState(res.data.initiative.state);
      setEditHealth(res.data.initiative.health);
      setUpdHealth(res.data.initiative.health);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al abrir la iniciativa.',
      });
    }
  }, [setMensaje]);

  useEffect(() => {
    void loadList();
  }, [loadList, refreshNonce]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newName.trim().length < 2) return;
    setCreating(true);
    try {
      const res = await workspacesFetch<{ initiative: InitiativeDetailDto }>(
        '/api/v1/workspaces/initiatives',
        {
          method: 'POST',
          body: JSON.stringify({
            name: newName.trim(),
            code: newCode.trim() || undefined,
            description: newDesc.trim(),
            startDate: newStart || null,
            targetDate: newTarget || null,
            projectIds: newProjectIds,
          }),
        }
      );
      setCreateOpen(false);
      setNewName('');
      setNewCode('');
      setNewDesc('');
      setNewStart('');
      setNewTarget('');
      setNewProjectIds([]);
      emitSittoToast({ nivel: 'success', titulo: 'Iniciativa creada' });
      await loadList();
      setSelectedId(res.data.initiative.initiativeId);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo crear la iniciativa.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleLinkProject = async () => {
    if (!detail || !linkProjectId) return;
    setBusyDetail(true);
    try {
      const res = await workspacesFetch<{ initiative: InitiativeDetailDto }>(
        `/api/v1/workspaces/initiatives/${detail.initiativeId}/projects`,
        {
          method: 'POST',
          body: JSON.stringify({ projectId: linkProjectId }),
        }
      );
      setDetail(res.data.initiative);
      setLinkProjectId('');
      await loadList();
    } finally {
      setBusyDetail(false);
    }
  };

  const handleUnlinkProject = async (projectId: string) => {
    if (!detail) return;
    setBusyDetail(true);
    try {
      const res = await workspacesFetch<{ initiative: InitiativeDetailDto }>(
        `/api/v1/workspaces/initiatives/${detail.initiativeId}/projects?projectId=${encodeURIComponent(projectId)}`,
        { method: 'DELETE' }
      );
      setDetail(res.data.initiative);
      await loadList();
    } finally {
      setBusyDetail(false);
    }
  };

  const handlePostUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || updTitle.trim().length < 2) return;
    setBusyDetail(true);
    try {
      const res = await workspacesFetch<{ initiative: InitiativeDetailDto }>(
        `/api/v1/workspaces/initiatives/${detail.initiativeId}/updates`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: updTitle.trim(),
            body: updBody.trim(),
            health: updHealth,
          }),
        }
      );
      setDetail(res.data.initiative);
      setUpdTitle('');
      setUpdBody('');
      emitSittoToast({ nivel: 'success', titulo: 'Actualización publicada' });
      await loadList();
    } finally {
      setBusyDetail(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusyDetail(true);
    try {
      const res = await workspacesFetch<{ initiative: InitiativeDetailDto }>(
        `/api/v1/workspaces/initiatives/${detail.initiativeId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: editName.trim(),
            state: editState,
            health: editHealth,
          }),
        }
      );
      setDetail(res.data.initiative);
      emitSittoToast({ nivel: 'success', titulo: 'Iniciativa actualizada' });
      await loadList();
    } finally {
      setBusyDetail(false);
    }
  };

  const handleArchive = async () => {
    if (!detail) return;
    setBusyDetail(true);
    try {
      await workspacesFetch(`/api/v1/workspaces/initiatives/${detail.initiativeId}`, {
        method: 'DELETE',
      });
      setSelectedId(null);
      emitSittoToast({ nivel: 'success', titulo: 'Iniciativa archivada' });
      await loadList();
    } finally {
      setBusyDetail(false);
    }
  };

  const linkedIds = new Set(detail?.linkedProjects.map((p) => p.projectId) ?? []);
  const unlinkableProjects = availableProjects.filter((p) => !linkedIds.has(p.projectId));

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <PlaneToolbarHeader
        headingLevel="h1"
        icon={Target}
        title="Iniciativas"
        subtitle="Agrupá proyectos por objetivo y seguí su avance."
        count={initiatives.length}
        countLabel="iniciativas"
        primaryAction={{
          label: 'Nueva iniciativa',
          icon: Plus,
          onClick: () => setCreateOpen(true),
        }}
        extraActions={
          <div className="inline-flex rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setLayout('CARDS')}
              className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                layout === 'CARDS'
                  ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)]'
                  : 'text-[var(--studio-muted)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Tarjetas</span>
            </button>
            <button
              type="button"
              onClick={() => setLayout('TABLE')}
              className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                layout === 'TABLE'
                  ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)]'
                  : 'text-[var(--studio-muted)]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Tabla</span>
            </button>
          </div>
        }
      />

      {mensaje && <WorkspaceFeedbackBanner mensaje={mensaje} onClose={() => setMensaje(null)} />}

      {/* Barra de filtros */}
      <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Buscar iniciativa por código o nombre..."
            className="w-full pl-8 pr-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)] min-h-[36px]"
          />
        </div>
        <select
          aria-label="Filtrar por estado"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12px] text-[var(--studio-ink)] min-h-[36px]"
        >
          <option value="">Todos los estados</option>
          {(Object.keys(STATE_LABEL) as InitiativeState[]).map((s) => (
            <option key={s} value={s}>
              {STATE_LABEL[s]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por salud"
          value={healthFilter}
          onChange={(e) => setHealthFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12px] text-[var(--studio-ink)] min-h-[36px]"
        >
          <option value="">Toda la salud</option>
          {(Object.keys(HEALTH_META) as InitiativeHealth[]).map((h) => (
            <option key={h} value={h}>
              {HEALTH_META[h].label}
            </option>
          ))}
        </select>
      </div>

      {loading && initiatives.length === 0 ? (
        <WorkspaceLoadingCard text="Cargando portafolio de iniciativas..." />
      ) : initiatives.length === 0 ? (
        <WorkspaceEmptyState
          title="Sin iniciativas registradas"
          description="Crea tu primera iniciativa para alinear proyectos, monitorear salud ejecutiva y seguir metas por trimestre."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
            >
              Crear primera iniciativa
            </button>
          }
        />
      ) : layout === 'TABLE' ? (
        <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-muted)] bg-[var(--studio-canvas)]">
                <th className="py-2.5 px-3">Código</th>
                <th className="py-2.5 px-3">Iniciativa</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 px-3">Salud</th>
                <th className="py-2.5 px-3 text-right">Proyectos</th>
                <th className="py-2.5 px-3 text-right">Avance</th>
                <th className="py-2.5 px-3">Objetivo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)]/70">
              {initiatives.map((ini) => {
                const h = HEALTH_META[ini.health];
                return (
                  <tr
                    key={ini.initiativeId}
                    tabIndex={0}
                    role="button"
                    onClick={() => setSelectedId(ini.initiativeId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(ini.initiativeId);
                      }
                    }}
                    className="hover:bg-[var(--studio-elevated)]/60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6E8B14]"
                  >
                    <td className="py-2.5 px-3 font-mono text-[11.5px] text-[var(--studio-muted)]">
                      {ini.code}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-[var(--studio-ink)]">
                      {ini.name}
                    </td>
                    <td className="py-2.5 px-3 text-[12px] text-[var(--studio-body)]">
                      {STATE_LABEL[ini.state]}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${h.cls}`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: h.dot }}
                        />
                        {h.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {ini.projectCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[var(--studio-ink)]">
                      {ini.progressPct}%
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11.5px] tabular-nums text-[var(--studio-muted)]">
                      {ini.targetDate ?? '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {initiatives.map((ini) => {
            const h = HEALTH_META[ini.health];
            return (
              <button
                key={ini.initiativeId}
                type="button"
                onClick={() => setSelectedId(ini.initiativeId)}
                className="studio-card rounded-[16px] p-4 text-left space-y-3 hover:border-[#6E8B14] transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#495F08] dark:text-[#CBE766]">
                      {ini.code}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-semibold ${h.cls}`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: h.dot }}
                      />
                      {h.label}
                    </span>
                  </div>
                  <h2 className="text-[15px] font-bold text-[var(--studio-ink)] leading-snug">
                    {ini.name}
                  </h2>
                  {ini.description && (
                    <p className="text-[12px] text-[var(--studio-muted)] line-clamp-2">
                      {ini.description}
                    </p>
                  )}
                </div>

                <div className="space-y-2.5 pt-2 border-t border-[var(--studio-border)]">
                  <div className="flex items-center justify-between text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                    <span>
                      {ini.projectCount} proyecto(s) · {ini.completedTasks}/{ini.totalTasks} tareas
                    </span>
                    <span className="font-mono font-bold text-[var(--studio-ink)]">
                      {ini.progressPct}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#6E8B14]"
                      style={{ width: `${ini.progressPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--studio-muted)] tabular-nums">
                    <span>{STATE_LABEL[ini.state]}</span>
                    <span className="font-mono">{ini.targetDate ?? 'Sin fecha'}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Side Peek de Detalle */}
      <PlaneSidePeekShell
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        titleCode={detail?.code ?? 'INI'}
        breadcrumbText={detail ? `${detail.name} (${detail.progressPct}%)` : 'Iniciativa'}
      >
        {detail && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--studio-border)] pb-2.5">
              {(
                [
                  { id: 'PROJECTS', label: `Proyectos (${detail.projectCount})` },
                  { id: 'UPDATES', label: `Actualizaciones (${detail.updates.length})` },
                  { id: 'EDIT', label: 'Configuración' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id)}
                  className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold cursor-pointer ${
                    detailTab === t.id
                      ? 'bg-[#6E8B14] text-white'
                      : 'border border-[var(--studio-border)] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {detailTab === 'PROJECTS' && (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <select
                    aria-label="Vincular proyecto a iniciativa"
                    value={linkProjectId}
                    onChange={(e) => setLinkProjectId(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                  >
                    <option value="">Seleccionar proyecto para vincular...</option>
                    {unlinkableProjects.map((p) => (
                      <option key={p.projectId} value={p.projectId}>
                        [{p.code}] {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!linkProjectId || busyDetail}
                    onClick={() => void handleLinkProject()}
                    className="px-3.5 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer min-h-[40px]"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Vincular</span>
                  </button>
                </div>

                {detail.linkedProjects.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--studio-muted)] p-3 rounded-[10px] border border-dashed border-[var(--studio-border)]">
                    Aún no hay proyectos vinculados a esta iniciativa.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.linkedProjects.map((lp) => (
                      <div
                        key={lp.projectId}
                        className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <FolderKanban className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />
                            <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                              {lp.code}
                            </span>
                            <span className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                              {lp.name}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-[var(--studio-muted)] tabular-nums">
                            <span>{lp.doneCount}/{lp.taskCount} completadas</span>
                            <span>·</span>
                            <span className="font-mono font-semibold text-[var(--studio-ink)]">
                              {lp.progressPct}%
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenProject(lp.projectId)}
                            className="p-1.5 rounded-[8px] border border-[var(--studio-border)] hover:border-[#6E8B14] text-[var(--studio-body)] cursor-pointer"
                            aria-label={`Abrir ${lp.name}`}
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busyDetail}
                            onClick={() => void handleUnlinkProject(lp.projectId)}
                            className="p-1.5 rounded-[8px] border border-[var(--studio-border)] hover:border-rose-500/50 text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                            aria-label={`Desvincular ${lp.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {detailTab === 'UPDATES' && (
              <div className="space-y-4">
                <form
                  onSubmit={handlePostUpdate}
                  className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-2.5"
                >
                  <p className="text-[12px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-[#6E8B14]" />
                    <span className="tabular-nums">
                      Publicar actualización de progreso ({detail.progressPct}%)
                    </span>
                  </p>
                  <div className="grid grid-cols-[1fr_140px] gap-2">
                    <input
                      type="text"
                      required
                      value={updTitle}
                      onChange={(e) => setUpdTitle(e.target.value)}
                      placeholder="Resumen de hito o estado semanal"
                      className="px-3 py-2 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)] min-h-[38px]"
                    />
                    <select
                      aria-label="Salud actual"
                      value={updHealth}
                      onChange={(e) => setUpdHealth(e.target.value as InitiativeHealth)}
                      className="px-2 py-2 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] min-h-[38px]"
                    >
                      {(Object.keys(HEALTH_META) as InitiativeHealth[]).map((h) => (
                        <option key={h} value={h}>
                          {HEALTH_META[h].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    value={updBody}
                    onChange={(e) => setUpdBody(e.target.value)}
                    placeholder="Detalle de avances, bloqueos o próximos pasos..."
                    className="w-full px-3 py-2 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)]"
                  />
                  <button
                    type="submit"
                    disabled={busyDetail}
                    className="px-3.5 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12px] font-semibold cursor-pointer min-h-[38px]"
                  >
                    Publicar actualización
                  </button>
                </form>

                <div className="space-y-2.5">
                  {detail.updates.map((u) => {
                    const hm = HEALTH_META[u.health];
                    return (
                      <div
                        key={u.updateId}
                        className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-[var(--studio-ink)]">
                            {u.title}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${hm.cls}`}>
                            {hm.label} · {u.progressSnapshotPct}%
                          </span>
                        </div>
                        {u.body && (
                          <p className="text-[12px] text-[var(--studio-body)] whitespace-pre-line">
                            {u.body}
                          </p>
                        )}
                        <p className="text-[10.5px] font-mono text-[var(--studio-muted)]">
                          @{u.authorHandle} · {new Date(u.createdAt).toLocaleString('es-PY')}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {detailTab === 'EDIT' && (
              <form onSubmit={handleSaveEdit} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                    Nombre
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] min-h-[40px]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                      Estado
                    </label>
                    <select
                      value={editState}
                      onChange={(e) => setEditState(e.target.value as InitiativeState)}
                      className="w-full px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                    >
                      {(Object.keys(STATE_LABEL) as InitiativeState[]).map((s) => (
                        <option key={s} value={s}>
                          {STATE_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                      Salud
                    </label>
                    <select
                      value={editHealth}
                      onChange={(e) => setEditHealth(e.target.value as InitiativeHealth)}
                      className="w-full px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                    >
                      {(Object.keys(HEALTH_META) as InitiativeHealth[]).map((h) => (
                        <option key={h} value={h}>
                          {HEALTH_META[h].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={busyDetail}
                    onClick={() => void handleArchive()}
                    className="px-3 py-2 rounded-[9px] border border-rose-500/40 text-rose-600 dark:text-rose-400 text-[12px] font-semibold cursor-pointer min-h-[40px]"
                  >
                    Archivar iniciativa
                  </button>
                  <button
                    type="submit"
                    disabled={busyDetail}
                    className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
                  >
                    Guardar cambios
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </PlaneSidePeekShell>

      {/* Modal Crear Iniciativa */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nueva Iniciativa Estratégica"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Nueva Iniciativa Estratégica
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
            <div className="grid sm:grid-cols-[1fr_140px] gap-2.5">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ej. Expansión Operativa Q1"
                className="px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] min-h-[40px]"
              />
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Código (INI-Q1)"
                className="px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] font-mono text-[var(--studio-ink)] min-h-[40px]"
              />
            </div>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Objetivo estratégico, métricas de éxito y alcance..."
              className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)]"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Inicio
                </label>
                <input
                  type="date"
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12px] tabular-nums text-[var(--studio-ink)] min-h-[40px]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Meta / Cierre
                </label>
                <input
                  type="date"
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12px] tabular-nums text-[var(--studio-ink)] min-h-[40px]"
                />
              </div>
            </div>
            {availableProjects.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                  Vincular proyectos iniciales ({newProjectIds.length})
                </p>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {availableProjects.map((p) => {
                    const active = newProjectIds.includes(p.projectId);
                    return (
                      <button
                        key={p.projectId}
                        type="button"
                        onClick={() =>
                          setNewProjectIds((prev) =>
                            active
                              ? prev.filter((id) => id !== p.projectId)
                              : [...prev, p.projectId]
                          )
                        }
                        className={`px-2.5 py-1 rounded-full border text-[11.5px] font-medium cursor-pointer ${
                          active
                            ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[var(--studio-ink)] font-semibold'
                            : 'border-[var(--studio-border)] text-[var(--studio-muted)]'
                        }`}
                      >
                        [{p.code}] {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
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
                disabled={creating}
                className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
              >
                {creating ? 'Creando...' : 'Crear Iniciativa'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
