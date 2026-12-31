'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  CheckSquare,
  CornerDownLeft,
  FolderKanban,
  Layers,
  Loader2,
  Moon,
  Plus,
  Search,
  Sun,
  Target,
  UserCheck,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import {
  ComandoRapidoSitto,
  construirIndiceComandosSitto,
  generarExportacionLedgerUniversal,
  obtenerEmpresasYEquiposDeUsuario,
} from '@/lib/ops-logic';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';
import type { WorkspaceSearchResultDto } from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  useSittoOpsStore,
  vistasPermitidasEnContexto,
} from '@/store/useSittoOpsStore';

export interface WorkspacesNavigateDetail {
  seccion?:
    | 'PANEL'
    | 'ALL_WORK'
    | 'INITIATIVES'
    | 'DASHBOARDS'
    | 'TYPES_WORKFLOWS'
    | 'PROYECTOS'
    | 'EQUIPO'
    | 'CUENTA'
    | 'PERFIL';
  projectId?: string;
  taskId?: string;
  view?: 'KANBAN' | 'LISTA' | 'TABLA' | 'CRONOGRAMA' | 'AJUSTES';
  subTabEquipo?: 'EQUIPOS' | 'CARGA' | 'MODALIDAD';
  openNewTask?: boolean;
}

export function dispatchWorkspacesNavigate(
  detail: WorkspacesNavigateDetail
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<WorkspacesNavigateDetail>('sitto:workspaces-navigate', {
      detail,
    })
  );
}

interface PaletteEntry {
  id: string;
  categoria: string;
  titulo: string;
  subtitulo: string;
  atajo?: string;
  icon?: React.ReactNode;
  onSelect: () => void;
}

