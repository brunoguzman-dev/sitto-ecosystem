'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  GitBranch,
  Layers,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  Unlock,
  Workflow,
  X,
} from 'lucide-react';
import { SittoColorPicker } from '@/components/common/SittoColorPicker';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { PlaneToolbarHeader } from '@/components/studio/PlaneOperatePrimitives';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from '@/components/workspaces/WorkspacesUiPrimitives';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';
import type {
  ProjectRole,
  StateGroup,
  WorkItemPropertyType,
} from '@/modules/workspaces/workspaces-rbac';
import type {
  ProjectTypesAndWorkflowsDto,
  WorkflowDto,
  WorkItemTypeDto,
  WorkspaceTypesWorkflowsOverviewItemDto,
} from '@/modules/workspaces/workspaces-workflows-pg.service';

interface WorkspacesTypesWorkflowsPanelProps {
  projectId?: string | null;
  onSelectProjectId?: (projectId: string) => void;
  embedded?: boolean;
  refreshNonce?: number;
}

const PROPERTY_TYPE_LABELS: Record<WorkItemPropertyType, string> = {
  TEXT: 'Texto libre',
  NUMBER: 'Número',
  SELECT: 'Lista única',
  MULTI_SELECT: 'Lista múltiple',
  DATE: 'Fecha',
  BOOLEAN: 'Sí / No',
  URL: 'Enlace web',
};

const STATE_GROUP_COLOR: Record<StateGroup, string> = {
  BACKLOG: '#94A3B8',
  UNSTARTED: '#0EA5E9',
  STARTED: '#6E8B14',
  COMPLETED: '#16A34A',
  CANCELLED: '#64748B',
};

const ALL_ROLES: ProjectRole[] = [
  'ADMIN',
  'LEAD',
  'EDITOR',
  'COLLABORATOR',
  'MEMBER',
];

