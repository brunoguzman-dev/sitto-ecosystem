'use client';

import { AccountSegmentOnboardingModal } from '@/components/auth/AccountSegmentOnboardingModal';
import { SittoBetaFeedbackModal } from '@/components/common/SittoBetaFeedbackModal';
import { WorkspaceNotificationsPopover } from '@/components/workspaces/WorkspaceNotificationsPopover';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  BarChart3,
  Calendar,
  CheckSquare,
  Columns3,
  Compass,
  FolderKanban,
  HelpCircle,
  LayoutDashboard,
  Plus,
  Settings,
  Settings2,
  Table2,
  Target,
  UserCircle2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { WorkspacesNavigateDetail } from '@/components/common/CommandPaletteSitto';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
  type StudioNavItem,
} from '@/components/studio/StudioAppShell';
import { SittoWorkspacesExplorer } from '@/components/workspaces/SittoWorkspacesExplorer';
import { WorkspacesAgileOverview } from '@/components/workspaces/WorkspacesAgileOverview';
import type {
  AccountSettingsTab,
  TeamsSubTab,
} from '@/components/workspaces/WorkspacesAccountSettingsPanel';
import { WorkspacesDirectoryView } from '@/components/workspaces/WorkspacesDirectoryView';
import { WorkspacesOnboardingGuide } from '@/components/workspaces/WorkspacesOnboardingGuide';
import { WorkspacesSwitcherBar } from '@/components/workspaces/WorkspacesSwitcherBar';
import type { ProjectViewTab } from '@/components/workspaces/views/types';
import {
  WorkspaceLoadingCard,
  WorkspaceSubTabs,
} from '@/components/workspaces/WorkspacesUiPrimitives';
import {
  clearPendingInviteToken,
  peekPendingInviteToken,
  redeemAnySittoInvite,
  savePendingInviteToken,
} from '@/lib/sitto-invite-redeem';
import { isLocalScreenshotDemoClient } from '@/lib/local-demo-screenshots';
import {
  getActiveWorkspaceScope,
  setActiveWorkspaceScope,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import { WORKSPACES_DEMO_SESSION } from '@/modules/workspaces/workspaces-local-demo';
import type { IamAccountWorkspaceContextDto } from '@/iam/iam-postgres.service';
import type {
  ProjectMemberDto,
  ProjectRole,
  ProjectSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

const INITIAL_SPACES_ENABLED =
  process.env.NEXT_PUBLIC_SITTO_SPACES_ENABLED === 'true';
const INITIAL_WALLET_ENABLED =
  process.env.NEXT_PUBLIC_SITTO_WALLET_ENABLED === 'true';

const AuthOnboardingModal = dynamic(
  () =>
    import('@/components/auth/AuthOnboardingModal').then(
      (m) => m.AuthOnboardingModal
    ),
  { ssr: false, loading: () => null }
);

const WorkspacesProjectsBoard = dynamic(
  () =>
    import('@/components/workspaces/WorkspacesProjectsBoard').then(
      (m) => m.WorkspacesProjectsBoard
    ),
  {
    ssr: false,
    loading: () => (
      <WorkspaceLoadingCard text="Cargando tableros y proyectos..." />
    ),
  }
);

const WorkspacesTaskForumDrawer = dynamic(
  () =>
    import('@/components/workspaces/WorkspacesTaskForumDrawer').then(
      (m) => m.WorkspacesTaskForumDrawer
    ),
  { ssr: false, loading: () => null }
);

const WorkspacesWalletDualPanel = dynamic(
  () =>
    import('@/components/workspaces/WorkspacesWalletDualPanel').then(
      (m) => m.WorkspacesWalletDualPanel
    ),
  {
    ssr: false,
    loading: () => (
      <WorkspaceLoadingCard text="Cargando Sitto Wallet y créditos..." />
    ),
  }
);

const WorkspacesReservationsPanel = dynamic(
  () =>
    import('@/components/workspaces/WorkspacesReservationsPanel').then(
      (m) => m.WorkspacesReservationsPanel
    ),
  {
    ssr: false,
    loading: () => (
      <WorkspaceLoadingCard text="Cargando historial de reservas y check-ins..." />
    ),
  }
);

const WorkspacesAllWorkView = dynamic(
  () =>
    import('@/components/workspaces/WorkspacesAllWorkView').then(
      (m) => m.WorkspacesAllWorkView
    ),
  {
    ssr: false,
    loading: () => (
      <WorkspaceLoadingCard text="Cargando Todo el Trabajo del workspace..." />
    ),
  }
);

const WorkspacesInitiativesPanel = dynamic(
  () =>
    import('@/components/workspaces/WorkspacesInitiativesPanel').then(
      (m) => m.WorkspacesInitiativesPanel
    ),
  {
    ssr: false,
    loading: () => (
      <WorkspaceLoadingCard text="Cargando portafolio de Iniciativas..." />
    ),
  }
);

const WorkspacesDashboardsPanel = dynamic(
  () =>
    import('@/components/workspaces/WorkspacesDashboardsPanel').then(
      (m) => m.WorkspacesDashboardsPanel
    ),
  {
    ssr: false,
    loading: () => (
      <WorkspaceLoadingCard text="Cargando Dashboards y analítica..." />
    ),
  }
);

const WorkspacesAccountSettingsPanel = dynamic(
  () =>
    import('@/components/workspaces/WorkspacesAccountSettingsPanel').then(
      (m) => m.WorkspacesAccountSettingsPanel
    ),
  {
    ssr: false,
    loading: () => (
      <WorkspaceLoadingCard text="Cargando Cuenta Sitto ID y Workspace..." />
    ),
  }
);

export type SeccionWorkspaces =
  | 'PANEL'
  | 'ALL_WORK'
  | 'INITIATIVES'
  | 'DASHBOARDS'
  | 'PROYECTOS'
  | 'TYPES_WORKFLOWS'
  | 'EQUIPO'
  | 'CUENTA'
  | 'ESPACIOS'
  | 'WALLET'
  | 'PERFIL';

const TITULOS_WORKSPACES: Record<SeccionWorkspaces, string> = {
  PANEL: 'Panel Ágil',
  ALL_WORK: 'Todo el Trabajo',
  INITIATIVES: 'Iniciativas',
  DASHBOARDS: 'Dashboards',
  PROYECTOS: 'Proyectos y Tareas',
  TYPES_WORKFLOWS: 'Tipos y Flujos',
  EQUIPO: 'Equipos',
  CUENTA: 'Configuración del Workspace',
  ESPACIOS: 'Espacios y Mapa',
  WALLET: 'Sitto Wallet y Créditos',
  PERFIL: 'Centro Sitto ID',
};

type SubTabEspacios = 'EXPLORAR' | 'MIS_RESERVAS';

interface CapabilitiesResponse {
  features?: {
    spacesEnabled?: boolean;
    walletEnabled?: boolean;
  };
}

export default function SittoWorkspacesPage() {
  const { sesionAuthActiva, setVista } = useSittoOpsStore();

  const [spacesEnabled, setSpacesEnabled] = useState(INITIAL_SPACES_ENABLED);
  const [walletEnabled, setWalletEnabled] = useState(INITIAL_WALLET_ENABLED);
  const [sidebarProjects, setSidebarProjects] = useState<ProjectSummaryDto[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(() =>
    getActiveWorkspaceScope()
  );
  const [workspaceScopeReady, setWorkspaceScopeReady] = useState(false);

  const [seccion, setSeccion] = useState<SeccionWorkspaces>(
    sesionAuthActiva ? 'PANEL' : INITIAL_SPACES_ENABLED ? 'ESPACIOS' : 'PANEL'
  );
  const [subTabEspacios, setSubTabEspacios] =
    useState<SubTabEspacios>('EXPLORAR');
  const [subTabEquipo, setSubTabEquipo] = useState<TeamsSubTab>('EQUIPOS');
  const [accountTab, setAccountTab] = useState<AccountSettingsTab>('WS_GENERAL');
  const [projectView, setProjectView] = useState<ProjectViewTab>('KANBAN');

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedTaskMembers, setSelectedTaskMembers] = useState<
    ProjectMemberDto[]
  >([]);
  const [selectedTaskRole, setSelectedTaskRole] =
    useState<ProjectRole>('MEMBER');
  const [selectedTaskAccountId, setSelectedTaskAccountId] = useState<
    string | null
  >(null);
  const [openNewTaskNonce, setOpenNewTaskNonce] = useState(0);
  const [openNewProjectNonce, setOpenNewProjectNonce] = useState(0);
  const [externalOpenJoinNonce, setExternalOpenJoinNonce] = useState(0);
  const [closeMobileDrawerNonce, setCloseMobileDrawerNonce] = useState(0);
  const [forceOpenGuideNonce, setForceOpenGuideNonce] = useState(0);
  const [overviewRefreshNonce, setOverviewRefreshNonce] = useState(0);
  const [inviteNotice, setInviteNotice] = useState<{
    tipo: 'ok' | 'info' | 'error';
    texto: string;
  } | null>(null);
  const redeemedInviteRef = useRef<string | null>(null);

  const [modalAuthAbierto, setModalAuthAbierto] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [authTabInicial, setAuthTabInicial] = useState<'LOGIN' | 'REGISTRO'>(
    'LOGIN'
  );

  const esColaborador = sesionAuthActiva?.rol === 'COLABORADOR';

  const syncUrlParams = useCallback(
    (patch: {
      seccion?: SeccionWorkspaces;
      projectId?: string | null;
      view?: ProjectViewTab;
    }) => {
      if (typeof window === 'undefined') return;
      const url = new URL(window.location.href);
      if (patch.seccion) url.searchParams.set('seccion', patch.seccion);
      if (patch.projectId !== undefined) {
        if (patch.projectId) url.searchParams.set('projectId', patch.projectId);
        else url.searchParams.delete('projectId');
      }
      if (patch.view) url.searchParams.set('view', patch.view);
      window.history.replaceState({}, '', url.toString());
    },
    []
  );

  // Consultar flags MVP y suscripción en servidor
  useEffect(() => {
    let active = true;
    void workspacesFetch<CapabilitiesResponse>('/api/v1/workspaces/capabilities')
      .then((res) => {
        if (!active) return;
        const feat = res.data.features;
        if (typeof feat?.spacesEnabled === 'boolean') {
          setSpacesEnabled(feat.spacesEnabled);
        }
        if (typeof feat?.walletEnabled === 'boolean') {
          setWalletEnabled(feat.walletEnabled);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [sesionAuthActiva, overviewRefreshNonce]);

  // Resolver workspace activo determinístico antes de cargar Panel Ágil y barra lateral
  const activeAccountId = sesionAuthActiva?.sittoAccountId ?? null;
  useEffect(() => {
    if (!activeAccountId) {
      setActiveWorkspaceId(null);
      setWorkspaceScopeReady(false);
      setSidebarProjects([]);
      return;
    }

    let active = true;
    setWorkspaceScopeReady(false);

    void workspacesFetch<{ context?: IamAccountWorkspaceContextDto }>(
      '/api/v1/iam/account/context'
    )
      .then((res) => {
        if (!active) return;
        const ctx = res.data.context;
        const workspaces = ctx?.workspaces ?? [];
        const currentStored = getActiveWorkspaceScope();
        const storedValid =
          currentStored && workspaces.some((w) => w.orgId === currentStored)
            ? currentStored
            : null;
        const prefScope =
          typeof ctx?.preferences?.workspaceScope === 'string'
            ? ctx.preferences.workspaceScope
            : null;
        const prefValid =
          prefScope && workspaces.some((w) => w.orgId === prefScope)
            ? prefScope
            : null;
        const activeValid =
          ctx?.activeOrgId && workspaces.some((w) => w.orgId === ctx.activeOrgId)
            ? ctx.activeOrgId
            : null;

        const resolvedScope =
          storedValid || prefValid || activeValid || workspaces[0]?.orgId || 'PERSONAL';

        setActiveWorkspaceScope(resolvedScope);
        setActiveWorkspaceId(resolvedScope);
        setWorkspaceScopeReady(true);
      })
      .catch(() => {
        if (!active) return;
        const fallback = getActiveWorkspaceScope() ?? 'PERSONAL';
        setActiveWorkspaceScope(fallback);
        setActiveWorkspaceId(fallback);
        setWorkspaceScopeReady(true);
      });

    return () => {
      active = false;
    };
  }, [activeAccountId]);

  // Cargar proyectos para el árbol estilo Plane del Sidebar (estrictamente filtrado por workspace)
  useEffect(() => {
    if (!sesionAuthActiva || !workspaceScopeReady) {
      if (!sesionAuthActiva) setSidebarProjects([]);
      return;
    }
    let active = true;
    void workspacesFetch<{ projects?: ProjectSummaryDto[] }>(
      '/api/v1/workspaces/projects?limit=25'
    )
      .then((res) => {
        if (!active) return;
        const list = res.data.projects ?? [];
        setSidebarProjects(list);
        setSelectedProjectId((prev) =>
          prev && list.some((p) => p.projectId === prev)
            ? prev
            : list[0]?.projectId ?? null
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [sesionAuthActiva, workspaceScopeReady, activeWorkspaceId, overviewRefreshNonce]);

  // Sincroniza sección por defecto al iniciar o cerrar sesión
  useEffect(() => {
    if (!sesionAuthActiva) {
      if (spacesEnabled && seccion !== 'ESPACIOS') {
        setSeccion('ESPACIOS');
        setSubTabEspacios('EXPLORAR');
      } else if (!spacesEnabled && seccion !== 'PANEL') {
        setSeccion('PANEL');
      }
    } else if (
      sesionAuthActiva &&
      seccion === 'ESPACIOS' &&
      typeof window !== 'undefined'
    ) {
      const param = new URLSearchParams(window.location.search).get('seccion');
      if (!param || !spacesEnabled) {
        setSeccion('PANEL');
      }
    }
  }, [sesionAuthActiva, seccion, spacesEnabled]);

  const abrirAcceso = (tab: 'LOGIN' | 'REGISTRO' = 'LOGIN') => {
    setAuthTabInicial(tab);
    setModalAuthAbierto(true);
  };

  const seleccionarSeccion = useCallback(
    (nextRaw: string) => {
      const upper = nextRaw.toUpperCase();
      let next: SeccionWorkspaces = 'PANEL';
      let nextSubEsp: SubTabEspacios | null = null;
      let nextSubEq: TeamsSubTab | null = null;
      let nextAccTab: AccountSettingsTab | null = null;

      if (upper === 'EXPLORAR') {
        next = spacesEnabled ? 'ESPACIOS' : 'PANEL';
        nextSubEsp = 'EXPLORAR';
      } else if (upper === 'RESERVAS_ASIENTOS') {
        next = spacesEnabled ? 'ESPACIOS' : 'PANEL';
        nextSubEsp = 'MIS_RESERVAS';
      } else if (
        upper === 'TAREAS' ||
        upper === 'PROYECTOS' ||
        upper === 'KANBAN' ||
        upper === 'CHATS'
      ) {
        next = 'PROYECTOS';
      } else if (
        upper === 'EQUIPOS' ||
        upper === 'EQUIPO' ||
        upper === 'CARGA' ||
        upper === 'WORKLOAD' ||
        upper === 'CALENDARIO' ||
        upper === 'MI_ESPACIO' ||
        upper === 'MODALIDAD' ||
        upper === 'ASIENTOS_HR'
      ) {
        next = 'EQUIPO';
      } else if (upper === 'TYPES_WORKFLOWS') {
        next = 'CUENTA';
        nextAccTab = 'WS_TYPES';
      } else if (upper === 'ESPACIOS') {
        next = spacesEnabled ? 'ESPACIOS' : 'PANEL';
      } else if (upper === 'WALLET') {
        next = walletEnabled ? 'WALLET' : 'CUENTA';
      } else if (
        upper === 'ALL_WORK' ||
        upper === 'WORK' ||
        upper === 'INITIATIVES' ||
        upper === 'INICIATIVAS' ||
        upper === 'DASHBOARDS' ||
        upper === 'CUENTA' ||
        upper === 'PANEL' ||
        upper === 'PERFIL'
      ) {
        if (upper === 'WORK' || upper === 'ALL_WORK') next = 'ALL_WORK';
        else if (upper === 'INICIATIVAS' || upper === 'INITIATIVES') next = 'INITIATIVES';
        else if (upper === 'PERFIL') {
          next = 'CUENTA';
          nextAccTab = 'PROFILE';
        } else {
          next = upper as SeccionWorkspaces;
        }
      }

      const publicAllowed = spacesEnabled
        ? next === 'ESPACIOS'
        : next === 'PANEL';
      if (!useSittoOpsStore.getState().sesionAuthActiva && !publicAllowed) {
        setAuthTabInicial('LOGIN');
        setModalAuthAbierto(true);
        return;
      }

      const rolActual = useSittoOpsStore.getState().sesionAuthActiva?.rol;
      const colab = rolActual === 'COLABORADOR';

      setSeccion(next);
      if (nextSubEsp) setSubTabEspacios(nextSubEsp);
      if (nextSubEq) setSubTabEquipo(nextSubEq);
      if (nextAccTab) setAccountTab(nextAccTab);
      setCloseMobileDrawerNonce((n) => n + 1);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      if (next === 'PROYECTOS') {
        setVista(colab ? 'PISO' : 'TORRE');
      }

      syncUrlParams({ seccion: next });
    },
    [setVista, spacesEnabled, walletEnabled, syncUrlParams]
  );

  const abrirTareaDesdePanel = useCallback(
    async (taskId: string, projectId?: string) => {
      setSelectedTaskId(taskId);
      if (projectId) {
        setSelectedProjectId(projectId);
        try {
          const [projListRes, detailRes] = await Promise.all([
            workspacesFetch<{ actorContext?: { sittoAccountId?: string } }>(
              '/api/v1/workspaces/projects?limit=1'
            ),
            workspacesFetch<{
              project?: { myRole?: ProjectRole };
              members?: ProjectMemberDto[];
            }>(`/api/v1/workspaces/projects/${projectId}`),
          ]);
          if (projListRes.data.actorContext?.sittoAccountId) {
            setSelectedTaskAccountId(
              projListRes.data.actorContext.sittoAccountId
            );
          }
          if (detailRes.data.project?.myRole) {
            setSelectedTaskRole(detailRes.data.project.myRole);
          }
          if (Array.isArray(detailRes.data.members)) {
            setSelectedTaskMembers(detailRes.data.members);
          }
        } catch {
          // Drawer sigue operando con lectura del detalle
        }
      }
    },
    []
  );

  const openProjectAtView = useCallback(
    (projectId: string, view: ProjectViewTab) => {
      setSelectedProjectId(projectId);
      setProjectView(view);
      setSeccion('PROYECTOS');
      setCloseMobileDrawerNonce((n) => n + 1);
      syncUrlParams({ seccion: 'PROYECTOS', projectId, view });
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [syncUrlParams]
  );

  // Sincronización desde URL + cookie HttpOnly (Google OAuth) al montar
  useEffect(() => {
    let activo = true;
    const params =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : null;
    const isOAuthReturn = params?.get('oauth') === 'google';

    void asegurarRehidratacionSitto()
      .then(() => sincronizarSesionServidorSiAplica(isOAuthReturn))
      .then((ok) => {
        if (!activo || typeof window === 'undefined') return;
        if (!ok && isLocalScreenshotDemoClient()) {
          useSittoOpsStore.setState({ sesionAuthActiva: WORKSPACES_DEMO_SESSION });
        }
        const sp = new URLSearchParams(window.location.search);
        if (sp.has('oauth')) {
          sp.delete('oauth');
          const cleanQs = sp.toString();
          window.history.replaceState(
            {},
            '',
            `${window.location.pathname}${cleanQs ? `?${cleanQs}` : ''}`
          );
        }
        const secParam = sp.get('seccion')?.toUpperCase() ?? null;
        const projParam = sp.get('projectId');
        const viewParam = sp.get('view')?.toUpperCase() as
          | ProjectViewTab
          | undefined;
        if (projParam) setSelectedProjectId(projParam);
        if (
          viewParam === 'KANBAN' ||
          viewParam === 'LISTA' ||
          viewParam === 'TABLA' ||
          viewParam === 'CRONOGRAMA' ||
          viewParam === 'AJUSTES'
        ) {
          setProjectView(viewParam);
        }
        if (secParam) {
          seleccionarSeccion(secParam);
        }
        if (sp.get('nuevoProyecto') === '1' && useSittoOpsStore.getState().sesionAuthActiva) {
          setSeccion('PROYECTOS');
          setOpenNewProjectNonce((n) => n + 1);
          sp.delete('nuevoProyecto');
          const cleaned = sp.toString();
          window.history.replaceState(
            {},
            '',
            `${window.location.pathname}${cleaned ? `?${cleaned}` : ''}`
          );
        }
        const rawInviteFromUrl =
          sp.get('invite') ||
          sp.get('projectInvite') ||
          sp.get('workspaceInvite') ||
          sp.get('invitacion');
        if (rawInviteFromUrl) {
          savePendingInviteToken(rawInviteFromUrl);
          if (!useSittoOpsStore.getState().sesionAuthActiva) {
            setInviteNotice({
              tipo: 'info',
              texto:
                'Tienes una invitación lista para aceptar. Inicia sesión o crea tu cuenta para unirte automáticamente.',
            });
            setAuthTabInicial('LOGIN');
            setModalAuthAbierto(true);
          }
        }
        const tareaParam = sp.get('taskId') || sp.get('tareaId');
        if (tareaParam && useSittoOpsStore.getState().sesionAuthActiva) {
          void abrirTareaDesdePanel(tareaParam, projParam ?? undefined);
        }
      });
    return () => {
      activo = false;
    };
  }, [seleccionarSeccion, abrirTareaDesdePanel]);

  // Auto-canje de enlaces de invitación (?invite=PRJ-... o código pendiente) al iniciar sesión
  useEffect(() => {
    if (!sesionAuthActiva || typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const urlInvite =
      sp.get('invite') ||
      sp.get('projectInvite') ||
      sp.get('workspaceInvite') ||
      sp.get('invitacion');
    const pendingToken = urlInvite || peekPendingInviteToken();
    if (!pendingToken || redeemedInviteRef.current === pendingToken) return;

    redeemedInviteRef.current = pendingToken;
    let active = true;

    void redeemAnySittoInvite(pendingToken)
      .then((outcome) => {
        clearPendingInviteToken();
        if (!active) return;
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('invite');
        cleanUrl.searchParams.delete('projectInvite');
        cleanUrl.searchParams.delete('workspaceInvite');
        cleanUrl.searchParams.delete('invitacion');
        window.history.replaceState({}, '', cleanUrl.toString());

        setInviteNotice({ tipo: 'ok', texto: outcome.message });
        emitSittoToast({
          nivel: 'success',
          titulo:
            outcome.kind === 'PROJECT'
              ? '¡Te uniste al proyecto!'
              : '¡Te uniste al workspace!',
          mensaje: outcome.message,
        });
        setOverviewRefreshNonce((n) => n + 1);
        if (outcome.kind === 'PROJECT' && outcome.projectId) {
          openProjectAtView(outcome.projectId, 'KANBAN');
        }
      })
      .catch((err) => {
        clearPendingInviteToken();
        if (!active) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'No pudimos canjear la invitación recibida.';
        setInviteNotice({ tipo: 'error', texto: msg });
        emitSittoToast({
          nivel: 'error',
          titulo: 'Invitación no aplicada',
          mensaje: msg,
        });
      });

    return () => {
      active = false;
    };
  }, [sesionAuthActiva, openProjectAtView]);

  // Navegación disparada por Cmd+K (CommandPaletteSitto)
  useEffect(() => {
    const onNavigate = (e: Event) => {
      const detail = (e as CustomEvent<WorkspacesNavigateDetail>).detail;
      if (!detail) return;
      if (detail.projectId) {
        setSelectedProjectId(detail.projectId);
        syncUrlParams({ projectId: detail.projectId });
      }
      if (detail.view) {
        setProjectView(detail.view);
        syncUrlParams({ view: detail.view });
      }
      if (detail.subTabEquipo) {
        setSubTabEquipo(detail.subTabEquipo === 'MODALIDAD' ? 'EQUIPOS' : detail.subTabEquipo);
        seleccionarSeccion(
          detail.subTabEquipo === 'CARGA'
            ? 'CARGA'
            : 'EQUIPOS'
        );
      } else if (detail.seccion) {
        seleccionarSeccion(detail.seccion);
      }
      if (detail.openNewTask) {
        setOpenNewTaskNonce((n) => n + 1);
      }
      if (detail.taskId) {
        void abrirTareaDesdePanel(detail.taskId, detail.projectId);
      }
    };

    window.addEventListener('sitto:workspaces-navigate', onNavigate);
    return () => {
      window.removeEventListener('sitto:workspaces-navigate', onNavigate);
    };
  }, [seleccionarSeccion, abrirTareaDesdePanel, syncUrlParams]);

  const handleSelectProjectId = useCallback(
    (projId: string | null) => {
      setSelectedProjectId(projId);
      syncUrlParams({ projectId: projId });
    },
    [syncUrlParams]
  );

  const handleProjectViewChange = useCallback(
    (v: ProjectViewTab) => {
      setProjectView(v);
      syncUrlParams({ view: v });
    },
    [syncUrlParams]
  );

  const handleProjectsSynced = useCallback((list: ProjectSummaryDto[]) => {
    setSidebarProjects(list);
  }, []);

  const navGroups: StudioNavGroup[] = useMemo(() => {
    const projectItems: StudioNavItem[] =
      sidebarProjects.length > 0
        ? sidebarProjects.slice(0, 12).map((proj) => {
            const isSelected =
              seccion === 'PROYECTOS' && selectedProjectId === proj.projectId;
            return {
              id: `ws-proj-${proj.projectId}`,
              label: `[${proj.code}] ${proj.name}`,
              active: isSelected,
              defaultExpanded: selectedProjectId === proj.projectId,
              badge: `${proj.progressPct}%`,
              icon: <FolderKanban className="w-4 h-4" />,
              onClick: () => openProjectAtView(proj.projectId, 'KANBAN'),
              children: [
                {
                  id: `ws-proj-${proj.projectId}-board`,
                  label: 'Tablero y Tareas',
                  active: isSelected && projectView === 'KANBAN',
                  isChild: true,
                  icon: <Columns3 className="w-3.5 h-3.5" />,
                  onClick: () => openProjectAtView(proj.projectId, 'KANBAN'),
                },
                {
                  id: `ws-proj-${proj.projectId}-crono`,
                  label: 'Cronograma',
                  active: isSelected && projectView === 'CRONOGRAMA',
                  isChild: true,
                  icon: <Calendar className="w-3.5 h-3.5" />,
                  onClick: () => openProjectAtView(proj.projectId, 'CRONOGRAMA'),
                },
                {
                  id: `ws-proj-${proj.projectId}-views`,
                  label: 'Vistas Guardadas',
                  active:
                    isSelected &&
                    (projectView === 'TABLA' || projectView === 'LISTA'),
                  isChild: true,
                  icon: <Table2 className="w-3.5 h-3.5" />,
                  onClick: () => openProjectAtView(proj.projectId, 'TABLA'),
                },
                {
                  id: `ws-proj-${proj.projectId}-settings`,
                  label: 'Ajustes del Proyecto',
                  active: isSelected && projectView === 'AJUSTES',
                  isChild: true,
                  icon: <Settings2 className="w-3.5 h-3.5" />,
                  onClick: () => openProjectAtView(proj.projectId, 'AJUSTES'),
                },
              ],
            };
          })
        : [
            {
              id: 'ws-proyectos',
              label: 'Todos los Proyectos',
              active: seccion === 'PROYECTOS',
              onClick: () => seleccionarSeccion('PROYECTOS'),
              icon: <FolderKanban className="w-4 h-4" />,
            },
          ];

    const groups: StudioNavGroup[] = [
      {
        title: 'Trabajo',
        items: [
          {
            id: 'ws-panel',
            label: 'Panel Ágil',
            active: seccion === 'PANEL',
            onClick: () => seleccionarSeccion('PANEL'),
            icon: <LayoutDashboard className="w-4 h-4" />,
          },
          {
            id: 'ws-all-work',
            label: 'Todo el Trabajo',
            active: seccion === 'ALL_WORK',
            onClick: () => seleccionarSeccion('ALL_WORK'),
            icon: <CheckSquare className="w-4 h-4" />,
          },
          {
            id: 'ws-equipos-root',
            label: 'Equipos',
            active: seccion === 'EQUIPO',
            onClick: () => seleccionarSeccion('EQUIPOS'),
            icon: <Users className="w-4 h-4" />,
          },
        ],
      },
      {
        title: 'Estrategia',
        items: [
          {
            id: 'ws-initiatives',
            label: 'Iniciativas',
            active: seccion === 'INITIATIVES',
            onClick: () => seleccionarSeccion('INITIATIVES'),
            icon: <Target className="w-4 h-4" />,
          },
          {
            id: 'ws-dashboards',
            label: 'Dashboards',
            active: seccion === 'DASHBOARDS',
            onClick: () => seleccionarSeccion('DASHBOARDS'),
            icon: <BarChart3 className="w-4 h-4" />,
          },
        ],
      },
      {
        title: 'Proyectos',
        items: projectItems,
      },
      {
        title: 'Configuración',
        items: [
          {
            id: 'ws-cuenta',
            label: 'Configuración',
            active: seccion === 'CUENTA',
            onClick: () => {
              setAccountTab('WS_GENERAL');
              seleccionarSeccion('CUENTA');
              emitSittoToast({
                nivel: 'info',
                titulo: 'Configuración abierta',
                mensaje: 'Workspace, proyectos, invitaciones, tipos y flujos, seguridad y privacidad.',
              });
            },
            icon: <Settings className="w-4 h-4" />,
          },
        ],
      },
    ];

    if (spacesEnabled || walletEnabled) {
      const extItems: StudioNavItem[] = [];
      if (spacesEnabled) {
        extItems.push({
          id: 'ws-espacios',
          label: 'Espacios y Mapa',
          active: seccion === 'ESPACIOS',
          onClick: () => seleccionarSeccion('ESPACIOS'),
          icon: <Compass className="w-4 h-4" />,
        });
      }
      if (walletEnabled) {
        extItems.push({
          id: 'ws-wallet',
          label: 'Sitto Wallet',
          active: seccion === 'WALLET',
          onClick: () => seleccionarSeccion('WALLET'),
          icon: <Wallet className="w-4 h-4" />,
        });
      }
      groups.push({ title: 'Red y Billetera', items: extItems });
    }

    return groups;
  }, [
    sidebarProjects,
    seccion,
    selectedProjectId,
    projectView,
    spacesEnabled,
    walletEnabled,
    seleccionarSeccion,
    openProjectAtView,
  ]);

  const mobilePrimaryItems: StudioMobileNavItem[] =
    sesionAuthActiva && !esColaborador
      ? [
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
            id: 'ws-mob-nueva',
            label: 'Nueva tarea',
            primary: true,
            onClick: () => {
              seleccionarSeccion('PROYECTOS');
              setOpenNewTaskNonce((n) => n + 1);
            },
            icon: <Plus className="w-4 h-4" />,
          },
          {
            id: 'ws-mob-trabajo',
            label: 'Trabajo',
            active: seccion === 'ALL_WORK',
            onClick: () => seleccionarSeccion('ALL_WORK'),
            icon: <CheckSquare className="w-4 h-4" />,
          },
          {
            id: 'ws-mob-equipo',
            label: 'Equipo',
            active: seccion === 'EQUIPO',
            onClick: () => seleccionarSeccion('EQUIPOS'),
            icon: <Users className="w-4 h-4" />,
          },
        ]
      : [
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
            id: 'ws-mob-trabajo',
            label: 'Trabajo',
            active: seccion === 'ALL_WORK',
            onClick: () => seleccionarSeccion('ALL_WORK'),
            icon: <CheckSquare className="w-4 h-4" />,
          },
          {
            id: 'ws-mob-equipo',
            label: 'Equipo',
            active: seccion === 'EQUIPO',
            onClick: () => seleccionarSeccion('EQUIPOS'),
            icon: <Users className="w-4 h-4" />,
          },
          {
            id: 'ws-mob-perfil',
            label: 'Perfil',
            href: '/id',
            active: false,
            icon: <UserCircle2 className="w-4 h-4" />,
          },
        ];

  return (
    <StudioAppShell
      product="WORKSPACES"
      breadcrumbCurrent={TITULOS_WORKSPACES[seccion]}
      navGroups={navGroups}
      mobilePrimaryItems={mobilePrimaryItems}
      hideMobileMore
      hideSiblingLink={esColaborador}
      closeMobileDrawerNonce={closeMobileDrawerNonce}
      onOpenAuth={() => abrirAcceso('LOGIN')}
      onOpenProfile={() => {
        setAccountTab('PROFILE');
        seleccionarSeccion('CUENTA');
        emitSittoToast({
          nivel: 'info',
          titulo: 'Mi Cuenta y Sitto ID',
          mensaje: 'Resumen de identidad y accesos rápidos.',
        });
      }}
      sidebarHeaderSlot={
        sesionAuthActiva ? (
          <WorkspacesSwitcherBar
            activeScope={activeWorkspaceId}
            refreshNonce={overviewRefreshNonce}
            externalOpenJoinNonce={externalOpenJoinNonce}
            onCloseMobileDrawer={() => setCloseMobileDrawerNonce((n) => n + 1)}
            onProjectJoined={(projectId) => openProjectAtView(projectId, 'KANBAN')}
            onWorkspaceChanged={(nextScope) => {
              setActiveWorkspaceId(nextScope ?? 'PERSONAL');
              setSelectedProjectId(null);
              setOverviewRefreshNonce((n) => n + 1);
            }}
            onOpenAccountSettings={(nextTab) => {
              const targetTab = nextTab ?? 'WS_GENERAL';
              setAccountTab(targetTab);
              seleccionarSeccion('CUENTA');
              emitSittoToast({
                nivel: 'info',
                titulo: 'Configuración del Workspace',
                mensaje: 'Panel unificado cargado arriba.',
              });
            }}
          />
        ) : undefined
      }
      sidebarPrimaryAction={
        sesionAuthActiva && !esColaborador
          ? {
              label: 'Nueva tarea',
              icon: <Plus className="w-3.5 h-3.5" />,
              onClick: () => {
                seleccionarSeccion('PROYECTOS');
                setOpenNewTaskNonce((n) => n + 1);
              },
            }
          : undefined
      }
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
        ) : (
          <div className="flex items-center gap-1.5">
            <WorkspaceNotificationsPopover
              onNavigateTarget={({ projectId, taskId, url }) => {
                if (taskId) {
                  void abrirTareaDesdePanel(taskId, projectId ?? undefined);
                  return;
                }
                if (projectId) {
                  openProjectAtView(projectId, 'KANBAN');
                  return;
                }
                if (url && typeof window !== 'undefined') {
                  window.location.assign(url);
                }
              }}
            />
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              aria-label="Reportar bug o enviar sugerencia"
              className="min-h-[38px] sm:min-h-[34px] px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <span className="hidden sm:inline">Feedback</span>
              <span className="sm:hidden">Bug</span>
            </button>
            <button
              type="button"
              onClick={() => setForceOpenGuideNonce((n) => n + 1)}
              aria-label="Abrir guía interactiva de Sitto Workspaces"
              className="min-h-[38px] sm:min-h-[34px] min-w-[38px] px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <HelpCircle className="w-3.5 h-3.5 text-[#6E8B14]" />
              <span className="hidden sm:inline">Tutorial</span>
            </button>
          </div>
        )
      }
      sidebarFooterCard={
        spacesEnabled ? (
          <div className="relative overflow-hidden rounded-[10px] studio-elevated p-2.5 space-y-1">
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
        ) : undefined
      }
    >
      {inviteNotice && (
        <div
          role="status"
          className={`mb-4 max-w-7xl mx-auto rounded-[12px] border px-4 py-3 text-[12.5px] font-medium flex items-center justify-between gap-3 ${
            inviteNotice.tipo === 'ok'
              ? 'border-[#6E8B14]/45 bg-[#B4D927]/12 text-[#495F08] dark:text-[#CBE766]'
              : inviteNotice.tipo === 'error'
                ? 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300'
                : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]'
          }`}
        >
          <span>{inviteNotice.texto}</span>
          <button
            type="button"
            aria-label="Cerrar aviso de invitación"
            onClick={() => setInviteNotice(null)}
            className="p-1 rounded hover:bg-[var(--studio-elevated)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {sesionAuthActiva && (
        <WorkspacesOnboardingGuide
          forceOpenNonce={forceOpenGuideNonce}
          section={seccion}
          onOpenJoinCode={() => setExternalOpenJoinNonce((n) => n + 1)}
          onOpenProjects={() => seleccionarSeccion('PROYECTOS')}
          onOpenSettings={() => {
            setAccountTab('WS_GENERAL');
            seleccionarSeccion('CUENTA');
          }}
        />
      )}

      {/* 1. PANEL ÁGIL (Invitado MVP o Autenticado) */}
      {seccion === 'PANEL' && !sesionAuthActiva && !spacesEnabled && (
        <section className="max-w-4xl mx-auto py-4 sm:py-8 space-y-6">
          <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 sm:p-8 space-y-5">
            <div className="space-y-2 max-w-2xl">
              <h1 className="text-[24px] sm:text-[30px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
                Sitto Workspaces para equipos ágiles
              </h1>
              <p className="text-[14px] text-[var(--studio-body)] leading-relaxed">
                Organiza proyectos, tableros Kanban, vistas de lista y tabla, subtareas, carga de trabajo y modalidad semanal en una sola consola.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/acceso?producto=workspaces"
                className="min-h-[40px] px-4 py-2 rounded-[8px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[13px] font-semibold inline-flex items-center transition-colors"
              >
                Iniciar sesión
              </Link>
              <Link
                href="/acceso?producto=workspaces&tab=registro"
                className="min-h-[40px] px-4 py-2 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center transition-colors"
              >
                Crear cuenta
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[var(--studio-border)]">
              <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 space-y-1.5">
                <p className="text-[13px] font-semibold text-[var(--studio-ink)]">
                  Panel Ágil Personalizado
                </p>
                <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
                  Prioridades del día, entregas por fecha y avance de proyectos en tiempo real.
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 space-y-1.5">
                <p className="text-[13px] font-semibold text-[var(--studio-ink)]">
                  Lista, Kanban, Tabla y Cronograma
                </p>
                <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
                  Cambia de vista al instante, ajusta límites WIP, agrupa por estado o prioridad y abre cualquier ficha en panel lateral.
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 space-y-1.5">
                <p className="text-[13px] font-semibold text-[var(--studio-ink)]">
                  Equipos y Suscripción Directa
                </p>
                <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
                  Roles por célula, carga horaria y activación de asientos directamente vía chat sin pasarelas externas.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {sesionAuthActiva && !workspaceScopeReady && seccion !== 'ESPACIOS' && (
        <WorkspaceLoadingCard text="Sincronizando tu workspace..." />
      )}

      {seccion === 'PANEL' && sesionAuthActiva && workspaceScopeReady && (
        <WorkspacesAgileOverview
          key={`overview-${activeWorkspaceId ?? 'personal'}`}
          onNavigate={(dest) => seleccionarSeccion(dest)}
          onNewTask={
            !esColaborador
              ? () => {
                  seleccionarSeccion('PROYECTOS');
                  setOpenNewTaskNonce((n) => n + 1);
                }
              : undefined
          }
          onOpenProject={(projId) => openProjectAtView(projId, 'KANBAN')}
          onOpenTask={(taskId, projId) =>
            void abrirTareaDesdePanel(taskId, projId)
          }
          refreshNonce={overviewRefreshNonce}
        />
      )}

      {/* 2. PROYECTOS Y TAREAS */}
      {seccion === 'PROYECTOS' && sesionAuthActiva && workspaceScopeReady && (
        <WorkspacesProjectsBoard
          key={`board-${activeWorkspaceId ?? 'personal'}`}
          selectedProjectId={selectedProjectId}
          onSelectProjectId={handleSelectProjectId}
          initialView={projectView}
          onViewChange={handleProjectViewChange}
          openNewTaskNonce={openNewTaskNonce}
          openNewProjectNonce={openNewProjectNonce}
          onProjectsSynced={handleProjectsSynced}
          refreshNonce={overviewRefreshNonce}
        />
      )}

      {/* 3. EQUIPOS (directorio estilo Discord) */}
      {seccion === 'EQUIPO' && sesionAuthActiva && workspaceScopeReady && (
        <WorkspacesDirectoryView
          key={`dir-${activeWorkspaceId ?? 'personal'}`}
          refreshNonce={overviewRefreshNonce}
          onOpenProject={(projId) => openProjectAtView(projId, 'KANBAN')}
          onOpenTask={(taskId, projId) => void abrirTareaDesdePanel(taskId, projId)}
        />
      )}

      {/* 4. ESPACIOS Y MAPA + RESERVAS */}
      {spacesEnabled && seccion === 'ESPACIOS' && (
        <div className="space-y-4">
          {sesionAuthActiva && (
            <WorkspaceSubTabs
              tabs={[
                {
                  id: 'EXPLORAR',
                  label: 'Catálogo y Mapa en Asunción y Central',
                },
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
            <WorkspacesReservationsPanel
              onBalanceChanged={() => setOverviewRefreshNonce((n) => n + 1)}
              onNavigateExplore={() => setSubTabEspacios('EXPLORAR')}
            />
          )}
        </div>
      )}

      {/* 5. SITTO WALLET */}
      {walletEnabled && seccion === 'WALLET' && sesionAuthActiva && (
        <WorkspacesWalletDualPanel
          onBalanceChanged={() => setOverviewRefreshNonce((n) => n + 1)}
        />
      )}

      {/* 6. TODO EL TRABAJO (Cross-Project Work) */}
      {seccion === 'ALL_WORK' && sesionAuthActiva && workspaceScopeReady && (
        <WorkspacesAllWorkView
          key={`allwork-${activeWorkspaceId ?? 'personal'}`}
          onOpenTask={(taskId, projId) => void abrirTareaDesdePanel(taskId, projId)}
          onOpenProject={(projId) => openProjectAtView(projId, 'KANBAN')}
          refreshNonce={overviewRefreshNonce}
        />
      )}

      {/* 7. INICIATIVAS ESTRATÉGICAS */}
      {seccion === 'INITIATIVES' && sesionAuthActiva && workspaceScopeReady && (
        <WorkspacesInitiativesPanel
          key={`init-${activeWorkspaceId ?? 'personal'}`}
          onOpenProject={(projId) => openProjectAtView(projId, 'KANBAN')}
          refreshNonce={overviewRefreshNonce}
        />
      )}

      {/* 8. DASHBOARDS Y ANALÍTICA */}
      {seccion === 'DASHBOARDS' && sesionAuthActiva && workspaceScopeReady && (
        <WorkspacesDashboardsPanel
          key={`dash-${activeWorkspaceId ?? 'personal'}`}
          onOpenProject={(projId) => openProjectAtView(projId, 'KANBAN')}
          onOpenInitiatives={() => seleccionarSeccion('INITIATIVES')}
          onOpenTask={(taskId, projId) => void abrirTareaDesdePanel(taskId, projId)}
          refreshNonce={overviewRefreshNonce}
        />
      )}

      {/* 9. TIPOS DE ELEMENTO Y FLUJOS (panel unificado en Configuración) */}
      {seccion === 'TYPES_WORKFLOWS' && sesionAuthActiva && (
        <WorkspacesAccountSettingsPanel
          initialTab="WS_TYPES"
          selectedProjectId={selectedProjectId}
          onSelectProjectId={handleSelectProjectId}
          onOpenProject={(projId) => openProjectAtView(projId, 'KANBAN')}
          onOpenTask={(taskId, projId) => void abrirTareaDesdePanel(taskId, projId)}
          refreshNonce={overviewRefreshNonce}
          onWorkspaceChanged={() => setOverviewRefreshNonce((n) => n + 1)}
        />
      )}

      {/* 10. CONFIGURACIÓN UNIFICADA DEL WORKSPACE */}
      {(seccion === 'CUENTA' || seccion === 'PERFIL') && sesionAuthActiva && (
        <WorkspacesAccountSettingsPanel
          initialTab={seccion === 'PERFIL' ? 'PROFILE' : accountTab}
          onOpenProjectSettings={(projId) => openProjectAtView(projId, 'AJUSTES')}
          selectedProjectId={selectedProjectId}
          onSelectProjectId={handleSelectProjectId}
          onOpenProject={(projId) => openProjectAtView(projId, 'KANBAN')}
          onOpenTask={(taskId, projId) => void abrirTareaDesdePanel(taskId, projId)}
          refreshNonce={overviewRefreshNonce}
          onWorkspaceChanged={() => setOverviewRefreshNonce((n) => n + 1)}
        />
      )}

      {selectedTaskId && (
        <WorkspacesTaskForumDrawer
          taskId={selectedTaskId}
          projectMembers={selectedTaskMembers}
          myRole={selectedTaskRole}
          currentAccountId={selectedTaskAccountId}
          onClose={() => setSelectedTaskId(null)}
          onSelectTask={(nextTaskId) => setSelectedTaskId(nextTaskId)}
          onTaskChanged={() => setOverviewRefreshNonce((n) => n + 1)}
        />
      )}
      {modalAuthAbierto && (
        <AuthOnboardingModal
          abierto={modalAuthAbierto}
          initialTab={authTabInicial}
          targetProduct="WORKSPACES"
          onCerrar={() => setModalAuthAbierto(false)}
        />
      )}
      <AccountSegmentOnboardingModal />
      <SittoBetaFeedbackModal
        open={feedbackOpen}
        initialType="BUG"
        onClose={() => setFeedbackOpen(false)}
      />
    </StudioAppShell>
  );
}
