'use client';

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Compass,
  FolderKanban,
  LayoutDashboard,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import { AuthOnboardingModal } from '@/components/auth/AuthOnboardingModal';
import { SittoIdProfilePanel } from '@/components/auth/SittoIdProfilePanel';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
} from '@/components/studio/StudioAppShell';
import { SittoWorkspacesExplorer } from '@/components/workspaces/SittoWorkspacesExplorer';
import { WorkspacesAgileOverview } from '@/components/workspaces/WorkspacesAgileOverview';
import { WorkspacesProjectsBoard } from '@/components/workspaces/WorkspacesProjectsBoard';
import { WorkspacesTaskForumDrawer } from '@/components/workspaces/WorkspacesTaskForumDrawer';
import { WorkspacesTeamModalityPanel } from '@/components/workspaces/WorkspacesTeamModalityPanel';
import {
  WorkspaceLoadingCard,
  WorkspaceSubTabs,
} from '@/components/workspaces/WorkspacesUiPrimitives';
import type { SubTabWorkspaces } from '@/components/workspaces/WorkspacesWalletPanel';
import type {
  ProjectMemberDto,
  ProjectRole,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  asegurarRehidratacionSitto,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

const WorkspacesWalletPanel = lazy(() =>
  import('@/components/workspaces/WorkspacesWalletPanel').then((m) => ({
    default: m.WorkspacesWalletPanel,
  }))
);

const WorkspacesWalletDualPanel = lazy(() =>
  import('@/components/workspaces/WorkspacesWalletDualPanel').then((m) => ({
    default: m.WorkspacesWalletDualPanel,
  }))
);

const WorkspacesReservationsPanel = lazy(() =>
  import('@/components/workspaces/WorkspacesReservationsPanel').then((m) => ({
    default: m.WorkspacesReservationsPanel,
  }))
);

export type SeccionWorkspaces =
  | 'PANEL'
  | 'PROYECTOS'
  | 'EQUIPO'
  | 'ESPACIOS'
  | 'WALLET'
  | 'PERFIL';

const TITULOS_WORKSPACES: Record<SeccionWorkspaces, string> = {
  PANEL: 'Panel Ágil',
  PROYECTOS: 'Proyectos y Tareas',
  EQUIPO: 'Equipo y Modalidad',
  ESPACIOS: 'Espacios y Mapa',
  WALLET: 'Sitto Wallet y Créditos',
  PERFIL: 'Mi Perfil Sitto ID',
};

type SubTabEspacios = 'EXPLORAR' | 'MIS_RESERVAS';
type SubTabEquipo = 'MODALIDAD' | 'ASIENTOS_HR';

export default function SittoWorkspacesPage() {
  const {
    sesionAuthActiva,
    setVista,
  } = useSittoOpsStore();

  const [seccion, setSeccion] = useState<SeccionWorkspaces>(
    sesionAuthActiva ? 'PANEL' : 'ESPACIOS'
  );
  const [subTabEspacios, setSubTabEspacios] = useState<SubTabEspacios>('EXPLORAR');
  const [subTabEquipo, setSubTabEquipo] = useState<SubTabEquipo>('MODALIDAD');

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedTaskMembers, setSelectedTaskMembers] = useState<
    ProjectMemberDto[]
  >([]);
  const [selectedTaskRole, setSelectedTaskRole] = useState<ProjectRole>('MEMBER');
  const [selectedTaskAccountId, setSelectedTaskAccountId] = useState<
    string | null
  >(null);
  const [openNewTaskNonce, setOpenNewTaskNonce] = useState(0);
  const [overviewRefreshNonce, setOverviewRefreshNonce] = useState(0);

  const [modalAuthAbierto, setModalAuthAbierto] = useState(false);
  const [authTabInicial, setAuthTabInicial] = useState<'LOGIN' | 'REGISTRO'>('LOGIN');

  const esColaborador = sesionAuthActiva?.rol === 'COLABORADOR';

  // Sincroniza sección por defecto al iniciar o cerrar sesión
  useEffect(() => {
    if (!sesionAuthActiva && seccion !== 'ESPACIOS') {
      setSeccion('ESPACIOS');
      setSubTabEspacios('EXPLORAR');
    } else if (sesionAuthActiva && seccion === 'ESPACIOS' && typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('seccion');
      if (!param) {
        setSeccion('PANEL');
      }
    }
  }, [sesionAuthActiva, seccion]);

  const abrirAcceso = (tab: 'LOGIN' | 'REGISTRO' = 'LOGIN') => {
    setAuthTabInicial(tab);
    setModalAuthAbierto(true);
  };

  const seleccionarSeccion = useCallback(
    (nextRaw: string) => {
      const upper = nextRaw.toUpperCase();
      let next: SeccionWorkspaces = 'PANEL';
      let nextSubEsp: SubTabEspacios | null = null;
      let nextSubEq: SubTabEquipo | null = null;

      if (upper === 'EXPLORAR') {
        next = 'ESPACIOS';
        nextSubEsp = 'EXPLORAR';
      } else if (upper === 'RESERVAS_ASIENTOS') {
        next = 'ESPACIOS';
        nextSubEsp = 'MIS_RESERVAS';
      } else if (upper === 'TAREAS' || upper === 'PROYECTOS' || upper === 'CHATS') {
        next = 'PROYECTOS';
      } else if (
        upper === 'CALENDARIO' ||
        upper === 'MI_ESPACIO' ||
        upper === 'EQUIPO'
      ) {
        next = 'EQUIPO';
        nextSubEq = 'MODALIDAD';
      } else if (upper === 'ASIENTOS_HR') {
        next = 'EQUIPO';
        nextSubEq = 'ASIENTOS_HR';
      } else if (
        upper === 'PANEL' ||
        upper === 'ESPACIOS' ||
        upper === 'WALLET' ||
        upper === 'PERFIL'
      ) {
        next = upper;
      }

      if (!useSittoOpsStore.getState().sesionAuthActiva && next !== 'ESPACIOS') {
        setAuthTabInicial('LOGIN');
        setModalAuthAbierto(true);
        return;
      }

      const rolActual = useSittoOpsStore.getState().sesionAuthActiva?.rol;
      const colab = rolActual === 'COLABORADOR';

      setSeccion(next);
      if (nextSubEsp) setSubTabEspacios(nextSubEsp);
      if (nextSubEq) setSubTabEquipo(nextSubEq);

      if (next === 'PROYECTOS') {
        setVista(colab ? 'PISO' : 'TORRE');
      } else if (next === 'EQUIPO') {
        setVista(colab ? 'MI_SESION' : 'MODALIDAD');
      }

      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('seccion', next);
        window.history.replaceState({}, '', url.toString());
      }
    },
    [setVista]
  );

  const abrirTareaDesdePanel = useCallback(
    async (taskId: string, projectId?: string) => {
      setSelectedTaskId(taskId);
      if (projectId) {
        setSelectedProjectId(projectId);
        try {
          const [projListRes, detailRes] = await Promise.all([
            fetch('/api/v1/workspaces/projects', {
              credentials: 'include',
              cache: 'no-store',
            }),
            fetch(`/api/v1/workspaces/projects/${projectId}`, {
              credentials: 'include',
              cache: 'no-store',
            }),
          ]);
          const listData = await projListRes.json().catch(() => ({}));
          const detailData = await detailRes.json().catch(() => ({}));
          if (listData?.actorContext?.sittoAccountId) {
            setSelectedTaskAccountId(listData.actorContext.sittoAccountId);
          }
          if (detailData?.project?.myRole) {
            setSelectedTaskRole(detailData.project.myRole);
          }
          if (Array.isArray(detailData?.members)) {
            setSelectedTaskMembers(detailData.members);
          }
        } catch {
          // Drawer sigue funcionando en lectura básica
        }
      }
    },
    []
  );

  useEffect(() => {
    let activo = true;
    void asegurarRehidratacionSitto().then(() => {
      if (!activo || typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const secParam = params.get('seccion')?.toUpperCase() ?? null;
      if (secParam) {
        seleccionarSeccion(secParam);
      }
      const tareaParam = params.get('tareaId');
      if (tareaParam && useSittoOpsStore.getState().sesionAuthActiva) {
        void abrirTareaDesdePanel(tareaParam);
      }
    });
    return () => {
      activo = false;
    };
  }, [seleccionarSeccion, abrirTareaDesdePanel]);

  const navGroups: StudioNavGroup[] = useMemo(
    () => [
      {
        title: 'Workspace',
        items: [
          {
            id: 'ws-panel',
            label: 'Panel Ágil',
            active: seccion === 'PANEL',
            onClick: () => seleccionarSeccion('PANEL'),
            icon: <LayoutDashboard className="w-4 h-4" />,
          },
          {
            id: 'ws-proyectos',
            label: 'Proyectos',
            active: seccion === 'PROYECTOS',
            onClick: () => seleccionarSeccion('PROYECTOS'),
            icon: <FolderKanban className="w-4 h-4" />,
          },
          {
            id: 'ws-equipo',
            label: 'Equipo y Modalidad',
            active: seccion === 'EQUIPO',
            onClick: () => seleccionarSeccion('EQUIPO'),
            icon: <Users className="w-4 h-4" />,
          },
        ],
      },
      {
        title: 'Red y Billetera',
        items: [
          {
            id: 'ws-espacios',
            label: 'Espacios y Mapa',
            active: seccion === 'ESPACIOS',
            onClick: () => seleccionarSeccion('ESPACIOS'),
            icon: <Compass className="w-4 h-4" />,
          },
          {
            id: 'ws-wallet',
            label: 'Sitto Wallet',
            active: seccion === 'WALLET',
            onClick: () => seleccionarSeccion('WALLET'),
            icon: <Wallet className="w-4 h-4" />,
          },
        ],
      },
    ],
    [seccion, seleccionarSeccion]
  );

  const mobilePrimaryItems: StudioMobileNavItem[] = [
    {
      id: 'ws-mob-panel',
      label: 'Panel',
      active: seccion === 'PANEL',
      onClick: () => seleccionarSeccion('PANEL'),
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      id: 'ws-mob-proyectos',
      label: 'Proyectos',
      active: seccion === 'PROYECTOS',
      onClick: () => seleccionarSeccion('PROYECTOS'),
      icon: <FolderKanban className="w-4 h-4" />,
    },
    {
      id: 'ws-mob-espacios',
      label: 'Espacios',
      active: seccion === 'ESPACIOS',
      onClick: () => seleccionarSeccion('ESPACIOS'),
      icon: <Compass className="w-4 h-4" />,
    },
    {
      id: 'ws-mob-wallet',
      label: 'Wallet',
      active: seccion === 'WALLET',
      onClick: () => seleccionarSeccion('WALLET'),
      icon: <Wallet className="w-4 h-4" />,
    },
  ];

  const handleWalletPanelTabChange = (nextTab: SubTabWorkspaces) => {
    if (nextTab === 'RESERVAS_ASIENTOS') {
      seleccionarSeccion('RESERVAS_ASIENTOS');
    } else if (nextTab === 'ASIENTOS_HR') {
      seleccionarSeccion('ASIENTOS_HR');
    } else if (nextTab === 'WALLET') {
      seleccionarSeccion('WALLET');
    } else {
      seleccionarSeccion('ESPACIOS');
    }
  };

  return (
    <StudioAppShell
      product="WORKSPACES"
      breadcrumbCurrent={TITULOS_WORKSPACES[seccion]}
      navGroups={navGroups}
      mobilePrimaryItems={mobilePrimaryItems}
      hideSiblingLink={esColaborador}
      onOpenAuth={() => abrirAcceso('LOGIN')}
      onOpenProfile={() => seleccionarSeccion('PERFIL')}
      headerActions={
        !sesionAuthActiva ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => abrirAcceso('LOGIN')}
              className="min-h-[36px] px-3 py-1.5 rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer transition-colors"
            >
              Iniciar sesión
            </button>
            <Link
              href="/acceso?producto=workspaces&tab=registro"
              className="min-h-[36px] px-3 py-1.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold inline-flex items-center transition-colors"
            >
              Crear cuenta
            </Link>
          </div>
        ) : !esColaborador ? (
          <button
            type="button"
            onClick={() => {
              seleccionarSeccion('PROYECTOS');
              setOpenNewTaskNonce((n) => n + 1);
            }}
            className="min-h-[36px] px-3 py-1.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Nueva tarea</span>
          </button>
        ) : undefined
      }
      sidebarFooterCard={
        <div className="relative overflow-hidden rounded-[12px] studio-elevated p-2.5 space-y-1">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 sitto-dot-grid opacity-40"
          />
          <div className="relative space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-bold text-[var(--studio-ink)]">
                Red Administrada por Sitto
              </span>
              <span className="px-1.5 py-0.5 rounded-[5px] bg-[#243016] text-[#EBF1DC] border border-[#364720] text-[9.5px] font-bold">
                Central
              </span>
            </div>
            <p className="text-[10.5px] text-[var(--studio-muted)] leading-snug">
              Coworkings, Oficinas Privadas, Cafeterías y Otros con Sitto Wallet.
            </p>
          </div>
        </div>
      }
    >
      {/* 1. PANEL ÁGIL */}
      {seccion === 'PANEL' && sesionAuthActiva && (
        <WorkspacesAgileOverview
          onNavigate={(dest) => seleccionarSeccion(dest)}
          onNewTask={
            !esColaborador
              ? () => {
                  seleccionarSeccion('PROYECTOS');
                  setOpenNewTaskNonce((n) => n + 1);
                }
              : undefined
          }
          onOpenProject={(projId) => {
            setSelectedProjectId(projId);
            seleccionarSeccion('PROYECTOS');
          }}
          onOpenTask={(taskId, projId) => void abrirTareaDesdePanel(taskId, projId)}
          refreshNonce={overviewRefreshNonce}
        />
      )}

      {/* 2. PROYECTOS Y TAREAS */}
      {seccion === 'PROYECTOS' && sesionAuthActiva && (
        <WorkspacesProjectsBoard
          selectedProjectId={selectedProjectId}
          onSelectProjectId={setSelectedProjectId}
          openNewTaskNonce={openNewTaskNonce}
          onProjectsSynced={() => setOverviewRefreshNonce((n) => n + 1)}
        />
      )}

      {/* 3. EQUIPO Y MODALIDAD */}
      {seccion === 'EQUIPO' && sesionAuthActiva && (
        <div className="space-y-4 max-w-7xl mx-auto">
          <WorkspaceSubTabs
            tabs={[
              { id: 'MODALIDAD', label: 'Equipo y Modalidad Semanal' },
              { id: 'ASIENTOS_HR', label: 'Asientos por Plantilla' },
            ]}
            active={subTabEquipo}
            onSelect={(next) => {
              setSubTabEquipo(next);
              if (next === 'MODALIDAD') setVista('MODALIDAD');
            }}
          />

          {subTabEquipo === 'MODALIDAD' && (
            <WorkspacesTeamModalityPanel
              selectedProjectId={selectedProjectId}
              onSelectProjectId={setSelectedProjectId}
            />
          )}

          {subTabEquipo === 'ASIENTOS_HR' && (
            <Suspense
              fallback={
                <WorkspaceLoadingCard text="Cargando asientos del equipo..." />
              }
            >
              <WorkspacesWalletPanel
                activeTab="ASIENTOS_HR"
                onTabChange={handleWalletPanelTabChange}
                hideInternalSubTabs={true}
              />
            </Suspense>
          )}
        </div>
      )}

      {/* 4. ESPACIOS Y MAPA + RESERVAS */}
      {seccion === 'ESPACIOS' && (
        <div className="space-y-4">
          {sesionAuthActiva && (
            <WorkspaceSubTabs
              tabs={[
                { id: 'EXPLORAR', label: 'Catálogo y Mapa en Asunción y Central' },
                { id: 'MIS_RESERVAS', label: 'Mis Check-ins y Reservas' },
              ]}
              active={subTabEspacios}
              onSelect={setSubTabEspacios}
            />
          )}

          {subTabEspacios === 'EXPLORAR' || !sesionAuthActiva ? (
            <SittoWorkspacesExplorer
              onRequestAuth={() => abrirAcceso('LOGIN')}
              onNavigateSection={(sec) => seleccionarSeccion(sec)}
              onBalanceChanged={() => setOverviewRefreshNonce((n) => n + 1)}
            />
          ) : (
            <Suspense
              fallback={
                <WorkspaceLoadingCard text="Cargando historial de reservas y check-ins..." />
              }
            >
              <WorkspacesReservationsPanel
                onBalanceChanged={() => setOverviewRefreshNonce((n) => n + 1)}
                onNavigateExplore={() => setSubTabEspacios('EXPLORAR')}
              />
            </Suspense>
          )}
        </div>
      )}

      {/* 5. SITTO WALLET */}
      {seccion === 'WALLET' && sesionAuthActiva && (
        <Suspense
          fallback={<WorkspaceLoadingCard text="Cargando Sitto Wallet y créditos..." />}
        >
          <WorkspacesWalletDualPanel
            onBalanceChanged={() => setOverviewRefreshNonce((n) => n + 1)}
          />
        </Suspense>
      )}

      {/* 6. MI PERFIL SITTO ID */}
      {seccion === 'PERFIL' && sesionAuthActiva && <SittoIdProfilePanel />}

      <WorkspacesTaskForumDrawer
        taskId={selectedTaskId}
        projectMembers={selectedTaskMembers}
        myRole={selectedTaskRole}
        currentAccountId={selectedTaskAccountId}
        onClose={() => setSelectedTaskId(null)}
        onTaskChanged={() => setOverviewRefreshNonce((n) => n + 1)}
      />
      <AuthOnboardingModal
        abierto={modalAuthAbierto}
        initialTab={authTabInicial}
        targetProduct="WORKSPACES"
        onCerrar={() => setModalAuthAbierto(false)}
      />
    </StudioAppShell>
  );
}
