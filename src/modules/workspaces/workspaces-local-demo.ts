import type { SesionAutenticadaSitto } from '@/domain/micromodulos/auth-equipo-onboarding';
import type { IamAccountWorkspaceContextDto } from '@/iam/iam-postgres.service';
import type {
  DashboardAnalyticsDto,
  DashboardDto,
} from '@/modules/workspaces/workspaces-dashboards-pg.service';
import type {
  InitiativeDetailDto,
  InitiativeSummaryDto,
} from '@/modules/workspaces/workspaces-initiatives-pg.service';
import type { KanbanBoardDto } from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  MyWorkSnapshotDto,
  ProjectMemberDto,
  ProjectSummaryDto,
  TaskAssigneeDto,
  TaskCommentDto,
  TaskDetailDto,
  TaskPriority,
  TaskStatus,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  computeProjectPermissions,
  mapStatusToStateGroup,
  type StateGroup,
} from '@/modules/workspaces/workspaces-rbac';
import type {
  MemberWorkloadDto,
  ProjectTeamLinkDto,
  TeamMemberDto,
  TeamSummaryDto,
  TeamWorkloadSummaryDto,
} from '@/modules/workspaces/workspaces-teams-pg.service';
import type { WorkspaceWorkItemsResultDto } from '@/modules/workspaces/workspaces-work-pg.service';
import type {
  ProjectTypesAndWorkflowsDto,
  WorkspaceTypesWorkflowsOverviewItemDto,
} from '@/modules/workspaces/workspaces-workflows-pg.service';

const ORG_1_ID = '019a1111-0000-7000-8000-000000000001';
const ORG_2_ID = '019a1111-0000-7000-8000-000000000002';

const USER_1_ID = '019a2222-0000-7000-8000-000000000001';
const USER_2_ID = '019a2222-0000-7000-8000-000000000002';
const USER_3_ID = '019a2222-0000-7000-8000-000000000003';
const USER_4_ID = '019a2222-0000-7000-8000-000000000004';

const PROJ_1_ID = '019a3333-0000-7000-8000-000000000001';
const PROJ_2_ID = '019a3333-0000-7000-8000-000000000002';
const PROJ_3_ID = '019a3333-0000-7000-8000-000000000003';

const BOARD_1_ID = '019a4444-0000-7000-8000-000000000001';
const BOARD_2_ID = '019a4444-0000-7000-8000-000000000002';
const BOARD_3_ID = '019a4444-0000-7000-8000-000000000003';

const TEAM_1_ID = '019a5555-0000-7000-8000-000000000001';
const TEAM_2_ID = '019a5555-0000-7000-8000-000000000002';
const TEAM_3_ID = '019a5555-0000-7000-8000-000000000003';

const INI_1_ID = '019a6666-0000-7000-8000-000000000001';
const INI_2_ID = '019a6666-0000-7000-8000-000000000002';

const NOW_ISO = new Date().toISOString();
const TODAY_ISO = new Date(Date.now() + 4 * 3_600_000).toISOString();
const TOMORROW_ISO = new Date(Date.now() + 30 * 3_600_000).toISOString();
const NEXT_WEEK_ISO = new Date(Date.now() + 6 * 86_400_000).toISOString();
const OVERDUE_ISO = new Date(Date.now() - 36 * 3_600_000).toISOString();

export const WORKSPACES_DEMO_SESSION: SesionAutenticadaSitto = {
  tokenId: 'demo-local-session',
  usuarioId: USER_1_ID,
  sittoAccountId: USER_1_ID,
  username: 'demo.lider',
  email: 'lider@guaranistudio.demo.py',
  nombre: 'Diego Cardozo',
  authMethod: 'PASSWORD',
  emailVerified: true,
  mfaVerified: false,
  avatarUrl: null,
  rol: 'LIDER_EQUIPO',
  organizacionId: ORG_1_ID,
  equipoId: TEAM_1_ID,
  emitidoEnTs: Date.now(),
  expiraEnTs: Date.now() + 24 * 3_600_000,
  firmaHmacSha256: 'demo-local-only',
};

const DEMO_ASSIGNEES: Record<string, TaskAssigneeDto> = {
  u1: {
    sittoAccountId: USER_1_ID,
    handle: 'demo.lider',
    fullName: 'Diego Cardozo',
    avatarUrl: null,
    workModality: 'HIBRIDO',
  },
  u2: {
    sittoAccountId: USER_2_ID,
    handle: 'camilab',
    fullName: 'Camila Benítez',
    avatarUrl: null,
    workModality: 'OFICINA',
  },
  u3: {
    sittoAccountId: USER_3_ID,
    handle: 'mortiz',
    fullName: 'Matías Ortiz',
    avatarUrl: null,
    workModality: 'REMOTO',
  },
  u4: {
    sittoAccountId: USER_4_ID,
    handle: 'lfranco',
    fullName: 'Lucía Franco',
    avatarUrl: null,
    workModality: 'COWORKING',
  },
};

const DEMO_ACCOUNT_CONTEXT: IamAccountWorkspaceContextDto = {
  account: {
    sittoAccountId: USER_1_ID,
    handle: 'demo.lider',
    fullName: 'Diego Cardozo',
    email: 'lider@guaranistudio.demo.py',
    avatarUrl: null,
    rolOperativo: 'LIDER_EQUIPO',
    especialidad: 'Operaciones y Producto',
    area: 'Dirección',
    equipoNombre: 'Producto & Diseño',
    zonaPreferida: 'OFICINA_PROPIA',
    horarioHabitual: '08:30 a 17:30',
  },
  activeOrgId: ORG_1_ID,
  preferences: { workspaceScope: ORG_1_ID },
  pendingInvitesCount: 0,
  activeSessionsCount: 1,
  workspaces: [
    {
      orgId: ORG_1_ID,
      legalName: 'Guaraní Studio S.R.L.',
      companyCode: 'GUARANI-PY',
      sectorPy: 'Servicios Profesionales y Tecnología',
      roleInCompany: 'ADMIN_CORP',
      memberCount: 4,
      teamName: 'Producto & Diseño',
      memberStatus: 'ACTIVE',
    },
    {
      orgId: ORG_2_ID,
      legalName: 'Andes Logística Py',
      companyCode: 'ANDES-PY',
      sectorPy: 'Comercio y Distribución',
      roleInCompany: 'LIDER_EQUIPO',
      memberCount: 6,
      teamName: 'Operaciones',
      memberStatus: 'ACTIVE',
    },
  ],
};

function makeColumns(boardId: string, projectId: string, counts: Record<TaskStatus, number>) {
  const defs: Array<{ status: TaskStatus; name: string; color: string; isDone: boolean }> = [
    { status: 'BACKLOG', name: 'Backlog', color: '#94A3B8', isDone: false },
    { status: 'TODO', name: 'Por hacer', color: '#0EA5E9', isDone: false },
    { status: 'IN_PROGRESS', name: 'En curso', color: '#6E8B14', isDone: false },
    { status: 'IN_REVIEW', name: 'En revisión', color: '#D97706', isDone: false },
    { status: 'BLOCKED', name: 'Bloqueada', color: '#DC2626', isDone: false },
    { status: 'DONE', name: 'Hecha', color: '#16A34A', isDone: true },
  ];
  return defs.map((d, idx) => ({
    columnId: `${boardId}-col-${d.status.toLowerCase()}`,
    boardId,
    projectId,
    name: d.name,
    mappedStatus: d.status,
    stateGroup: mapStatusToStateGroup(d.status),
    description: '',
    color: d.color,
    wipLimit: d.status === 'IN_PROGRESS' ? 5 : null,
    wipMode: 'WARN' as const,
    position: idx,
    isDoneColumn: d.isDone,
    taskCount: counts[d.status] ?? 0,
    wipExceeded: false,
    wipAtLimit: false,
  }));
}

