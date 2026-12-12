'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Columns3,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  WorkspacesClientError,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type {
  KanbanBoardDto,
  KanbanColumnDto,
} from '@/modules/workspaces/workspaces-kanban-pg.service';
import type { TaskStatus } from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  mapStatusToStateGroup,
  type StateGroup,
  type WipMode,
} from '@/modules/workspaces/workspaces-rbac';

export interface WorkspacesKanbanSettingsModalProps {
  open: boolean;
  projectId: string;
  projectName: string;
  boards: KanbanBoardDto[];
  activeBoardId: string | null;
  onSelectBoard: (boardId: string) => void;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

const STATUS_LABELS: { id: TaskStatus; label: string }[] = [
  { id: 'BACKLOG', label: 'Backlog' },
  { id: 'TODO', label: 'Pendiente' },
  { id: 'IN_PROGRESS', label: 'En progreso' },
  { id: 'IN_REVIEW', label: 'En revisión' },
  { id: 'BLOCKED', label: 'Bloqueada' },
  { id: 'DONE', label: 'Hecho' },
];

const STATE_GROUP_LABELS: { id: StateGroup; label: string }[] = [
  { id: 'BACKLOG', label: 'Backlog' },
  { id: 'UNSTARTED', label: 'Por iniciar' },
  { id: 'STARTED', label: 'En curso' },
  { id: 'COMPLETED', label: 'Completado' },
  { id: 'CANCELLED', label: 'Cancelado' },
];

const COLUMN_COLORS = [
  '#94A3B8',
  '#0EA5E9',
  '#6E8B14',
  '#D97706',
  '#B42318',
  '#495F08',
];

export function WorkspacesKanbanSettingsModal({
  open,
  projectId,
  projectName,
  boards,
  activeBoardId,
  onSelectBoard,
  onClose,
  onChanged,
}: WorkspacesKanbanSettingsModalProps) {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [newBoardName, setNewBoardName] = useState('');
  const [newColName, setNewColName] = useState('');
  const [newColStatus, setNewColStatus] = useState<TaskStatus>('IN_PROGRESS');
  const [newColStateGroup, setNewColStateGroup] =
    useState<StateGroup>('STARTED');
  const [newColWip, setNewColWip] = useState('');
  const [newColWipMode, setNewColWipMode] = useState<WipMode>('WARN');
  const [newColColor, setNewColColor] = useState('#6E8B14');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const activeBoard =
    boards.find((b) => b.boardId === activeBoardId) ?? boards[0] ?? null;

  const handleCreateBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBoardName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await workspacesFetch<{ board: KanbanBoardDto }>(
        `/api/v1/workspaces/projects/${projectId}/boards`,
        {
          method: 'POST',
          body: JSON.stringify({ name: newBoardName.trim() }),
        }
      );
      setNewBoardName('');
      onSelectBoard(res.data.board.boardId);
      await onChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof WorkspacesClientError
          ? err.message
          : 'No se pudo crear el tablero.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBoard = async (boardId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${projectId}/boards/${boardId}`,
        { method: 'DELETE' }
      );
      await onChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof WorkspacesClientError
          ? err.message
          : 'No se pudo eliminar el tablero.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBoard || !newColName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${projectId}/boards/${activeBoard.boardId}/columns`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: newColName.trim(),
            mappedStatus: newColStatus,
            stateGroup: newColStateGroup,
            color: newColColor,
            wipLimit: newColWip.trim() ? Number(newColWip) : null,
            wipMode: newColWipMode,
          }),
        }
      );
      setNewColName('');
      setNewColWip('');
      await onChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof WorkspacesClientError
          ? err.message
          : 'No se pudo agregar la columna.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateColumn = async (
    col: KanbanColumnDto,
    patch: Record<string, unknown>
  ) => {
    if (!activeBoard) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${projectId}/boards/${activeBoard.boardId}/columns/${col.columnId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        }
      );
      await onChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof WorkspacesClientError
          ? err.message
          : 'No se pudo actualizar la columna.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteColumn = async (colId: string) => {
    if (!activeBoard) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${projectId}/boards/${activeBoard.boardId}/columns/${colId}`,
        { method: 'DELETE' }
      );
      await onChanged();
    } catch (err) {
      setErrorMsg(
        err instanceof WorkspacesClientError
          ? err.message
          : 'No se pudo eliminar la columna.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Configuración de tableros Kanban y límites WIP"
      onClick={onClose}
    >
      <div
        className="studio-card w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl border border-[var(--studio-border)] p-5 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--studio-border)] pb-3">
          <div className="flex items-center gap-2">
            <Columns3 className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
            <h3 className="text-base font-bold text-[var(--studio-ink)]">
              Tableros y Límites WIP · {projectName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar configuración Kanban"
            className="rounded-lg border border-[var(--studio-border)] p-1.5 text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-[#FDA29B] bg-[#FEE4E2] dark:border-rose-500/30 dark:bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-[#B42318] dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* Gestión de tableros del proyecto */}
        <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--studio-ink)]">
              Tableros Kanban del proyecto ({boards.length})
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {boards.map((b) => {
              const selected = activeBoard?.boardId === b.boardId;
              return (
                <div
                  key={b.boardId}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    selected
                      ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[var(--studio-ink)]'
                      : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectBoard(b.boardId)}
                    className="cursor-pointer"
                  >
                    {b.name}
                    {b.isDefault ? ' (Principal)' : ''}
                  </button>
                  {boards.length > 1 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteBoard(b.boardId)}
                      aria-label={`Eliminar tablero ${b.name}`}
                      className="text-[var(--studio-muted)] hover:text-rose-500 ml-1"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <form onSubmit={handleCreateBoard} className="flex flex-wrap gap-2 pt-1">
            <input
              type="text"
              value={newBoardName}
              onChange={(e) => setNewBoardName(e.target.value)}
              placeholder="Nuevo tablero (ej. Sprint Q4, Soporte Operativo)"
              className="flex-1 min-w-[200px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
            />
            <button
              type="submit"
              disabled={busy || !newBoardName.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-[#243016] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1b2410] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Crear tablero
            </button>
          </form>
        </div>

        {/* Columnas del tablero activo */}
        {activeBoard && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--studio-ink)]">
                Columnas de &ldquo;{activeBoard.name}&rdquo; ({activeBoard.columns.length})
              </span>
              <span className="text-[11px] text-[var(--studio-muted)]">
                Define límites WIP para evitar cuellos de botella
              </span>
            </div>

            <div className="space-y-2">
              {activeBoard.columns.map((col, idx) => (
                <div
                  key={col.columnId}
                  className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                >
                  <div className="sm:col-span-3 flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: col.color }}
                    />
                    <input
                      type="text"
                      defaultValue={col.name}
                      aria-label={`Nombre columna ${col.name}`}
                      onBlur={(e) => {
                        const val = e.target.value.trim();
                        if (val && val !== col.name) {
                          void handleUpdateColumn(col, { name: val });
                        }
                      }}
                      className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--studio-ink)]"
                    />
                  </div>

                  <div className="sm:col-span-3 space-y-1">
                    <select
                      aria-label={`Estado mapeado ${col.name}`}
                      value={col.mappedStatus}
                      disabled={busy}
                      onChange={(e) =>
                        void handleUpdateColumn(col, {
                          mappedStatus: e.target.value as TaskStatus,
                        })
                      }
                      className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1 text-xs text-[var(--studio-ink)]"
                    >
                      {STATUS_LABELS.map((s) => (
                        <option key={s.id} value={s.id}>
                          Estado: {s.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={`State Group ${col.name}`}
                      value={
                        col.stateGroup ??
                        mapStatusToStateGroup(col.mappedStatus)
                      }
                      disabled={busy}
                      onChange={(e) =>
                        void handleUpdateColumn(col, {
                          stateGroup: e.target.value as StateGroup,
                        })
                      }
                      className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1 text-[11px] text-[var(--studio-muted)]"
                    >
                      {STATE_GROUP_LABELS.map((sg) => (
                        <option key={sg.id} value={sg.id}>
                          Grupo: {sg.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <input
                      type="number"
                      min={1}
                      max={500}
                      defaultValue={col.wipLimit ?? ''}
                      placeholder="WIP libre"
                      aria-label={`Límite WIP ${col.name}`}
                      onBlur={(e) => {
                        const raw = e.target.value.trim();
                        const nextWip = raw ? Number(raw) : null;
                        if (nextWip !== col.wipLimit) {
                          void handleUpdateColumn(col, { wipLimit: nextWip });
                        }
                      }}
                      className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1 text-xs text-[var(--studio-ink)] tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <select
                      aria-label={`Modo WIP ${col.name}`}
                      value={col.wipMode}
                      disabled={busy}
                      onChange={(e) =>
                        void handleUpdateColumn(col, {
                          wipMode: e.target.value as WipMode,
                        })
                      }
                      className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1 text-xs text-[var(--studio-ink)]"
                    >
                      <option value="WARN">Alerta WIP</option>
                      <option value="STRICT">Bloqueo estricto</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2 flex items-center justify-end gap-1">
                    <button
                      type="button"
                      disabled={busy || idx === 0}
                      onClick={() =>
                        void handleUpdateColumn(col, { position: idx - 1 })
                      }
                      aria-label={`Mover ${col.name} arriba`}
                      className="rounded-lg border border-[var(--studio-border)] p-1 text-[var(--studio-muted)] disabled:opacity-40"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || idx === activeBoard.columns.length - 1}
                      onClick={() =>
                        void handleUpdateColumn(col, { position: idx + 1 })
                      }
                      aria-label={`Mover ${col.name} abajo`}
                      className="rounded-lg border border-[var(--studio-border)] p-1 text-[var(--studio-muted)] disabled:opacity-40"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    {activeBoard.columns.length > 1 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteColumn(col.columnId)}
                        aria-label={`Eliminar columna ${col.name}`}
                        className="rounded-lg border border-[var(--studio-border)] p-1 text-[var(--studio-muted)] hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Nueva columna */}
            <form
              onSubmit={handleCreateColumn}
              className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
            >
              <div className="sm:col-span-4">
                <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                  Nueva columna
                </label>
                <input
                  type="text"
                  required
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder="Ej. QA / Control de calidad"
                  className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                  Estado base y grupo
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={newColStatus}
                    onChange={(e) => {
                      const next = e.target.value as TaskStatus;
                      setNewColStatus(next);
                      setNewColStateGroup(mapStatusToStateGroup(next));
                    }}
                    className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1.5 text-xs text-[var(--studio-ink)]"
                  >
                    {STATUS_LABELS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Grupo semántico de columna"
                    value={newColStateGroup}
                    onChange={(e) =>
                      setNewColStateGroup(e.target.value as StateGroup)
                    }
                    className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1.5 text-xs text-[var(--studio-muted)]"
                  >
                    {STATE_GROUP_LABELS.map((sg) => (
                      <option key={sg.id} value={sg.id}>
                        {sg.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                  WIP máx.
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={newColWip}
                  onChange={(e) => setNewColWip(e.target.value)}
                  placeholder="Libre"
                  className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1.5 text-xs text-[var(--studio-ink)] tabular-nums"
                />
              </div>
              <div className="sm:col-span-3 flex items-center justify-between gap-2">
                <select
                  aria-label="Modo WIP nueva columna"
                  value={newColWipMode}
                  onChange={(e) => setNewColWipMode(e.target.value as WipMode)}
                  className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1.5 text-xs text-[var(--studio-ink)]"
                >
                  <option value="WARN">Alerta</option>
                  <option value="STRICT">Estricto</option>
                </select>
                <button
                  type="submit"
                  disabled={busy || !newColName.trim()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar
                </button>
              </div>
              <div className="sm:col-span-12 flex items-center gap-1.5 pt-1">
                <span className="text-[10.5px] text-[var(--studio-muted)]">Color:</span>
                {COLUMN_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color columna ${hex}`}
                    onClick={() => setNewColColor(hex)}
                    className={`h-4 w-4 rounded-full border ${
                      newColColor === hex
                        ? 'ring-2 ring-[#6E8B14] border-white'
                        : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