export function CommandPaletteSitto() {
  const pathname = usePathname();
  const isWorkspacesRoute = (pathname ?? '').startsWith('/workspaces');

  const paletaComandosAbierta = useSittoOpsStore(
    (s) => s.paletaComandosAbierta
  );
  const setPaletaComandosAbierta = useSittoOpsStore(
    (s) => s.setPaletaComandosAbierta
  );
  const empresas = useSittoOpsStore((s) => s.empresas);
  const equipos = useSittoOpsStore((s) => s.equipos);
  const empresaLideres = useSittoOpsStore((s) => s.empresaLideres);
  const empresaMiembros = useSittoOpsStore((s) => s.empresaMiembros);
  const equipoLideres = useSittoOpsStore((s) => s.equipoLideres);
  const equipoMiembros = useSittoOpsStore((s) => s.equipoMiembros);
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const tareas = useSittoOpsStore((s) => s.tareas);
  const sesionActiva = useSittoOpsStore((s) => s.sesionActiva);
  const politicaModalidad = useSittoOpsStore((s) => s.politicaModalidad);
  const ledgerInmutable = useSittoOpsStore((s) => s.ledgerInmutable);
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
  const setTemaVisual = useSittoOpsStore((s) => s.setTemaVisual);
  const setVista = useSittoOpsStore((s) => s.setVista);
  const seleccionarEquipoActivo = useSittoOpsStore(
    (s) => s.seleccionarEquipoActivo
  );
  const registrarPausaActivaDescanso = useSittoOpsStore(
    (s) => s.registrarPausaActivaDescanso
  );
  const iniciarBloqueEnfoqueProtegido = useSittoOpsStore(
    (s) => s.iniciarBloqueEnfoqueProtegido
  );
  const ejecutarRolloverSesionPendientes = useSittoOpsStore(
    (s) => s.ejecutarRolloverSesionPendientes
  );

  const [busqueda, setBusqueda] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [feedbackCmd, setFeedbackCmd] = useState<string | null>(null);
  const [wsLoading, setWsLoading] = useState(false);
  const [wsResults, setWsResults] = useState<WorkspaceSearchResultDto>({
    projects: [],
    tasks: [],
    teams: [],
  });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletaComandosAbierta(!paletaComandosAbierta);
      } else if (e.key === 'Escape' && paletaComandosAbierta) {
        setPaletaComandosAbierta(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletaComandosAbierta, setPaletaComandosAbierta]);

  // Búsqueda en vivo sobre PostgreSQL cuando el usuario está en /workspaces
  useEffect(() => {
    if (!paletaComandosAbierta || !isWorkspacesRoute) return;
    const cleanQ = busqueda.trim();
    if (!cleanQ) {
      setWsResults({ projects: [], tasks: [], teams: [] });
      setWsLoading(false);
      return;
    }

    let cancelled = false;
    setWsLoading(true);
    const timer = window.setTimeout(() => {
      void workspacesFetch<WorkspaceSearchResultDto>(
        `/api/v1/workspaces/search?q=${encodeURIComponent(cleanQ)}&limit=8`
      )
        .then((res) => {
          if (cancelled) return;
          setWsResults({
            projects: res.data.projects ?? [],
            tasks: res.data.tasks ?? [],
            teams: res.data.teams ?? [],
          });
        })
        .catch(() => {
          if (cancelled) return;
          setWsResults({ projects: [], tasks: [], teams: [] });
        })
        .finally(() => {
          if (!cancelled) setWsLoading(false);
        });
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [paletaComandosAbierta, isWorkspacesRoute, busqueda]);

  const vistasPermitidas = useMemo(
    () => vistasPermitidasEnContexto(useSittoOpsStore.getState()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [paletaComandosAbierta, equipos.length, empresas.length]
  );

  const accesoScope = useMemo(() => {
    if (!sesionAuthActiva?.usuarioId) return { empresas, equipos };
    return obtenerEmpresasYEquiposDeUsuario(sesionAuthActiva.usuarioId, {
      empresas,
      equipos,
      empresaLideres,
      empresaMiembros,
      equipoLideres,
      equipoMiembros,
    });
  }, [
    sesionAuthActiva,
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
  ]);

  const comandosLegacy = useMemo(
    () =>
      isWorkspacesRoute
        ? []
        : construirIndiceComandosSitto({
            empresas: accesoScope.empresas,
            equipos: accesoScope.equipos,
            tareas,
            vistasPermitidas,
            busqueda,
          }),
    [isWorkspacesRoute, accesoScope, tareas, vistasPermitidas, busqueda]
  );

  const wsEntries: PaletteEntry[] = useMemo(() => {
    if (!isWorkspacesRoute) return [];
    const list: PaletteEntry[] = [];

    for (const t of wsResults.tasks) {
      list.push({
        id: `ws-task-${t.taskId}`,
        categoria: `Tarea · ${t.code}`,
        titulo: t.title,
        subtitulo: `${t.projectCode} · ${t.status} · ${t.priority}`,
        onSelect: () => {
          dispatchWorkspacesNavigate({
            seccion: 'PROYECTOS',
            projectId: t.projectId,
            taskId: t.taskId,
          });
          setPaletaComandosAbierta(false);
        },
      });
    }

    for (const p of wsResults.projects) {
      list.push({
        id: `ws-proj-${p.projectId}`,
        categoria: `Proyecto · ${p.code}`,
        titulo: p.name,
        subtitulo: `Estado: ${p.status}`,
        icon: <FolderKanban className="w-3.5 h-3.5 text-[#6E8B14]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({
            seccion: 'PROYECTOS',
            projectId: p.projectId,
            view: 'KANBAN',
          });
          setPaletaComandosAbierta(false);
        },
      });
    }

    for (const tm of wsResults.teams) {
      list.push({
        id: `ws-team-${tm.teamId}`,
        categoria: `Equipo · ${tm.code}`,
        titulo: tm.name,
        subtitulo: tm.area || 'Equipo operativo',
        icon: <Users className="w-3.5 h-3.5 text-[#6E8B14]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({
            seccion: 'EQUIPO',
            subTabEquipo: 'EQUIPOS',
          });
          setPaletaComandosAbierta(false);
        },
      });
    }

    const q = busqueda.trim().toLowerCase();
    const quick: PaletteEntry[] = [
      {
        id: 'ws-act-new-task',
        categoria: 'Acción',
        titulo: 'Nueva tarea en proyecto activo',
        subtitulo: 'Abrir creación de tarea en Workspaces',
        icon: <Plus className="w-3.5 h-3.5 text-[#6E8B14]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({
            seccion: 'PROYECTOS',
            openNewTask: true,
          });
          setPaletaComandosAbierta(false);
        },
      },
      {
        id: 'ws-act-panel',
        categoria: 'Vista',
        titulo: 'Ir a Panel Ágil (Mi Trabajo)',
        subtitulo: 'Tareas asignadas, vencimientos y proyectos activos',
        icon: <Layers className="w-3.5 h-3.5 text-[var(--studio-muted)]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({ seccion: 'PANEL' });
          setPaletaComandosAbierta(false);
        },
      },
      {
        id: 'ws-act-all-work',
        categoria: 'Vista',
        titulo: 'Ir a Todo el Trabajo (Work)',
        subtitulo: 'Vista consolidada cross-project con filtros por tipo y estado',
        icon: <CheckSquare className="w-3.5 h-3.5 text-[#6E8B14]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({ seccion: 'ALL_WORK' });
          setPaletaComandosAbierta(false);
        },
      },
      {
        id: 'ws-act-initiatives',
        categoria: 'Estrategia',
        titulo: 'Ir a Iniciativas Estratégicas',
        subtitulo: 'Portafolio de objetivos, proyectos vinculados y salud',
        icon: <Target className="w-3.5 h-3.5 text-[#6E8B14]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({ seccion: 'INITIATIVES' });
          setPaletaComandosAbierta(false);
        },
      },
      {
        id: 'ws-act-dashboards',
        categoria: 'Estrategia',
        titulo: 'Ir a Dashboards y Analítica',
        subtitulo: 'Tableros ejecutivos configurables por widgets y flujo',
        icon: <BarChart3 className="w-3.5 h-3.5 text-[#6E8B14]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({ seccion: 'DASHBOARDS' });
          setPaletaComandosAbierta(false);
        },
      },
      {
        id: 'ws-act-types',
        categoria: 'Configuración',
        titulo: 'Ir a Tipos de Elemento y Flujos',
        subtitulo: 'Propiedades personalizadas y matriz de transiciones',
        icon: <Workflow className="w-3.5 h-3.5 text-[var(--studio-muted)]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({ seccion: 'TYPES_WORKFLOWS' });
          setPaletaComandosAbierta(false);
        },
      },
      {
        id: 'ws-act-account',
        categoria: 'Cuenta',
        titulo: 'Ajustes de Cuenta Sitto ID y Workspace',
        subtitulo: 'Sesiones activas, invitaciones, miembros y configuración',
        icon: <UserCheck className="w-3.5 h-3.5 text-[var(--studio-muted)]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({ seccion: 'CUENTA' });
          setPaletaComandosAbierta(false);
        },
      },
      {
        id: 'ws-act-teams',
        categoria: 'Vista',
        titulo: 'Ir a Equipos y Carga de Trabajo',
        subtitulo: 'Permisos por célula, modalidad y asientos',
        icon: <Users className="w-3.5 h-3.5 text-[var(--studio-muted)]" />,
        onSelect: () => {
          dispatchWorkspacesNavigate({
            seccion: 'EQUIPO',
            subTabEquipo: 'EQUIPOS',
          });
          setPaletaComandosAbierta(false);
        },
      },
      {
        id: 'ws-act-theme',
        categoria: 'Tema',
        titulo:
          temaVisual === 'OSCURO'
            ? 'Cambiar a tema Crisp Light'
            : 'Cambiar a tema Obsidian Dark',
        subtitulo: 'Alternar apariencia de Precision Studio',
        icon:
          temaVisual === 'OSCURO' ? (
            <Sun className="w-3.5 h-3.5 text-amber-500" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-[#B4D927]" />
          ),
        onSelect: () => {
          setTemaVisual(temaVisual === 'OSCURO' ? 'CLARO' : 'OSCURO');
          setPaletaComandosAbierta(false);
        },
      },
    ];

    for (const act of quick) {
      if (
        !q ||
        act.titulo.toLowerCase().includes(q) ||
        act.subtitulo.toLowerCase().includes(q)
      ) {
        list.push(act);
      }
    }

    return list;
  }, [
    isWorkspacesRoute,
    wsResults,
    busqueda,
    temaVisual,
    setTemaVisual,
    setPaletaComandosAbierta,
  ]);

  if (!paletaComandosAbierta) return null;

  const ejecutarComandoLegacy = (cmd: ComandoRapidoSitto) => {
    if (cmd.vistaDestino) {
      setVista(cmd.vistaDestino);
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.equipoId) {
      seleccionarEquipoActivo(cmd.equipoId);
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.tareaId) {
      setVista('CHATS');
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.accionId === 'TOGGLE_DARK_MODE') {
      setTemaVisual(temaVisual === 'OSCURO' ? 'CLARO' : 'OSCURO');
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.accionId === 'ENFOQUE_PROTEGIDO_50M') {
      iniciarBloqueEnfoqueProtegido(50);
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.accionId === 'PAUSA_ACTIVA_5H') {
      registrarPausaActivaDescanso();
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.accionId === 'ROLLOVER_PENDIENTES') {
      const res = ejecutarRolloverSesionPendientes();
      setFeedbackCmd(
        res.ok
          ? `${res.movidasCount} tarea(s) transferidas a ${res.destinoTitulo}`
          : 'No hay tareas pendientes o bloqueadas para arrastrar.'
      );
      return;
    }
    if (cmd.accionId === 'EXPORTAR_LEDGER_CSV') {
      const exp = generarExportacionLedgerUniversal({
        empresaNombre: politicaModalidad.organizacionNombre || 'Sitto ORG',
        equipoNombre: politicaModalidad.nombreEquipo || 'Equipo',
        sesionActiva,
        tareas,
        ledgerInmutable,
      });
      if (typeof window !== 'undefined') {
        const blob = new Blob([exp.csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `sitto-diario-contable-${Date.now()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      }
      setFeedbackCmd(
        `Exportadas ${exp.filas.length} filas en formato CSV Contable.`
      );
    }
  };

  const entries: PaletteEntry[] = isWorkspacesRoute
    ? wsEntries
    : comandosLegacy.map((cmd) => ({
        id: cmd.id,
        categoria: cmd.categoria,
        titulo: cmd.titulo,
        subtitulo: cmd.subtitulo,
        atajo: cmd.atajo,
        onSelect: () => ejecutarComandoLegacy(cmd),
      }));

  const activeIndex =
    entries.length === 0 ? -1 : Math.min(selectedIndex, entries.length - 1);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paleta rápida de comandos Sitto (Cmd+K)"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-start justify-center pt-14 sm:pt-20 px-4"
      onClick={() => setPaletaComandosAbierta(false)}
    >
      <div
        className="w-full max-w-[600px] rounded-[12px] bg-[var(--studio-surface)] border border-[var(--studio-border)] shadow-2xl overflow-hidden animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 py-2.5 border-b border-[var(--studio-border)] flex items-center gap-2.5 bg-[var(--studio-rail)]">
          <Search
            className="w-4 h-4 text-[var(--studio-muted)] shrink-0"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            autoFocus
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  entries.length === 0 ? 0 : (prev + 1) % entries.length
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  entries.length === 0
                    ? 0
                    : (prev - 1 + entries.length) % entries.length
                );
              } else if (
                e.key === 'Enter' &&
                activeIndex >= 0 &&
                entries[activeIndex]
              ) {
                e.preventDefault();
                entries[activeIndex].onSelect();
              }
            }}
            placeholder={
              isWorkspacesRoute
                ? 'Buscar proyectos, códigos de tarea (SQ4-12), equipos o acciones...'
                : 'Buscar proyecto, equipo, tarea, vista o acción rápida...'
            }
            className="flex-1 bg-transparent text-[13.5px] font-medium text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] rounded-[6px] px-1"
          />
          {wsLoading && (
            <Loader2 className="w-4 h-4 animate-spin text-[#6E8B14] shrink-0" />
          )}
          <button
            type="button"
            onClick={() => setPaletaComandosAbierta(false)}
            aria-label="Cerrar paleta de comandos"
            className="p-1 rounded-[6px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {feedbackCmd && (
          <div className="px-3.5 py-2 bg-[#6E8B14]/12 border-b border-[#6E8B14]/30 flex items-center gap-2 text-[12px] font-semibold text-[#4E640C] dark:text-[#B4D927]">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{feedbackCmd}</span>
          </div>
        )}

        <div className="max-h-[360px] overflow-y-auto p-1.5 space-y-0.5">
          {entries.length === 0 ? (
            <p className="text-[12.5px] text-[var(--studio-muted)] text-center py-8">
              Sin resultados para &ldquo;{busqueda}&rdquo;.
            </p>
          ) : (
            entries.map((cmd, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => cmd.onSelect()}
                  className={`w-full px-3 py-2 rounded-[8px] flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)]'
                      : 'hover:bg-[var(--studio-elevated)]/70 text-[var(--studio-body)]'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    {cmd.icon ?? (
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isSelected
                            ? 'bg-[#B4D927]'
                            : 'bg-[var(--studio-border-strong)]'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="px-1.5 py-0.25 rounded-[4px] bg-[var(--studio-rail)] border border-[var(--studio-border)] text-[var(--studio-muted)] text-[10px] font-semibold shrink-0">
                          {cmd.categoria}
                        </span>
                        <span className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                          {cmd.titulo}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--studio-muted)] block truncate mt-0.5">
                        {cmd.subtitulo}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {cmd.atajo && (
                      <kbd className="hidden sm:inline-flex px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-rail)] text-[10px] font-[family-name:var(--font-sitto-mono)] font-semibold text-[var(--studio-muted)]">
                        {cmd.atajo}
                      </kbd>
                    )}
                    {isSelected ? (
                      <CornerDownLeft className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--studio-muted)] opacity-40" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-[var(--studio-border)] bg-[var(--studio-rail)] flex items-center justify-between gap-2 text-[11px] text-[var(--studio-muted)]">
          <div className="hidden sm:flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1 py-0.25 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[10px]">
                ↑↓
              </kbd>
              <span>Navegar</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1 py-0.25 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[10px]">
                ↵
              </kbd>
              <span>Ejecutar</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1 py-0.25 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[10px]">
                Esc
              </kbd>
              <span>Cerrar</span>
            </span>
          </div>
          <span className="tabular-nums font-medium">
            {isWorkspacesRoute
              ? `${entries.length} en Workspaces`
              : `${entries.length} comando${entries.length === 1 ? '' : 's'}`}
          </span>
        </div>
      </div>
    </div>
  );
}