const DEFAULT_PERMS = computeProjectPermissions('ADMIN');

function buildInitialTasks(): TaskSummaryDto[] {
  const baseTasks: Array<
    Omit<
      TaskSummaryDto,
      | 'stateGroup'
      | 'subtaskCount'
      | 'subtaskDoneCount'
      | 'attachmentCount'
      | 'commentCount'
      | 'createdBy'
      | 'createdAt'
      | 'updatedAt'
    > & { commentCount?: number; attachmentCount?: number }
  > = [
    // Proyecto 1: LAN — Lanzamiento Campaña Q1
    {
      taskId: '019a7000-0000-7000-8000-000000000001',
      projectId: PROJ_1_ID,
      parentTaskId: null,
      boardId: BOARD_1_ID,
      columnId: `${BOARD_1_ID}-col-in_progress`,
      projectCode: 'LAN',
      projectName: 'Lanzamiento Campaña Q1',
      projectColor: '#6E8B14',
      code: 'LAN-101',
      title: 'Definir piezas visuales y landing de campaña MiPyME',
      description:
        'Aprobar hero principal, copies para Paraguay y enlace directo a reservas de reunión.',
      status: 'IN_PROGRESS',
      priority: 'URGENT',
      areaTag: 'Diseño',
      labels: ['Campaña Q1', 'Landing'],
      startAt: NOW_ISO,
      dueAt: TODAY_ISO,
      sequenceNum: 101,
      sortOrder: 1000,
      position: 0,
      version: 3,
      checklist: [
        { id: 'ck-1', text: 'Exportar SVG oficiales en modo claro y oscuro', done: true },
        { id: 'ck-2', text: 'Validar contraste WCAG en botones Electric Moss', done: true },
        { id: 'ck-3', text: 'Publicar en entorno de pruebas', done: false },
      ],
      assignees: [DEMO_ASSIGNEES.u1, DEMO_ASSIGNEES.u2],
      workItemTypeId: 'type-entrega',
      workItemType: {
        typeId: 'type-entrega',
        typeKey: 'DELIVERABLE',
        name: 'Entregable',
        color: '#6E8B14',
        icon: 'check-square',
        isEpic: false,
        workflowId: 'wf-default',
      },
      estimatePoints: 5,
      commentCount: 3,
      attachmentCount: 2,
    },
    {
      taskId: '019a7000-0000-7000-8000-000000000002',
      projectId: PROJ_1_ID,
      parentTaskId: null,
      boardId: BOARD_1_ID,
      columnId: `${BOARD_1_ID}-col-in_progress`,
      projectCode: 'LAN',
      projectName: 'Lanzamiento Campaña Q1',
      projectColor: '#6E8B14',
      code: 'LAN-102',
      title: 'Configurar pauta Meta Ads Asunción & Gran Asunción',
      description: 'Segmentar comercios minoristas y estudios contables en Villa Morra y Carmelitas.',
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      areaTag: 'Marketing',
      labels: ['Pauta', 'Asunción'],
      startAt: NOW_ISO,
      dueAt: TOMORROW_ISO,
      sequenceNum: 102,
      sortOrder: 2000,
      position: 1,
      version: 2,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u4],
      workItemTypeId: 'type-tarea',
      workItemType: {
        typeId: 'type-tarea',
        typeKey: 'TASK',
        name: 'Tarea',
        color: '#0EA5E9',
        icon: 'list-todo',
        isEpic: false,
        workflowId: 'wf-default',
      },
      estimatePoints: 3,
      commentCount: 1,
    },
    {
      taskId: '019a7000-0000-7000-8000-000000000003',
      projectId: PROJ_1_ID,
      parentTaskId: null,
      boardId: BOARD_1_ID,
      columnId: `${BOARD_1_ID}-col-todo`,
      projectCode: 'LAN',
      projectName: 'Lanzamiento Campaña Q1',
      projectColor: '#6E8B14',
      code: 'LAN-103',
      title: 'Preparar kit comercial PDF para aliados de Connect',
      description: 'Resumen de comisiones, visibilidad en mapa y proceso de verificación.',
      status: 'TODO',
      priority: 'MEDIUM',
      areaTag: 'Comercial',
      labels: ['Aliados'],
      startAt: null,
      dueAt: NEXT_WEEK_ISO,
      sequenceNum: 103,
      sortOrder: 1000,
      position: 0,
      version: 1,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u1],
      estimatePoints: 2,
      commentCount: 0,
    },
    {
      taskId: '019a7000-0000-7000-8000-000000000004',
      projectId: PROJ_1_ID,
      parentTaskId: null,
      boardId: BOARD_1_ID,
      columnId: `${BOARD_1_ID}-col-in_review`,
      projectCode: 'LAN',
      projectName: 'Lanzamiento Campaña Q1',
      projectColor: '#6E8B14',
      code: 'LAN-104',
      title: 'Revisar guion de video demo 60s para redes',
      description: 'Validar flujo completo: Workspace Kanban → Connect mapa → Centro ID.',
      status: 'IN_REVIEW',
      priority: 'HIGH',
      areaTag: 'Producto',
      labels: ['Video Demo'],
      startAt: NOW_ISO,
      dueAt: TODAY_ISO,
      sequenceNum: 104,
      sortOrder: 1000,
      position: 0,
      version: 2,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u2, DEMO_ASSIGNEES.u1],
      estimatePoints: 3,
      commentCount: 2,
    },
    {
      taskId: '019a7000-0000-7000-8000-000000000005',
      projectId: PROJ_1_ID,
      parentTaskId: null,
      boardId: BOARD_1_ID,
      columnId: `${BOARD_1_ID}-col-backlog`,
      projectCode: 'LAN',
      projectName: 'Lanzamiento Campaña Q1',
      projectColor: '#6E8B14',
      code: 'LAN-105',
      title: 'Armar calendario de publicaciones en LinkedIn e Instagram',
      description: 'Planificación mensual con casos de estudio de MiPyMEs locales.',
      status: 'BACKLOG',
      priority: 'LOW',
      areaTag: 'Contenido',
      labels: ['Social'],
      startAt: null,
      dueAt: NEXT_WEEK_ISO,
      sequenceNum: 105,
      sortOrder: 1000,
      position: 0,
      version: 1,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u4],
      estimatePoints: 2,
    },
    {
      taskId: '019a7000-0000-7000-8000-000000000006',
      projectId: PROJ_1_ID,
      parentTaskId: null,
      boardId: BOARD_1_ID,
      columnId: `${BOARD_1_ID}-col-done`,
      projectCode: 'LAN',
      projectName: 'Lanzamiento Campaña Q1',
      projectColor: '#6E8B14',
      code: 'LAN-100',
      title: 'Aprobar presupuesto de lanzamiento y métricas objetivo',
      description: 'Presupuesto aprobado en Gs. por dirección.',
      status: 'DONE',
      priority: 'HIGH',
      areaTag: 'Dirección',
      labels: ['Aprobado'],
      startAt: NOW_ISO,
      dueAt: NOW_ISO,
      sequenceNum: 100,
      sortOrder: 1000,
      position: 0,
      version: 4,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u1],
      estimatePoints: 2,
      commentCount: 1,
    },
    // Proyecto 2: FIN — Cierre Contable & Tributario
    {
      taskId: '019a7000-0000-7000-8000-000000000007',
      projectId: PROJ_2_ID,
      parentTaskId: null,
      boardId: BOARD_2_ID,
      columnId: `${BOARD_2_ID}-col-blocked`,
      projectCode: 'FIN',
      projectName: 'Cierre Contable & Tributario',
      projectColor: '#243016',
      code: 'FIN-201',
      title: 'Conciliar extracto banco local diciembre',
      description: 'Pendiente confirmación de 2 transferencias de proveedores del exterior.',
      status: 'BLOCKED',
      priority: 'URGENT',
      areaTag: 'Finanzas',
      labels: ['Fiscal', 'Prioritario'],
      startAt: NOW_ISO,
      dueAt: OVERDUE_ISO,
      sequenceNum: 201,
      sortOrder: 1000,
      position: 0,
      version: 2,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u3, DEMO_ASSIGNEES.u1],
      estimatePoints: 5,
      commentCount: 2,
    },
    {
      taskId: '019a7000-0000-7000-8000-000000000008',
      projectId: PROJ_2_ID,
      parentTaskId: null,
      boardId: BOARD_2_ID,
      columnId: `${BOARD_2_ID}-col-todo`,
      projectCode: 'FIN',
      projectName: 'Cierre Contable & Tributario',
      projectColor: '#243016',
      code: 'FIN-202',
      title: 'Preparar carpeta de comprobantes IVA mensual',
      description: 'Consolidar facturas de compra/venta y retenciones del periodo.',
      status: 'TODO',
      priority: 'HIGH',
      areaTag: 'Contabilidad',
      labels: ['DNIT', 'IVA'],
      startAt: NOW_ISO,
      dueAt: TOMORROW_ISO,
      sequenceNum: 202,
      sortOrder: 1000,
      position: 0,
      version: 1,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u3],
      estimatePoints: 3,
    },
    {
      taskId: '019a7000-0000-7000-8000-000000000009',
      projectId: PROJ_2_ID,
      parentTaskId: null,
      boardId: BOARD_2_ID,
      columnId: `${BOARD_2_ID}-col-done`,
      projectCode: 'FIN',
      projectName: 'Cierre Contable & Tributario',
      projectColor: '#243016',
      code: 'FIN-200',
      title: 'Validar planilla salarial IPS del mes',
      description: 'Planilla presentada dentro del plazo sin observaciones.',
      status: 'DONE',
      priority: 'MEDIUM',
      areaTag: 'RRHH',
      labels: ['IPS'],
      startAt: NOW_ISO,
      dueAt: NOW_ISO,
      sequenceNum: 200,
      sortOrder: 1000,
      position: 0,
      version: 3,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u2],
      estimatePoints: 2,
    },
    // Proyecto 3: UX — Portal Clientes Sitto Web
    {
      taskId: '019a7000-0000-7000-8000-000000000010',
      projectId: PROJ_3_ID,
      parentTaskId: null,
      boardId: BOARD_3_ID,
      columnId: `${BOARD_3_ID}-col-in_progress`,
      projectCode: 'UX',
      projectName: 'Portal Clientes Sitto Web',
      projectColor: '#0EA5E9',
      code: 'UX-301',
      title: 'Optimizar flujo móvil de filtros en Connect',
      description: 'Reducir pasos en selector de ciudad, cobertura y tarifa máxima en PYG/USD.',
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      areaTag: 'Frontend',
      labels: ['Mobile', 'Connect'],
      startAt: NOW_ISO,
      dueAt: TOMORROW_ISO,
      sequenceNum: 301,
      sortOrder: 1000,
      position: 0,
      version: 2,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u2],
      estimatePoints: 5,
    },
    {
      taskId: '019a7000-0000-7000-8000-000000000011',
      projectId: PROJ_3_ID,
      parentTaskId: null,
      boardId: BOARD_3_ID,
      columnId: `${BOARD_3_ID}-col-done`,
      projectCode: 'UX',
      projectName: 'Portal Clientes Sitto Web',
      projectColor: '#0EA5E9',
      code: 'UX-300',
      title: 'Unificar tokens Obsidian Dark & Crisp Light',
      description: 'Auditoría de contraste y bordes hairline 1px completada.',
      status: 'DONE',
      priority: 'MEDIUM',
      areaTag: 'Design System',
      labels: ['UI v4.0'],
      startAt: NOW_ISO,
      dueAt: NOW_ISO,
      sequenceNum: 300,
      sortOrder: 1000,
      position: 0,
      version: 2,
      checklist: [],
      assignees: [DEMO_ASSIGNEES.u1],
      estimatePoints: 3,
    },
  ];

  return baseTasks.map((t) => ({
    ...t,
    stateGroup: mapStatusToStateGroup(t.status),
    subtaskCount: 0,
    subtaskDoneCount: 0,
    attachmentCount: t.attachmentCount ?? 0,
    commentCount: t.commentCount ?? 0,
    isSubscribed: true,
    subscriberCount: 2,
    createdBy: USER_1_ID,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  }));
}