export function WorkspacesTypesWorkflowsPanel({
  projectId: externalProjectId = null,
  onSelectProjectId,
  embedded = false,
  refreshNonce = 0,
}: WorkspacesTypesWorkflowsPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const [subTab, setSubTab] = useState<'TYPES' | 'WORKFLOWS'>('TYPES');
  const [projectsOverview, setProjectsOverview] = useState<
    WorkspaceTypesWorkflowsOverviewItemDto[]
  >([]);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    externalProjectId ?? ''
  );
  const [data, setData] = useState<ProjectTypesAndWorkflowsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [selectedTypeId, setSelectedTypeId] = useState<string>('');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('');

  // Modal crear tipo
  const [createTypeOpen, setCreateTypeOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeKey, setNewTypeKey] = useState('');
  const [newTypeColor, setNewTypeColor] = useState('#6E8B14');
  const [newTypeEpic, setNewTypeEpic] = useState(false);

  // Nueva propiedad personalizada
  const [propName, setPropName] = useState('');
  const [propType, setPropType] = useState<WorkItemPropertyType>('TEXT');
  const [propOptions, setPropOptions] = useState('');
  const [propRequired, setPropRequired] = useState(false);

  // Nuevo flujo
  const [createWfOpen, setCreateWfOpen] = useState(false);
  const [newWfName, setNewWfName] = useState('');
  const [newWfDesc, setNewWfDesc] = useState('');
  const [newWfStrict, setNewWfStrict] = useState(false);

  // Nueva transición en borrador
  const [fromColId, setFromColId] = useState('');
  const [toColId, setToColId] = useState('');
  const [transLabel, setTransLabel] = useState('');
  const [transReqAssignee, setTransReqAssignee] = useState(false);
  const [transReqEstimate, setTransReqEstimate] = useState(false);
  const [transReqComment, setTransReqComment] = useState(false);

  const autoSelectedPidRef = useRef<string | null>(null);
  const lastRefreshNonceRef = useRef<number>(-1);

  useEffect(() => {
    if (externalProjectId) {
      setActiveProjectId(externalProjectId);
    }
  }, [externalProjectId]);

  const loadOverviewAndProject = useCallback(async () => {
    setLoading(true);
    try {
      let targetPid = externalProjectId || activeProjectId;
      if (!embedded) {
        const ovRes = await workspacesFetch<{
          projects: WorkspaceTypesWorkflowsOverviewItemDto[];
        }>('/api/v1/workspaces/types-workflows');
        const ov = ovRes.data.projects ?? [];
        setProjectsOverview(ov);
        if (!targetPid || !ov.some((p) => p.projectId === targetPid)) {
          targetPid = ov[0]?.projectId ?? '';
          if (targetPid) {
            autoSelectedPidRef.current = targetPid;
            setActiveProjectId(targetPid);
          }
        }
      }

      if (!targetPid) {
        setData(null);
        return;
      }

      const res = await workspacesFetch<
        ProjectTypesAndWorkflowsDto & { ok: boolean }
      >(`/api/v1/workspaces/projects/${targetPid}/types`);
      setData(res.data);

      setSelectedTypeId((prev) =>
        prev && res.data.types.some((t) => t.typeId === prev)
          ? prev
          : res.data.types[0]?.typeId ?? ''
      );
      setSelectedWorkflowId((prev) =>
        prev && res.data.workflows.some((w) => w.workflowId === prev)
          ? prev
          : res.data.workflows[0]?.workflowId ?? ''
      );
      if (res.data.columns.length >= 2) {
        setFromColId((prev) => prev || res.data.columns[0].columnId);
        setToColId((prev) => prev || res.data.columns[1].columnId);
      }
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo cargar la configuración de Tipos y Flujos.',
      });
    } finally {
      setLoading(false);
    }
  }, [externalProjectId, activeProjectId, embedded, setMensaje]);

  useEffect(() => {
    if (
      autoSelectedPidRef.current &&
      autoSelectedPidRef.current === activeProjectId &&
      lastRefreshNonceRef.current === refreshNonce
    ) {
      autoSelectedPidRef.current = null;
      return;
    }
    lastRefreshNonceRef.current = refreshNonce;
    void loadOverviewAndProject();
  }, [loadOverviewAndProject, refreshNonce, activeProjectId]);

  const activeType: WorkItemTypeDto | null = useMemo(
    () => data?.types.find((t) => t.typeId === selectedTypeId) ?? null,
    [data, selectedTypeId]
  );

  const activeWorkflow: WorkflowDto | null = useMemo(
    () =>
      data?.workflows.find((w) => w.workflowId === selectedWorkflowId) ?? null,
    [data, selectedWorkflowId]
  );

  const handleCreateType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    try {
      const res = await workspacesFetch<{ type: WorkItemTypeDto }>(
        `/api/v1/workspaces/projects/${data.projectId}/types`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: newTypeName,
            typeKey: newTypeKey || undefined,
            color: newTypeColor,
            isEpic: newTypeEpic,
            workflowId: activeWorkflow?.workflowId ?? null,
          }),
        }
      );
      setCreateTypeOpen(false);
      setNewTypeName('');
      setNewTypeKey('');
      setNewTypeEpic(false);
      setSelectedTypeId(res.data.type.typeId);
      emitSittoToast({ nivel: 'success', titulo: 'Tipo de trabajo creado' });
      await loadOverviewAndProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al crear tipo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAssignWorkflowToType = async (
    typeId: string,
    workflowId: string
  ) => {
    if (!data) return;
    setBusy(true);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${data.projectId}/types/${typeId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ workflowId: workflowId || null }),
        }
      );
      emitSittoToast({ nivel: 'success', titulo: 'Flujo asignado al tipo' });
      await loadOverviewAndProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al actualizar tipo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || !activeType || propName.trim().length < 2) return;
    setBusy(true);
    try {
      const parsedOptions =
        propType === 'SELECT' || propType === 'MULTI_SELECT'
          ? propOptions
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
      await workspacesFetch(
        `/api/v1/workspaces/projects/${data.projectId}/types/${activeType.typeId}/properties`,
        {
          method: 'POST',
          body: JSON.stringify({
            displayName: propName.trim(),
            propertyType: propType,
            options: parsedOptions,
            isRequired: propRequired,
          }),
        }
      );
      setPropName('');
      setPropOptions('');
      setPropRequired(false);
      emitSittoToast({ nivel: 'success', titulo: 'Propiedad personalizada agregada' });
      await loadOverviewAndProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al agregar propiedad.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProperty = async (propertyId: string) => {
    if (!data || !activeType) return;
    setBusy(true);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${data.projectId}/types/${activeType.typeId}/properties?propertyId=${encodeURIComponent(propertyId)}`,
        { method: 'DELETE' }
      );
      await loadOverviewAndProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al eliminar propiedad.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    try {
      const res = await workspacesFetch<{ workflow: WorkflowDto }>(
        `/api/v1/workspaces/projects/${data.projectId}/workflows`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: newWfName,
            description: newWfDesc,
            enforceTransitions: newWfStrict,
          }),
        }
      );
      setCreateWfOpen(false);
      setNewWfName('');
      setNewWfDesc('');
      setNewWfStrict(false);
      setSelectedWorkflowId(res.data.workflow.workflowId);
      emitSittoToast({ nivel: 'success', titulo: 'Flujo de trabajo creado' });
      await loadOverviewAndProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al crear flujo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStrictMode = async (wf: WorkflowDto) => {
    if (!data) return;
    setBusy(true);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${data.projectId}/workflows/${wf.workflowId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ enforceTransitions: !wf.enforceTransitions }),
        }
      );
      emitSittoToast({
        nivel: 'success',
        titulo: !wf.enforceTransitions
          ? 'Reglas estrictas activadas'
          : 'Flujo en modo libre',
      });
      await loadOverviewAndProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo cambiar el modo del flujo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || !activeWorkflow || !fromColId || !toColId || fromColId === toColId) {
      return;
    }
    setBusy(true);
    try {
      const nextTransitions = [
        ...activeWorkflow.transitions.filter(
          (t) => !(t.fromColumnId === fromColId && t.toColumnId === toColId)
        ),
        {
          fromColumnId: fromColId,
          toColumnId: toColId,
          label: transLabel.trim() || 'Transición',
          allowedRoles: ALL_ROLES,
          requireAssignee: transReqAssignee,
          requireEstimate: transReqEstimate,
          requireComment: transReqComment,
        },
      ];
      await workspacesFetch(
        `/api/v1/workspaces/projects/${data.projectId}/workflows/${activeWorkflow.workflowId}/transitions`,
        {
          method: 'PUT',
          body: JSON.stringify({ transitions: nextTransitions }),
        }
      );
      setTransLabel('');
      setTransReqAssignee(false);
      setTransReqEstimate(false);
      setTransReqComment(false);
      emitSittoToast({ nivel: 'success', titulo: 'Transición guardada en flujo' });
      await loadOverviewAndProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo guardar la transición.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveTransition = async (fromId: string, toId: string) => {
    if (!data || !activeWorkflow) return;
    setBusy(true);
    try {
      const remaining = activeWorkflow.transitions.filter(
        (t) => !(t.fromColumnId === fromId && t.toColumnId === toId)
      );
      await workspacesFetch(
        `/api/v1/workspaces/projects/${data.projectId}/workflows/${activeWorkflow.workflowId}/transitions`,
        {
          method: 'PUT',
          body: JSON.stringify({ transitions: remaining }),
        }
      );
      await loadOverviewAndProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo eliminar transición.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return <WorkspaceLoadingCard text="Cargando Tipos de Elemento y Flujos de Trabajo..." />;
  }

  if (!data) {
    return (
      <WorkspaceEmptyState
        title="Sin proyectos configurados"
        description="Crea o únete a un proyecto para personalizar Tipos de Elemento, propiedades y reglas de flujo."
      />
    );
  }

  const canManage = data.canManage;

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {!embedded && (
        <PlaneToolbarHeader
          headingLevel="h1"
          icon={Workflow}
          title="Tipos y flujos"
          subtitle="Configurá tipos de tareas y sus cambios de estado."
          extraActions={
            projectsOverview.length > 0 ? (
              <select
                aria-label="Proyecto a configurar"
                value={data.projectId}
                onChange={(e) => {
                  setActiveProjectId(e.target.value);
                  onSelectProjectId?.(e.target.value);
                }}
                className="px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-semibold text-[var(--studio-ink)] min-h-[40px]"
              >
                {projectsOverview.map((p) => (
                  <option key={p.projectId} value={p.projectId}>
                    [{p.projectCode}] {p.projectName} ({p.typesCount} tipos · {p.workflowsCount} flujos)
                  </option>
                ))}
              </select>
            ) : undefined
          }
        />
      )}

      {mensaje && <WorkspaceFeedbackBanner mensaje={mensaje} onClose={() => setMensaje(null)} />}

      {/* Selector de sub-vista */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-1">
          <button
            type="button"
            onClick={() => setSubTab('TYPES')}
            className={`px-3.5 py-1.5 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              subTab === 'TYPES'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Tipos y Propiedades ({data.types.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('WORKFLOWS')}
            className={`px-3.5 py-1.5 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              subTab === 'WORKFLOWS'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>Flujos y Transiciones ({data.workflows.length})</span>
          </button>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() =>
              subTab === 'TYPES' ? setCreateTypeOpen(true) : setCreateWfOpen(true)
            }
            className="px-3.5 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{subTab === 'TYPES' ? 'Nuevo Tipo' : 'Nuevo Flujo'}</span>
          </button>
        )}
      </div>

      {/* PESTAÑA 1: TIPOS DE ELEMENTO Y PROPIEDADES PERSONALIZADAS */}
      {subTab === 'TYPES' && (
        <div className="grid lg:grid-cols-[280px_1fr] gap-4 items-start">
          <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-2.5 space-y-1.5">
            {data.types.map((tp) => {
              const selected = tp.typeId === selectedTypeId;
              return (
                <button
                  key={tp.typeId}
                  type="button"
                  onClick={() => setSelectedTypeId(tp.typeId)}
                  className={`w-full p-2.5 rounded-[10px] text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                    selected
                      ? 'studio-pill-active border'
                      : 'hover:bg-[var(--studio-elevated)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: tp.color }}
                    />
                    <div className="min-w-0">
                      <p
                        className={`text-[13px] font-semibold truncate ${
                          selected ? 'text-inherit' : 'text-[var(--studio-ink)]'
                        }`}
                      >
                        {tp.name}
                      </p>
                      <p
                        className={`text-[11px] font-mono tabular-nums ${
                          selected ? 'opacity-75 text-inherit' : 'text-[var(--studio-muted)]'
                        }`}
                      >
                        {tp.typeKey} · {tp.properties.length} props
                      </p>
                    </div>
                  </div>
                  {tp.isDefault && (
                    <span className="px-1.5 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#495F08] dark:bg-[#19210E] dark:text-[#CBE766] text-[10px] font-bold shrink-0">
                      Base
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {activeType && (
            <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--studio-border)] pb-3.5">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-4 h-4 rounded-[5px]"
                    style={{ backgroundColor: activeType.color }}
                  />
                  <div>
                    <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                      {activeType.name}
                      <span className="ml-2 font-mono text-[11.5px] font-normal text-[var(--studio-muted)]">
                        {activeType.typeKey}
                      </span>
                    </h2>
                    <p className="text-[12px] text-[var(--studio-muted)]">
                      {activeType.description || 'Tipo configurable para este proyecto.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                    Flujo asignado:
                  </label>
                  <select
                    aria-label="Flujo asignado al tipo"
                    disabled={!canManage || busy}
                    value={activeType.workflowId ?? ''}
                    onChange={(e) =>
                      void handleAssignWorkflowToType(activeType.typeId, e.target.value)
                    }
                    className="px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12px] text-[var(--studio-ink)] min-h-[36px]"
                  >
                    <option value="">Flujo por defecto</option>
                    {data.workflows.map((w) => (
                      <option key={w.workflowId} value={w.workflowId}>
                        {w.name} {w.enforceTransitions ? '(Estricto)' : '(Libre)'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Propiedades personalizadas del tipo */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)]">
                    Propiedades Personalizadas ({activeType.properties.length})
                  </h3>
                </div>

                {activeType.properties.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--studio-muted)] p-3 rounded-[10px] border border-dashed border-[var(--studio-border)]">
                    Este tipo aún no tiene propiedades personalizadas. Agrega campos como &ldquo;Cliente&rdquo;, &ldquo;Impacto PYG&rdquo; o &ldquo;Ambiente&rdquo;.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeType.properties.map((p) => (
                      <div
                        key={p.propertyId}
                        className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <p className="text-[13px] font-semibold text-[var(--studio-ink)]">
                            {p.displayName}
                            {p.isRequired && (
                              <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 text-[#B45309] dark:text-amber-300 text-[10px] font-bold">
                                Obligatoria
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] font-mono text-[var(--studio-muted)]">
                            {p.propKey} · {PROPERTY_TYPE_LABELS[p.propertyType]}
                            {p.options.length > 0 ? ` · [${p.options.join(', ')}]` : ''}
                          </p>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteProperty(p.propertyId)}
                            aria-label={`Eliminar propiedad ${p.displayName}`}
                            className="p-1.5 rounded-[8px] border border-[var(--studio-border)] hover:border-rose-500/50 text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canManage && (
                  <form
                    onSubmit={handleAddProperty}
                    className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-2.5"
                  >
                    <p className="text-[12px] font-semibold text-[var(--studio-ink)]">
                      Agregar propiedad a {activeType.name}
                    </p>
                    <div className="grid sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] gap-2">
                      <input
                        type="text"
                        required
                        value={propName}
                        onChange={(e) => setPropName(e.target.value)}
                        placeholder="Nombre (ej. Módulo / Cliente)"
                        className="px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                      />
                      <select
                        aria-label="Tipo de propiedad"
                        value={propType}
                        onChange={(e) =>
                          setPropType(e.target.value as WorkItemPropertyType)
                        }
                        className="px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                      >
                        {(Object.keys(PROPERTY_TYPE_LABELS) as WorkItemPropertyType[]).map(
                          (k) => (
                            <option key={k} value={k}>
                              {PROPERTY_TYPE_LABELS[k]}
                            </option>
                          )
                        )}
                      </select>
                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] font-medium text-[var(--studio-body)] cursor-pointer min-h-[40px]">
                        <input
                          type="checkbox"
                          checked={propRequired}
                          onChange={(e) => setPropRequired(e.target.checked)}
                        />
                        <span>Obligatoria</span>
                      </label>
                    </div>
                    {(propType === 'SELECT' || propType === 'MULTI_SELECT') && (
                      <input
                        type="text"
                        value={propOptions}
                        onChange={(e) => setPropOptions(e.target.value)}
                        placeholder="Opciones separadas por coma (ej. Alta, Media, Baja)"
                        className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                      />
                    )}
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-3.5 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer min-h-[38px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Agregar propiedad</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* PESTAÑA 2: FLUJOS Y TRANSICIONES */}
      {subTab === 'WORKFLOWS' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {data.workflows.map((wf) => (
              <button
                key={wf.workflowId}
                type="button"
                onClick={() => setSelectedWorkflowId(wf.workflowId)}
                className={`px-3.5 py-2 rounded-[10px] border text-[12.5px] font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                  wf.workflowId === selectedWorkflowId
                    ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                }`}
              >
                {wf.enforceTransitions ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
                <span>{wf.name}</span>
                <span className="font-mono text-[10.5px] tabular-nums opacity-75">
                  ({wf.transitions.length})
                </span>
              </button>
            ))}
          </div>

          {activeWorkflow && (
            <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--studio-border)] pb-3.5">
                <div>
                  <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                    {activeWorkflow.name}
                  </h2>
                  <p className="text-[12px] text-[var(--studio-muted)]">
                    {activeWorkflow.description || 'Define qué cambios de estado están permitidos y qué requisitos exigen.'}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!canManage || busy}
                  onClick={() => void handleToggleStrictMode(activeWorkflow)}
                  className={`px-3.5 py-2 rounded-[9px] border text-[12px] font-semibold inline-flex items-center gap-2 cursor-pointer min-h-[40px] ${
                    activeWorkflow.enforceTransitions
                      ? 'border-[#6E8B14] bg-[#6E8B14] text-white'
                      : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-ink)]'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {activeWorkflow.enforceTransitions
                      ? 'Reglas estrictas ACTIVAS'
                      : 'Modo libre (activar reglas estrictas)'}
                  </span>
                </button>
              </div>

              {/* Mapa de Estados del Tablero */}
              <div className="space-y-2">
                <p className="text-[12px] font-semibold text-[var(--studio-muted)]">
                  Estados configurados en este proyecto
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {data.columns.map((col, idx) => (
                    <React.Fragment key={col.columnId}>
                      <div className="px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center gap-2 text-[12px] font-semibold text-[var(--studio-ink)]">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{
                            backgroundColor:
                              col.color || STATE_GROUP_COLOR[col.stateGroup],
                          }}
                        />
                        <span>{col.name}</span>
                      </div>
                      {idx < data.columns.length - 1 && (
                        <ArrowRight className="w-3.5 h-3.5 text-[var(--studio-muted)]" />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </div>

              {/* Transiciones configuradas */}
              <div className="space-y-2.5">
                <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                  Reglas de transición ({activeWorkflow.transitions.length})
                </p>
                {activeWorkflow.transitions.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--studio-muted)]">
                    No hay transiciones definidas en este flujo aún.
                  </p>
                ) : (
                  <div className="grid md:grid-cols-2 gap-2.5">
                    {activeWorkflow.transitions.map((tr) => (
                      <div
                        key={`${tr.fromColumnId}-${tr.toColumnId}`}
                        className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                            <span className="truncate">{tr.fromColumnName}</span>
                            <ArrowRight className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />
                            <span className="truncate">{tr.toColumnName}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--studio-muted)]">
                            {tr.requireAssignee && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                                Requiere responsable
                              </span>
                            )}
                            {tr.requireEstimate && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                                Requiere estimación
                              </span>
                            )}
                            {tr.requireComment && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                                Requiere comentario
                              </span>
                            )}
                            {!tr.requireAssignee &&
                              !tr.requireEstimate &&
                              !tr.requireComment && <span>Sin bloqueadores extra</span>}
                          </div>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleRemoveTransition(
                                tr.fromColumnId,
                                tr.toColumnId
                              )
                            }
                            aria-label="Eliminar transición"
                            className="p-1.5 rounded-[8px] border border-[var(--studio-border)] hover:border-rose-500/50 text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canManage && data.columns.length >= 2 && (
                  <form
                    onSubmit={handleAddTransition}
                    className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-3"
                  >
                    <p className="text-[12px] font-semibold text-[var(--studio-ink)]">
                      Agregar o actualizar transición permitida
                    </p>
                    <div className="grid sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] gap-2">
                      <select
                        aria-label="Estado origen"
                        value={fromColId}
                        onChange={(e) => setFromColId(e.target.value)}
                        className="px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] min-h-[40px]"
                      >
                        {data.columns.map((c) => (
                          <option key={c.columnId} value={c.columnId}>
                            Desde: {c.name}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Estado destino"
                        value={toColId}
                        onChange={(e) => setToColId(e.target.value)}
                        className="px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] min-h-[40px]"
                      >
                        {data.columns.map((c) => (
                          <option key={c.columnId} value={c.columnId}>
                            Hacia: {c.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={transLabel}
                        onChange={(e) => setTransLabel(e.target.value)}
                        placeholder="Etiqueta (ej. Enviar a QA)"
                        className="px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] min-h-[40px]"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--studio-body)]">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={transReqAssignee}
                            onChange={(e) => setTransReqAssignee(e.target.checked)}
                          />
                          <span>Exigir responsable</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={transReqEstimate}
                            onChange={(e) => setTransReqEstimate(e.target.checked)}
                          />
                          <span>Exigir estimación</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={transReqComment}
                            onChange={(e) => setTransReqComment(e.target.checked)}
                          />
                          <span>Exigir comentario</span>
                        </label>
                      </div>
                      <button
                        type="submit"
                        disabled={busy || fromColId === toColId}
                        className="px-3.5 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer min-h-[38px]"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Guardar regla</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Nuevo Tipo */}
      {createTypeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nuevo Tipo de Elemento"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateType}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Nuevo Tipo de Elemento
              </h2>
              <button
                type="button"
                onClick={() => setCreateTypeOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5">
              <input
                type="text"
                required
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
                placeholder="Nombre (ej. Solicitud de Cambio)"
                className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] min-h-[40px]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newTypeKey}
                  onChange={(e) => setNewTypeKey(e.target.value)}
                  placeholder="Clave (ej. RFC)"
                  className="px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] font-mono text-[var(--studio-ink)] min-h-[40px]"
                />
                <SittoColorPicker
                  ariaLabel="Color del tipo de elemento"
                  value={newTypeColor}
                  onChange={setNewTypeColor}
                />
              </div>
              <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--studio-body)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newTypeEpic}
                  onChange={(e) => setNewTypeEpic(e.target.checked)}
                />
                <span>Marcar como tipo agrupador (Épica)</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateTypeOpen(false)}
                className="px-3.5 py-2 rounded-[9px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] cursor-pointer min-h-[40px]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
              >
                Crear Tipo
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Nuevo Flujo */}
      {createWfOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nuevo Flujo de Trabajo"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateWorkflow}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Nuevo Flujo de Trabajo
              </h2>
              <button
                type="button"
                onClick={() => setCreateWfOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5">
              <input
                type="text"
                required
                value={newWfName}
                onChange={(e) => setNewWfName(e.target.value)}
                placeholder="Nombre (ej. Flujo de QA Estricto)"
                className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] min-h-[40px]"
              />
              <textarea
                rows={2}
                value={newWfDesc}
                onChange={(e) => setNewWfDesc(e.target.value)}
                placeholder="Descripción operativa..."
                className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)]"
              />
              <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--studio-body)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newWfStrict}
                  onChange={(e) => setNewWfStrict(e.target.checked)}
                />
                <span>Aplicar transiciones estrictas desde su creación</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateWfOpen(false)}
                className="px-3.5 py-2 rounded-[9px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] cursor-pointer min-h-[40px]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
              >
                Crear Flujo
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
