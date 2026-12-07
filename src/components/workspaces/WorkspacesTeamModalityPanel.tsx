'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CalendarDays,
  Laptop,
  MapPin,
  Shield,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  ProjectMemberDto,
  ProjectRole,
  ProjectSummaryDto,
  WeeklyDay,
  WeeklyScheduleDto,
  WorkModality,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';

export interface WorkspacesTeamModalityPanelProps {
  selectedProjectId: string | null;
  onSelectProjectId: (projectId: string | null) => void;
}

const MODALITY_OPTIONS: { id: WorkModality; label: string; cls: string }[] = [
  {
    id: 'OFICINA',
    label: 'Oficina',
    cls: 'border-[#243016]/40 bg-[#243016]/15 text-[#243016] dark:text-[#A7E6CC]',
  },
  {
    id: 'COWORKING',
    label: 'Coworking Sitto',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  {
    id: 'REMOTO',
    label: 'Remoto',
    cls: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  {
    id: 'HIBRIDO',
    label: 'Híbrido',
    cls: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
];

const MODALITY_SHORT: Record<WorkModality, string> = {
  OFICINA: 'OFI',
  COWORKING: 'COW',
  REMOTO: 'REM',
  HIBRIDO: 'HIB',
};

const MODALITY_CYCLE: WorkModality[] = ['OFICINA', 'COWORKING', 'REMOTO', 'HIBRIDO'];
const DAYS: WeeklyDay[] = ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'];

const ROLE_LABELS: Record<ProjectRole, string> = {
  LEAD: 'Líder',
  MEMBER: 'Miembro',
  VIEWER: 'Observador',
};

export function WorkspacesTeamModalityPanel({
  selectedProjectId,
  onSelectProjectId,
}: WorkspacesTeamModalityPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const { miembros: localMiembros } = useSittoOpsStore();

  const [mode, setMode] = useState<'LOADING' | 'PG' | 'LOCAL'>('LOADING');
  const [currentAccountId, setCurrentAccountId] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummaryDto[]>([]);
  const [members, setMembers] = useState<ProjectMemberDto[]>([]);
  const [busy, setBusy] = useState(false);

  const [inviteIdentifier, setInviteIdentifier] = useState('');
  const [inviteRole, setInviteRole] = useState<ProjectRole>('MEMBER');
  const [inviteModality, setInviteModality] = useState<WorkModality>('HIBRIDO');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/workspaces/projects', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.status === 401) {
        setMode('LOCAL');
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data?.projects)) {
        setMode('LOCAL');
        return;
      }
      const list = data.projects as ProjectSummaryDto[];
      setMode('PG');
      setProjects(list);
      setCurrentAccountId(data?.actorContext?.sittoAccountId ?? null);
      if (list.length > 0) {
        const exists =
          selectedProjectId &&
          list.some((p) => p.projectId === selectedProjectId);
        if (!exists) onSelectProjectId(list[0].projectId);
      }
    } catch {
      setMode('LOCAL');
    }
  }, [onSelectProjectId, selectedProjectId]);

  const loadMembers = useCallback(
    async (projId: string) => {
      try {
        const res = await fetch(`/api/v1/workspaces/projects/${projId}/members`, {
          credentials: 'include',
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && Array.isArray(data?.members)) {
          setMembers(data.members);
        }
      } catch {
        setMensaje({
          tipo: 'error',
          texto: 'No se pudo cargar la nómina del proyecto.',
        });
      }
    },
    [setMensaje]
  );

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    setConfirmRemoveId(null);
    if (mode === 'PG' && selectedProjectId) {
      void loadMembers(selectedProjectId);
    } else if (mode === 'PG') {
      setMembers([]);
    }
  }, [mode, selectedProjectId, loadMembers]);

  const activeProject = useMemo(
    () => projects.find((p) => p.projectId === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const modalityCounts = useMemo(() => {
    const counts: Record<WorkModality, number> = {
      OFICINA: 0,
      COWORKING: 0,
      REMOTO: 0,
      HIBRIDO: 0,
    };
    for (const m of members) {
      counts[m.workModality] = (counts[m.workModality] ?? 0) + 1;
    }
    return counts;
  }, [members]);

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !inviteIdentifier.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/workspaces/projects/${activeProject.projectId}/members`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: inviteIdentifier.trim(),
            projectRole: inviteRole,
            workModality: inviteModality,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo agregar al integrante.',
        });
        return;
      }
      setInviteIdentifier('');
      setMensaje({
        tipo: 'ok',
        texto: `@${data.member.handle} agregado al proyecto ${activeProject.code}.`,
      });
      await Promise.all([loadProjects(), loadMembers(activeProject.projectId)]);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateMember = async (
    targetAccountId: string,
    patch: {
      projectRole?: ProjectRole;
      workModality?: WorkModality;
      weeklySchedule?: WeeklyScheduleDto;
    }
  ) => {
    if (!activeProject) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/workspaces/projects/${activeProject.projectId}/members`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sittoAccountId: targetAccountId,
            ...patch,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo actualizar el integrante.',
        });
        return;
      }
      setMensaje({ tipo: 'ok', texto: 'Modalidad / permiso actualizado.' });
      await loadMembers(activeProject.projectId);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (targetAccountId: string) => {
    if (!activeProject) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/workspaces/projects/${activeProject.projectId}/members?sittoAccountId=${encodeURIComponent(
          targetAccountId
        )}`,
        { method: 'DELETE', credentials: 'include' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo retirar al integrante.',
        });
        return;
      }
      setConfirmRemoveId(null);
      setMensaje({ tipo: 'ok', texto: 'Integrante retirado del proyecto.' });
      await Promise.all([loadProjects(), loadMembers(activeProject.projectId)]);
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'LOADING') {
    return (
      <WorkspaceLoadingCard text="Sincronizando equipo y modalidad híbrida..." />
    );
  }

  if (mode === 'LOCAL') {
    return (
      <div className="space-y-4 max-w-6xl mx-auto">
        <div className="studio-card rounded-2xl border border-[#6E8B14]/30 bg-[#B4D927]/10 px-4 py-3 text-xs text-[var(--studio-ink)]">
          <span className="font-bold">Directorio de equipo (vista previa):</span>{' '}
          Inicia sesión con Sitto ID para gestionar permisos por proyecto y calendario presencial/remoto/coworking en PostgreSQL.
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {localMiembros.map((m) => (
            <div
              key={m.id}
              className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[var(--studio-ink)]">
                  {m.nombre}
                </span>
                <span className="rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                  {m.zonaActual}
                </span>
              </div>
              <p className="text-xs text-[var(--studio-muted)]">
                {m.especialidad} · {m.area || 'Operaciones'}
              </p>
              <p className="text-[11px] text-[var(--studio-muted)]">
                Sede: {m.espacioActualNombre}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const isLead = activeProject?.myRole === 'LEAD';

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {mensaje && (
        <WorkspaceFeedbackBanner
          mensaje={mensaje}
          onClose={() => setMensaje(null)}
        />
      )}

      {/* Encabezado y selector de proyecto */}
      <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
            <h2 className="text-sm font-bold text-[var(--studio-ink)]">
              Equipo y Modalidad Híbrida
            </h2>
          </div>
          <p className="text-xs text-[var(--studio-muted)]">
            Coordina presencialidad en oficina, coworkings Sitto y días remotos por proyecto.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Seleccionar proyecto para equipo"
            value={selectedProjectId ?? ''}
            onChange={(e) => onSelectProjectId(e.target.value || null)}
            className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs font-semibold text-[var(--studio-ink)]"
          >
            {projects.map((p) => (
              <option key={p.projectId} value={p.projectId}>
                [{p.code}] {p.name} ({p.memberCount})
              </option>
            ))}
          </select>
        </div>
      </div>

      {!activeProject ? (
        <WorkspaceEmptyState
          title="Sin proyecto seleccionado"
          description="Crea o selecciona un proyecto en la pestaña Proyectos para gestionar su equipo y modalidad."
        />
      ) : (
        <>
          {/* Resumen de modalidades hoy */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {MODALITY_OPTIONS.map((opt) => {
              const Icon =
                opt.id === 'OFICINA'
                  ? Building2
                  : opt.id === 'COWORKING'
                  ? MapPin
                  : opt.id === 'REMOTO'
                  ? Laptop
                  : CalendarDays;
              return (
                <div
                  key={opt.id}
                  className="studio-card rounded-2xl border border-[var(--studio-border)] p-3.5 flex items-center justify-between"
                >
                  <div>
                    <div className="text-[11px] font-medium text-[var(--studio-muted)]">
                      {opt.label}
                    </div>
                    <div className="text-xl font-bold text-[var(--studio-ink)] tabular-nums mt-0.5">
                      {modalityCounts[opt.id] ?? 0}
                    </div>
                  </div>
                  <Icon className="h-5 w-5 text-[#495F08] dark:text-[#CBE766]" />
                </div>
              );
            })}
          </div>

          {/* Formulario de invitación (solo LEAD) */}
          {isLead && (
            <form
              onSubmit={handleInviteMember}
              className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
            >
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Invitar al proyecto (@handle o correo Sitto ID)
                </label>
                <input
                  type="text"
                  required
                  value={inviteIdentifier}
                  onChange={(e) => setInviteIdentifier(e.target.value)}
                  placeholder="Ej. @diego.ventas o diego@sitto.com.py"
                  className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Rol en proyecto
                </label>
                <select
                  aria-label="Rol al invitar"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as ProjectRole)}
                  className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                >
                  <option value="MEMBER">Miembro</option>
                  <option value="LEAD">Líder</option>
                  <option value="VIEWER">Observador</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Modalidad inicial
                </label>
                <select
                  aria-label="Modalidad al invitar"
                  value={inviteModality}
                  onChange={(e) =>
                    setInviteModality(e.target.value as WorkModality)
                  }
                  className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                >
                  {MODALITY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy || !inviteIdentifier.trim()}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#6E8B14] px-3 py-2 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Agregar
                </button>
              </div>
            </form>
          )}

          {/* Lista de miembros + Agenda Semanal */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {members.map((m) => {
              const isSelf = currentAccountId === m.sittoAccountId;
              const canEditModality = isLead || isSelf;
              const modBadge =
                MODALITY_OPTIONS.find((o) => o.id === m.workModality) ??
                MODALITY_OPTIONS[3];

              return (
                <div
                  key={m.sittoAccountId}
                  className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[var(--studio-ink)]">
                          {m.fullName}
                        </span>
                        <span className="font-mono text-xs font-medium text-[#495F08] dark:text-[#CBE766]">
                          @{m.handle}
                        </span>
                        {isSelf && (
                          <span className="rounded bg-[#B4D927]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#495F08] dark:text-[#CBE766]">
                            Tú
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--studio-muted)] mt-0.5">
                        {m.especialidad} · {m.area}
                        {m.horarioHabitual ? ` · ${m.horarioHabitual}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold ${modBadge.cls}`}
                      >
                        {modBadge.label}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--studio-ink)]">
                        <Shield className="h-3 w-3 text-[#495F08] dark:text-[#CBE766]" />
                        {ROLE_LABELS[m.projectRole]}
                      </span>
                    </div>
                  </div>

                  {/* Controles de Modalidad y Rol en proyecto */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)]">
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] font-medium text-[var(--studio-muted)]">
                        Modalidad:
                      </label>
                      <select
                        aria-label={`Modalidad de @${m.handle}`}
                        value={m.workModality}
                        disabled={!canEditModality || busy}
                        onChange={(e) =>
                          void handleUpdateMember(m.sittoAccountId, {
                            workModality: e.target.value as WorkModality,
                          })
                        }
                        className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-1 text-xs text-[var(--studio-ink)] disabled:opacity-60"
                      >
                        {MODALITY_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {isLead && (
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Rol en proyecto de @${m.handle}`}
                          value={m.projectRole}
                          disabled={busy}
                          onChange={(e) =>
                            void handleUpdateMember(m.sittoAccountId, {
                              projectRole: e.target.value as ProjectRole,
                            })
                          }
                          className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-1 text-xs text-[var(--studio-ink)]"
                        >
                          <option value="LEAD">Líder</option>
                          <option value="MEMBER">Miembro</option>
                          <option value="VIEWER">Observador</option>
                        </select>

                        {confirmRemoveId === m.sittoAccountId ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRemoveMember(m.sittoAccountId)}
                            className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white"
                          >
                            Confirmar
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmRemoveId(m.sittoAccountId)}
                            aria-label={`Retirar a @${m.handle}`}
                            className="rounded-lg border border-[var(--studio-border)] p-1.5 text-[var(--studio-muted)] hover:text-rose-500"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Agenda semanal LUN..SAB */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-[var(--studio-muted)]">
                      <span>Agenda semanal (clic para rotar modalidad)</span>
                    </div>
                    <div className="grid grid-cols-6 gap-1.5">
                      {DAYS.map((day) => {
                        const mod = m.weeklySchedule[day] ?? m.workModality;
                        const nextMod =
                          MODALITY_CYCLE[
                            (MODALITY_CYCLE.indexOf(mod) + 1) %
                              MODALITY_CYCLE.length
                          ];
                        return (
                          <button
                            key={day}
                            type="button"
                            disabled={!canEditModality || busy}
                            onClick={() =>
                              void handleUpdateMember(m.sittoAccountId, {
                                weeklySchedule: {
                                  ...m.weeklySchedule,
                                  [day]: nextMod,
                                },
                              })
                            }
                            className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] py-1.5 text-center hover:border-[#6E8B14] disabled:opacity-60"
                          >
                            <div className="text-[9px] font-semibold text-[var(--studio-muted)] tabular-nums">
                              {day}
                            </div>
                            <div className="font-mono text-[10px] font-bold text-[#495F08] dark:text-[#CBE766]">
                              {MODALITY_SHORT[mod]}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