let demoTasksState: TaskSummaryDto[] = buildInitialTasks();

const DEMO_COMMENTS_BY_TASK: Record<string, TaskCommentDto[]> = {
  '019a7000-0000-7000-8000-000000000001': [
    {
      commentId: 'cmt-1',
      taskId: '019a7000-0000-7000-8000-000000000001',
      authorAccountId: USER_2_ID,
      authorHandle: 'camilab',
      authorName: 'Camila Benítez',
      authorAvatarUrl: null,
      body: 'Ya subimos los isotipos SVG limpios y validamos contraste AA en botones primarios.',
      parentCommentId: null,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
  ],
};

function computeProjectSummaries(): ProjectSummaryDto[] {
  const configs = [
    {
      projectId: PROJ_1_ID,
      boardId: BOARD_1_ID,
      code: 'LAN',
      name: 'Lanzamiento Campaña Q1',
      description: 'Coordinación creativa, pauta digital y material comercial para MiPyMEs.',
      color: '#6E8B14',
      budgetPyg: 18500000,
    },
    {
      projectId: PROJ_2_ID,
      boardId: BOARD_2_ID,
      code: 'FIN',
      name: 'Cierre Contable & Tributario',
      description: 'Control fiscal mensual, conciliaciones bancarias y presentaciones ante DNIT.',
      color: '#243016',
      budgetPyg: 9200000,
    },
    {
      projectId: PROJ_3_ID,
      boardId: BOARD_3_ID,
      code: 'UX',
      name: 'Portal Clientes Sitto Web',
      description: 'Mejoras de experiencia móvil y rendimiento en catálogo público.',
      color: '#0EA5E9',
      budgetPyg: 14000000,
    },
  ];

  return configs.map((cfg) => {
    const pTasks = demoTasksState.filter((t) => t.projectId === cfg.projectId);
    const doneCount = pTasks.filter((t) => t.status === 'DONE').length;
    const blockedCount = pTasks.filter((t) => t.status === 'BLOCKED').length;
    const urgentCount = pTasks.filter((t) => t.priority === 'URGENT').length;
    const overdueCount = pTasks.filter(
      (t) => t.status !== 'DONE' && t.dueAt && t.dueAt < NOW_ISO
    ).length;
    const taskCount = pTasks.length;
    const progressPct = taskCount > 0 ? Math.round((doneCount / taskCount) * 100) : 0;

    return {
      projectId: cfg.projectId,
      orgId: ORG_1_ID,
      orgName: 'Guaraní Studio S.R.L.',
      ownerAccountId: USER_1_ID,
      code: cfg.code,
      name: cfg.name,
      description: cfg.description,
      color: cfg.color,
      budgetPyg: cfg.budgetPyg,
      status: 'ACTIVE',
      visibility: 'ORGANIZATION',
      startDate: '2026-12-01',
      targetDate: '2026-12-30',
      milestones: [
        { id: 'ms-1', title: 'Kickoff y alcance', dueDate: '2026-12-05', done: true },
        { id: 'ms-2', title: 'Revisión intermedia', dueDate: '2026-12-18', done: true },
        { id: 'ms-3', title: 'Entrega final', dueDate: '2026-12-28', done: false },
      ],
      erpProjectRef: null,
      version: 1,
      myRole: 'ADMIN',
      myModality: 'HIBRIDO',
      permissions: DEFAULT_PERMS,
      memberCount: 4,
      teamsCount: 2,
      taskCount,
      doneCount,
      blockedCount,
      urgentCount,
      overdueCount,
      subtaskCount: 0,
      subtaskDoneCount: 0,
      progressPct,
      stateGroupCounts: {
        backlogCount: pTasks.filter((t) => t.stateGroup === 'BACKLOG').length,
        unstartedCount: pTasks.filter((t) => t.stateGroup === 'UNSTARTED').length,
        startedCount: pTasks.filter((t) => t.stateGroup === 'STARTED').length,
        completedCount: pTasks.filter((t) => t.stateGroup === 'COMPLETED').length,
        cancelledCount: 0,
      },
      defaultBoardId: cfg.boardId,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    };
  });
}

function buildMembersForProject(projectId: string): ProjectMemberDto[] {
  const specs = [
    {
      a: DEMO_ASSIGNEES.u1,
      role: 'ADMIN' as const,
      esp: 'Operaciones y Producto',
      area: 'Dirección',
      eq: 'Producto & Diseño',
    },
    {
      a: DEMO_ASSIGNEES.u2,
      role: 'LEAD' as const,
      esp: 'Diseño UI/UX',
      area: 'Producto',
      eq: 'Producto & Diseño',
    },
    {
      a: DEMO_ASSIGNEES.u3,
      role: 'MEMBER' as const,
      esp: 'Contabilidad y Tributación',
      area: 'Finanzas',
      eq: 'Finanzas & Legal',
    },
    {
      a: DEMO_ASSIGNEES.u4,
      role: 'COLLABORATOR' as const,
      esp: 'Marketing Digital',
      area: 'Comercial',
      eq: 'Operaciones & Soporte',
    },
  ];
  return specs.map((s) => ({
    projectId,
    projectRole: s.role,
    workModality: s.a.workModality ?? 'HIBRIDO',
    weeklySchedule: { LUN: 'OFICINA', MAR: 'HIBRIDO', MIE: 'OFICINA', JUE: 'HIBRIDO', VIE: 'REMOTO' },
    source: 'DIRECT',
    teamNames: [s.eq],
    sittoAccountId: s.a.sittoAccountId,
    handle: s.a.handle,
    fullName: s.a.fullName,
    email: `${s.a.handle}@guaranistudio.demo.py`,
    avatarUrl: null,
    displayTitle: s.esp,
    bio: `${s.esp} en Guaraní Studio S.R.L.`,
    avatarAccent: '#6E8B14',
    skills: [s.area, s.esp],
    especialidad: s.esp,
    area: s.area,
    equipoNombre: s.eq,
    horarioHabitual: '08:30 a 17:30',
    joinedAt: NOW_ISO,
    updatedAt: NOW_ISO,
  }));
}

function buildBoardForProject(projectId: string): KanbanBoardDto {
  const boardId =
    projectId === PROJ_2_ID ? BOARD_2_ID : projectId === PROJ_3_ID ? BOARD_3_ID : BOARD_1_ID;
  const pTasks = demoTasksState.filter((t) => t.projectId === projectId);
  const counts: Record<TaskStatus, number> = {
    BACKLOG: 0,
    TODO: 0,
    IN_PROGRESS: 0,
    IN_REVIEW: 0,
    BLOCKED: 0,
    DONE: 0,
  };
  for (const t of pTasks) counts[t.status] += 1;
  return {
    boardId,
    projectId,
    name: 'Tablero Principal',
    description: 'Flujo ágil del proyecto',
    isDefault: true,
    position: 0,
    createdBy: USER_1_ID,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    columns: makeColumns(boardId, projectId, counts),
  };
}

function buildMyWorkSnapshot(): MyWorkSnapshotDto {
  const projects = computeProjectSummaries();
  const toTaskRef = (t: TaskSummaryDto) => ({
    taskId: t.taskId,
    projectId: t.projectId,
    projectCode: t.projectCode ?? 'WS',
    projectName: t.projectName ?? 'Proyecto',
    projectColor: t.projectColor ?? '#6E8B14',
    code: t.code,
    title: t.title,
    status: t.status,
    priority: t.priority,
    areaTag: t.areaTag,
    dueAt: t.dueAt,
    workItemType: t.workItemType ?? null,
    estimatePoints: t.estimatePoints ?? null,
  });

  const openTasks = demoTasksState.filter((t) => t.status !== 'DONE');
  const assigned = openTasks
    .filter((t) => t.assignees.some((a) => a.sittoAccountId === USER_1_ID))
    .map(toTaskRef);
  const overdue = openTasks
    .filter((t) => t.dueAt && t.dueAt < NOW_ISO)
    .map(toTaskRef);
  const dueToday = openTasks
    .filter((t) => t.dueAt && t.dueAt >= NOW_ISO && t.dueAt <= TOMORROW_ISO)
    .map(toTaskRef);

  return {
    assignedTasks: assigned,
    createdTasks: openTasks.slice(0, 5).map(toTaskRef),
    overdueTasks: overdue,
    dueTodayTasks: dueToday,
    subscribedTasks: openTasks.slice(0, 4).map(toTaskRef),
    stateGroupSummary: {
      BACKLOG: demoTasksState.filter((t) => t.stateGroup === 'BACKLOG').length,
      UNSTARTED: demoTasksState.filter((t) => t.stateGroup === 'UNSTARTED').length,
      STARTED: demoTasksState.filter((t) => t.stateGroup === 'STARTED').length,
      COMPLETED: demoTasksState.filter((t) => t.stateGroup === 'COMPLETED').length,
      CANCELLED: 0,
    },
    activeProjects: projects.map((p) => ({
      projectId: p.projectId,
      code: p.code,
      name: p.name,
      color: p.color,
      orgName: p.orgName,
      taskCount: p.taskCount,
      doneCount: p.doneCount,
      blockedCount: p.blockedCount,
      urgentCount: p.urgentCount,
      memberCount: p.memberCount,
      progressPct: p.progressPct,
      myRole: p.myRole,
      stateGroupCounts: p.stateGroupCounts,
    })),
    teamPresenceToday: Object.values(DEMO_ASSIGNEES).map((a) => ({
      sittoAccountId: a.sittoAccountId,
      handle: a.handle,
      fullName: a.fullName,
      avatarUrl: null,
      workModality: a.workModality ?? 'HIBRIDO',
      projectCode: 'LAN',
      projectName: 'Lanzamiento Campaña Q1',
    })),
    modalityBreakdown: {
      OFICINA: 1,
      HIBRIDO: 1,
      REMOTO: 1,
      COWORKING: 1,
    },
    totals: {
      activeProjectCount: projects.length,
      assignedOpenCount: assigned.length,
      createdOpenCount: openTasks.length,
      overdueCount: overdue.length,
      dueTodayCount: dueToday.length,
      subscribedCount: 4,
    },
  };
}

function buildInitiatives(): InitiativeSummaryDto[] {
  const projects = computeProjectSummaries();
  const p1 = projects[0];
  const p2 = projects[1];
  return [
    {
      initiativeId: INI_1_ID,
      orgId: ORG_1_ID,
      ownerAccountId: USER_1_ID,
      leadAccountId: USER_1_ID,
      leadProfile: null,
      code: 'INI-01',
      name: 'Expansión Comercial Asunción 2026',
      description:
        'Alineación de campaña digital, red de aliados y portal web para captar 120 MiPyMEs en Q1.',
      color: '#6E8B14',
      state: 'ACTIVE',
      health: 'ON_TRACK',
      suggestedHealth: 'ON_TRACK',
      startDate: '2026-12-01',
      targetDate: '2027-02-28',
      projectCount: 2,
      totalTasks: p1.taskCount + projects[2].taskCount,
      completedTasks: p1.doneCount + projects[2].doneCount,
      blockedTasks: 0,
      overdueTasks: 0,
      progressPct: 38,
      linkedProjects: [
        {
          projectId: p1.projectId,
          code: p1.code,
          name: p1.name,
          color: p1.color,
          status: p1.status,
          taskCount: p1.taskCount,
          doneCount: p1.doneCount,
          blockedCount: p1.blockedCount,
          overdueCount: p1.overdueCount,
          progressPct: p1.progressPct,
          linkedAt: NOW_ISO,
        },
        {
          projectId: projects[2].projectId,
          code: projects[2].code,
          name: projects[2].name,
          color: projects[2].color,
          status: projects[2].status,
          taskCount: projects[2].taskCount,
          doneCount: projects[2].doneCount,
          blockedCount: projects[2].blockedCount,
          overdueCount: projects[2].overdueCount,
          progressPct: projects[2].progressPct,
          linkedAt: NOW_ISO,
        },
      ],
      latestUpdate: {
        updateId: 'upd-1',
        initiativeId: INI_1_ID,
        authorAccountId: USER_1_ID,
        authorHandle: 'demo.lider',
        authorName: 'Diego Cardozo',
        authorAvatarUrl: null,
        health: 'ON_TRACK',
        title: 'Primer hito visual y pauta listos',
        body: 'Campaña Q1 y mejoras de filtros móviles avanzan dentro de los tiempos planificados.',
        progressSnapshotPct: 38,
        createdAt: NOW_ISO,
      },
      canEdit: true,
      version: 1,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
    {
      initiativeId: INI_2_ID,
      orgId: ORG_1_ID,
      ownerAccountId: USER_1_ID,
      leadAccountId: USER_3_ID,
      leadProfile: null,
      code: 'INI-02',
      name: 'Ordenamiento Fiscal & Cierre Anual',
      description: 'Cumplimiento tributario DNIT, IPS y cierres contables mensuales al día.',
      color: '#243016',
      state: 'ACTIVE',
      health: 'AT_RISK',
      suggestedHealth: 'AT_RISK',
      startDate: '2026-12-01',
      targetDate: '2026-12-31',
      projectCount: 1,
      totalTasks: p2.taskCount,
      completedTasks: p2.doneCount,
      blockedTasks: p2.blockedCount,
      overdueTasks: p2.overdueCount,
      progressPct: p2.progressPct,
      linkedProjects: [
        {
          projectId: p2.projectId,
          code: p2.code,
          name: p2.name,
          color: p2.color,
          status: p2.status,
          taskCount: p2.taskCount,
          doneCount: p2.doneCount,
          blockedCount: p2.blockedCount,
          overdueCount: p2.overdueCount,
          progressPct: p2.progressPct,
          linkedAt: NOW_ISO,
        },
      ],
      latestUpdate: null,
      canEdit: true,
      version: 1,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
  ];
}

function buildDashboards(): { dashboards: DashboardDto[]; analytics: DashboardAnalyticsDto } {
  const projects = computeProjectSummaries();
  const initiatives = buildInitiatives();
  const totalTasks = demoTasksState.length;
  const completedTasks = demoTasksState.filter((t) => t.status === 'DONE').length;
  const inProgressTasks = demoTasksState.filter(
    (t) => t.status === 'IN_PROGRESS' || t.status === 'IN_REVIEW'
  ).length;
  const blockedTasks = demoTasksState.filter((t) => t.status === 'BLOCKED').length;
  const overdueTasks = demoTasksState.filter(
    (t) => t.status !== 'DONE' && t.dueAt && t.dueAt < NOW_ISO
  ).length;

  const groups: StateGroup[] = ['BACKLOG', 'UNSTARTED', 'STARTED', 'COMPLETED', 'CANCELLED'];
  const priorities: TaskPriority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];

  const dashboards: DashboardDto[] = [
    {
      dashboardId: '019a8888-0000-7000-8000-000000000001',
      orgId: ORG_1_ID,
      ownerAccountId: USER_1_ID,
      name: 'Tablero Ejecutivo Q1',
      description: 'Resumen operativo de entregas, cuellos de botella y carga de equipos.',
      visibility: 'WORKSPACE',
      isDefault: true,
      widgets: [
        {
          widgetId: 'w-1',
          dashboardId: '019a8888-0000-7000-8000-000000000001',
          widgetKey: 'KPI_SUMMARY',
          title: 'Indicadores clave',
          widthSpan: 12,
          position: 0,
          isVisible: true,
          config: {},
        },
        {
          widgetId: 'w-2',
          dashboardId: '019a8888-0000-7000-8000-000000000001',
          widgetKey: 'STATE_DISTRIBUTION',
          title: 'Distribución por estado',
          widthSpan: 6,
          position: 1,
          isVisible: true,
          config: {},
        },
        {
          widgetId: 'w-3',
          dashboardId: '019a8888-0000-7000-8000-000000000001',
          widgetKey: 'PRIORITY_BREAKDOWN',
          title: 'Por prioridad',
          widthSpan: 6,
          position: 2,
          isVisible: true,
          config: {},
        },
        {
          widgetId: 'w-4',
          dashboardId: '019a8888-0000-7000-8000-000000000001',
          widgetKey: 'TEAM_WORKLOAD',
          title: 'Carga por integrante',
          widthSpan: 6,
          position: 3,
          isVisible: true,
          config: {},
        },
        {
          widgetId: 'w-5',
          dashboardId: '019a8888-0000-7000-8000-000000000001',
          widgetKey: 'PROJECTS_PROGRESS',
          title: 'Avance de proyectos',
          widthSpan: 6,
          position: 4,
          isVisible: true,
          config: {},
        },
      ],
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
  ];

  const analytics: DashboardAnalyticsDto = {
    periodDays: 30,
    kpis: {
      totalTasks,
      completedTasks,
      completionRatePct: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
      inProgressTasks,
      blockedTasks,
      overdueTasks,
      totalEstimatePoints: demoTasksState.reduce((acc, t) => acc + (t.estimatePoints ?? 0), 0),
      activeProjectsCount: projects.length,
      activeInitiativesCount: initiatives.length,
    },
    byStateGroup: groups.map((g) => {
      const count = demoTasksState.filter((t) => t.stateGroup === g).length;
      return {
        stateGroup: g,
        count,
        pct: totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0,
      };
    }),
    byPriority: priorities.map((priority) => ({
      priority,
      count: demoTasksState.filter((t) => t.priority === priority).length,
    })),
    byWorkItemType: [
      { typeKey: 'TASK', name: 'Tarea', color: '#0EA5E9', count: 6 },
      { typeKey: 'DELIVERABLE', name: 'Entregable', color: '#6E8B14', count: 5 },
    ],
    throughputSeries: [
      { bucketLabel: 'Sem 1', createdCount: 4, completedCount: 2 },
      { bucketLabel: 'Sem 2', createdCount: 3, completedCount: 3 },
      { bucketLabel: 'Sem 3', createdCount: 5, completedCount: 4 },
      { bucketLabel: 'Sem 4', createdCount: 4, completedCount: 3 },
    ],
    teamWorkload: Object.values(DEMO_ASSIGNEES).map((a) => {
      const openCount = demoTasksState.filter(
        (t) => t.status !== 'DONE' && t.assignees.some((m) => m.sittoAccountId === a.sittoAccountId)
      ).length;
      const compCount = demoTasksState.filter(
        (t) => t.status === 'DONE' && t.assignees.some((m) => m.sittoAccountId === a.sittoAccountId)
      ).length;
      return {
        sittoAccountId: a.sittoAccountId,
        handle: a.handle,
        fullName: a.fullName,
        avatarUrl: null,
        openCount,
        completedCount: compCount,
        overdueCount: a.sittoAccountId === USER_3_ID ? 1 : 0,
        estimatePoints: openCount * 3,
      };
    }),
    projectsProgress: projects.map((p) => ({
      projectId: p.projectId,
      code: p.code,
      name: p.name,
      color: p.color,
      taskCount: p.taskCount,
      doneCount: p.doneCount,
      blockedCount: p.blockedCount,
      overdueCount: p.overdueCount,
      progressPct: p.progressPct,
    })),
    initiativesHealth: initiatives.map((i) => ({
      initiativeId: i.initiativeId,
      code: i.code,
      name: i.name,
      color: i.color,
      state: i.state,
      health: i.health,
      projectCount: i.projectCount,
      progressPct: i.progressPct,
      targetDate: i.targetDate,
    })),
    overdueWatchlist: demoTasksState
      .filter((t) => t.status !== 'DONE' && t.dueAt && t.dueAt < NOW_ISO)
      .map((t) => ({
        taskId: t.taskId,
        projectId: t.projectId,
        projectCode: t.projectCode ?? 'FIN',
        code: t.code,
        title: t.title,
        priority: t.priority,
        status: t.status,
        dueAt: t.dueAt ?? OVERDUE_ISO,
      })),
  };

  return { dashboards, analytics };
}

function buildTeamsData(): {
  teams: TeamSummaryDto[];
  membersWorkload: MemberWorkloadDto[];
  teamsWorkload: TeamWorkloadSummaryDto[];
} {
  const teams: TeamSummaryDto[] = [
    {
      teamId: TEAM_1_ID,
      orgId: ORG_1_ID,
      orgName: 'Guaraní Studio S.R.L.',
      ownerAccountId: USER_1_ID,
      code: 'PROD',
      name: 'Producto & Diseño',
      area: 'Producto',
      description: 'Diseño UI/UX, arquitectura y coordinación de entregas web.',
      color: '#6E8B14',
      erpDepartmentRef: null,
      status: 'ACTIVE',
      myTeamRole: 'LEAD',
      memberCount: 2,
      projectCount: 2,
      openTasksCount: 5,
      overdueTasksCount: 0,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
    {
      teamId: TEAM_2_ID,
      orgId: ORG_1_ID,
      orgName: 'Guaraní Studio S.R.L.',
      ownerAccountId: USER_1_ID,
      code: 'FIN',
      name: 'Finanzas & Legal',
      area: 'Administración',
      description: 'Contabilidad mensual, impuestos DNIT y cumplimiento societario.',
      color: '#243016',
      erpDepartmentRef: null,
      status: 'ACTIVE',
      myTeamRole: 'LEAD',
      memberCount: 1,
      projectCount: 1,
      openTasksCount: 2,
      overdueTasksCount: 1,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
    {
      teamId: TEAM_3_ID,
      orgId: ORG_1_ID,
      orgName: 'Guaraní Studio S.R.L.',
      ownerAccountId: USER_1_ID,
      code: 'COM',
      name: 'Operaciones & Comercial',
      area: 'Comercial',
      description: 'Adquisición de clientes MiPyME y seguimiento de alianzas Connect.',
      color: '#0EA5E9',
      erpDepartmentRef: null,
      status: 'ACTIVE',
      myTeamRole: 'MEMBER',
      memberCount: 2,
      projectCount: 1,
      openTasksCount: 2,
      overdueTasksCount: 0,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
    },
  ];

  const membersWorkload: MemberWorkloadDto[] = Object.values(DEMO_ASSIGNEES).map((a) => {
    const open = demoTasksState.filter(
      (t) => t.status !== 'DONE' && t.assignees.some((m) => m.sittoAccountId === a.sittoAccountId)
    );
    const loadPct = Math.min(100, open.length * 22);
    return {
      sittoAccountId: a.sittoAccountId,
      handle: a.handle,
      fullName: a.fullName,
      avatarUrl: null,
      especialidad: a.handle === 'demo.lider' ? 'Operaciones y Producto' : 'Especialista',
      area: a.handle === 'mortiz' ? 'Finanzas' : 'Producto',
      workModality: a.workModality ?? 'HIBRIDO',
      teamNames: ['Producto & Diseño'],
      weeklyCapacityTasks: 6,
      openTasksCount: open.length,
      inProgressCount: open.filter((t) => t.status === 'IN_PROGRESS').length,
      inReviewCount: open.filter((t) => t.status === 'IN_REVIEW').length,
      blockedCount: open.filter((t) => t.status === 'BLOCKED').length,
      urgentHighCount: open.filter((t) => t.priority === 'URGENT' || t.priority === 'HIGH').length,
      overdueCount: a.sittoAccountId === USER_3_ID ? 1 : 0,
      dueSoonCount: 1,
      doneLast7dCount: 2,
      loadPct,
      loadLevel: loadPct >= 80 ? 'HIGH' : loadPct >= 45 ? 'BALANCED' : 'AVAILABLE',
      activeAssignments: open.map((t) => ({
        taskId: t.taskId,
        projectId: t.projectId,
        projectCode: t.projectCode ?? 'LAN',
        projectName: t.projectName ?? 'Proyecto',
        projectColor: t.projectColor ?? '#6E8B14',
        code: t.code,
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueAt: t.dueAt,
        isOverdue: Boolean(t.dueAt && t.dueAt < NOW_ISO),
      })),
    };
  });

  const teamsWorkload: TeamWorkloadSummaryDto[] = teams.map((t) => ({
    teamId: t.teamId,
    teamCode: t.code,
    teamName: t.name,
    teamArea: t.area,
    teamColor: t.color,
    memberCount: t.memberCount,
    totalCapacityTasks: t.memberCount * 6,
    openTasksCount: t.openTasksCount,
    overdueCount: t.overdueTasksCount,
    blockedCount: t.teamId === TEAM_2_ID ? 1 : 0,
    loadPct: Math.min(100, Math.round((t.openTasksCount / Math.max(1, t.memberCount * 6)) * 100)),
    loadLevel: 'BALANCED',
  }));

  return { teams, membersWorkload, teamsWorkload };
}

function buildTypesForProject(projectId: string): ProjectTypesAndWorkflowsDto {
  const proj =
    computeProjectSummaries().find((p) => p.projectId === projectId) ?? computeProjectSummaries()[0];
  const board = buildBoardForProject(proj.projectId);
  return {
    projectId: proj.projectId,
    projectCode: proj.code,
    projectName: proj.name,
    canManage: true,
    columns: board.columns.map((c) => ({
      columnId: c.columnId,
      name: c.name,
      mappedStatus: c.mappedStatus,
      stateGroup: c.stateGroup,
      color: c.color,
      position: c.position,
    })),
    types: [
      {
        typeId: 'type-tarea',
        projectId: proj.projectId,
        typeKey: 'TASK',
        name: 'Tarea',
        description: 'Trabajo operativo estándar asignable.',
        color: '#0EA5E9',
        icon: 'list-todo',
        workflowId: 'wf-default',
        workflowName: 'Flujo Ágil Estándar',
        position: 0,
        isDefault: true,
        isEpic: false,
        isActive: true,
        properties: [],
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      {
        typeId: 'type-entrega',
        projectId: proj.projectId,
        typeKey: 'DELIVERABLE',
        name: 'Entregable',
        description: 'Hito o pieza validada con cliente o dirección.',
        color: '#6E8B14',
        icon: 'check-square',
        workflowId: 'wf-default',
        workflowName: 'Flujo Ágil Estándar',
        position: 1,
        isDefault: false,
        isEpic: false,
        isActive: true,
        properties: [],
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
    ],
    workflows: [
      {
        workflowId: 'wf-default',
        projectId: proj.projectId,
        name: 'Flujo Ágil Estándar',
        description: 'Transiciones libres entre columnas Kanban.',
        isDefault: true,
        enforceTransitions: false,
        transitions: [],
        assignedTypeCount: 2,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
    ],
  };
}

/**
 * Responde peticiones de `workspacesFetch` completamente en memoria cuando el
 * modo demo local para capturas está activo.
 */
export async function handleLocalDemoWorkspacesFetch(
  rawUrl: string,
  options: RequestInit = {}
): Promise<unknown | null> {
  const parsed = new URL(rawUrl, 'http://localhost');
  const pathname = parsed.pathname;
  const method = (options.method ?? 'GET').toUpperCase();
  const body =
    typeof options.body === 'string' && options.body.trim()
      ? (JSON.parse(options.body) as Record<string, unknown>)
      : {};

  // Capabilities & IAM Context
  if (pathname === '/api/v1/workspaces/capabilities') {
    return {
      ok: true,
      features: { spacesEnabled: false, walletEnabled: false },
    };
  }
  if (pathname === '/api/v1/iam/account/context') {
    return { ok: true, context: DEMO_ACCOUNT_CONTEXT };
  }
  if (pathname === '/api/v1/workspaces/notifications') {
    return { ok: true, notifications: [], unreadCount: 0 };
  }

  // My Work (Panel Ágil)
  if (pathname === '/api/v1/workspaces/my-work') {
    return { ok: true, myWork: buildMyWorkSnapshot() };
  }

  // Work Items (Todo el Trabajo)
  if (pathname === '/api/v1/workspaces/work-items') {
    const scope = parsed.searchParams.get('scope') ?? 'ALL';
    const search = (parsed.searchParams.get('search') ?? '').trim().toLowerCase();
    const projectFilter = parsed.searchParams.get('projectId') ?? '';
    const statusFilter = parsed.searchParams.get('status') ?? '';
    const priorityFilter = parsed.searchParams.get('priority') ?? '';

    let items = demoTasksState.slice();
    if (scope === 'ASSIGNED') {
      items = items.filter((t) => t.assignees.some((a) => a.sittoAccountId === USER_1_ID));
    } else if (scope === 'OVERDUE') {
      items = items.filter((t) => t.status !== 'DONE' && t.dueAt && t.dueAt < NOW_ISO);
    }
    if (projectFilter) items = items.filter((t) => t.projectId === projectFilter);
    if (statusFilter) items = items.filter((t) => t.status === statusFilter);
    if (priorityFilter) items = items.filter((t) => t.priority === priorityFilter);
    if (search) {
      items = items.filter(
        (t) =>
          t.title.toLowerCase().includes(search) ||
          t.code.toLowerCase().includes(search) ||
          t.areaTag.toLowerCase().includes(search)
      );
    }

    const result: WorkspaceWorkItemsResultDto = {
      items,
      totalCount: items.length,
      facets: {
        byStateGroup: {
          BACKLOG: demoTasksState.filter((t) => t.stateGroup === 'BACKLOG').length,
          UNSTARTED: demoTasksState.filter((t) => t.stateGroup === 'UNSTARTED').length,
          STARTED: demoTasksState.filter((t) => t.stateGroup === 'STARTED').length,
          COMPLETED: demoTasksState.filter((t) => t.stateGroup === 'COMPLETED').length,
          CANCELLED: 0,
        },
        byPriority: {
          URGENT: demoTasksState.filter((t) => t.priority === 'URGENT').length,
          HIGH: demoTasksState.filter((t) => t.priority === 'HIGH').length,
          MEDIUM: demoTasksState.filter((t) => t.priority === 'MEDIUM').length,
          LOW: demoTasksState.filter((t) => t.priority === 'LOW').length,
        },
      },
      projects: computeProjectSummaries(),
    };
    return { ok: true, ...result };
  }

  // Projects list
  if (pathname === '/api/v1/workspaces/projects') {
    return { ok: true, projects: computeProjectSummaries() };
  }

  // Single project routes
  const projMatch = pathname.match(/^\/api\/v1\/workspaces\/projects\/([^/]+)(?:\/(.*))?$/);
  if (projMatch) {
    const projectId = decodeURIComponent(projMatch[1]);
    const sub = projMatch[2] ?? '';
    const projects = computeProjectSummaries();
    const proj = projects.find((p) => p.projectId === projectId) ?? projects[0];

    if (!sub) {
      return {
        ok: true,
        project: proj,
        members: buildMembersForProject(proj.projectId),
        teams: [],
        boards: [buildBoardForProject(proj.projectId)],
      };
    }
    if (sub === 'tasks') {
      if (method === 'POST') {
        const title = String(body.title ?? 'Nueva tarea demo').trim();
        const status = (body.status as TaskStatus) ?? 'TODO';
        const priority = (body.priority as TaskPriority) ?? 'MEDIUM';
        const newId = `019a7000-0000-7000-8000-${String(demoTasksState.length + 100).padStart(12, '0')}`;
        const created: TaskSummaryDto = {
          taskId: newId,
          projectId: proj.projectId,
          parentTaskId: null,
          boardId: proj.defaultBoardId,
          columnId: `${proj.defaultBoardId}-col-${status.toLowerCase()}`,
          projectCode: proj.code,
          projectName: proj.name,
          projectColor: proj.color,
          code: `${proj.code}-${110 + demoTasksState.length}`,
          title,
          description: String(body.description ?? ''),
          status,
          priority,
          areaTag: String(body.areaTag ?? 'Operaciones'),
          labels: Array.isArray(body.labels) ? (body.labels as string[]) : [],
          startAt: null,
          dueAt: (body.dueAt as string) ?? TOMORROW_ISO,
          sequenceNum: 110 + demoTasksState.length,
          sortOrder: 3000,
          stateGroup: mapStatusToStateGroup(status),
          position: 0,
          version: 1,
          checklist: [],
          assignees: [DEMO_ASSIGNEES.u1],
          subtaskCount: 0,
          subtaskDoneCount: 0,
          attachmentCount: 0,
          commentCount: 0,
          createdBy: USER_1_ID,
          createdAt: NOW_ISO,
          updatedAt: NOW_ISO,
        };
        demoTasksState = [created, ...demoTasksState];
        return { ok: true, task: created };
      }
      const pTasks = demoTasksState.filter((t) => t.projectId === proj.projectId);
      return { ok: true, tasks: pTasks, meta: { nextCursor: null } };
    }
    if (sub === 'tasks/move-batch' && method === 'POST') {
      const moves = Array.isArray(body.moves)
        ? (body.moves as Array<{ taskId: string; targetStatus?: TaskStatus; targetColumnId?: string }>)
        : [];
      demoTasksState = demoTasksState.map((t) => {
        const mv = moves.find((m) => m.taskId === t.taskId);
        if (!mv) return t;
        const nextStatus = mv.targetStatus ?? t.status;
        return {
          ...t,
          status: nextStatus,
          stateGroup: mapStatusToStateGroup(nextStatus),
          columnId: mv.targetColumnId ?? t.columnId,
          version: t.version + 1,
          updatedAt: new Date().toISOString(),
        };
      });
      return { ok: true, movedCount: moves.length };
    }
    if (sub === 'views') return { ok: true, views: [] };
    if (sub === 'sync') {
      return {
        ok: true,
        changed: false,
        tasks: demoTasksState.filter((t) => t.projectId === proj.projectId),
        serverTime: new Date().toISOString(),
      };
    }
    if (sub === 'types') return { ok: true, ...buildTypesForProject(proj.projectId) };
    if (sub === 'labels') {
      return {
        ok: true,
        labels: [
          { labelId: 'lbl-1', projectId: proj.projectId, name: 'Campaña Q1', color: '#6E8B14' },
          { labelId: 'lbl-2', projectId: proj.projectId, name: 'Fiscal', color: '#243016' },
          { labelId: 'lbl-3', projectId: proj.projectId, name: 'Prioritario', color: '#DC2626' },
        ],
      };
    }
    if (sub === 'invites') return { ok: true, invites: [] };
    if (sub === 'teams') return { ok: true, teams: [] };
  }

  // Individual task routes
  const taskMatch = pathname.match(/^\/api\/v1\/workspaces\/tasks\/([^/]+)(?:\/(.*))?$/);
  if (taskMatch) {
    const taskId = decodeURIComponent(taskMatch[1]);
    const sub = taskMatch[2] ?? '';
    const idx = demoTasksState.findIndex((t) => t.taskId === taskId);
    const task = idx >= 0 ? demoTasksState[idx] : demoTasksState[0];

    if (!sub && method === 'PATCH') {
      const nextStatus = (body.status as TaskStatus) ?? task.status;
      const updated: TaskSummaryDto = {
        ...task,
        title: typeof body.title === 'string' ? body.title : task.title,
        description: typeof body.description === 'string' ? body.description : task.description,
        status: nextStatus,
        stateGroup: mapStatusToStateGroup(nextStatus),
        priority: (body.priority as TaskPriority) ?? task.priority,
        version: task.version + 1,
        updatedAt: new Date().toISOString(),
      };
      if (idx >= 0) demoTasksState[idx] = updated;
      return { ok: true, task: updated };
    }
    if (sub === 'move' && method === 'POST') {
      const nextStatus = (body.targetStatus as TaskStatus) ?? task.status;
      const updated: TaskSummaryDto = {
        ...task,
        status: nextStatus,
        stateGroup: mapStatusToStateGroup(nextStatus),
        columnId: (body.targetColumnId as string) ?? task.columnId,
        version: task.version + 1,
        updatedAt: new Date().toISOString(),
      };
      if (idx >= 0) demoTasksState[idx] = updated;
      return { ok: true, task: updated };
    }
    if (sub === 'comments' && method === 'POST') {
      const cmt: TaskCommentDto = {
        commentId: `cmt-${Date.now()}`,
        taskId: task.taskId,
        authorAccountId: USER_1_ID,
        authorHandle: 'demo.lider',
        authorName: 'Diego Cardozo',
        authorAvatarUrl: null,
        body: String(body.body ?? ''),
        parentCommentId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      DEMO_COMMENTS_BY_TASK[task.taskId] = [...(DEMO_COMMENTS_BY_TASK[task.taskId] ?? []), cmt];
      return { ok: true, comment: cmt };
    }
    if (sub === 'relations') return { ok: true, relations: [] };
    if (sub === 'activity') return { ok: true, activity: [] };

    const detail: TaskDetailDto = {
      ...task,
      parentTask: null,
      subtasks: [],
      columnName: task.status,
      attachments: [],
      comments: DEMO_COMMENTS_BY_TASK[task.taskId] ?? [],
      commentsTotalCount: (DEMO_COMMENTS_BY_TASK[task.taskId] ?? []).length,
      commentsHasMore: false,
    };
    return { ok: true, task: detail };
  }

  // Initiatives
  if (pathname === '/api/v1/workspaces/initiatives') {
    return { ok: true, initiatives: buildInitiatives() };
  }
  const iniMatch = pathname.match(/^\/api\/v1\/workspaces\/initiatives\/([^/]+)/);
  if (iniMatch) {
    const id = decodeURIComponent(iniMatch[1]);
    const list = buildInitiatives();
    const found = list.find((i) => i.initiativeId === id) ?? list[0];
    const detail: InitiativeDetailDto = {
      ...found,
      updates: found.latestUpdate ? [found.latestUpdate] : [],
    };
    return { ok: true, initiative: detail };
  }

  // Dashboards
  if (pathname === '/api/v1/workspaces/dashboards') {
    return { ok: true, dashboards: buildDashboards().dashboards };
  }
  if (pathname === '/api/v1/workspaces/dashboards/analytics') {
    return { ok: true, analytics: buildDashboards().analytics };
  }

  // Teams & Workload
  if (pathname === '/api/v1/workspaces/teams') {
    return { ok: true, teams: buildTeamsData().teams };
  }
  const teamMatch = pathname.match(/^\/api\/v1\/workspaces\/teams\/([^/]+)/);
  if (teamMatch) {
    const teamId = decodeURIComponent(teamMatch[1]);
    const { teams } = buildTeamsData();
    const team = teams.find((t) => t.teamId === teamId) ?? teams[0];
    const members: TeamMemberDto[] = buildMembersForProject(PROJ_1_ID)
      .slice(0, 2)
      .map((m) => ({
        ...m,
        teamId: team.teamId,
        teamRole: m.projectRole === 'ADMIN' ? 'LEAD' : 'MEMBER',
        weeklyCapacityTasks: 6,
        openTasksCount: 3,
        overdueTasksCount: 0,
        loadPct: 50,
        loadLevel: 'BALANCED',
      }));
    const linkedProjects: ProjectTeamLinkDto[] = computeProjectSummaries()
      .slice(0, 2)
      .map((p) => ({
        projectId: p.projectId,
        projectCode: p.code,
        projectName: p.name,
        projectColor: p.color,
        teamId: team.teamId,
        teamCode: team.code,
        teamName: team.name,
        teamArea: team.area,
        teamColor: team.color,
        accessRole: 'EDITOR',
        memberCount: team.memberCount,
        assignedBy: USER_1_ID,
        assignedAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }));
    return { ok: true, team, members, linkedProjects };
  }
  if (pathname === '/api/v1/workspaces/workload') {
    const { membersWorkload, teamsWorkload } = buildTeamsData();
    return {
      ok: true,
      workload: {
        members: membersWorkload,
        teams: teamsWorkload,
      },
    };
  }

  // Types & Workflows Overview
  if (pathname === '/api/v1/workspaces/types-workflows') {
    const overview: WorkspaceTypesWorkflowsOverviewItemDto[] = computeProjectSummaries().map(
      (p) => ({
        projectId: p.projectId,
        projectCode: p.code,
        projectName: p.name,
        projectColor: p.color,
        canManage: true,
        typesCount: 2,
        propertiesCount: 0,
        workflowsCount: 1,
        strictWorkflowsCount: 0,
      })
    );
    return { ok: true, projects: overview };
  }

  // Default fallback for any unhandled local demo GET/POST so no 401/500 interrupts screenshots
  if (pathname.startsWith('/api/v1/workspaces/')) {
    return { ok: true };
  }

  return null;
}
