'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { isLocalScreenshotDemoClient } from '@/lib/local-demo-screenshots';
import { applySittoThemeToDom } from '@/lib/sitto-theme';
import {
  ComentarioRevisionItem,
  DedicacionMiembro,
  DiaSemana,
  EmpresaLiderRelacion,
  EmpresaMiembroRelacion,
  EmpresaSitto,
  EquipoLiderRelacion,
  EquipoMiembroRelacion,
  EquipoSitto,
  EstadoSesionTrabajo,
  EventoTelemetria,
  HorarioDiaPersonal,
  InvitacionEquipoLocal,
  ItemChecklistEntregable,
  MensajeChatTarea,
  MiembroEquipo,
  ModalidadUbicacion,
  MotivoBloqueo,
  NotificacionOperativa,
  ObjetivoSitto,
  OrigenHerramienta,
  PoliticaModalidadEquipo,
  PrioridadTarea,
  PulsoCalidadSesion,
  RegistroBloqueo,
  RolOperativo,
  SesionTrabajo,
  TareaOperativa,
  TipoDinamica,
  VistaSitto,
  WorkspaceEquipoSnapshot,
} from '@/types/sitto-ops';
import {
  crearEstadoVirgen,
  crearPoliticaModalidadVirgen,
  crearSesionTrabajoVirgen,
  MOTIVOS,
  TIPOS,
  ZONAS,
} from '@/data/sitto-catalog';
import {
  adaptarTicketExternoATarea,
  aplicarHorarioModalidadAMiembros,
  autenticarConSsoSitto,
  autenticarCredencialesSitto,
  buscarCuentaRegistradaPorIdentificador,
  calcularInicialesNombre,
  construirLedgerInicialDesdeTareas,
  construirMatrizPersonalPorDefecto,
  crearEquipoEnEmpresa,
  CuentaUsuarioSitto,
  emitirTokenSesionSitto,
  ESPACIO_SUGERIDO_POR_ZONA,
  esUsernameValidoSitto,
  ExternalTicketInput,
  generarInvitacionEquipoLocal,
  IdPlantillaEquipo,
  incorporarCuentaRegistradaAEquipo,
  normalizarUsernameSitto,
  obtenerEmpresasYEquiposDeUsuario,
  PLANTILLAS_EQUIPO_SITTO,
  registrarCuentaPersonalSitto,
  registrarCuentaYEquipoSitto,
  registrarEmpresaYEquipoEnEstructura,
  registrarEventoEnLedger,
  resolverCapacidadesUsuarioEnContexto,
  resolverRolUsuarioEnEquipo,
  RegistroCuentaEquipoInput,
  RegistroCuentaPersonalInput,
  ResultadoVerificacionLedger,
  seleccionarSiguienteTareaPull,
  SesionAutenticadaSitto,
  sincronizarEquiposConTareas,
  sincronizarEstadoRelacionalDesdeEquipoActual,
  usuarioPuedeAccederChatTarea,
  validarCierreTarea,
  validarInicioTareaWip,
  validarMinimoDiasPresenciales,
  validarTransicionSesion,
  validarYConstruirRecursoAdjunto,
  verificarCadenaIntegridadLedger,
  vincularUsuarioAEquipoRelacional,
  cambiarRolVinculoEnEquipoRelacional,
  desvincularUsuarioDeEquipoRelacional,
  crearSesionCalendarioSitto,
  registrarTrazaApiSimulada,
  type CrearSesionCalendarioInput,
  type DensidadInterfazSitto,
  type EscalaTextoSitto,
  type EstadoRelacionalOrganizacion,
  type NivelCapacitacionSitto,
  type PerfilTraficoSimulado,
  type ResultadoSimulacionMacro10Empresas,
  type TemaVisualSitto,
  type TrazaRequestBackend,
  type ValidarRecursoAdjuntoInput,
  ejecutarSimulacionMacro10Empresas,
  generarFirmaHashEntregable,
  planificarRolloverSesion,
} from '@/lib/ops-logic';
import { EventoLedgerInmutable } from '@/domain/types';
import { dispararNotificacionDispositivo } from '@/lib/dispositivo-notificaciones';
import type { RecursoAdjuntoTarea, TipoRecursoAdjunto } from '@/types/sitto-ops';

export type { VistaSitto };

export interface DbLoginHydrationPayload {
  account: {
    sittoAccountId: string;
    handle: string;
    fullName: string;
    email: string;
    avatarUrl?: string | null;
    rolOperativo: RolOperativo;
    especialidad: string;
    area: string;
    equipoNombre: string;
    zonaPreferida: ModalidadUbicacion;
    horarioHabitual: string;
  };
  companies: Array<{
    companyId: number;
    companyCode: string;
    legalName: string;
    taxId: string | null;
    baseCurrency: string;
    systemCurrency: string;
    userCode: string;
    isSuperuser: boolean;
  }>;
  teammates: Array<{
    sittoAccountId: string;
    handle: string;
    fullName: string;
    avatarUrl?: string | null;
    rolOperativo: RolOperativo;
    especialidad: string;
    area: string;
    equipoNombre: string;
    zonaPreferida: ModalidadUbicacion;
    horarioHabitual: string;
  }>;
}

export interface NuevaTareaPayload {
  codigoReferencia?: string;
  proyectoCliente?: string;
  titulo: string;
  criterioExitoEntregable?: string;
  checklistTextos?: string[];
  tipo: TipoDinamica;
  zona: ModalidadUbicacion;
  prioridad: PrioridadTarea;
  origenHerramienta?: OrigenHerramienta;
  idTicketExternoApi?: string;
  asignadoAIds: string[];
  tiempoEstimadoMinutos?: number;
  enlaceRecursoNube?: string;
  notasContexto?: string;
  iniciarAhora?: boolean;
  fechaLimite?: string;
  horaLimite?: string;
  materialesRequeridos?: string;
  recursosAdjuntos?: RecursoAdjuntoTarea[];
  sesionId?: string;
  objetivoIds?: string[];
  dependeDeTareaIds?: string[];
  relacionadaConTareaIds?: string[];
}

export interface NuevoMiembroPayload {
  nombre: string;
  email: string;
  especialidad: string;
  rol: RolOperativo;
  zonaActual: ModalidadUbicacion;
  telefono?: string;
  dedicacion?: DedicacionMiembro;
  horarioHabitual?: string;
}

export const VISTAS_POR_ROL: Record<RolOperativo, VistaSitto[]> = {
  LIDER_EQUIPO: ['TORRE', 'MODALIDAD', 'EQUIPO', 'CHATS', 'ADMIN_GOBERNANZA', 'DATOS'],
  COLABORADOR: ['PISO', 'MI_SESION', 'CHATS'],
  ADMIN_CORP: ['ADMIN_GOBERNANZA', 'DATOS', 'TORRE', 'MODALIDAD', 'EQUIPO', 'CHATS'],
};

export function vistaPermitidaParaRol(
  rol: RolOperativo,
  vistaDeseada?: VistaSitto
): VistaSitto {
  const permitidas = VISTAS_POR_ROL[rol] || VISTAS_POR_ROL.LIDER_EQUIPO;
  if (vistaDeseada && permitidas.includes(vistaDeseada)) {
    return vistaDeseada;
  }
  return permitidas[0];
}

export function vistasPermitidasEnContexto(state: {
  rolActivo: RolOperativo;
  sesionAuthActiva: SesionAutenticadaSitto | null;
  cuentasRegistradas?: CuentaUsuarioSitto[];
  empresaActivaId: string;
  equipoActivoId: string;
  politicaModalidad: PoliticaModalidadEquipo;
  empresas: EmpresaSitto[];
  equipos: EquipoSitto[];
  empresaLideres: EmpresaLiderRelacion[];
  empresaMiembros: EmpresaMiembroRelacion[];
  equipoLideres: EquipoLiderRelacion[];
  equipoMiembros: EquipoMiembroRelacion[];
}): VistaSitto[] {
  const rol = state.sesionAuthActiva?.rol ?? state.rolActivo;
  if (rol === 'COLABORADOR') {
    return VISTAS_POR_ROL.COLABORADOR;
  }
  const usuarioId = state.sesionAuthActiva?.usuarioId;
  const cuentaBase =
    usuarioId && state.cuentasRegistradas
      ? state.cuentasRegistradas.find((c) => c.idUsuario === usuarioId)
      : undefined;
  const caps = resolverCapacidadesUsuarioEnContexto({
    usuarioId,
    equipoId: state.equipoActivoId || state.politicaModalidad?.equipoId,
    empresaId: state.empresaActivaId || state.sesionAuthActiva?.organizacionId,
    rolActivo: rol,
    rolBaseCuenta: cuentaBase?.rol ?? rol,
    estado: {
      empresas: state.empresas || [],
      equipos: state.equipos || [],
      empresaLideres: state.empresaLideres || [],
      empresaMiembros: state.empresaMiembros || [],
      equipoLideres: state.equipoLideres || [],
      equipoMiembros: state.equipoMiembros || [],
    },
  });
  if (rol === 'ADMIN_CORP') {
    return VISTAS_POR_ROL.ADMIN_CORP;
  }
  return caps.puedeGestionarEmpresa
    ? ['TORRE', 'MODALIDAD', 'EQUIPO', 'CHATS', 'ADMIN_GOBERNANZA', 'DATOS']
    : ['TORRE', 'MODALIDAD', 'EQUIPO', 'CHATS'];
}

export function vistaPermitidaEnContexto(
  state: Parameters<typeof vistasPermitidasEnContexto>[0],
  vistaDeseada?: VistaSitto
): VistaSitto {
  const permitidas = vistasPermitidasEnContexto(state);
  if (vistaDeseada && permitidas.includes(vistaDeseada)) {
    return vistaDeseada;
  }
  return permitidas[0];
}

interface SittoOpsStore {
  cuentasRegistradas: CuentaUsuarioSitto[];
  sesionAuthActiva: SesionAutenticadaSitto | null;
  invitacionesEquipo: InvitacionEquipoLocal[];
  intentosFallidosLogin: number;
  ultimoIntentoFallidoTs: number;

  rolActivo: RolOperativo;
  vista: VistaSitto;
  liderId: string;
  operadorId: string;
  adminId: string;
  empresas: EmpresaSitto[];
  equipos: EquipoSitto[];
  empresaLideres: EmpresaLiderRelacion[];
  empresaMiembros: EmpresaMiembroRelacion[];
  equipoLideres: EquipoLiderRelacion[];
  equipoMiembros: EquipoMiembroRelacion[];
  empresaActivaId: string;
  equipoActivoId: string;
  espaciosPorEquipo: Record<string, WorkspaceEquipoSnapshot>;
  miembrosPorEquipo: Record<string, MiembroEquipo[]>;
  politicaModalidad: PoliticaModalidadEquipo;
  sesionActiva: SesionTrabajo;
  sesionesPlanificadas: SesionTrabajo[];
  perfilTraficoSimulado: PerfilTraficoSimulado;
  trazasBackend: TrazaRequestBackend[];
  miembros: MiembroEquipo[];
  tareas: TareaOperativa[];
  objetivos: ObjetivoSitto[];
  bloqueos: RegistroBloqueo[];
  eventos: EventoTelemetria[];
  ledgerInmutable: EventoLedgerInmutable[];
  notificaciones: NotificacionOperativa[];
  toastActivo: NotificacionOperativa | null;

  // Preferencias de Accesibilidad, Dark Mode y Ergonomía >5h (Sprint 5 + Suite Enterprise Sprints 1-4)
  temaVisual: TemaVisualSitto;
  escalaTexto: EscalaTextoSitto;
  densidadInterfaz: DensidadInterfazSitto;
  minutosJornadaActiva: number;
  nivelCapacitacionUsuario: NivelCapacitacionSitto;
  ultimaSimulacionMacro: ResultadoSimulacionMacro10Empresas | null;
  techoPresupuestoMensualGs: number;
  autoOscuro5hActivo: boolean;
  bloqueEnfoqueProtegidoHastaTs: number | null;
  paletaComandosAbierta: boolean;

  // Autenticación y Onboarding de Equipos (Sprint 1)
  iniciarSesionAuth: (
    identificador: string,
    password: string
  ) => { ok: boolean; error?: string };
  hidratarSesionDesdeServidor: (payload: DbLoginHydrationPayload) => void;
  actualizarAvatarSesion: (avatarUrl: string | null) => void;
  actualizarIdentidadSesion: (patch: {
    username?: string;
    nombreCompleto?: string;
    avatarUrl?: string | null;
  }) => void;
  autenticarConSsoSitto: (params: {
    provider: 'GOOGLE' | 'MICROSOFT_ENTRA' | 'ATLASSIAN';
    fullName: string;
    email: string;
    providerTenantId?: string;
    rolSiNuevo?: RolOperativo;
  }) => { ok: boolean; error?: string; esCuentaNueva?: boolean };
  marcarMfaVerificadoEnSesion: () => void;
  registrarCuentaPersonal: (
    input: RegistroCuentaPersonalInput & { codigoInvitacion?: string }
  ) => { ok: boolean; error?: string; unidoAEquipo?: boolean };
  registrarCuentaYEquipo: (
    input: RegistroCuentaEquipoInput
  ) => { ok: boolean; error?: string };
  agregarMiembroPorIdentificador: (params: {
    identificador: string;
    zonaActual?: ModalidadUbicacion;
    horarioHabitual?: string;
  }) => { ok: boolean; error?: string; miembro?: MiembroEquipo };
  generarInvitacionEquipo: (emailInvitado?: string) => {
    ok: boolean;
    error?: string;
    invitacion?: InvitacionEquipoLocal;
  };
  cerrarSesionAuth: () => void;
  purgarDatosSensiblesSesion: () => void;
  aplicarPlantillaEquipo: (
    plantillaId: IdPlantillaEquipo,
    nombreEquipoOpcional?: string
  ) => void;
  actualizarMiembroEquipo: (
    miembroId: string,
    parcial: Partial<MiembroEquipo>
  ) => void;
  eliminarMiembroEquipo: (miembroId: string) => { ok: boolean; error?: string };
  asignarHorarioYModalidadMiembro: (
    miembroId: string,
    modalidad: ModalidadUbicacion,
    horario: string,
    dias?: DiaSemana[]
  ) => void;
  aplicarModalidadHorarioPorRol: (
    rol: RolOperativo | 'TODOS',
    modalidad: ModalidadUbicacion,
    horario: string,
    dias?: DiaSemana[]
  ) => void;

  // Estructura Relacional Oficial: EMPRESA (1:N) EQUIPO, LÍDER/MIEMBRO (N:M) y Ajustes de Miembro
  crearEmpresaYPrimerEquipo: (params: {
    organizacionNombre: string;
    nombreEquipo: string;
    plantillaId?: IdPlantillaEquipo;
  }) => { ok: boolean; error?: string; empresaId?: string; equipoId?: string };
  crearEquipoAdicionalEnEmpresa: (params: {
    empresaId: string;
    nombreEquipo: string;
    plantillaId?: IdPlantillaEquipo;
    liderIds?: string[];
    miembroIds?: string[];
    cambiarAEquipo?: boolean;
  }) => { ok: boolean; error?: string; equipoId?: string };
  vincularCuentaAEquipoYEmpresa: (params: {
    identificador: string;
    equipoId?: string;
    rolVinculo: 'LIDER' | 'MIEMBRO';
    zonaActual?: ModalidadUbicacion;
    horarioHabitual?: string;
  }) => { ok: boolean; error?: string };
  cambiarRolVinculoEquipo: (params: {
    equipoId: string;
    usuarioId: string;
    nuevoRolVinculo: 'LIDER' | 'MIEMBRO';
  }) => { ok: boolean; error?: string };
  desvincularUsuarioDeEquipo: (params: {
    equipoId: string;
    usuarioId: string;
  }) => { ok: boolean; error?: string };
  seleccionarEquipoActivo: (equipoId: string) => { ok: boolean; error?: string };
  actualizarMisAjustesSesion: (params: {
    usuarioId?: string;
    estadoConfirmacion?: 'PENDIENTE' | 'CONFIRMADO' | 'RECHAZADO';
    modoAsistencia?: 'PRESENCIAL_SITIO' | 'REMOTO_SINCRONO';
    zonaActual?: ModalidadUbicacion;
    espacioActualNombre?: string;
    horarioHabitual?: string;
    matrizSemanalPersonal?: Record<DiaSemana, HorarioDiaPersonal>;
  }) => { ok: boolean; error?: string };

  // Navegación y Cambio de Rol (Líder | Miembro | Administrador)
  setRolActivo: (rol: RolOperativo, miembroId?: string) => void;
  setVista: (vista: VistaSitto) => void;
  setLider: (id: string) => void;
  setOperador: (id: string) => void;
  irATerminalOperador: (miembroId: string) => void;

  // Administración de Miembros y Gobernanza (ADMIN_CORP)
  agregarMiembroEquipo: (payload: NuevoMiembroPayload) => { ok: boolean; error?: string };
  cambiarRolMiembro: (miembroId: string, nuevoRol: RolOperativo) => void;

  // Sesiones y Política de Modalidad (HU-LID-01, HU-LID-02, HU-PRO-02, HU-PRO-04)
  cambiarEstadoSesion: (
    nuevoEstado: EstadoSesionTrabajo,
    notaCierre?: string
  ) => { ok: boolean; error?: string };
  iniciarNuevaSesion: (parcial?: Partial<SesionTrabajo>) => void;
  actualizarSesionActiva: (parcial: Partial<SesionTrabajo>) => void;
  actualizarDiaMatrizModalidad: (dia: DiaSemana, modalidad: ModalidadUbicacion) => void;
  actualizarPoliticaEquipo: (parcial: Partial<PoliticaModalidadEquipo>) => void;
  toggleCheckinParticipante: (usuarioId: string) => void;
  registrarPulsoCalidad: (
    calificacion: 1 | 2 | 3 | 4 | 5,
    wifiEstable: boolean,
    confortAcustico: boolean,
    observaciones?: string,
    usuarioId?: string
  ) => void;

  // Sistema de Notificaciones
  marcarNotificacionLeida: (id: string) => void;
  marcarTodasNotificacionesLeidas: () => void;
  cerrarToast: () => void;
  navegarDesdeNotificacion: (notif: NotificacionOperativa) => void;

  // Orquestación de Equipo, Espacios y Tareas (HU-LID-02, HU-LID-03)
  cambiarZonaOperador: (
    miembroId: string,
    zona: ModalidadUbicacion,
    espacioNombre?: string
  ) => void;
  crearTarea: (
    payload: NuevaTareaPayload
  ) => { ok: boolean; error?: string; tareaId?: string };
  importarTicketExterno: (
    input: ExternalTicketInput & { iniciarAhora?: boolean }
  ) => { ok: boolean; error?: string; tareaId?: string };
  tomarSiguienteTarea: (miembroId?: string) => { ok: boolean; error?: string };
  iniciarTarea: (
    tareaId: string,
    miembroId?: string
  ) => { ok: boolean; error?: string };
  toggleChecklistItem: (tareaId: string, itemId: string, actorId?: string) => void;
  agregarChecklistItem: (tareaId: string, texto: string) => void;
  eliminarChecklistItem: (tareaId: string, itemId: string) => void;
  actualizarPlazoTarea: (
    tareaId: string,
    fechaLimite?: string,
    horaLimite?: string
  ) => void;
  agregarRecursoAdjuntoTarea: (
    tareaId: string,
    input: {
      titulo: string;
      tipo: TipoRecursoAdjunto;
      urlODataUri: string;
      mimeType?: string;
      tamanoBytes?: number;
    }
  ) => { ok: boolean; error?: string };
  eliminarRecursoAdjuntoTarea: (tareaId: string, recursoId: string) => void;
  crearSesionCalendario: (
    input: CrearSesionCalendarioInput & { activarInmediatamente?: boolean }
  ) => { ok: boolean; error?: string; sesionId?: string };
  activarSesionPlanificada: (sesionId: string) => void;
  eliminarSesionPlanificada: (sesionId: string) => void;
  reportarBloqueo: (
    tareaId: string,
    motivo: MotivoBloqueo,
    detalle?: string,
    actorId?: string
  ) => void;
  destrabarTarea: (
    tareaId: string,
    respuesta?: string,
    nuevoResponsableId?: string
  ) => void;
  asignarOperadores: (
    tareaId: string,
    responsableIds: string[],
    zona?: ModalidadUbicacion
  ) => void;
  completarTarea: (
    tareaId: string,
    evidenciaEntrega?: string,
    actorId?: string
  ) => { ok: boolean; error?: string };
  adelantarReloj: (minutos?: number) => void;
  verificarIntegridadLedger: () => ResultadoVerificacionLedger;
  setPerfilTraficoSimulado: (perfil: PerfilTraficoSimulado) => void;
  simularRafagaTrafico: (cantidadRequests?: number) => void;

  // Plan Semanal, Objetivos, Relaciones, Chats Privados, Revisiones y Gestión de Equipo
  crearObjetivo: (input: {
    titulo: string;
    descripcion: string;
    codigo?: string;
    indicadorClave?: string;
    area?: string;
    rolResponsable?: RolOperativo | 'TODOS';
    responsableIds?: string[];
    sesionIds?: string[];
    espacioObjetivoNombre?: string;
    fechaLimite?: string;
  }) => { ok: boolean; error?: string; objetivoId?: string };
  actualizarObjetivo: (
    objetivoId: string,
    patch: Partial<ObjetivoSitto>
  ) => { ok: boolean; error?: string };
  actualizarRelacionesTarea: (
    tareaId: string,
    relaciones: {
      sesionId?: string;
      objetivoIds?: string[];
      dependeDeTareaIds?: string[];
      relacionadaConTareaIds?: string[];
    }
  ) => { ok: boolean; error?: string };
  enviarMensajeChatTarea: (
    tareaId: string,
    params: {
      texto: string;
      esRevision?: boolean;
      adjunto?: {
        titulo: string;
        tipo: TipoRecursoAdjunto;
        urlODataUri: string;
        mimeType?: string;
        tamanoBytes?: number;
      };
    }
  ) => { ok: boolean; error?: string };
  agregarComentarioRevisionTarea: (
    tareaId: string,
    params: {
      texto: string;
      tipo?: 'COMENTARIO' | 'REVISION' | 'CIERRE';
      adjunto?: {
        titulo: string;
        tipo: TipoRecursoAdjunto;
        urlODataUri: string;
        mimeType?: string;
        tamanoBytes?: number;
      };
    }
  ) => { ok: boolean; error?: string };
  agregarDocumentoSesion: (
    sesionId: string,
    input: Omit<ValidarRecursoAdjuntoInput, 'subidoPorId'> & {
      subidoPorId?: string;
    }
  ) => { ok: boolean; error?: string };
  agregarComentarioRevisionSesion: (
    sesionId: string,
    params: {
      texto: string;
      tipo?: 'COMENTARIO' | 'REVISION' | 'CIERRE';
    }
  ) => { ok: boolean; error?: string };
  gestionarPerfilIntegrante: (
    miembroId: string,
    datos: {
      nombre?: string;
      username?: string;
      email?: string;
      rol?: RolOperativo;
      especialidad?: string;
      area?: string;
      zonaActual?: ModalidadUbicacion;
      espacioActualNombre?: string;
      espaciosAsignados?: string[];
      dedicacion?: DedicacionMiembro;
      horarioHabitual?: string;
    }
  ) => { ok: boolean; error?: string };

  resetearDemo: () => void;
  dispararNotificacionPrueba: () => Promise<boolean>;

  // Acciones Sprint 5: Accesibilidad, Dark Mode (>5h), Capacitación y Simulación Macro
  setTemaVisual: (tema: TemaVisualSitto) => void;
  setEscalaTexto: (escala: EscalaTextoSitto) => void;
  setDensidadInterfaz: (densidad: DensidadInterfazSitto) => void;
  setNivelCapacitacionUsuario: (nivel: NivelCapacitacionSitto) => void;
  registrarPausaActivaDescanso: () => void;
  simularJornadaExtendida5Horas: () => void;
  cargarSimulacionMacro10Empresas: () => ResultadoSimulacionMacro10Empresas;

  // Acciones Suite Enterprise Sprints 1–4 (SAP S/4HANA, Jira/Linear, Oracle/Google, Power BI/Viva)
  setTechoPresupuestoMensualGs: (techoGs: number) => void;
  reasignarYDestrabarPorSla: (
    tareaId: string,
    nuevoMiembroId: string
  ) => { ok: boolean; error?: string };
  ejecutarRolloverSesionPendientes: (destinoSesionId?: string) => {
    ok: boolean;
    movidasCount: number;
    destinoTitulo: string;
  };
  setPaletaComandosAbierta: (abierta: boolean) => void;
  firmarAprobacionEntregableTarea: (
    tareaId: string,
    decision: 'APROBADO_FIRMA' | 'AJUSTES_SOLICITADOS',
    comentario?: string
  ) => { ok: boolean; error?: string; firmaHash?: string };
  toggleAutoOscuro5h: () => void;
  iniciarBloqueEnfoqueProtegido: (minutos?: number) => void;
  finalizarBloqueEnfoqueProtegido: () => void;
}

function hhmm(ts = Date.now()) {
  return new Date(ts).toTimeString().slice(0, 5);
}

function capturarSnapshotActual(state: SittoOpsStore): WorkspaceEquipoSnapshot {
  return {
    politicaModalidad: state.politicaModalidad,
    sesionActiva: state.sesionActiva,
    sesionesPlanificadas: state.sesionesPlanificadas,
    tareas: state.tareas,
    bloqueos: state.bloqueos,
    objetivos: state.objetivos,
  };
}

/**
 * Sincroniza la lista operativa `miembros` de un equipo con las tablas N:M
 * (`EQUIPO_LIDER` y `EQUIPO_MIEMBRO`) para que un mismo perfil aparezca con su
 * rol contextual correcto en cada equipo al cambiar de espacio.
 */
function hidratarMiembrosDeEquipoDesdeRelaciones(params: {
  equipoId: string;
  miembrosBase: MiembroEquipo[];
  relacional: EstadoRelacionalOrganizacion;
  politica: PoliticaModalidadEquipo;
  cuentasRegistradas: CuentaUsuarioSitto[];
}): MiembroEquipo[] {
  const { equipoId, miembrosBase, relacional, politica, cuentasRegistradas } =
    params;
  const lidsIds = new Set(
    relacional.equipoLideres
      .filter((r) => r.equipoId === equipoId)
      .map((r) => r.liderId)
  );
  const memsRel = relacional.equipoMiembros.filter(
    (r) => r.equipoId === equipoId
  );
  const memsIds = new Set(memsRel.map((r) => r.miembroId));
  const todosRelIdsArr = Array.from(
    new Set(Array.from(lidsIds).concat(Array.from(memsIds)))
  );

  if (todosRelIdsArr.length === 0) {
    return miembrosBase;
  }

  const cuentasMap = new Map(cuentasRegistradas.map((c) => [c.idUsuario, c]));

  const todosRelSet = new Set(todosRelIdsArr);
  const existentesFiltrados = miembrosBase
    .filter((m) => todosRelSet.has(m.id))
    .map((m) => {
      const esLid = lidsIds.has(m.id);
      const cuenta = cuentasMap.get(m.id);
      const rolContextual: RolOperativo = esLid
        ? cuenta?.rol === 'ADMIN_CORP'
          ? 'ADMIN_CORP'
          : 'LIDER_EQUIPO'
        : 'COLABORADOR';
      return m.rol === rolContextual ? m : { ...m, rol: rolContextual };
    });

  const yaPresentes = new Set(existentesFiltrados.map((m) => m.id));
  const faltantes: MiembroEquipo[] = [];

  for (const uid of todosRelIdsArr) {
    if (yaPresentes.has(uid)) continue;
    const cuenta = cuentasMap.get(uid);
    if (!cuenta) continue;
    const relMem = memsRel.find((r) => r.miembroId === uid);
    const inc = incorporarCuentaRegistradaAEquipo({
      cuenta,
      politica,
      zonaActual: relMem?.zonaPreferida,
      horarioHabitual: relMem?.horarioHabitual,
      miembrosExistentes: [...existentesFiltrados, ...faltantes],
    });
    if (inc.ok && inc.miembro) {
      const esLid = lidsIds.has(uid);
      const rolContextual: RolOperativo = esLid
        ? cuenta.rol === 'ADMIN_CORP'
          ? 'ADMIN_CORP'
          : 'LIDER_EQUIPO'
        : 'COLABORADOR';
      faltantes.push({ ...inc.miembro, rol: rolContextual });
    }
  }

  return [...existentesFiltrados, ...faltantes];
}

function resolverActorActual(state: SittoOpsStore): {
  actorId: string;
  actorNombre: string;
  actorUsername: string;
  actorRol: RolOperativo;
} {
  const actorId =
    state.sesionAuthActiva?.usuarioId ||
    (state.rolActivo === 'COLABORADOR'
      ? state.operadorId
      : state.rolActivo === 'ADMIN_CORP'
        ? state.adminId
        : state.liderId);
  const miembro = state.miembros.find((m) => m.id === actorId);
  const cuenta = state.cuentasRegistradas.find((c) => c.idUsuario === actorId);
  const actorRol =
    state.sesionAuthActiva?.rol ?? miembro?.rol ?? state.rolActivo;
  const actorNombre =
    state.sesionAuthActiva?.nombre ||
    miembro?.nombre ||
    cuenta?.nombre ||
    'Usuario Sitto';
  const actorUsername =
    state.sesionAuthActiva?.username ||
    miembro?.username ||
    cuenta?.username ||
    normalizarUsernameSitto(actorNombre) ||
    'usuario';
  return {
    actorId:
      actorId ||
      (actorRol === 'COLABORADOR' ? '' : `rol-${actorRol.toLowerCase()}`),
    actorNombre,
    actorUsername,
    actorRol,
  };
}

// Timestamp determinista para que SSR e hidratación inicial en cliente produzcan estado virgen idéntico
export const SEED_SSR_TS = Date.UTC(2026, 10, 12, 15, 0, 0);
const ESTADO_VIRGEN_SSR = crearEstadoVirgen(SEED_SSR_TS);

export const useSittoOpsStore = create<SittoOpsStore>()(
  persist(
    (set, get) => ({
      cuentasRegistradas: [],
      sesionAuthActiva: null,
      invitacionesEquipo: [],
      intentosFallidosLogin: 0,
      ultimoIntentoFallidoTs: 0,

      rolActivo: 'LIDER_EQUIPO',
      vista: 'TORRE',
      liderId: '',
      operadorId: '',
      adminId: '',
      empresas: [],
      equipos: [],
      empresaLideres: [],
      empresaMiembros: [],
      equipoLideres: [],
      equipoMiembros: [],
      empresaActivaId: '',
      equipoActivoId: '',
      espaciosPorEquipo: {},
      miembrosPorEquipo: {},
      politicaModalidad: ESTADO_VIRGEN_SSR.politicaModalidad,
      sesionActiva: ESTADO_VIRGEN_SSR.sesionActiva,
      sesionesPlanificadas: [],
      perfilTraficoSimulado: 'LOCAL_DEMO',
      trazasBackend: [],
      miembros: [],
      tareas: [],
      objetivos: [],
      bloqueos: [],
      eventos: [],
      ledgerInmutable: [],
      notificaciones: [],
      toastActivo: null,

      temaVisual: 'CLARO',
      escalaTexto: 'NORMAL',
      densidadInterfaz: 'COMODA',
      minutosJornadaActiva: 195,
      nivelCapacitacionUsuario: 'INTERMEDIO',
      ultimaSimulacionMacro: null,
      techoPresupuestoMensualGs: 15_000_000,
      autoOscuro5hActivo: true,
      bloqueEnfoqueProtegidoHastaTs: null,
      paletaComandosAbierta: false,

      setRolActivo: (rol, miembroId) => {
        const state = get();
        // RBAC estricto: con sesión autenticada no se puede cambiar a un rol distinto al propio
        if (state.sesionAuthActiva && rol !== state.sesionAuthActiva.rol) {
          return;
        }
        if (rol === 'LIDER_EQUIPO') {
          set({
            rolActivo: 'LIDER_EQUIPO',
            liderId: miembroId || state.liderId,
            vista: vistaPermitidaParaRol('LIDER_EQUIPO', state.vista),
          });
        } else if (rol === 'COLABORADOR') {
          set({
            rolActivo: 'COLABORADOR',
            operadorId: miembroId || state.operadorId,
            vista: vistaPermitidaParaRol('COLABORADOR', state.vista),
          });
        } else {
          set({
            rolActivo: 'ADMIN_CORP',
            adminId: miembroId || state.adminId,
            vista: vistaPermitidaParaRol('ADMIN_CORP', state.vista),
          });
        }
      },

      setVista: (vista) => {
        const state = get();
        if (state.sesionAuthActiva) {
          const permitidas = vistasPermitidasEnContexto(state);
          if (!permitidas.includes(vista)) {
            return;
          }
          set({ vista, rolActivo: state.sesionAuthActiva.rol });
          return;
        }
        let nuevoRol: RolOperativo = state.rolActivo;
        if (vista === 'PISO' || vista === 'MI_SESION') {
          nuevoRol = 'COLABORADOR';
        } else if (vista === 'ADMIN_GOBERNANZA') {
          nuevoRol = 'ADMIN_CORP';
        } else if (vista === 'TORRE' || vista === 'MODALIDAD') {
          nuevoRol = 'LIDER_EQUIPO';
        }
        set({ vista, rolActivo: nuevoRol });
      },

      setLider: (id) => {
        const state = get();
        if (state.sesionAuthActiva && state.sesionAuthActiva.rol !== 'LIDER_EQUIPO') {
          return;
        }
        set({ liderId: id, rolActivo: 'LIDER_EQUIPO', vista: 'TORRE' });
      },

      setOperador: (id) => {
        const state = get();
        if (
          state.sesionAuthActiva &&
          state.sesionAuthActiva.rol === 'COLABORADOR' &&
          id !== state.sesionAuthActiva.usuarioId
        ) {
          return;
        }
        set({ operadorId: id });
      },

      irATerminalOperador: (id) => {
        const state = get();
        if (state.sesionAuthActiva && state.sesionAuthActiva.rol !== 'COLABORADOR') {
          return;
        }
        set({ operadorId: id, rolActivo: 'COLABORADOR', vista: 'PISO' });
      },

      iniciarSesionAuth: (identificador, password) => {
        const now = Date.now();
        const state = get();
        const res = autenticarCredencialesSitto(
          identificador,
          password,
          state.cuentasRegistradas,
          state.intentosFallidosLogin,
          state.ultimoIntentoFallidoTs ?? 0,
          now,
        );
        if (!res.ok || !res.cuenta || !res.sesion) {
          const statusFail: 401 | 429 = res.error?.includes('Demasiados') ? 429 : 401;
          set({
            intentosFallidosLogin: res.intentosFallidos,
            ultimoIntentoFallidoTs: now,
            trazasBackend: [
              registrarTrazaApiSimulada({
                metodo: 'POST',
                endpoint: '/api/v1/auth/login',
                actorId: identificador.trim().toLowerCase() || 'anon',
                statusCode: statusFail,
                latenciaMs: 11,
                resumenPayload: res.error || 'Fallo de autenticación',
                nowTs: now,
              }),
              ...state.trazasBackend,
            ].slice(0, 40),
          });
          return { ok: false, error: res.error ?? 'No se pudo iniciar sesión.' };
        }

        // Asegurar sincronización relacional si hubo equipos previos
        const eqActualId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const espaciosGuardados: Record<string, WorkspaceEquipoSnapshot> = eqActualId
          ? {
              ...state.espaciosPorEquipo,
              [eqActualId]: capturarSnapshotActual(state),
            }
          : { ...state.espaciosPorEquipo };
        const miembrosGuardados: Record<string, MiembroEquipo[]> = eqActualId
          ? { ...state.miembrosPorEquipo, [eqActualId]: state.miembros }
          : { ...state.miembrosPorEquipo };

        let relacional = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (relacional.equipos.length === 0 && state.politicaModalidad.equipoId) {
          relacional = sincronizarEstadoRelacionalDesdeEquipoActual({
            estadoActual: relacional,
            politica: state.politicaModalidad,
            miembros: state.miembros,
            liderId: state.liderId,
            organizacionId: state.empresaActivaId || res.cuenta.organizacionId,
            nowTs: now,
          });
        }

        const acceso = obtenerEmpresasYEquiposDeUsuario(
          res.cuenta.idUsuario,
          relacional
        );
        const equipoDestino =
          acceso.equipos.find((e) => e.id === eqActualId) ??
          acceso.equipos[0] ??
          null;

        const virgen = crearEstadoVirgen(now);
        const snapDestino = equipoDestino
          ? espaciosGuardados[equipoDestino.id]
          : undefined;
        const politicaDestino =
          snapDestino?.politicaModalidad ?? virgen.politicaModalidad;
        const miembrosDestino = equipoDestino
          ? hidratarMiembrosDeEquipoDesdeRelaciones({
              equipoId: equipoDestino.id,
              miembrosBase: miembrosGuardados[equipoDestino.id] ?? [],
              relacional,
              politica: politicaDestino,
              cuentasRegistradas: state.cuentasRegistradas,
            })
          : [];
        const resRolLogin = equipoDestino
          ? resolverRolUsuarioEnEquipo({
              usuarioId: res.cuenta.idUsuario,
              equipoId: equipoDestino.id,
              estado: relacional,
              rolBaseCuenta: res.cuenta.rol,
            })
          : null;
        const rol = resRolLogin?.rolEfectivo ?? res.cuenta.rol;

        set({
          cuentasRegistradas: state.cuentasRegistradas.map((c) =>
            c.idUsuario === res.cuenta!.idUsuario ? res.cuenta! : c,
          ),
          sesionAuthActiva: {
            ...res.sesion,
            rol,
            organizacionId:
              equipoDestino?.empresaId || res.cuenta.organizacionId,
            equipoId: equipoDestino?.id || res.cuenta.equipoId,
          },
          ...relacional,
          espaciosPorEquipo: espaciosGuardados,
          miembrosPorEquipo: miembrosGuardados,
          empresaActivaId: equipoDestino?.empresaId || '',
          equipoActivoId: equipoDestino?.id || '',
          politicaModalidad:
            snapDestino?.politicaModalidad ?? virgen.politicaModalidad,
          sesionActiva: snapDestino?.sesionActiva ?? virgen.sesionActiva,
          sesionesPlanificadas: snapDestino?.sesionesPlanificadas ?? [],
          tareas: snapDestino?.tareas ?? [],
          objetivos: snapDestino?.objetivos ?? [],
          bloqueos: snapDestino?.bloqueos ?? [],
          miembros: miembrosDestino,
          toastActivo: null,
          intentosFallidosLogin: 0,
          ultimoIntentoFallidoTs: 0,
          rolActivo: rol,
          liderId: rol === 'LIDER_EQUIPO' ? res.cuenta.idUsuario : state.liderId,
          operadorId: rol === 'COLABORADOR' ? res.cuenta.idUsuario : state.operadorId,
          adminId: rol === 'ADMIN_CORP' ? res.cuenta.idUsuario : state.adminId,
          vista: vistaPermitidaParaRol(rol),
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/auth/login',
              actorId: res.cuenta.idUsuario,
              statusCode: 200,
              latenciaMs: 14,
              resumenPayload: `JWT-HMAC emitido para @${res.cuenta.username} (${rol})`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      hidratarSesionDesdeServidor: (payload) => {
        if (typeof window !== 'undefined') {
          try {
            window.sessionStorage.removeItem('sitto_logged_out');
          } catch {
            // ignore storage errors
          }
        }
        const now = Date.now();
        const { account, companies, teammates } = payload;
        const creatorId = `usr-${account.sittoAccountId}`;
        const primaryComp = companies[0];
        const primaryCompanyId = primaryComp?.companyCode ?? `org-${account.sittoAccountId}`;
        const primaryCompanyName = primaryComp?.legalName ?? 'Empresa Sitto';
        const teamSlug =
          normalizarUsernameSitto(account.equipoNombre || 'core') || 'core';
        const primaryTeamId = `eq-${primaryCompanyId}-${teamSlug}`;
        const primaryTeamName = account.equipoNombre || 'Operaciones Centrales';

        const empresasList: EmpresaSitto[] = companies.map((c) => ({
          id: c.companyCode,
          nombre: c.legalName,
          tipoEmpresa: 'EMPRESA',
          creadaPorId: creatorId,
          creadaEnTs: now,
        }));

        const equiposList: EquipoSitto[] =
          empresasList.length > 0
            ? empresasList.map((emp, idx) => ({
                id:
                  idx === 0
                    ? primaryTeamId
                    : `eq-${emp.id}-${teamSlug}`,
                empresaId: emp.id,
                nombre: idx === 0 ? primaryTeamName : 'Equipo Principal',
                tipoEquipo: 'EMPRESA',
                creadoPorId: creatorId,
                creadoEnTs: now,
              }))
            : [];

        const matrizDefault: Record<DiaSemana, ModalidadUbicacion> = {
          LUN: 'OFICINA_PROPIA',
          MAR: 'OFICINA_PROPIA',
          MIE: 'COWORKING',
          JUE: 'OFICINA_PROPIA',
          VIE: 'HOME',
        };

        const politica: PoliticaModalidadEquipo = {
          id: `pol-${primaryTeamId}`,
          equipoId: primaryTeamId,
          nombreEquipo: primaryTeamName,
          organizacionNombre: primaryCompanyName,
          tipoEquipo: 'EMPRESA',
          modalidadPredominante: 'HIBRIDO',
          matrizDiasSemana: matrizDefault,
          horarioNucleoSincrono: account.horarioHabitual || '08:00 a 17:00',
          exigeObjetivoEnReserva: true,
          diasMinimosPresenciales: 3,
          esquemaJornada: 'L_S',
          matrizFinSemana: { SAB: 'OFICINA_PROPIA', DOM: 'HOME' },
        };

        const allProfiles = [
          {
            ...account,
            isSelf: true,
          },
          ...teammates
            .filter((tm) => tm.sittoAccountId !== account.sittoAccountId)
            .map((tm) => ({
              ...tm,
              email: `${tm.handle}@corporativo.local`,
              isSelf: false,
            })),
        ];

        const cuentasList: CuentaUsuarioSitto[] = allProfiles.map((p) => ({
          idUsuario: `usr-${p.sittoAccountId}`,
          sittoAccountId: p.sittoAccountId,
          username: p.handle,
          email: p.email,
          nombre: p.fullName,
          passwordHash: '',
          salt: `pg-${p.sittoAccountId}`,
          avatarUrl: 'avatarUrl' in p ? p.avatarUrl ?? null : null,
          authMethod: 'PASSWORD',
          emailVerified: true,
          mfaEnabled: false,
          mfaVerified: false,
          rol: p.rolOperativo,
          especialidad: p.especialidad,
          area: p.area,
          dedicacion: 'FULL_TIME',
          zonaPreferida: p.zonaPreferida,
          horarioHabitual: p.horarioHabitual,
          organizacionId: empresasList[0] ? primaryCompanyId : '',
          equipoId: equiposList[0] ? primaryTeamId : '',
          creadoEnTs: now,
          ultimoAccesoTs: now,
        }));

        const miembrosList: MiembroEquipo[] = allProfiles.map((p) => ({
          id: `usr-${p.sittoAccountId}`,
          nombre: p.fullName,
          username: p.handle,
          email: p.email,
          rol: p.rolOperativo,
          zonaActual: p.zonaPreferida,
          espacioActualNombre: ESPACIO_SUGERIDO_POR_ZONA[p.zonaPreferida],
          disponible: true,
          checkinSesion: true,
          iniciales: calcularInicialesNombre(p.fullName),
          especialidad: p.especialidad,
          area: p.area,
          dedicacion: 'FULL_TIME',
          horarioHabitual: p.horarioHabitual,
          matrizSemanalPersonal: construirMatrizPersonalPorDefecto(
            matrizDefault,
            p.horarioHabitual || '08:00 a 17:00'
          ),
        }));

        const empresaLideres: EmpresaLiderRelacion[] = [];
        const empresaMiembros: EmpresaMiembroRelacion[] = [];
        const equipoLideres: EquipoLiderRelacion[] = [];
        const equipoMiembros: EquipoMiembroRelacion[] = [];

        for (const p of allProfiles) {
          const uid = `usr-${p.sittoAccountId}`;
          if (empresasList[0]) {
            if (p.rolOperativo === 'ADMIN_CORP' || p.rolOperativo === 'LIDER_EQUIPO') {
              empresaLideres.push({
                empresaId: primaryCompanyId,
                liderId: uid,
                desdeTs: now,
              });
            }
            empresaMiembros.push({
              empresaId: primaryCompanyId,
              miembroId: uid,
              desdeTs: now,
            });
          }
          if (equiposList[0]) {
            if (p.rolOperativo === 'ADMIN_CORP' || p.rolOperativo === 'LIDER_EQUIPO') {
              equipoLideres.push({
                equipoId: primaryTeamId,
                liderId: uid,
                desdeTs: now,
              });
            } else {
              equipoMiembros.push({
                equipoId: primaryTeamId,
                miembroId: uid,
                zonaPreferida: p.zonaPreferida,
                horarioHabitual: p.horarioHabitual,
                desdeTs: now,
              });
            }
          }
        }

        const cuentaActiva = cuentasList[0];
        const sesionEmitida = {
          ...emitirTokenSesionSitto(cuentaActiva, now),
          avatarUrl: account.avatarUrl ?? cuentaActiva.avatarUrl ?? null,
          emailVerified: true,
          mfaVerified: false,
          authMethod: 'PASSWORD' as const,
        };
        const virgen = crearEstadoVirgen(now);
        const state = get();
        const rol = account.rolOperativo;

        set({
          cuentasRegistradas: cuentasList,
          sesionAuthActiva: sesionEmitida,
          empresas: empresasList,
          equipos: equiposList,
          empresaLideres,
          empresaMiembros,
          equipoLideres,
          equipoMiembros,
          empresaActivaId: empresasList[0] ? primaryCompanyId : '',
          equipoActivoId: equiposList[0] ? primaryTeamId : '',
          espaciosPorEquipo: {},
          miembrosPorEquipo: equiposList[0] ? { [primaryTeamId]: miembrosList } : {},
          politicaModalidad: politica,
          sesionActiva: {
            ...virgen.sesionActiva,
            id: `ses-${primaryTeamId}`,
            equipoId: equiposList[0] ? primaryTeamId : '',
            creadorId: creatorId,
            tituloSesion: `Jornada Operativa — ${primaryCompanyName}`,
            objetivoGeneralSesion:
              'Coordinación operativa, logística, facturación y entregas del equipo.',
            espacioTrabajoNombre: ESPACIO_SUGERIDO_POR_ZONA[account.zonaPreferida],
            horarioProgramado: account.horarioHabitual || '08:00 a 17:00',
            estadoSesion: 'ACTIVA',
          },
          sesionesPlanificadas: [],
          tareas: [],
          objetivos: [],
          bloqueos: [],
          miembros: miembrosList,
          toastActivo: null,
          intentosFallidosLogin: 0,
          ultimoIntentoFallidoTs: 0,
          rolActivo: rol,
          liderId: rol === 'LIDER_EQUIPO' ? creatorId : state.liderId,
          operadorId: rol === 'COLABORADOR' ? creatorId : state.operadorId,
          adminId: rol === 'ADMIN_CORP' ? creatorId : state.adminId,
          vista: vistaPermitidaParaRol(rol),
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/iam/db-login',
              actorId: creatorId,
              statusCode: 200,
              latenciaMs: 18,
              resumenPayload: `Sesión autenticada en PostgreSQL para @${account.handle} (${rol})`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
      },

      autenticarConSsoSitto: (params) => {
        const now = Date.now();
        const state = get();
        const res = autenticarConSsoSitto({
          ...params,
          cuentasExistentes: state.cuentasRegistradas,
          nowTs: now,
        });
        if (!res.ok || !res.cuenta || !res.sesion) {
          return { ok: false, error: res.error ?? 'Error al autenticar con SSO.' };
        }

        const eqActualId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const espaciosGuardados: Record<string, WorkspaceEquipoSnapshot> = eqActualId
          ? {
              ...state.espaciosPorEquipo,
              [eqActualId]: capturarSnapshotActual(state),
            }
          : { ...state.espaciosPorEquipo };
        const miembrosGuardados: Record<string, MiembroEquipo[]> = eqActualId
          ? { ...state.miembrosPorEquipo, [eqActualId]: state.miembros }
          : { ...state.miembrosPorEquipo };

        const relacional = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };

        const acceso = obtenerEmpresasYEquiposDeUsuario(res.cuenta.idUsuario, relacional);
        const equipoDestino =
          acceso.equipos.find((e) => e.id === eqActualId) ?? acceso.equipos[0] ?? null;

        const virgen = crearEstadoVirgen(now);
        const snapDestino = equipoDestino ? espaciosGuardados[equipoDestino.id] : undefined;
        const politicaDestino = snapDestino?.politicaModalidad ?? virgen.politicaModalidad;
        const miembrosDestino = equipoDestino
          ? hidratarMiembrosDeEquipoDesdeRelaciones({
              equipoId: equipoDestino.id,
              miembrosBase: miembrosGuardados[equipoDestino.id] ?? [],
              relacional,
              politica: politicaDestino,
              cuentasRegistradas: state.cuentasRegistradas,
            })
          : [];

        const rol = res.cuenta.rol;
        const cuentasMerged = state.cuentasRegistradas.some(
          (c) => c.idUsuario === res.cuenta!.idUsuario
        )
          ? state.cuentasRegistradas.map((c) =>
              c.idUsuario === res.cuenta!.idUsuario ? res.cuenta! : c
            )
          : [...state.cuentasRegistradas, res.cuenta];

        set({
          cuentasRegistradas: cuentasMerged,
          sesionAuthActiva: {
            ...res.sesion,
            rol,
            organizacionId: equipoDestino?.empresaId || res.cuenta.organizacionId,
            equipoId: equipoDestino?.id || res.cuenta.equipoId,
          },
          espaciosPorEquipo: espaciosGuardados,
          miembrosPorEquipo: miembrosGuardados,
          empresaActivaId: equipoDestino?.empresaId || '',
          equipoActivoId: equipoDestino?.id || '',
          politicaModalidad: snapDestino?.politicaModalidad ?? virgen.politicaModalidad,
          sesionActiva: snapDestino?.sesionActiva ?? virgen.sesionActiva,
          sesionesPlanificadas: snapDestino?.sesionesPlanificadas ?? [],
          tareas: snapDestino?.tareas ?? [],
          objetivos: snapDestino?.objetivos ?? [],
          bloqueos: snapDestino?.bloqueos ?? [],
          miembros: miembrosDestino,
          rolActivo: rol,
          liderId: rol === 'LIDER_EQUIPO' ? res.cuenta.idUsuario : state.liderId,
          operadorId: rol === 'COLABORADOR' ? res.cuenta.idUsuario : state.operadorId,
          adminId: rol === 'ADMIN_CORP' ? res.cuenta.idUsuario : state.adminId,
          vista: vistaPermitidaParaRol(rol),
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'GET',
              endpoint: `/api/v1/iam/oauth/${params.provider.toLowerCase()}/callback`,
              actorId: res.cuenta.idUsuario,
              statusCode: 200,
              latenciaMs: 18,
              resumenPayload: `SSO ${params.provider} OIDC+PKCE verificado para @${res.cuenta.username}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true, esCuentaNueva: res.esCuentaNueva };
      },

      actualizarAvatarSesion: (avatarUrl) => {
        const state = get();
        if (!state.sesionAuthActiva) return;
        const uid = state.sesionAuthActiva.usuarioId;
        set({
          sesionAuthActiva: {
            ...state.sesionAuthActiva,
            avatarUrl,
          },
          cuentasRegistradas: state.cuentasRegistradas.map((c) =>
            c.idUsuario === uid ? { ...c, avatarUrl } : c
          ),
        });
      },

      actualizarIdentidadSesion: (patch) => {
        const state = get();
        if (!state.sesionAuthActiva) return;
        const uid = state.sesionAuthActiva.usuarioId;
        const nextSesion = {
          ...state.sesionAuthActiva,
          ...(patch.username !== undefined ? { username: patch.username } : {}),
          ...(patch.nombreCompleto !== undefined
            ? { nombreCompleto: patch.nombreCompleto }
            : {}),
          ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
        };
        set({
          sesionAuthActiva: nextSesion,
          cuentasRegistradas: state.cuentasRegistradas.map((c) =>
            c.idUsuario === uid
              ? {
                  ...c,
                  ...(patch.username !== undefined ? { username: patch.username } : {}),
                  ...(patch.nombreCompleto !== undefined
                    ? { nombreCompleto: patch.nombreCompleto }
                    : {}),
                  ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
                }
              : c
          ),
        });
      },

      marcarMfaVerificadoEnSesion: () => {
        const state = get();
        if (!state.sesionAuthActiva) return;
        const uid = state.sesionAuthActiva.usuarioId;
        set({
          sesionAuthActiva: {
            ...state.sesionAuthActiva,
            mfaVerified: true,
          },
          cuentasRegistradas: state.cuentasRegistradas.map((c) =>
            c.idUsuario === uid ? { ...c, mfaEnabled: true, mfaVerified: true } : c
          ),
        });
      },

      registrarCuentaPersonal: (payload) => {
        const now = Date.now();
        const state = get();
        const res = registrarCuentaPersonalSitto(
          payload,
          state.cuentasRegistradas,
          now
        );
        if (!res.ok || !res.cuenta || !res.sesion) {
          return {
            ok: false,
            error: res.error ?? 'No se pudo crear la cuenta.',
          };
        }

        // Guardar snapshot de equipo previo si existiera antes de cambiar de cuenta
        const eqPrevioId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const espaciosGuardados: Record<string, WorkspaceEquipoSnapshot> = eqPrevioId
          ? {
              ...state.espaciosPorEquipo,
              [eqPrevioId]: capturarSnapshotActual(state),
            }
          : { ...state.espaciosPorEquipo };
        const miembrosGuardados: Record<string, MiembroEquipo[]> = eqPrevioId
          ? { ...state.miembrosPorEquipo, [eqPrevioId]: state.miembros }
          : { ...state.miembrosPorEquipo };

        let relacional = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (relacional.equipos.length === 0 && state.politicaModalidad.equipoId) {
          relacional = sincronizarEstadoRelacionalDesdeEquipoActual({
            estadoActual: relacional,
            politica: state.politicaModalidad,
            miembros: state.miembros,
            liderId: state.liderId,
            organizacionId: state.empresaActivaId || undefined,
            nowTs: now,
          });
        }

        let cuentaFinal = res.cuenta;
        let sesionFinal = res.sesion;
        const virgen = crearEstadoVirgen(now);
        let politicaFinal = virgen.politicaModalidad;
        let miembrosFinal: MiembroEquipo[] = [];
        let sesionActivaFinal = virgen.sesionActiva;
        let sesionesPlanFinal: SesionTrabajo[] = [];
        let tareasFinal: TareaOperativa[] = [];
        let objetivosFinal: ObjetivoSitto[] = [];
        let bloqueosFinal: RegistroBloqueo[] = [];
        let empresaActivaIdFinal = '';
        let equipoActivoIdFinal = '';
        let invitacionesFinal = state.invitacionesEquipo;
        let unidoAEquipo = false;

        const codigoRaw = payload.codigoInvitacion?.trim().toUpperCase();
        if (codigoRaw) {
          const inv = state.invitacionesEquipo.find(
            (i) => i.codigo.toUpperCase() === codigoRaw && i.estado === 'PENDIENTE'
          );
          if (inv) {
            const snapDestino = espaciosGuardados[inv.equipoId];
            const politicaDestino =
              snapDestino?.politicaModalidad ??
              (state.politicaModalidad.equipoId === inv.equipoId
                ? state.politicaModalidad
                : undefined);
            const miembrosDestino =
              miembrosGuardados[inv.equipoId] ??
              (state.politicaModalidad.equipoId === inv.equipoId
                ? state.miembros
                : []);
            const eqObj = relacional.equipos.find((eq) => eq.id === inv.equipoId);
            const empresaIdInv =
              eqObj?.empresaId || state.empresaActivaId || `org-${inv.equipoId}`;

            if (politicaDestino) {
              const inc = incorporarCuentaRegistradaAEquipo({
                cuenta: cuentaFinal,
                politica: politicaDestino,
                miembrosExistentes: miembrosDestino,
              });
              if (inc.ok && inc.miembro && inc.cuentaActualizada) {
                cuentaFinal = {
                  ...inc.cuentaActualizada,
                  organizacionId: empresaIdInv,
                  equipoId: inv.equipoId,
                };
                sesionFinal = emitirTokenSesionSitto(cuentaFinal, now);
                miembrosFinal = [...miembrosDestino, inc.miembro];
                miembrosGuardados[inv.equipoId] = miembrosFinal;

                const sesDestino =
                  snapDestino?.sesionActiva ?? state.sesionActiva;
                sesionActivaFinal = {
                  ...sesDestino,
                  participantes: [
                    ...(sesDestino.participantes || []),
                    {
                      usuarioId: inc.miembro.id,
                      rolEnSesion:
                        cuentaFinal.rol === 'LIDER_EQUIPO'
                          ? 'ORGANIZADOR'
                          : 'REQUERIDO',
                      modoAsistencia:
                        inc.miembro.zonaActual === 'HOME'
                          ? 'REMOTO_SINCRONO'
                          : 'PRESENCIAL_SITIO',
                      estadoConfirmacion: 'PENDIENTE',
                      checkinValidado: false,
                    },
                  ],
                };
                politicaFinal = politicaDestino;
                sesionesPlanFinal = snapDestino?.sesionesPlanificadas ?? [];
                tareasFinal = snapDestino?.tareas ?? [];
                objetivosFinal = snapDestino?.objetivos ?? [];
                bloqueosFinal = snapDestino?.bloqueos ?? [];
                espaciosGuardados[inv.equipoId] = {
                  politicaModalidad: politicaFinal,
                  sesionActiva: sesionActivaFinal,
                  sesionesPlanificadas: sesionesPlanFinal,
                  tareas: tareasFinal,
                  bloqueos: bloqueosFinal,
                  objetivos: objetivosFinal,
                };
                const vinc = vincularUsuarioAEquipoRelacional({
                  estadoActual: relacional,
                  equipoId: inv.equipoId,
                  usuarioId: cuentaFinal.idUsuario,
                  rolVinculo:
                    cuentaFinal.rol === 'LIDER_EQUIPO' ||
                    cuentaFinal.rol === 'ADMIN_CORP'
                      ? 'LIDER'
                      : 'MIEMBRO',
                  zonaPreferida: inc.miembro.zonaActual,
                  horarioHabitual: inc.miembro.horarioHabitual,
                  nowTs: now,
                });
                if (vinc.ok && vinc.estado) relacional = vinc.estado;
                invitacionesFinal = state.invitacionesEquipo.map((i) =>
                  i.id === inv.id
                    ? { ...i, estado: 'ACEPTADA', usadaPorId: cuentaFinal.idUsuario }
                    : i
                );
                empresaActivaIdFinal = empresaIdInv;
                equipoActivoIdFinal = inv.equipoId;
                unidoAEquipo = true;
              }
            }
          }
        }

        set({
          cuentasRegistradas: [...state.cuentasRegistradas, cuentaFinal],
          sesionAuthActiva: sesionFinal,
          ...relacional,
          espaciosPorEquipo: espaciosGuardados,
          miembrosPorEquipo: miembrosGuardados,
          empresaActivaId: empresaActivaIdFinal,
          equipoActivoId: equipoActivoIdFinal,
          politicaModalidad: politicaFinal,
          miembros: miembrosFinal,
          invitacionesEquipo: invitacionesFinal,
          sesionActiva: sesionActivaFinal,
          sesionesPlanificadas: sesionesPlanFinal,
          tareas: tareasFinal,
          objetivos: objetivosFinal,
          bloqueos: bloqueosFinal,
          rolActivo: cuentaFinal.rol,
          liderId: cuentaFinal.rol === 'LIDER_EQUIPO' ? cuentaFinal.idUsuario : state.liderId,
          operadorId: cuentaFinal.rol === 'COLABORADOR' ? cuentaFinal.idUsuario : state.operadorId,
          adminId: cuentaFinal.rol === 'ADMIN_CORP' ? cuentaFinal.idUsuario : state.adminId,
          vista: vistaPermitidaParaRol(cuentaFinal.rol),
          intentosFallidosLogin: 0,
          ultimoIntentoFallidoTs: 0,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/auth/register',
              actorId: cuentaFinal.idUsuario,
              statusCode: 201,
              latenciaMs: 18,
              resumenPayload: `Cuenta @${cuentaFinal.username} (${cuentaFinal.rol})${unidoAEquipo ? ' vinculada vía invitación' : ''}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true, unidoAEquipo };
      },

      registrarCuentaYEquipo: (payload) => {
        const now = Date.now();
        const state = get();
        const res = registrarCuentaYEquipoSitto(
          payload,
          state.cuentasRegistradas,
          now,
        );
        if (
          !res.ok ||
          !res.sesion ||
          !res.politica ||
          !res.miembros ||
          !res.cuentasActualizadas ||
          !res.cuentaCreador
        ) {
          return { ok: false, error: res.error ?? 'Error al registrar equipo.' };
        }

        const mapaActualizadas = new Map(
          res.cuentasActualizadas.map((c) => [c.idUsuario, c])
        );
        const cuentasMerged = [
          ...state.cuentasRegistradas.map((c) => mapaActualizadas.get(c.idUsuario) ?? c),
          res.cuentaCreador,
        ];

        const rolCreador = res.cuentaCreador.rol;
        const empresaId = res.cuentaCreador.organizacionId;
        const equipoId = res.politica.equipoId;
        const sesionVirgenEquipo: SesionTrabajo = {
          ...ESTADO_VIRGEN_SSR.sesionActiva,
          id: `ses-virgen-${now}`,
          equipoId,
          creadorId: res.cuentaCreador.idUsuario,
          horarioProgramado: res.politica.horarioNucleoSincrono,
          presupuestoAutorizadoGuaranies: res.presupuestoAutorizadoGuaranies ?? 0,
          participantes: res.miembros.map((m) => ({
            usuarioId: m.id,
            rolEnSesion: m.rol === 'LIDER_EQUIPO' ? 'ORGANIZADOR' : 'REQUERIDO',
            modoAsistencia:
              m.zonaActual === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
            estadoConfirmacion: m.checkinSesion ? 'CONFIRMADO' : 'PENDIENTE',
            checkinValidado: m.checkinSesion,
          })),
        };

        const eqPrevioId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const espaciosGuardados: Record<string, WorkspaceEquipoSnapshot> = eqPrevioId
          ? {
              ...state.espaciosPorEquipo,
              [eqPrevioId]: capturarSnapshotActual(state),
            }
          : { ...state.espaciosPorEquipo };
        const miembrosGuardados: Record<string, MiembroEquipo[]> = eqPrevioId
          ? { ...state.miembrosPorEquipo, [eqPrevioId]: state.miembros }
          : { ...state.miembrosPorEquipo };

        espaciosGuardados[equipoId] = {
          politicaModalidad: res.politica,
          sesionActiva: sesionVirgenEquipo,
          sesionesPlanificadas: [],
          tareas: [],
          bloqueos: [],
          objetivos: [],
        };
        miembrosGuardados[equipoId] = res.miembros;

        const relacionalNuevo = registrarEmpresaYEquipoEnEstructura({
          estadoActual: {
            empresas: state.empresas,
            equipos: state.equipos,
            empresaLideres: state.empresaLideres,
            empresaMiembros: state.empresaMiembros,
            equipoLideres: state.equipoLideres,
            equipoMiembros: state.equipoMiembros,
          },
          empresaId,
          empresaNombre: res.politica.organizacionNombre,
          tipoEmpresa: res.politica.tipoEquipo,
          equipoId,
          equipoNombre: res.politica.nombreEquipo,
          creadorId: res.cuentaCreador.idUsuario,
          liderIds: res.miembros
            .filter((m) => m.rol === 'LIDER_EQUIPO' || m.rol === 'ADMIN_CORP')
            .map((m) => m.id),
          miembrosVinculados: res.miembros.map((m) => ({
            usuarioId: m.id,
            rol: m.rol,
            zonaPreferida: m.zonaActual,
            horarioHabitual: m.horarioHabitual,
          })),
          nowTs: now,
        });

        set({
          cuentasRegistradas: cuentasMerged,
          sesionAuthActiva: res.sesion,
          ...relacionalNuevo,
          empresaActivaId: empresaId,
          equipoActivoId: equipoId,
          espaciosPorEquipo: espaciosGuardados,
          miembrosPorEquipo: miembrosGuardados,
          miembros: res.miembros,
          politicaModalidad: res.politica,
          sesionActiva: sesionVirgenEquipo,
          sesionesPlanificadas: [],
          tareas: [],
          objetivos: [],
          bloqueos: [],
          eventos: [],
          ledgerInmutable: [],
          notificaciones: [],
          invitacionesEquipo: [],
          rolActivo: rolCreador,
          liderId: res.cuentaCreador.idUsuario,
          operadorId:
            res.miembros.find((m) => m.rol === 'COLABORADOR')?.id ??
            res.cuentaCreador.idUsuario,
          adminId: res.cuentaCreador.idUsuario,
          vista: vistaPermitidaParaRol(rolCreador),
          intentosFallidosLogin: 0,
          ultimoIntentoFallidoTs: 0,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/onboarding/register-team',
              actorId: res.cuentaCreador.idUsuario,
              statusCode: 201,
              latenciaMs: 24,
              resumenPayload: `Tx Org+Equipo(${res.politica.nombreEquipo}) + ${res.miembros.length} integrante(s)`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      agregarMiembroPorIdentificador: ({ identificador, zonaActual, horarioHabitual }) => {
        const now = Date.now();
        const state = get();
        const limpio = identificador.trim();
        if (!limpio) {
          return {
            ok: false,
            error: 'Ingresá el @usuario único o el correo de la cuenta registrada.',
          };
        }
        const cuentaEncontrada = buscarCuentaRegistradaPorIdentificador(
          limpio,
          state.cuentasRegistradas
        );
        if (!cuentaEncontrada) {
          return {
            ok: false,
            error:
              'No existe una cuenta registrada con ese @usuario o correo. Cada integrante debe crear su cuenta personal primero o recibir un enlace de invitación.',
          };
        }
        const inc = incorporarCuentaRegistradaAEquipo({
          cuenta: cuentaEncontrada,
          politica: state.politicaModalidad,
          zonaActual,
          horarioHabitual,
          miembrosExistentes: state.miembros,
        });
        if (!inc.ok || !inc.miembro || !inc.cuentaActualizada) {
          return {
            ok: false,
            error: inc.error || 'No se pudo incorporar al integrante.',
          };
        }

        const actorId =
          state.sesionAuthActiva?.usuarioId || state.liderId || state.adminId;
        const nuevoMiembro = inc.miembro;
        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId,
          categoria: 'SESION',
          zona: nuevoMiembro.zonaActual,
          texto: `Se sumó @${cuentaEncontrada.username} (${nuevoMiembro.nombre} · ${nuevoMiembro.especialidad}) al equipo`,
        };

        const sesBase = state.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const sesBaseActualizada: SesionTrabajo = {
          ...sesBase,
          participantes: [
            ...(sesBase.participantes || []),
            {
              usuarioId: nuevoMiembro.id,
              rolEnSesion:
                cuentaEncontrada.rol === 'LIDER_EQUIPO'
                  ? 'ORGANIZADOR'
                  : 'REQUERIDO',
              modoAsistencia:
                nuevoMiembro.zonaActual === 'HOME'
                  ? 'REMOTO_SINCRONO'
                  : 'PRESENCIAL_SITIO',
              estadoConfirmacion: 'PENDIENTE',
              checkinValidado: false,
            },
          ],
        };
        const nuevosMiembros = [...state.miembros, nuevoMiembro];
        let relacional = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (relacional.equipos.length === 0 && eqId) {
          relacional = sincronizarEstadoRelacionalDesdeEquipoActual({
            estadoActual: relacional,
            politica: state.politicaModalidad,
            miembros: state.miembros,
            liderId: state.liderId,
            organizacionId:
              state.empresaActivaId || state.sesionAuthActiva?.organizacionId,
            nowTs: now,
          });
        }
        if (eqId) {
          const vinc = vincularUsuarioAEquipoRelacional({
            estadoActual: relacional,
            equipoId: eqId,
            usuarioId: nuevoMiembro.id,
            rolVinculo:
              cuentaEncontrada.rol === 'LIDER_EQUIPO' ||
              cuentaEncontrada.rol === 'ADMIN_CORP'
                ? 'LIDER'
                : 'MIEMBRO',
            zonaPreferida: nuevoMiembro.zonaActual,
            horarioHabitual: nuevoMiembro.horarioHabitual,
            nowTs: now,
          });
          if (vinc.ok && vinc.estado) relacional = vinc.estado;
        }

        set({
          cuentasRegistradas: state.cuentasRegistradas.map((c) =>
            c.idUsuario === cuentaEncontrada.idUsuario
              ? {
                  ...inc.cuentaActualizada!,
                  organizacionId:
                    state.empresaActivaId ||
                    state.sesionAuthActiva?.organizacionId ||
                    c.organizacionId,
                  equipoId: eqId || c.equipoId,
                }
              : c
          ),
          ...relacional,
          miembros: nuevosMiembros,
          miembrosPorEquipo: eqId
            ? { ...state.miembrosPorEquipo, [eqId]: nuevosMiembros }
            : state.miembrosPorEquipo,
          espaciosPorEquipo: eqId
            ? {
                ...state.espaciosPorEquipo,
                [eqId]: {
                  politicaModalidad: state.politicaModalidad,
                  sesionActiva: sesBaseActualizada,
                  sesionesPlanificadas: state.sesionesPlanificadas,
                  tareas: state.tareas,
                  bloqueos: state.bloqueos,
                  objetivos: state.objetivos,
                },
              }
            : state.espaciosPorEquipo,
          sesionActiva: sesBaseActualizada,
          eventos: [evt, ...state.eventos],
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/equipos/miembros',
              actorId,
              statusCode: 201,
              latenciaMs: 11,
              resumenPayload: `Vinculado @${cuentaEncontrada.username} al equipo`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });

        return { ok: true, miembro: nuevoMiembro };
      },

      generarInvitacionEquipo: (emailInvitado) => {
        const now = Date.now();
        const state = get();
        if (!state.politicaModalidad.equipoId) {
          return {
            ok: false,
            error: 'Primero creá un equipo antes de generar enlaces de invitación.',
          };
        }
        const inv = generarInvitacionEquipoLocal({
          equipoId: state.politicaModalidad.equipoId,
          equipoNombre: state.politicaModalidad.nombreEquipo || 'Mi Equipo',
          organizacionNombre: state.politicaModalidad.organizacionNombre || 'Mi Organización',
          creadoPorId: state.sesionAuthActiva?.usuarioId || state.liderId || '',
          emailInvitado,
          nowTs: now,
        });
        set({
          invitacionesEquipo: [inv, ...state.invitacionesEquipo].slice(0, 25),
        });
        return { ok: true, invitacion: inv };
      },

      cerrarSesionAuth: () =>
        set({
          sesionAuthActiva: null,
          toastActivo: null,
        }),

      purgarDatosSensiblesSesion: () => {
        const now = Date.now();
        const virgen = crearEstadoVirgen(now);
        set({
          liderId: '',
          operadorId: '',
          adminId: '',
          empresas: [],
          equipos: [],
          empresaLideres: [],
          empresaMiembros: [],
          equipoLideres: [],
          equipoMiembros: [],
          empresaActivaId: '',
          equipoActivoId: '',
          espaciosPorEquipo: {},
          miembrosPorEquipo: {},
          cuentasRegistradas: [],
          sesionAuthActiva: null,
          invitacionesEquipo: [],
          intentosFallidosLogin: 0,
          ultimoIntentoFallidoTs: 0,
          politicaModalidad: virgen.politicaModalidad,
          sesionActiva: virgen.sesionActiva,
          sesionesPlanificadas: [],
          trazasBackend: [],
          miembros: [],
          tareas: [],
          objetivos: [],
          bloqueos: [],
          eventos: [],
          ledgerInmutable: [],
          notificaciones: [],
          toastActivo: null,
        });
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.removeItem('sitto-workspace-general-v6');
            window.localStorage.removeItem('sitto_active_workspace_scope');
            window.sessionStorage.removeItem('sitto_pending_invite_token');
          } catch {
            // ignore storage errors
          }
        }
      },

      aplicarPlantillaEquipo: (plantillaId, nombreEquipoOpcional) => {
        const plantilla = PLANTILLAS_EQUIPO_SITTO.find((p) => p.id === plantillaId);
        if (!plantilla) return;
        const state = get();
        set({
          politicaModalidad: {
            ...state.politicaModalidad,
            nombreEquipo:
              nombreEquipoOpcional?.trim() || state.politicaModalidad.nombreEquipo,
            tipoEquipo: plantilla.tipoEquipo,
            modalidadPredominante: plantilla.modalidadPredominante,
            horarioNucleoSincrono: plantilla.horarioNucleoSincrono,
            diasMinimosPresenciales: plantilla.diasMinimosPresenciales,
            matrizDiasSemana: { ...plantilla.matrizDiasSemana },
          },
          sesionActiva: {
            ...state.sesionActiva,
            horarioProgramado: plantilla.horarioNucleoSincrono,
            presupuestoAutorizadoGuaranies: plantilla.presupuestoSugeridoGuaranies,
          },
        });
      },

      actualizarMiembroEquipo: (miembroId, patch) => {
        const state = get();
        const miembrosActualizados = state.miembros.map((m) =>
          m.id === miembroId
            ? {
                ...m,
                ...patch,
                iniciales: patch.nombre
                  ? calcularInicialesNombre(patch.nombre)
                  : m.iniciales,
                espacioActualNombre: patch.zonaActual
                  ? patch.espacioActualNombre || ESPACIO_SUGERIDO_POR_ZONA[patch.zonaActual]
                  : m.espacioActualNombre,
              }
            : m,
        );
        const cuentasActualizadas = state.cuentasRegistradas.map((c) =>
          c.idUsuario === miembroId
            ? {
                ...c,
                nombre: patch.nombre?.trim() || c.nombre,
                email: patch.email?.trim().toLowerCase() || c.email,
                rol: patch.rol ?? c.rol,
                telefono: patch.telefono !== undefined ? patch.telefono : c.telefono,
                especialidad: patch.especialidad?.trim() || c.especialidad,
              }
            : c,
        );
        set({
          miembros: miembrosActualizados,
          cuentasRegistradas: cuentasActualizadas,
        });
      },

      eliminarMiembroEquipo: (miembroId) => {
        const state = get();
        if (state.miembros.length <= 1) {
          return { ok: false, error: 'El equipo debe conservar al menos 1 integrante activo.' };
        }
        if (state.sesionAuthActiva?.usuarioId === miembroId) {
          return { ok: false, error: 'No podés eliminar el integrante de la sesión activa.' };
        }
        const restantes = state.miembros.filter((m) => m.id !== miembroId);
        const primerId = restantes[0].id;
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        set({
          miembros: restantes,
          miembrosPorEquipo: eqId
            ? { ...state.miembrosPorEquipo, [eqId]: restantes }
            : state.miembrosPorEquipo,
          equipoLideres: eqId
            ? state.equipoLideres.filter(
                (r) => !(r.equipoId === eqId && r.liderId === miembroId)
              )
            : state.equipoLideres,
          equipoMiembros: eqId
            ? state.equipoMiembros.filter(
                (r) => !(r.equipoId === eqId && r.miembroId === miembroId)
              )
            : state.equipoMiembros,
          cuentasRegistradas: state.cuentasRegistradas.filter((c) => c.idUsuario !== miembroId),
          liderId: state.liderId === miembroId ? primerId : state.liderId,
          operadorId: state.operadorId === miembroId ? primerId : state.operadorId,
          adminId: state.adminId === miembroId ? primerId : state.adminId,
        });
        return { ok: true };
      },

      asignarHorarioYModalidadMiembro: (miembroId, modalidad, horario, dias) => {
        const state = get();
        const miembrosActualizados = aplicarHorarioModalidadAMiembros(
          state.miembros,
          { miembroId },
          modalidad,
          horario,
          dias,
          state.politicaModalidad.matrizDiasSemana,
        );
        set({ miembros: miembrosActualizados });
      },

      aplicarModalidadHorarioPorRol: (rol, modalidad, horario, dias) => {
        const state = get();
        const miembrosActualizados = aplicarHorarioModalidadAMiembros(
          state.miembros,
          { rol },
          modalidad,
          horario,
          dias,
          state.politicaModalidad.matrizDiasSemana,
        );
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        set({
          miembros: miembrosActualizados,
          miembrosPorEquipo: eqId
            ? { ...state.miembrosPorEquipo, [eqId]: miembrosActualizados }
            : state.miembrosPorEquipo,
        });
      },

      crearEmpresaYPrimerEquipo: ({
        organizacionNombre,
        nombreEquipo,
        plantillaId = 'PYME_HIBRIDA',
      }) => {
        const now = Date.now();
        const state = get();
        const orgClean = organizacionNombre.trim();
        const eqClean = nombreEquipo.trim();
        if (orgClean.length < 2 || eqClean.length < 2) {
          return {
            ok: false,
            error: 'Ingresá nombre de Empresa y Equipo (mínimo 2 caracteres).',
          };
        }

        const creadorId =
          state.sesionAuthActiva?.usuarioId || state.liderId || state.adminId;
        const cuentaCreador = state.cuentasRegistradas.find(
          (c) => c.idUsuario === creadorId
        );
        if (!creadorId || !cuentaCreador) {
          return {
            ok: false,
            error: 'Iniciá sesión para crear una nueva Empresa y Equipo.',
          };
        }

        // Guardar snapshot actual si existe equipo activo
        const eqPrevId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const espaciosGuardados: Record<string, WorkspaceEquipoSnapshot> = eqPrevId
          ? {
              ...state.espaciosPorEquipo,
              [eqPrevId]: capturarSnapshotActual(state),
            }
          : { ...state.espaciosPorEquipo };
        const miembrosGuardados: Record<string, MiembroEquipo[]> = eqPrevId
          ? { ...state.miembrosPorEquipo, [eqPrevId]: state.miembros }
          : { ...state.miembrosPorEquipo };

        const plantilla =
          PLANTILLAS_EQUIPO_SITTO.find((p) => p.id === plantillaId) ??
          PLANTILLAS_EQUIPO_SITTO[1];
        const empresaId = `org-${now}-${state.empresas.length + 1}`;
        const equipoId = `eq-${now}-${state.equipos.length + 1}`;

        const politicaNueva: PoliticaModalidadEquipo = {
          id: `pol-${now}`,
          equipoId,
          nombreEquipo: eqClean,
          organizacionNombre: orgClean,
          tipoEquipo: plantilla.tipoEquipo,
          modalidadPredominante: plantilla.modalidadPredominante,
          matrizDiasSemana: { ...plantilla.matrizDiasSemana },
          horarioNucleoSincrono: plantilla.horarioNucleoSincrono,
          exigeObjetivoEnReserva: true,
          diasMinimosPresenciales: plantilla.diasMinimosPresenciales,
        };

        const zonaCreador = cuentaCreador.zonaPreferida ?? 'OFICINA_PROPIA';
        const miembroCreador: MiembroEquipo = {
          id: cuentaCreador.idUsuario,
          nombre: cuentaCreador.nombre,
          username: cuentaCreador.username,
          email: cuentaCreador.email,
          rol: cuentaCreador.rol,
          zonaActual: zonaCreador,
          espacioActualNombre: ESPACIO_SUGERIDO_POR_ZONA[zonaCreador],
          disponible: true,
          checkinSesion: true,
          iniciales: calcularInicialesNombre(cuentaCreador.nombre),
          especialidad: cuentaCreador.especialidad,
          telefono: cuentaCreador.telefono,
          dedicacion: cuentaCreador.dedicacion ?? 'FULL_TIME',
          horarioHabitual:
            cuentaCreador.horarioHabitual || plantilla.horarioNucleoSincrono,
          matrizSemanalPersonal: construirMatrizPersonalPorDefecto(
            plantilla.matrizDiasSemana,
            cuentaCreador.horarioHabitual || plantilla.horarioNucleoSincrono
          ),
        };

        const sesionVirgenNueva: SesionTrabajo = {
          ...crearSesionTrabajoVirgen(now),
          id: `ses-virgen-${now}`,
          equipoId,
          creadorId,
          horarioProgramado: plantilla.horarioNucleoSincrono,
          presupuestoAutorizadoGuaranies: plantilla.presupuestoSugeridoGuaranies,
          participantes: [
            {
              usuarioId: creadorId,
              rolEnSesion: 'ORGANIZADOR',
              modoAsistencia:
                zonaCreador === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
              estadoConfirmacion: 'CONFIRMADO',
              checkinValidado: true,
            },
          ],
        };

        let relacional = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (relacional.equipos.length === 0 && state.politicaModalidad.equipoId) {
          relacional = sincronizarEstadoRelacionalDesdeEquipoActual({
            estadoActual: relacional,
            politica: state.politicaModalidad,
            miembros: state.miembros,
            liderId: state.liderId,
            organizacionId: state.empresaActivaId || undefined,
            nowTs: now,
          });
        }
        relacional = registrarEmpresaYEquipoEnEstructura({
          estadoActual: relacional,
          empresaId,
          empresaNombre: orgClean,
          tipoEmpresa: plantilla.tipoEquipo,
          equipoId,
          equipoNombre: eqClean,
          creadorId,
          liderIds: [creadorId],
          miembrosVinculados: [],
          nowTs: now,
        });

        espaciosGuardados[equipoId] = {
          politicaModalidad: politicaNueva,
          sesionActiva: sesionVirgenNueva,
          sesionesPlanificadas: [],
          tareas: [],
          bloqueos: [],
          objetivos: [],
        };
        miembrosGuardados[equipoId] = [miembroCreador];

        set({
          ...relacional,
          empresaActivaId: empresaId,
          equipoActivoId: equipoId,
          espaciosPorEquipo: espaciosGuardados,
          miembrosPorEquipo: miembrosGuardados,
          politicaModalidad: politicaNueva,
          sesionActiva: sesionVirgenNueva,
          sesionesPlanificadas: [],
          tareas: [],
          objetivos: [],
          bloqueos: [],
          miembros: [miembroCreador],
          sesionAuthActiva: state.sesionAuthActiva
            ? {
                ...state.sesionAuthActiva,
                organizacionId: empresaId,
                equipoId,
              }
            : state.sesionAuthActiva,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/empresas',
              actorId: creadorId,
              statusCode: 201,
              latenciaMs: 19,
              resumenPayload: `Empresa "${orgClean}" + Equipo "${eqClean}" (1:N)`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });

        return { ok: true, empresaId, equipoId };
      },

      crearEquipoAdicionalEnEmpresa: ({
        empresaId,
        nombreEquipo,
        plantillaId = 'PYME_HIBRIDA',
        liderIds = [],
        miembroIds = [],
        cambiarAEquipo = true,
      }) => {
        const now = Date.now();
        const state = get();
        let relacional = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (relacional.equipos.length === 0 && state.politicaModalidad.equipoId) {
          relacional = sincronizarEstadoRelacionalDesdeEquipoActual({
            estadoActual: relacional,
            politica: state.politicaModalidad,
            miembros: state.miembros,
            liderId: state.liderId,
            organizacionId: state.empresaActivaId || undefined,
            nowTs: now,
          });
        }

        const empresa = relacional.empresas.find((e) => e.id === empresaId);
        if (!empresa) {
          return {
            ok: false,
            error: 'Seleccioná una empresa válida para crear este equipo.',
          };
        }
        const eqClean = nombreEquipo.trim();
        if (eqClean.length < 2) {
          return {
            ok: false,
            error: 'Ingresá un nombre de equipo válido.',
          };
        }

        const creadorId =
          state.sesionAuthActiva?.usuarioId || state.liderId || state.adminId;
        const plantilla =
          PLANTILLAS_EQUIPO_SITTO.find((p) => p.id === plantillaId) ??
          PLANTILLAS_EQUIPO_SITTO[1];
        const equipoId = `eq-${now}-${relacional.equipos.length + 1}`;

        const resEst = crearEquipoEnEmpresa({
          estadoActual: relacional,
          empresaId,
          equipoId,
          nombreEquipo: eqClean,
          tipoEquipo: plantilla.tipoEquipo,
          creadorId,
          liderIds,
          miembroIds,
          nowTs: now,
        });
        if (!resEst.ok || !resEst.estado) {
          return { ok: false, error: resEst.error || 'No se pudo crear el equipo.' };
        }
        relacional = resEst.estado;

        const politicaNueva: PoliticaModalidadEquipo = {
          id: `pol-${now}`,
          equipoId,
          nombreEquipo: eqClean,
          organizacionNombre: empresa.nombre,
          tipoEquipo: plantilla.tipoEquipo,
          modalidadPredominante: plantilla.modalidadPredominante,
          matrizDiasSemana: { ...plantilla.matrizDiasSemana },
          horarioNucleoSincrono: plantilla.horarioNucleoSincrono,
          exigeObjetivoEnReserva: true,
          diasMinimosPresenciales: plantilla.diasMinimosPresenciales,
        };

        const idsInvolucrados = Array.from(
          new Set([creadorId, ...liderIds, ...miembroIds].filter(Boolean))
        );
        const miembrosNuevos: MiembroEquipo[] = [];
        for (const uid of idsInvolucrados) {
          const cuenta = state.cuentasRegistradas.find((c) => c.idUsuario === uid);
          if (!cuenta) continue;
          const inc = incorporarCuentaRegistradaAEquipo({
            cuenta,
            politica: politicaNueva,
            miembrosExistentes: miembrosNuevos,
          });
          if (inc.ok && inc.miembro) {
            miembrosNuevos.push(inc.miembro);
          }
        }

        const sesionVirgenNueva: SesionTrabajo = {
          ...crearSesionTrabajoVirgen(now),
          id: `ses-virgen-${now}`,
          equipoId,
          creadorId,
          horarioProgramado: plantilla.horarioNucleoSincrono,
          presupuestoAutorizadoGuaranies: plantilla.presupuestoSugeridoGuaranies,
          participantes: miembrosNuevos.map((m) => ({
            usuarioId: m.id,
            rolEnSesion:
              m.rol === 'LIDER_EQUIPO' || m.id === creadorId
                ? 'ORGANIZADOR'
                : 'REQUERIDO',
            modoAsistencia:
              m.zonaActual === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
            estadoConfirmacion: m.id === creadorId ? 'CONFIRMADO' : 'PENDIENTE',
            checkinValidado: m.checkinSesion,
          })),
        };

        const eqPrevId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const espaciosGuardados: Record<string, WorkspaceEquipoSnapshot> = eqPrevId
          ? {
              ...state.espaciosPorEquipo,
              [eqPrevId]: capturarSnapshotActual(state),
            }
          : { ...state.espaciosPorEquipo };
        const miembrosGuardados: Record<string, MiembroEquipo[]> = eqPrevId
          ? { ...state.miembrosPorEquipo, [eqPrevId]: state.miembros }
          : { ...state.miembrosPorEquipo };

        espaciosGuardados[equipoId] = {
          politicaModalidad: politicaNueva,
          sesionActiva: sesionVirgenNueva,
          sesionesPlanificadas: [],
          tareas: [],
          bloqueos: [],
          objetivos: [],
        };
        miembrosGuardados[equipoId] = miembrosNuevos;

        set({
          ...relacional,
          espaciosPorEquipo: espaciosGuardados,
          miembrosPorEquipo: miembrosGuardados,
          ...(cambiarAEquipo
            ? {
                empresaActivaId: empresaId,
                equipoActivoId: equipoId,
                politicaModalidad: politicaNueva,
                sesionActiva: sesionVirgenNueva,
                sesionesPlanificadas: [],
                tareas: [],
                objetivos: [],
                bloqueos: [],
                miembros: miembrosNuevos,
                sesionAuthActiva: state.sesionAuthActiva
                  ? {
                      ...state.sesionAuthActiva,
                      organizacionId: empresaId,
                      equipoId,
                    }
                  : state.sesionAuthActiva,
              }
            : {}),
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: `/api/v1/empresas/${empresaId}/equipos`,
              actorId: creadorId,
              statusCode: 201,
              latenciaMs: 16,
              resumenPayload: `Nuevo equipo "${eqClean}" en "${empresa.nombre}"`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });

        return { ok: true, equipoId };
      },

      vincularCuentaAEquipoYEmpresa: ({
        identificador,
        equipoId,
        rolVinculo,
        zonaActual,
        horarioHabitual,
      }) => {
        const now = Date.now();
        const state = get();
        const targetEqId =
          equipoId || state.equipoActivoId || state.politicaModalidad.equipoId;
        if (!targetEqId) {
          return { ok: false, error: 'Seleccioná un Equipo destino.' };
        }
        const cuenta = buscarCuentaRegistradaPorIdentificador(
          identificador,
          state.cuentasRegistradas
        );
        if (!cuenta) {
          return {
            ok: false,
            error:
              'No encontramos ninguna cuenta Sitto registrada con ese @usuario o correo.',
          };
        }

        let relacional = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (relacional.equipos.length === 0 && state.politicaModalidad.equipoId) {
          relacional = sincronizarEstadoRelacionalDesdeEquipoActual({
            estadoActual: relacional,
            politica: state.politicaModalidad,
            miembros: state.miembros,
            liderId: state.liderId,
            organizacionId: state.empresaActivaId || undefined,
            nowTs: now,
          });
        }

        const resVinc = vincularUsuarioAEquipoRelacional({
          estadoActual: relacional,
          equipoId: targetEqId,
          usuarioId: cuenta.idUsuario,
          rolVinculo,
          zonaPreferida: zonaActual,
          horarioHabitual,
          nowTs: now,
        });
        if (!resVinc.ok || !resVinc.estado) {
          return {
            ok: false,
            error: resVinc.error || 'No se pudo vincular la cuenta al equipo.',
          };
        }
        relacional = resVinc.estado;

        const esEquipoActivo =
          targetEqId === (state.equipoActivoId || state.politicaModalidad.equipoId);
        const snapTarget = esEquipoActivo
          ? capturarSnapshotActual(state)
          : state.espaciosPorEquipo[targetEqId];

        const miembrosPrevTarget = esEquipoActivo
          ? state.miembros
          : state.miembrosPorEquipo[targetEqId] ?? [];

        const targetEqObj = relacional.equipos.find((eq) => eq.id === targetEqId);
        const targetEmpObj = targetEqObj
          ? relacional.empresas.find((emp) => emp.id === targetEqObj.empresaId)
          : undefined;
        const virgenBase = crearEstadoVirgen(now);
        const politicaFallback: PoliticaModalidadEquipo = snapTarget?.politicaModalidad ?? {
          ...virgenBase.politicaModalidad,
          equipoId: targetEqId,
          nombreEquipo: targetEqObj?.nombre || 'Equipo',
          organizacionNombre: targetEmpObj?.nombre || '',
          tipoEquipo: targetEqObj?.tipoEquipo || 'EMPRESA',
        };

        let miembrosTarget = miembrosPrevTarget;
        let sesionTarget = snapTarget?.sesionActiva;
        if (!miembrosPrevTarget.some((m) => m.id === cuenta.idUsuario)) {
          const inc = incorporarCuentaRegistradaAEquipo({
            cuenta,
            politica: politicaFallback,
            zonaActual,
            horarioHabitual,
            miembrosExistentes: miembrosPrevTarget,
          });
          if (inc.ok && inc.miembro) {
            const miembroConRol: MiembroEquipo = {
              ...inc.miembro,
              rol:
                rolVinculo === 'LIDER'
                  ? cuenta.rol === 'ADMIN_CORP'
                    ? 'ADMIN_CORP'
                    : 'LIDER_EQUIPO'
                  : 'COLABORADOR',
            };
            miembrosTarget = [...miembrosPrevTarget, miembroConRol];
            if (sesionTarget) {
              sesionTarget = {
                ...sesionTarget,
                participantes: [
                  ...(sesionTarget.participantes || []),
                  {
                    usuarioId: miembroConRol.id,
                    rolEnSesion:
                      rolVinculo === 'LIDER' ? 'ORGANIZADOR' : 'REQUERIDO',
                    modoAsistencia:
                      miembroConRol.zonaActual === 'HOME'
                        ? 'REMOTO_SINCRONO'
                        : 'PRESENCIAL_SITIO',
                    estadoConfirmacion: 'PENDIENTE',
                    checkinValidado: false,
                  },
                ],
              };
            }
          }
        } else {
          miembrosTarget = hidratarMiembrosDeEquipoDesdeRelaciones({
            equipoId: targetEqId,
            miembrosBase: miembrosPrevTarget,
            relacional,
            politica: politicaFallback,
            cuentasRegistradas: state.cuentasRegistradas,
          });
        }

        const actorId =
          state.sesionAuthActiva?.usuarioId || state.liderId || state.adminId;
        set({
          ...relacional,
          miembrosPorEquipo: {
            ...state.miembrosPorEquipo,
            [targetEqId]: miembrosTarget,
          },
          espaciosPorEquipo: snapTarget
            ? {
                ...state.espaciosPorEquipo,
                [targetEqId]: {
                  ...snapTarget,
                  sesionActiva: sesionTarget ?? snapTarget.sesionActiva,
                },
              }
            : state.espaciosPorEquipo,
          ...(esEquipoActivo
            ? {
                miembros: miembrosTarget,
                ...(sesionTarget ? { sesionActiva: sesionTarget } : {}),
              }
            : {}),
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: `/api/v1/equipos/${targetEqId}/vinculos`,
              actorId,
              statusCode: 201,
              latenciaMs: 12,
              resumenPayload: `Vínculo ${rolVinculo} para @${cuenta.username} en ${targetEqId}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });

        return { ok: true };
      },

      cambiarRolVinculoEquipo: ({ equipoId, usuarioId, nuevoRolVinculo }) => {
        const now = Date.now();
        const state = get();
        let relacional: EstadoRelacionalOrganizacion = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (relacional.equipos.length === 0 && state.politicaModalidad.equipoId) {
          relacional = sincronizarEstadoRelacionalDesdeEquipoActual({
            estadoActual: relacional,
            politica: state.politicaModalidad,
            miembros: state.miembros,
            liderId: state.liderId,
            organizacionId: state.empresaActivaId || undefined,
            nowTs: now,
          });
        }

        const res = cambiarRolVinculoEnEquipoRelacional({
          estadoActual: relacional,
          equipoId,
          usuarioId,
          nuevoRolVinculo,
          nowTs: now,
        });
        if (!res.ok || !res.estado) {
          return { ok: false, error: res.error || 'No se pudo cambiar el vínculo.' };
        }
        const nuevoRel = res.estado;
        const esActivo = equipoId === (state.equipoActivoId || state.politicaModalidad.equipoId);
        const snap = esActivo ? capturarSnapshotActual(state) : state.espaciosPorEquipo[equipoId];
        const miembrosBase = esActivo ? state.miembros : state.miembrosPorEquipo[equipoId] ?? [];
        const miembrosActualizados = hidratarMiembrosDeEquipoDesdeRelaciones({
          equipoId,
          miembrosBase,
          relacional: nuevoRel,
          politica: snap?.politicaModalidad ?? state.politicaModalidad,
          cuentasRegistradas: state.cuentasRegistradas,
        });

        const afectaUsuarioActual =
          esActivo && state.sesionAuthActiva?.usuarioId === usuarioId;
        const cuentaActual = state.cuentasRegistradas.find(
          (c) => c.idUsuario === usuarioId
        );
        const resRol = afectaUsuarioActual
          ? resolverRolUsuarioEnEquipo({
              usuarioId,
              equipoId,
              estado: nuevoRel,
              rolBaseCuenta: cuentaActual?.rol ?? state.sesionAuthActiva?.rol,
            })
          : null;

        const actorId =
          state.sesionAuthActiva?.usuarioId || state.liderId || state.adminId;
        set({
          ...nuevoRel,
          miembrosPorEquipo: {
            ...state.miembrosPorEquipo,
            [equipoId]: miembrosActualizados,
          },
          ...(esActivo ? { miembros: miembrosActualizados } : {}),
          ...(afectaUsuarioActual && resRol && state.sesionAuthActiva
            ? {
                rolActivo: resRol.rolEfectivo,
                vista: vistaPermitidaParaRol(resRol.rolEfectivo, state.vista),
                sesionAuthActiva: {
                  ...state.sesionAuthActiva,
                  rol: resRol.rolEfectivo,
                },
              }
            : {}),
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'PATCH',
              endpoint: `/api/v1/equipos/${equipoId}/vinculos/${usuarioId}`,
              actorId,
              statusCode: 200,
              latenciaMs: 11,
              resumenPayload: `Rol contextual en ${equipoId} actualizado a ${nuevoRolVinculo}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      desvincularUsuarioDeEquipo: ({ equipoId, usuarioId }) => {
        const now = Date.now();
        const state = get();
        let relacional: EstadoRelacionalOrganizacion = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (relacional.equipos.length === 0 && state.politicaModalidad.equipoId) {
          relacional = sincronizarEstadoRelacionalDesdeEquipoActual({
            estadoActual: relacional,
            politica: state.politicaModalidad,
            miembros: state.miembros,
            liderId: state.liderId,
            organizacionId: state.empresaActivaId || undefined,
            nowTs: now,
          });
        }

        const res = desvincularUsuarioDeEquipoRelacional({
          estadoActual: relacional,
          equipoId,
          usuarioId,
        });
        if (!res.ok || !res.estado) {
          return { ok: false, error: res.error || 'No se pudo desvincular.' };
        }
        const nuevoRel = res.estado;
        const esActivo = equipoId === (state.equipoActivoId || state.politicaModalidad.equipoId);
        const miembrosBase = esActivo ? state.miembros : state.miembrosPorEquipo[equipoId] ?? [];
        const miembrosFiltrados = miembrosBase.filter((m) => m.id !== usuarioId);
        const actorId =
          state.sesionAuthActiva?.usuarioId || state.liderId || state.adminId;

        set({
          ...nuevoRel,
          miembrosPorEquipo: {
            ...state.miembrosPorEquipo,
            [equipoId]: miembrosFiltrados,
          },
          ...(esActivo ? { miembros: miembrosFiltrados } : {}),
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'DELETE',
              endpoint: `/api/v1/equipos/${equipoId}/vinculos/${usuarioId}`,
              actorId,
              statusCode: 200,
              latenciaMs: 10,
              resumenPayload: `Usuario ${usuarioId} desvinculado de ${equipoId}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      seleccionarEquipoActivo: (equipoId) => {
        const state = get();
        const now = Date.now();
        let relacional: EstadoRelacionalOrganizacion = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (relacional.equipos.length === 0 && state.politicaModalidad.equipoId) {
          relacional = sincronizarEstadoRelacionalDesdeEquipoActual({
            estadoActual: relacional,
            politica: state.politicaModalidad,
            miembros: state.miembros,
            liderId: state.liderId,
            organizacionId: state.empresaActivaId || undefined,
            nowTs: now,
          });
        }

        const targetEq = relacional.equipos.find((e) => e.id === equipoId);
        if (!targetEq) {
          return { ok: false, error: 'Equipo no encontrado.' };
        }

        if (state.sesionAuthActiva) {
          const acceso = obtenerEmpresasYEquiposDeUsuario(
            state.sesionAuthActiva.usuarioId,
            relacional
          );
          if (!acceso.equipos.some((e) => e.id === equipoId)) {
            return {
              ok: false,
              error: 'No tenés pertenencia asignada en ese Equipo.',
            };
          }
        }

        const eqPrevId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const espaciosGuardados: Record<string, WorkspaceEquipoSnapshot> = eqPrevId
          ? {
              ...state.espaciosPorEquipo,
              [eqPrevId]: capturarSnapshotActual(state),
            }
          : { ...state.espaciosPorEquipo };
        const miembrosGuardados: Record<string, MiembroEquipo[]> = eqPrevId
          ? { ...state.miembrosPorEquipo, [eqPrevId]: state.miembros }
          : { ...state.miembrosPorEquipo };

        const snapTarget = espaciosGuardados[equipoId];
        const virgen = crearEstadoVirgen(now);
        const empresaTarget = relacional.empresas.find(
          (emp) => emp.id === targetEq.empresaId
        );
        const politicaTarget: PoliticaModalidadEquipo = snapTarget?.politicaModalidad ?? {
          ...virgen.politicaModalidad,
          equipoId: targetEq.id,
          nombreEquipo: targetEq.nombre,
          organizacionNombre: empresaTarget?.nombre || '',
          tipoEquipo: targetEq.tipoEquipo,
        };
        const miembrosTarget = hidratarMiembrosDeEquipoDesdeRelaciones({
          equipoId: targetEq.id,
          miembrosBase: miembrosGuardados[equipoId] ?? [],
          relacional,
          politica: politicaTarget,
          cuentasRegistradas: state.cuentasRegistradas,
        });

        const usuarioActualId = state.sesionAuthActiva?.usuarioId;
        const cuentaActual = usuarioActualId
          ? state.cuentasRegistradas.find((c) => c.idUsuario === usuarioActualId)
          : undefined;
        const resRol = usuarioActualId
          ? resolverRolUsuarioEnEquipo({
              usuarioId: usuarioActualId,
              equipoId: targetEq.id,
              estado: relacional,
              rolBaseCuenta: cuentaActual?.rol ?? state.sesionAuthActiva?.rol,
            })
          : null;

        const rolEfectivo: RolOperativo =
          resRol?.rolEfectivo ??
          state.sesionAuthActiva?.rol ??
          state.rolActivo;
        const vistaEfectiva = vistaPermitidaEnContexto(
          {
            rolActivo: rolEfectivo,
            sesionAuthActiva: state.sesionAuthActiva
              ? {
                  ...state.sesionAuthActiva,
                  organizacionId: targetEq.empresaId,
                  equipoId: targetEq.id,
                  rol: rolEfectivo,
                }
              : null,
            cuentasRegistradas: state.cuentasRegistradas,
            empresaActivaId: targetEq.empresaId,
            equipoActivoId: targetEq.id,
            politicaModalidad: politicaTarget,
            ...relacional,
          },
          state.vista
        );
        const primerLiderTarget =
          relacional.equipoLideres.find((r) => r.equipoId === targetEq.id)?.liderId ||
          miembrosTarget.find(
            (m) => m.rol === 'LIDER_EQUIPO' || m.rol === 'ADMIN_CORP'
          )?.id ||
          state.liderId;
        const primerColabTarget =
          miembrosTarget.find((m) => m.rol === 'COLABORADOR')?.id ||
          miembrosTarget[0]?.id ||
          '';

        const rolNombreCorto =
          rolEfectivo === 'LIDER_EQUIPO'
            ? 'Líder'
            : rolEfectivo === 'ADMIN_CORP'
              ? 'Admin'
              : 'Miembro';

        set({
          ...relacional,
          espaciosPorEquipo: espaciosGuardados,
          miembrosPorEquipo: {
            ...miembrosGuardados,
            [targetEq.id]: miembrosTarget,
          },
          empresaActivaId: targetEq.empresaId,
          equipoActivoId: targetEq.id,
          politicaModalidad: politicaTarget,
          sesionActiva: snapTarget?.sesionActiva ?? {
            ...virgen.sesionActiva,
            equipoId: targetEq.id,
          },
          sesionesPlanificadas: snapTarget?.sesionesPlanificadas ?? [],
          tareas: snapTarget?.tareas ?? [],
          objetivos: snapTarget?.objetivos ?? [],
          bloqueos: snapTarget?.bloqueos ?? [],
          miembros: miembrosTarget,
          rolActivo: rolEfectivo,
          vista: vistaEfectiva,
          liderId:
            rolEfectivo === 'LIDER_EQUIPO' && usuarioActualId
              ? usuarioActualId
              : primerLiderTarget,
          operadorId:
            rolEfectivo === 'COLABORADOR' && usuarioActualId
              ? usuarioActualId
              : primerColabTarget,
          adminId:
            rolEfectivo === 'ADMIN_CORP' && usuarioActualId
              ? usuarioActualId
              : state.adminId,
          sesionAuthActiva: state.sesionAuthActiva
            ? {
                ...state.sesionAuthActiva,
                organizacionId: targetEq.empresaId,
                equipoId: targetEq.id,
                rol: rolEfectivo,
              }
            : state.sesionAuthActiva,
          toastActivo: {
            id: `toast-ctx-${now}`,
            ts: now,
            nivel: 'INFO_TINTA',
            titulo: `${targetEq.nombre}${empresaTarget ? ` · ${empresaTarget.nombre}` : ''}`,
            mensaje: `Contexto activo como ${rolNombreCorto}`,
            destinatario: 'TODOS',
            vistaDestino: vistaEfectiva,
            accionEtiqueta: 'Ver espacio',
            leida: true,
          },
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/auth/switch-context',
              actorId: usuarioActualId || 'sistema',
              statusCode: 200,
              latenciaMs: 9,
              resumenPayload: `Cambio dinámico a ${targetEq.nombre} (${rolEfectivo})`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });

        return { ok: true };
      },

      actualizarMisAjustesSesion: (params) => {
        const now = Date.now();
        const state = get();
        const actorId =
          params.usuarioId ||
          state.sesionAuthActiva?.usuarioId ||
          state.operadorId;

        if (
          state.sesionAuthActiva &&
          state.sesionAuthActiva.rol === 'COLABORADOR' &&
          actorId !== state.sesionAuthActiva.usuarioId
        ) {
          return {
            ok: false,
            error: 'Solo podés modificar tus propios ajustes de sesión.',
          };
        }

        const miembro = state.miembros.find((m) => m.id === actorId);
        if (!miembro) {
          return {
            ok: false,
            error: 'Tu cuenta aún no figura vinculada a este equipo.',
          };
        }

        let nuevaZona: ModalidadUbicacion =
          params.zonaActual ?? miembro.zonaActual;
        if (!params.zonaActual && params.modoAsistencia) {
          if (params.modoAsistencia === 'REMOTO_SINCRONO') {
            nuevaZona = 'HOME';
          } else if (nuevaZona === 'HOME') {
            nuevaZona = 'OFICINA_PROPIA';
          }
        }

        const modoFinal: 'PRESENCIAL_SITIO' | 'REMOTO_SINCRONO' =
          params.modoAsistencia ??
          (nuevaZona === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO');

        const espacioFinal =
          params.espacioActualNombre?.trim() ||
          (params.zonaActual && params.zonaActual !== miembro.zonaActual
            ? ZONAS[nuevaZona].espaciosSugeridos[0]
            : miembro.espacioActualNombre);

        const horarioFinal =
          params.horarioHabitual !== undefined
            ? params.horarioHabitual.trim() || miembro.horarioHabitual
            : miembro.horarioHabitual;

        const matrizFinal =
          params.matrizSemanalPersonal ?? miembro.matrizSemanalPersonal;

        const sesBase = state.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;
        const partExistente = sesBase.participantes.find(
          (p) => p.usuarioId === actorId
        );
        const confirmacionFinal =
          params.estadoConfirmacion ??
          partExistente?.estadoConfirmacion ??
          'CONFIRMADO';

        const nuevosParticipantes = partExistente
          ? sesBase.participantes.map((p) =>
              p.usuarioId === actorId
                ? {
                    ...p,
                    modoAsistencia: modoFinal,
                    estadoConfirmacion: confirmacionFinal,
                  }
                : p
            )
          : [
              ...sesBase.participantes,
              {
                usuarioId: actorId,
                rolEnSesion:
                  miembro.rol === 'LIDER_EQUIPO'
                    ? ('ORGANIZADOR' as const)
                    : ('REQUERIDO' as const),
                modoAsistencia: modoFinal,
                estadoConfirmacion: confirmacionFinal,
                checkinValidado: miembro.checkinSesion,
              },
            ];

        const sesionActualizada: SesionTrabajo = {
          ...sesBase,
          participantes: nuevosParticipantes,
        };

        const miembrosActualizados = state.miembros.map((m) =>
          m.id === actorId
            ? {
                ...m,
                zonaActual: nuevaZona,
                espacioActualNombre: espacioFinal,
                horarioHabitual: horarioFinal,
                matrizSemanalPersonal: matrizFinal,
              }
            : m
        );

        const cuentasActualizadas = state.cuentasRegistradas.map((c) =>
          c.idUsuario === actorId
            ? {
                ...c,
                zonaPreferida: nuevaZona,
                horarioHabitual: horarioFinal,
              }
            : c
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId,
          categoria: 'MODALIDAD',
          zona: nuevaZona,
          texto: `${miembro.nombre} ajustó su sesión (${confirmacionFinal} · ${ZONAS[nuevaZona].corto}${horarioFinal ? ` · ${horarioFinal}` : ''})`,
        };

        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        set({
          miembros: miembrosActualizados,
          cuentasRegistradas: cuentasActualizadas,
          sesionActiva: sesionActualizada,
          sesionesPlanificadas: state.sesionesPlanificadas.map((s) =>
            s.id === sesionActualizada.id ? sesionActualizada : s
          ),
          miembrosPorEquipo: eqId
            ? { ...state.miembrosPorEquipo, [eqId]: miembrosActualizados }
            : state.miembrosPorEquipo,
          espaciosPorEquipo: eqId
            ? {
                ...state.espaciosPorEquipo,
                [eqId]: {
                  politicaModalidad: state.politicaModalidad,
                  sesionActiva: sesionActualizada,
                  sesionesPlanificadas: state.sesionesPlanificadas.map((s) =>
                    s.id === sesionActualizada.id ? sesionActualizada : s
                  ),
                  tareas: state.tareas,
                  bloqueos: state.bloqueos,
                  objetivos: state.objetivos,
                },
              }
            : state.espaciosPorEquipo,
          eventos: [evt, ...state.eventos],
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'PATCH',
              endpoint: '/api/v1/sesiones/mis-ajustes',
              actorId,
              statusCode: 200,
              latenciaMs: 10,
              resumenPayload: `${confirmacionFinal} · ${modoFinal} · ${ZONAS[nuevaZona].corto}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });

        return { ok: true };
      },

      agregarMiembroEquipo: (payload) => {
        const identificador = payload.email.trim();
        if (!identificador) {
          return {
            ok: false,
            error: 'Ingresá el @usuario único o correo electrónico registrado del integrante.',
          };
        }
        return get().agregarMiembroPorIdentificador({
          identificador,
          zonaActual: payload.zonaActual,
          horarioHabitual: payload.horarioHabitual,
        });
      },

      cambiarRolMiembro: (miembroId, nuevoRol) => {
        const now = Date.now();
        const state = get();
        const miembro = state.miembros.find((m) => m.id === miembroId);
        if (!miembro) return;

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.adminId,
          categoria: 'SESION',
          zona: miembro.zonaActual,
          texto: `Actualizó rol de ${miembro.nombre} a ${nuevoRol}`,
        };

        const miembrosRolActualizado = state.miembros.map((m) =>
          m.id === miembroId ? { ...m, rol: nuevoRol } : m
        );
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        let relacional = {
          empresas: state.empresas,
          equipos: state.equipos,
          empresaLideres: state.empresaLideres,
          empresaMiembros: state.empresaMiembros,
          equipoLideres: state.equipoLideres,
          equipoMiembros: state.equipoMiembros,
        };
        if (eqId && relacional.equipos.length > 0) {
          const v = vincularUsuarioAEquipoRelacional({
            estadoActual: relacional,
            equipoId: eqId,
            usuarioId: miembroId,
            rolVinculo:
              nuevoRol === 'LIDER_EQUIPO' || nuevoRol === 'ADMIN_CORP'
                ? 'LIDER'
                : 'MIEMBRO',
            zonaPreferida: miembro.zonaActual,
            horarioHabitual: miembro.horarioHabitual,
            nowTs: now,
          });
          if (v.ok && v.estado) relacional = v.estado;
        }
        set({
          ...relacional,
          miembros: miembrosRolActualizado,
          miembrosPorEquipo: eqId
            ? { ...state.miembrosPorEquipo, [eqId]: miembrosRolActualizado }
            : state.miembrosPorEquipo,
          eventos: [evt, ...state.eventos],
        });
      },

      cambiarEstadoSesion: (nuevoEstado, notaCierre) => {
        const now = Date.now();
        const state = get();
        const actorSesion = resolverActorActual(state);
        if (actorSesion.actorRol === 'COLABORADOR') {
          return {
            ok: false,
            error:
              'Un miembro no puede editar ni cambiar el estado de la sesión; solo puede observarla.',
          };
        }
        const sesBase = state.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;
        const validacion = validarTransicionSesion(
          sesBase,
          nuevoEstado,
          Boolean(state.politicaModalidad?.exigeObjetivoEnReserva)
        );
        if (!validacion.ok) {
          return { ok: false, error: validacion.error };
        }

        const actor =
          state.miembros.find((m) => m.id === state.liderId)?.nombre ||
          'Liderazgo';

        const etiqueta =
          nuevoEstado === 'ACTIVA'
            ? 'Sesión Activa en curso'
            : nuevoEstado === 'PAUSA'
            ? 'Pausa sincronizada del equipo'
            : nuevoEstado === 'CERRADA'
            ? 'Sesión finalizada'
            : 'Sesión planificada';

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'SESION',
          zona: sesBase.modalidadUbicacion || 'COWORKING',
          texto: `${actor} actualizó el estado de la sesión a: ${etiqueta}`,
        };

        set({
          sesionActiva: {
            ...sesBase,
            estadoSesion: nuevoEstado,
            notaCierreResultados:
              notaCierre ?? sesBase.notaCierreResultados,
          },
          eventos: [evt, ...state.eventos],
        });

        return { ok: true };
      },

      iniciarNuevaSesion: (parcial) => {
        const now = Date.now();
        const state = get();
        if (resolverActorActual(state).actorRol === 'COLABORADOR') {
          return;
        }
        const sesBase = state.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;
        const modalidad =
          parcial?.modalidadUbicacion ||
          sesBase.modalidadUbicacion ||
          'COWORKING';

        const nuevaSesion: SesionTrabajo = {
          ...sesBase,
          ...parcial,
          id: `ses-${now}`,
          estadoSesion: parcial?.estadoSesion ?? 'ACTIVA',
          modalidadUbicacion: modalidad,
          fecha: new Date(now).toISOString().slice(0, 10),
          pulsosCalidad: [],
          notaCierreResultados: undefined,
          participantes: state.miembros.map((m) => ({
            usuarioId: m.id,
            rolEnSesion: m.rol === 'LIDER_EQUIPO' ? 'ORGANIZADOR' : 'REQUERIDO',
            modoAsistencia:
              m.zonaActual === 'HOME'
                ? 'REMOTO_SINCRONO'
                : 'PRESENCIAL_SITIO',
            estadoConfirmacion: m.checkinSesion ? 'CONFIRMADO' : 'PENDIENTE',
            checkinValidado: m.checkinSesion,
            checkinHora: m.checkinSesion ? hhmm(now) : undefined,
          })),
        };

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'SESION',
          zona: modalidad,
          texto: `Inició nueva sesión: "${nuevaSesion.tituloSesion}"`,
        };

        set({
          sesionActiva: nuevaSesion,
          eventos: [evt, ...state.eventos],
        });
      },

      actualizarSesionActiva: (parcial) => {
        const now = Date.now();
        const state = get();
        if (resolverActorActual(state).actorRol === 'COLABORADOR') {
          return;
        }
        const sesBase = state.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;
        const nuevaSesion = {
          ...sesBase,
          ...parcial,
          modalidadUbicacion:
            parcial.modalidadUbicacion ||
            sesBase.modalidadUbicacion ||
            'COWORKING',
        };
        const zonaCorto =
          ZONAS[nuevaSesion.modalidadUbicacion]?.corto || 'Sede';

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'SESION',
          zona: nuevaSesion.modalidadUbicacion,
          texto: `Actualizó la sesión activa: "${nuevaSesion.tituloSesion}" (${zonaCorto})`,
        };

        set({
          sesionActiva: nuevaSesion,
          eventos: [evt, ...state.eventos],
        });
      },

      actualizarDiaMatrizModalidad: (dia, modalidad) => {
        const now = Date.now();
        const state = get();
        const nuevaPolitica: PoliticaModalidadEquipo = {
          ...state.politicaModalidad,
          matrizDiasSemana: {
            ...state.politicaModalidad.matrizDiasSemana,
            [dia]: modalidad,
          },
        };

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'MODALIDAD',
          zona: modalidad,
          texto: `Configuró ${dia} en modalidad ${ZONAS[modalidad].nombre}`,
        };

        set({
          politicaModalidad: nuevaPolitica,
          eventos: [evt, ...state.eventos],
        });
      },

      actualizarPoliticaEquipo: (parcial) => {
        const now = Date.now();
        const state = get();
        const actualizado: PoliticaModalidadEquipo = {
          ...state.politicaModalidad,
          ...parcial,
          diasMinimosPresenciales:
            parcial.diasMinimosPresenciales !== undefined
              ? validarMinimoDiasPresenciales(parcial.diasMinimosPresenciales)
              : state.politicaModalidad.diasMinimosPresenciales,
        };

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'MODALIDAD',
          zona: state.sesionActiva?.modalidadUbicacion || 'COWORKING',
          texto: `Actualizó política de equipo (${actualizado.nombreEquipo} · mín. ${actualizado.diasMinimosPresenciales} días presenciales)`,
        };

        set({
          politicaModalidad: actualizado,
          eventos: [evt, ...state.eventos],
        });
      },

      toggleCheckinParticipante: (usuarioId) => {
        const now = Date.now();
        const state = get();
        const miembro = state.miembros.find((m) => m.id === usuarioId);
        if (!miembro) return;

        const existe = state.sesionActiva.participantes.find(
          (p) => p.usuarioId === usuarioId
        );
        const nuevoCheckin = existe ? !existe.checkinValidado : true;

        const nuevosParticipantes = existe
          ? state.sesionActiva.participantes.map((p) =>
              p.usuarioId === usuarioId
                ? {
                    ...p,
                    checkinValidado: nuevoCheckin,
                    estadoConfirmacion: 'CONFIRMADO' as const,
                    checkinHora: nuevoCheckin ? hhmm(now) : undefined,
                  }
                : p
            )
          : [
              ...state.sesionActiva.participantes,
              {
                usuarioId,
                rolEnSesion: 'REQUERIDO' as const,
                modoAsistencia:
                  miembro.zonaActual === 'HOME'
                    ? ('REMOTO_SINCRONO' as const)
                    : ('PRESENCIAL_SITIO' as const),
                estadoConfirmacion: 'CONFIRMADO' as const,
                checkinValidado: true,
                checkinHora: hhmm(now),
              },
            ];

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: usuarioId,
          categoria: 'CHECKIN',
          zona: miembro.zonaActual,
          texto: nuevoCheckin
            ? `${miembro.nombre} validó su check-in en ${miembro.espacioActualNombre}`
            : `${miembro.nombre} pausó su check-in de sesión`,
        };

        const sesBase = state.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;
        set({
          sesionActiva: {
            ...sesBase,
            participantes: nuevosParticipantes,
          },
          miembros: state.miembros.map((m) =>
            m.id === usuarioId ? { ...m, checkinSesion: nuevoCheckin } : m
          ),
          eventos: [evt, ...state.eventos],
        });
      },

      registrarPulsoCalidad: (
        calificacion,
        wifiEstable,
        confortAcustico,
        observaciones,
        usuarioId
      ) => {
        const now = Date.now();
        const state = get();
        const actorId = usuarioId || state.operadorId;
        const actor =
          state.miembros.find((m) => m.id === actorId) || state.miembros[0];
        if (!actor) return;

        const nuevoPulso: PulsoCalidadSesion = {
          id: `pul-${now}`,
          sesionId: state.sesionActiva.id,
          espacioNombre:
            actor.espacioActualNombre || state.sesionActiva.espacioTrabajoNombre,
          usuarioId: actor.id,
          usuarioNombre: actor.nombre,
          calificacionGeneral: calificacion,
          wifiEstable,
          confortAcustico,
          observaciones: observaciones?.trim() || undefined,
          ts: now,
        };

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: actor.id,
          categoria: 'PULSO_CALIDAD',
          zona: actor.zonaActual,
          texto: `${actor.nombre} calificó ${nuevoPulso.espacioNombre} con ${calificacion}/5 estrellas`,
        };

        const sesBase = state.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;
        set({
          sesionActiva: {
            ...sesBase,
            pulsosCalidad: [nuevoPulso, ...(sesBase.pulsosCalidad || [])],
          },
          eventos: [evt, ...state.eventos],
        });
      },

      marcarNotificacionLeida: (id) => {
        const state = get();
        set({
          notificaciones: state.notificaciones.map((n) =>
            n.id === id ? { ...n, leida: true } : n
          ),
          toastActivo:
            state.toastActivo?.id === id ? null : state.toastActivo,
        });
      },

      marcarTodasNotificacionesLeidas: () => {
        const state = get();
        set({
          notificaciones: state.notificaciones.map((n) => ({
            ...n,
            leida: true,
          })),
          toastActivo: null,
        });
      },

      cerrarToast: () => set({ toastActivo: null }),

      navegarDesdeNotificacion: (notif) => {
        const state = get();
        if (state.sesionAuthActiva) {
          const vistaDestino = vistaPermitidaEnContexto(state, notif.vistaDestino);
          set({
            rolActivo: state.sesionAuthActiva.rol,
            vista: vistaDestino,
            operadorId: notif.miembroDestinoId || state.operadorId,
            notificaciones: state.notificaciones.map((n) =>
              n.id === notif.id ? { ...n, leida: true } : n
            ),
            toastActivo: null,
          });
          return;
        }
        let nuevoRol: RolOperativo = state.rolActivo;
        if (notif.vistaDestino === 'PISO' || notif.vistaDestino === 'MI_SESION') {
          nuevoRol = 'COLABORADOR';
        } else if (notif.vistaDestino === 'ADMIN_GOBERNANZA') {
          nuevoRol = 'ADMIN_CORP';
        } else if (
          notif.vistaDestino === 'TORRE' ||
          notif.vistaDestino === 'MODALIDAD'
        ) {
          nuevoRol = 'LIDER_EQUIPO';
        }

        set({
          rolActivo: nuevoRol,
          vista: notif.vistaDestino,
          operadorId: notif.miembroDestinoId || state.operadorId,
          notificaciones: state.notificaciones.map((n) =>
            n.id === notif.id ? { ...n, leida: true } : n
          ),
          toastActivo: null,
        });
      },

      cambiarZonaOperador: (miembroId, zona, espacioNombre) => {
        const now = Date.now();
        const state = get();
        const miembro = state.miembros.find((m) => m.id === miembroId);
        if (!miembro) return;

        const nuevoEspacio =
          espacioNombre?.trim() || ZONAS[zona].espaciosSugeridos[0];

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: miembroId,
          categoria: 'MODALIDAD',
          zona,
          texto: `${miembro.nombre} actualizó su modalidad a ${ZONAS[zona].corto} (${nuevoEspacio})`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'INFO_TINTA',
          titulo: `${miembro.nombre} en ${ZONAS[zona].corto}`,
          mensaje: `Trabajando desde ${nuevoEspacio}.`,
          espacioNombre: nuevoEspacio,
          destinatario: 'EQUIPO',
          miembroDestinoId: miembroId,
          vistaDestino: 'MODALIDAD',
          accionEtiqueta: 'Ver equipo',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        const sesBase = state.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;
        const nuevoModo =
          zona === 'HOME'
            ? ('REMOTO_SINCRONO' as const)
            : ('PRESENCIAL_SITIO' as const);
        const participantesActualizados = (sesBase.participantes || []).map(
          (p) =>
            p.usuarioId === miembroId ? { ...p, modoAsistencia: nuevoModo } : p
        );

        set({
          miembros: state.miembros.map((m) =>
            m.id === miembroId
              ? { ...m, zonaActual: zona, espacioActualNombre: nuevoEspacio }
              : m
          ),
          sesionActiva: {
            ...sesBase,
            participantes: participantesActualizados,
          },
          eventos: [evt, ...state.eventos],
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });
      },

      crearTarea: (payload) => {
        const titulo = payload.titulo.trim();
        if (!titulo) {
          return {
            ok: false,
            error: 'Ingresá el título del objetivo o tarea para el equipo.',
          };
        }

        const now = Date.now();
        const state = get();

        // Evitar duplicación accidental por doble clic o doble llamada (< 2s con mismo título)
        const duplicada = state.tareas.find(
          (t) =>
            t.titulo.trim().toLowerCase() === titulo.toLowerCase() &&
            now - (t.ultimaAccionTs || t.inicioTs || 0) < 2000
        );
        if (duplicada) {
          return { ok: true, tareaId: duplicada.id };
        }

        const origen = payload.origenHerramienta || 'NATIVO_SITTO';
        const codigo =
          payload.codigoReferencia?.trim() ||
          payload.idTicketExternoApi?.trim() ||
          (origen === 'NATIVO_SITTO'
            ? `OBJ-${101 + state.tareas.length}`
            : '');

        const res = state.importarTicketExterno({
          origen,
          externalId: codigo,
          titulo,
          proyectoCliente:
            payload.proyectoCliente?.trim() || 'Objetivo de Sesión',
          criterioExito:
            payload.criterioExitoEntregable?.trim() ||
            'Entregable revisado y validado según objetivos de la sesión.',
          prioridad: payload.prioridad,
          tipoDinamica: payload.tipo,
          modalidadUbicacion: payload.zona,
          enlaceUrl: payload.enlaceRecursoNube,
          tiempoEstimadoMinutos:
            payload.tiempoEstimadoMinutos || TIPOS[payload.tipo].metaMin,
          checklistTextos:
            payload.checklistTextos && payload.checklistTextos.length > 0
              ? payload.checklistTextos
              : [
                  'Desarrollar y validar el entregable principal',
                  'Confirmar criterio de éxito antes de cerrar',
                ],
          asignadoAIds: payload.asignadoAIds,
          notasContexto: payload.notasContexto,
          iniciarAhora: payload.iniciarAhora,
        });

        if (res.ok && res.tareaId) {
          const nuevasRelIds = payload.relacionadaConTareaIds
            ? payload.relacionadaConTareaIds.filter((id) => id !== res.tareaId)
            : undefined;
          const patchExtra =
            payload.fechaLimite ||
            payload.horaLimite ||
            payload.materialesRequeridos ||
            payload.sesionId ||
            (payload.objetivoIds && payload.objetivoIds.length > 0) ||
            (payload.dependeDeTareaIds && payload.dependeDeTareaIds.length > 0) ||
            (nuevasRelIds && nuevasRelIds.length > 0) ||
            (payload.recursosAdjuntos && payload.recursosAdjuntos.length > 0);
          set((prev) => ({
            tareas: patchExtra
              ? prev.tareas.map((t) => {
                  if (t.id === res.tareaId) {
                    return {
                      ...t,
                      sesionId: payload.sesionId || t.sesionId,
                      fechaLimite: payload.fechaLimite || undefined,
                      horaLimite: payload.horaLimite || undefined,
                      materialesRequeridos:
                        payload.materialesRequeridos?.trim() || undefined,
                      objetivoIds: payload.objetivoIds?.length
                        ? Array.from(new Set(payload.objetivoIds))
                        : t.objetivoIds,
                      dependeDeTareaIds: payload.dependeDeTareaIds?.length
                        ? Array.from(
                            new Set(
                              payload.dependeDeTareaIds.filter(
                                (id) => id !== res.tareaId
                              )
                            )
                          )
                        : t.dependeDeTareaIds,
                      relacionadaConTareaIds: nuevasRelIds?.length
                        ? Array.from(new Set(nuevasRelIds))
                        : t.relacionadaConTareaIds,
                      recursosAdjuntos: payload.recursosAdjuntos?.length
                        ? payload.recursosAdjuntos
                        : t.recursosAdjuntos,
                    };
                  }
                  if (nuevasRelIds && nuevasRelIds.includes(t.id)) {
                    const prevRel = t.relacionadaConTareaIds || [];
                    return prevRel.includes(res.tareaId!)
                      ? t
                      : {
                          ...t,
                          relacionadaConTareaIds: [...prevRel, res.tareaId!],
                        };
                  }
                  return t;
                })
              : prev.tareas,
            trazasBackend: [
              registrarTrazaApiSimulada({
                metodo: 'POST',
                endpoint: '/api/v1/tareas/objetivos',
                actorId: state.sesionAuthActiva?.usuarioId || state.liderId,
                statusCode: 201,
                latenciaMs: 12,
                resumenPayload: `Tarea ${codigo || res.tareaId} (${payload.prioridad})`,
                nowTs: now,
              }),
              ...prev.trazasBackend,
            ].slice(0, 40),
          }));
        }

        return res;
      },

      importarTicketExterno: (input) => {
        const titulo = input.titulo.trim();
        if (!titulo) {
          return {
            ok: false,
            error: 'Ingresá el título del ticket u objetivo.',
          };
        }

        const now = Date.now();
        const state = get();
        const sesBase = state.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;

        if (sesBase.estadoSesion === 'CERRADA') {
          return {
            ok: false,
            error:
              'La sesión actual está cerrada. Iniciá una nueva sesión para agregar objetivos.',
          };
        }

        // Adaptador oficial ING-02 (SESION_TRABAJO / TAREA_OBJETIVO)
        const base = adaptarTicketExternoATarea(
          {
            ...input,
            titulo,
          },
          sesBase,
          state.liderId,
          now
        );

        // Idempotencia por ticket externo o doble toque inmediato (< 2s)
        const yaImportada = state.tareas.find(
          (t) =>
            (base.idTicketExternoApi &&
              t.idTicketExternoApi === base.idTicketExternoApi &&
              t.origenHerramienta === base.origenHerramienta) ||
            (t.titulo.trim().toLowerCase() === titulo.toLowerCase() &&
              now - (t.ultimaAccionTs || t.inicioTs || 0) < 2000)
        );
        if (yaImportada) {
          return { ok: true, tareaId: yaImportada.id };
        }

        // Solo inicia inmediatamente en EN_PROGRESO si respeta WIP = 1 del primer asignado
        const primerAsignado = base.asignadoAIds[0];
        const puedeIniciarAhora =
          Boolean(input.iniciarAhora && primerAsignado) &&
          validarInicioTareaWip(
            base,
            primerAsignado,
            state.tareas,
            sesBase,
            state.miembros
          ).ok;

        const nueva: TareaOperativa = {
          ...base,
          estado: puedeIniciarAhora ? 'EN_PROGRESO' : 'PENDIENTE',
          horaInicioReal: puedeIniciarAhora ? hhmm(now) : undefined,
          tiempoAcumuladoMinutos: puedeIniciarAhora ? 1 : 0,
          inicioTs: puedeIniciarAhora ? now : undefined,
        };

        const nuevasTareas = [nueva, ...state.tareas];
        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );

        const nombresAsignados = nueva.asignadoAIds
          .map((id) => state.miembros.find((m) => m.id === id)?.nombre)
          .filter(Boolean)
          .join(', ');

        const prefijoOrigen =
          nueva.origenHerramienta !== 'NATIVO_SITTO'
            ? `[${nueva.origenHerramienta}] `
            : '';

        const evt: EventoTelemetria = {
          id: `ev-${now}-${state.eventos.length + 1}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'ASIGNACION',
          zona: nueva.zona,
          tareaId: nueva.id,
          texto: `${prefijoOrigen}Creó ${nueva.codigoReferencia}: "${nueva.titulo}"${
            nombresAsignados ? ` → ${nombresAsignados}` : ''
          }`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}-${state.notificaciones.length + 1}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `Nueva tarea: ${nueva.codigoReferencia}`,
          mensaje: `${nueva.titulo}${
            nombresAsignados ? ` — Asignada a ${nombresAsignados}` : ''
          }.`,
          codigoReferencia: nueva.codigoReferencia,
          espacioNombre: ZONAS[nueva.zona].corto,
          destinatario: 'EQUIPO',
          miembroDestinoId: nueva.asignadoAIds[0],
          tareaId: nueva.id,
          vistaDestino: nueva.asignadoAIds[0] ? 'PISO' : 'TORRE',
          accionEtiqueta: nueva.asignadoAIds[0]
            ? 'Ver en Mi Espacio'
            : 'Ver en Tablero',
          leida: false,
        };

        let ledgerActualizado = registrarEventoEnLedger(state.ledgerInmutable, {
          idempotencyKey: `create-${nueva.id}-${now}-${state.ledgerInmutable.length}`,
          ts: now,
          actorId: state.liderId,
          tareaId: nueva.id,
          tipoEvento: 'TAREA_CREADA',
          estadoNuevo: 'PENDIENTE',
          modalidad: nueva.zona,
          detalle: evt.texto,
          metadata: {
            origen: nueva.origenHerramienta,
            codigo: nueva.codigoReferencia,
          },
        }).ledger;

        if (puedeIniciarAhora) {
          ledgerActualizado = registrarEventoEnLedger(ledgerActualizado, {
            idempotencyKey: `start-${nueva.id}-${now}-${ledgerActualizado.length}`,
            ts: now,
            actorId: primerAsignado || state.liderId,
            tareaId: nueva.id,
            tipoEvento: 'TAREA_INICIADA',
            estadoAnterior: 'PENDIENTE',
            estadoNuevo: 'EN_PROGRESO',
            modalidad: nueva.zona,
            detalle: `Inicio inmediato de ${nueva.codigoReferencia}`,
          }).ledger;
        }

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos],
          ledgerInmutable: ledgerActualizado,
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });

        return { ok: true, tareaId: nueva.id };
      },

      tomarSiguienteTarea: (miembroId) => {
        const state = get();
        const mId = miembroId || state.operadorId;
        const miembro = state.miembros.find((m) => m.id === mId);
        if (!miembro) return { ok: false, error: 'Miembro no encontrado.' };

        if (state.sesionActiva?.estadoSesion === 'CERRADA') {
          return {
            ok: false,
            error:
              'La sesión actual está cerrada. Esperá la próxima sesión del equipo.',
          };
        }

        const activa = state.tareas.find(
          (t) =>
            (t.estado === 'EN_PROGRESO' || t.estado === 'BLOQUEADA') &&
            t.asignadoAIds.includes(mId)
        );
        if (activa) {
          return {
            ok: false,
            error:
              activa.estado === 'BLOQUEADA'
                ? `Tenés ${activa.codigoReferencia} detenida esperando respuesta. Resolvé ese bloqueo antes de tomar otra.`
                : `Ya estás enfocado en ${activa.codigoReferencia}. Completala o pausala antes de tomar otra.`,
          };
        }

        const siguiente = seleccionarSiguienteTareaPull(miembro, state.tareas);

        if (!siguiente) {
          return {
            ok: false,
            error: 'No hay tareas pendientes en la cola del equipo.',
          };
        }

        return state.iniciarTarea(siguiente.id, mId);
      },

      iniciarTarea: (tareaId, miembroId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return { ok: false, error: 'Tarea no encontrada.' };

        const mId = miembroId || tarea.asignadoAIds[0] || state.operadorId;
        const validacion = validarInicioTareaWip(
          tarea,
          mId,
          state.tareas,
          state.sesionActiva,
          state.miembros
        );
        if (!validacion.ok) {
          return { ok: false, error: validacion.error };
        }

        const miembroNombre =
          state.miembros.find((m) => m.id === mId)?.nombre || 'Colaborador';

        const asignados =
          tarea.asignadoAIds.length === 0
            ? [mId]
            : tarea.asignadoAIds.includes(mId)
            ? tarea.asignadoAIds
            : [...tarea.asignadoAIds, mId];

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'EN_PROGRESO' as const,
                bloqueada: false,
                asignadoAIds: asignados,
                inicioTs: t.inicioTs ?? now,
                horaInicioReal: t.horaInicioReal ?? hhmm(now),
                ultimaAccionTs: now,
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: mId,
          categoria: 'INICIO',
          zona: tarea.zona,
          tareaId: tarea.id,
          texto: `${miembroNombre} inició ${tarea.codigoReferencia} (${tarea.titulo})`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'INFO_TINTA',
          titulo: `${miembroNombre} inició ${tarea.codigoReferencia}`,
          mensaje: `En progreso: ${tarea.titulo}.`,
          codigoReferencia: tarea.codigoReferencia,
          espacioNombre: ZONAS[tarea.zona].corto,
          destinatario: 'LIDERAZGO',
          miembroDestinoId: mId,
          tareaId: tarea.id,
          vistaDestino: 'PISO',
          accionEtiqueta: 'Ver progreso',
          leida: false,
        };

        const ledgerActualizado = registrarEventoEnLedger(
          state.ledgerInmutable,
          {
            idempotencyKey: `start-${tarea.id}-${mId}-${now}-${state.ledgerInmutable.length}`,
            ts: now,
            actorId: mId,
            tareaId: tarea.id,
            tipoEvento: 'TAREA_INICIADA',
            estadoAnterior: tarea.estado,
            estadoNuevo: 'EN_PROGRESO',
            modalidad: tarea.zona,
            detalle: evt.texto,
          }
        ).ledger;

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos],
          ledgerInmutable: ledgerActualizado,
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });

        return { ok: true };
      },

      toggleChecklistItem: (tareaId, itemId, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const mId = actorId || state.operadorId;
        const nuevoChecklist = tarea.checklist.map((item) =>
          item.id === itemId
            ? { ...item, completado: !item.completado }
            : item
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: mId,
          categoria: 'AVANCE',
          zona: tarea.zona,
          tareaId: tarea.id,
          texto: `Actualizó checklist de entregables en ${tarea.codigoReferencia}`,
        };

        const ledgerActualizado = registrarEventoEnLedger(
          state.ledgerInmutable,
          {
            idempotencyKey: `chk-${tarea.id}-${itemId}-${now}-${state.ledgerInmutable.length}`,
            ts: now,
            actorId: mId,
            tareaId: tarea.id,
            tipoEvento: 'CRITERIO_ACTUALIZADO',
            estadoAnterior: tarea.estado,
            estadoNuevo: tarea.estado,
            modalidad: tarea.zona,
            detalle: evt.texto,
            metadata: { itemId },
          }
        ).ledger;

        set({
          tareas: state.tareas.map((t) =>
            t.id === tareaId
              ? { ...t, checklist: nuevoChecklist, ultimaAccionTs: now }
              : t
          ),
          eventos: [evt, ...state.eventos],
          ledgerInmutable: ledgerActualizado,
        });
      },

      agregarChecklistItem: (tareaId, texto) => {
        const limpio = texto.trim();
        if (!limpio) return;
        const now = Date.now();
        const state = get();
        set({
          tareas: state.tareas.map((t) =>
            t.id === tareaId
              ? {
                  ...t,
                  checklist: [
                    ...t.checklist,
                    {
                      id: `chk-${now}`,
                      texto: limpio,
                      completado: false,
                    },
                  ],
                  ultimaAccionTs: now,
                }
              : t
          ),
        });
      },

      eliminarChecklistItem: (tareaId, itemId) => {
        const now = Date.now();
        const state = get();
        set({
          tareas: state.tareas.map((t) =>
            t.id === tareaId
              ? {
                  ...t,
                  checklist: t.checklist.filter((c) => c.id !== itemId),
                  ultimaAccionTs: now,
                }
              : t
          ),
        });
      },

      actualizarPlazoTarea: (tareaId, fechaLimite, horaLimite) => {
        const now = Date.now();
        const state = get();
        set({
          tareas: state.tareas.map((t) =>
            t.id === tareaId
              ? {
                  ...t,
                  fechaLimite: fechaLimite?.trim() || undefined,
                  horaLimite: horaLimite?.trim() || undefined,
                  ultimaAccionTs: now,
                }
              : t
          ),
        });
      },

      agregarRecursoAdjuntoTarea: (tareaId, input) => {
        const now = Date.now();
        const state = get();
        const actorId =
          state.sesionAuthActiva?.usuarioId ||
          (state.rolActivo === 'COLABORADOR'
            ? state.operadorId
            : state.rolActivo === 'ADMIN_CORP'
              ? state.adminId
              : state.liderId);

        const validacion = validarYConstruirRecursoAdjunto(
          {
            ...input,
            subidoPorId: actorId,
          },
          now
        );
        if (!validacion.ok || !validacion.recurso) {
          return {
            ok: false,
            error: validacion.error || 'No se pudo adjuntar el recurso.',
          };
        }

        set({
          tareas: state.tareas.map((t) =>
            t.id === tareaId
              ? {
                  ...t,
                  recursosAdjuntos: [
                    ...(t.recursosAdjuntos || []),
                    validacion.recurso!,
                  ],
                  ultimaAccionTs: now,
                }
              : t
          ),
        });
        return { ok: true };
      },

      eliminarRecursoAdjuntoTarea: (tareaId, recursoId) => {
        const now = Date.now();
        const state = get();
        set({
          tareas: state.tareas.map((t) =>
            t.id === tareaId
              ? {
                  ...t,
                  recursosAdjuntos: (t.recursosAdjuntos || []).filter(
                    (r) => r.id !== recursoId
                  ),
                  ultimaAccionTs: now,
                }
              : t
          ),
        });
      },

      crearSesionCalendario: (input) => {
        const now = Date.now();
        const state = get();
        const res = crearSesionCalendarioSitto(
          {
            ...input,
            equipoId: input.equipoId || state.politicaModalidad.equipoId,
            creadorId:
              input.creadorId ||
              state.sesionAuthActiva?.usuarioId ||
              state.liderId,
          },
          now
        );
        if (!res.ok || !res.sesion) {
          return { ok: false, error: res.error || 'No se pudo crear la sesión.' };
        }
        const horaActual = hhmm(now);
        const sesionCreada: SesionTrabajo = {
          ...res.sesion,
          estadoSesion: input.activarInmediatamente ? 'ACTIVA' : 'PLANIFICADA',
          participantes: state.miembros.map((m) => ({
            usuarioId: m.id,
            rolEnSesion: m.rol === 'LIDER_EQUIPO' ? 'ORGANIZADOR' : 'REQUERIDO',
            modoAsistencia:
              m.zonaActual === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
            estadoConfirmacion: m.checkinSesion ? 'CONFIRMADO' : 'PENDIENTE',
            checkinValidado: m.checkinSesion,
            checkinHora: m.checkinSesion ? horaActual : undefined,
          })),
        };
        const primeraSesionVirgen = !state.sesionActiva?.tituloSesion?.trim();
        set({
          sesionesPlanificadas: [sesionCreada, ...state.sesionesPlanificadas],
          ...(input.activarInmediatamente || primeraSesionVirgen
            ? { sesionActiva: sesionCreada }
            : {}),
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/sesiones/calendario',
              actorId: state.sesionAuthActiva?.usuarioId || state.liderId,
              statusCode: 201,
              latenciaMs: 14,
              resumenPayload: `Sesión ${input.cadencia}: ${sesionCreada.tituloSesion}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true, sesionId: sesionCreada.id };
      },

      activarSesionPlanificada: (sesionId) => {
        const now = Date.now();
        const state = get();
        const encontrada = state.sesionesPlanificadas.find(
          (s) => s.id === sesionId
        );
        if (!encontrada) return;
        const horaActual = hhmm(now);
        const activada: SesionTrabajo = {
          ...encontrada,
          estadoSesion: 'ACTIVA',
          participantes: state.miembros.map((m) => ({
            usuarioId: m.id,
            rolEnSesion: m.rol === 'LIDER_EQUIPO' ? 'ORGANIZADOR' : 'REQUERIDO',
            modoAsistencia:
              m.zonaActual === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
            estadoConfirmacion: m.checkinSesion ? 'CONFIRMADO' : 'PENDIENTE',
            checkinValidado: m.checkinSesion,
            checkinHora: m.checkinSesion ? horaActual : undefined,
          })),
        };
        set({
          sesionActiva: activada,
          sesionesPlanificadas: state.sesionesPlanificadas.map((s) =>
            s.id === sesionId
              ? activada
              : s.estadoSesion === 'ACTIVA'
                ? { ...s, estadoSesion: 'PLANIFICADA' }
                : s
          ),
        });
      },

      eliminarSesionPlanificada: (sesionId) => {
        const state = get();
        set({
          sesionesPlanificadas: state.sesionesPlanificadas.filter(
            (s) => s.id !== sesionId
          ),
        });
      },

      reportarBloqueo: (tareaId, motivo, detalle, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const mId = actorId || tarea.asignadoAIds[0] || state.operadorId;
        const miembroNombre =
          state.miembros.find((m) => m.id === mId)?.nombre || 'Colaborador';

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'BLOQUEADA' as const,
                bloqueada: true,
                motivoBloqueo: motivo,
                detalleBloqueo: detalle?.trim() || MOTIVOS[motivo].label,
                bloqueoDesdeTs: now,
                ultimaAccionTs: now,
              }
            : t
        );

        const nuevoBloqueo: RegistroBloqueo = {
          id: `blq-${now}`,
          tareaId,
          motivo,
          detalle: detalle?.trim() || undefined,
          reportadoPorId: mId,
          desdeTs: now,
        };

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: mId,
          categoria: 'BLOQUEO',
          zona: tarea.zona,
          tareaId: tarea.id,
          texto: `${miembroNombre} reportó bloqueo en ${tarea.codigoReferencia}: ${MOTIVOS[motivo].corto}`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'CRITICA_VINO',
          titulo: `Bloqueo en ${tarea.codigoReferencia}: ${MOTIVOS[motivo].corto}`,
          mensaje: `${miembroNombre} necesita apoyo: "${
            detalle?.trim() || MOTIVOS[motivo].label
          }".`,
          codigoReferencia: tarea.codigoReferencia,
          espacioNombre: ZONAS[tarea.zona].corto,
          destinatario: 'LIDERAZGO',
          miembroDestinoId: mId,
          tareaId: tarea.id,
          vistaDestino: 'TORRE',
          accionEtiqueta: 'Responder y destrabar',
          leida: false,
        };

        const ledgerActualizado = registrarEventoEnLedger(
          state.ledgerInmutable,
          {
            idempotencyKey: `block-${tarea.id}-${now}-${state.ledgerInmutable.length}`,
            ts: now,
            actorId: mId,
            tareaId: tarea.id,
            tipoEvento: 'BLOQUEO_REPORTADO',
            estadoAnterior: tarea.estado,
            estadoNuevo: 'BLOQUEADA',
            modalidad: tarea.zona,
            detalle: evt.texto,
            metadata: { motivo },
          }
        ).ledger;

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: sincronizarEquiposConTareas(state.miembros, nuevasTareas),
          bloqueos: [nuevoBloqueo, ...state.bloqueos],
          eventos: [evt, ...state.eventos],
          ledgerInmutable: ledgerActualizado,
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });
      },

      destrabarTarea: (tareaId, respuesta, nuevoResponsableId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const liderNombre =
          state.miembros.find((m) => m.id === state.liderId)?.nombre ||
          'Liderazgo';

        const deltaBloqueo = tarea.bloqueoDesdeTs
          ? Math.max(60_000, now - tarea.bloqueoDesdeTs)
          : 60_000;

        const asignados = nuevoResponsableId
          ? [nuevoResponsableId]
          : tarea.asignadoAIds;

        const respuestaFinal =
          respuesta?.trim() ||
          'Revisado y aprobado por liderazgo. Podés continuar con el cierre del entregable.';

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'EN_PROGRESO' as const,
                bloqueada: false,
                motivoBloqueo: undefined,
                detalleBloqueo: undefined,
                bloqueoDesdeTs: undefined,
                bloqueoTotalMs: (t.bloqueoTotalMs || 0) + deltaBloqueo,
                asignadoAIds: asignados,
                respuestaLiderazgo: `${liderNombre}: ${respuestaFinal}`,
                resueltaPorId: state.liderId,
                ultimaAccionTs: now,
              }
            : t
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'DESBLOQUEO',
          zona: tarea.zona,
          tareaId: tarea.id,
          texto: `${liderNombre} destrabó ${tarea.codigoReferencia}: "${respuestaFinal}"`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `${tarea.codigoReferencia} destrabada por ${liderNombre}`,
          mensaje: respuestaFinal,
          codigoReferencia: tarea.codigoReferencia,
          espacioNombre: ZONAS[tarea.zona].corto,
          destinatario: 'EQUIPO',
          miembroDestinoId: asignados[0] || state.operadorId,
          tareaId: tarea.id,
          vistaDestino: 'PISO',
          accionEtiqueta: 'Continuar tarea',
          leida: false,
        };

        const ledgerActualizado = registrarEventoEnLedger(
          state.ledgerInmutable,
          {
            idempotencyKey: `unblock-${tarea.id}-${now}-${state.ledgerInmutable.length}`,
            ts: now,
            actorId: state.liderId,
            tareaId: tarea.id,
            tipoEvento: 'TAREA_DESTRABADA',
            estadoAnterior: tarea.estado,
            estadoNuevo: 'EN_PROGRESO',
            modalidad: tarea.zona,
            detalle: evt.texto,
            metadata: nuevoResponsableId ? { nuevoResponsableId } : undefined,
          }
        ).ledger;

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: sincronizarEquiposConTareas(state.miembros, nuevasTareas),
          bloqueos: state.bloqueos.map((b) =>
            b.tareaId === tareaId && !b.hastaTs
              ? {
                  ...b,
                  hastaTs: now,
                  resueltoPorId: state.liderId,
                  respuesta: respuestaFinal,
                }
              : b
          ),
          eventos: [evt, ...state.eventos],
          ledgerInmutable: ledgerActualizado,
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });
      },

      asignarOperadores: (tareaId, responsableIds, zona) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const nuevaZona = zona ?? tarea.zona;
        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                asignadoAIds: responsableIds,
                zona: nuevaZona,
                ultimaAccionTs: now,
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );

        const nombres = responsableIds
          .map((id) => state.miembros.find((m) => m.id === id)?.nombre)
          .filter(Boolean)
          .join(', ');

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'ASIGNACION',
          zona: nuevaZona,
          tareaId: tarea.id,
          texto: `Asignó ${tarea.codigoReferencia} a ${nombres || 'Cola del equipo'}`,
        };

        const ledgerActualizado = registrarEventoEnLedger(
          state.ledgerInmutable,
          {
            idempotencyKey: `assign-${tarea.id}-${now}-${state.ledgerInmutable.length}`,
            ts: now,
            actorId: state.liderId,
            tareaId: tarea.id,
            tipoEvento: 'TAREA_ASIGNADA',
            estadoAnterior: tarea.estado,
            estadoNuevo: tarea.estado,
            modalidad: nuevaZona,
            detalle: evt.texto,
            metadata: { cantidadAsignados: responsableIds.length },
          }
        ).ledger;

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos],
          ledgerInmutable: ledgerActualizado,
        });
      },

      completarTarea: (tareaId, evidenciaEntrega, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return { ok: false, error: 'Tarea no encontrada.' };

        const validacion = validarCierreTarea(tarea);
        if (!validacion.listo) {
          return {
            ok: false,
            error: validacion.faltantes.join(' · '),
          };
        }

        const mId = actorId || tarea.asignadoAIds[0] || state.operadorId;
        const miembroNombre =
          state.miembros.find((m) => m.id === mId)?.nombre || 'Colaborador';

        const minsReal = tarea.inicioTs
          ? Math.max(1, Math.round((now - tarea.inicioTs) / 60_000))
          : Math.max(
              1,
              tarea.tiempoAcumuladoMinutos || tarea.tiempoEstimadoMinutos || 20
            );

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'COMPLETADA' as const,
                bloqueada: false,
                checklist: t.checklist.map((item) => ({
                  ...item,
                  completado: true,
                })),
                evidenciaEntrega:
                  evidenciaEntrega?.trim() ||
                  t.evidenciaEntrega ||
                  'Entregable completado y verificado.',
                finTs: now,
                horaFinReal: hhmm(now),
                tiempoAcumuladoMinutos: minsReal,
                ultimaAccionTs: now,
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: mId,
          categoria: 'CIERRE',
          zona: tarea.zona,
          tareaId: tarea.id,
          texto: `${miembroNombre} completó ${tarea.codigoReferencia} (${minsReal} min)`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `Objetivo completado: ${tarea.codigoReferencia}`,
          mensaje: `${miembroNombre} finalizó "${tarea.titulo}" en ${minsReal} min.`,
          codigoReferencia: tarea.codigoReferencia,
          espacioNombre: ZONAS[tarea.zona].corto,
          destinatario: 'TODOS',
          miembroDestinoId: mId,
          tareaId: tarea.id,
          vistaDestino: 'TORRE',
          accionEtiqueta: 'Ver en Tablero',
          leida: false,
        };

        const ledgerActualizado = registrarEventoEnLedger(
          state.ledgerInmutable,
          {
            idempotencyKey: `complete-${tarea.id}-${now}-${state.ledgerInmutable.length}`,
            ts: now,
            actorId: mId,
            tareaId: tarea.id,
            tipoEvento: 'TAREA_COMPLETADA',
            estadoAnterior: tarea.estado,
            estadoNuevo: 'COMPLETADA',
            modalidad: tarea.zona,
            detalle: evt.texto,
            metadata: { minsReal },
          }
        ).ledger;

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos],
          ledgerInmutable: ledgerActualizado,
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });

        return { ok: true };
      },

      adelantarReloj: (minutos = 15) => {
        const deltaMs = minutos * 60_000;
        const state = get();
        set({
          tareas: state.tareas.map((t) =>
            t.estado === 'EN_PROGRESO' || t.estado === 'BLOQUEADA'
              ? {
                  ...t,
                  inicioTs: t.inicioTs ? t.inicioTs - deltaMs : Date.now() - deltaMs,
                  bloqueoDesdeTs: t.bloqueoDesdeTs
                    ? t.bloqueoDesdeTs - deltaMs
                    : undefined,
                  tiempoAcumuladoMinutos:
                    (t.tiempoAcumuladoMinutos || 0) + minutos,
                }
              : t
          ),
          bloqueos: state.bloqueos.map((b) =>
            !b.hastaTs ? { ...b, desdeTs: b.desdeTs - deltaMs } : b
          ),
        });
      },

      verificarIntegridadLedger: () =>
        verificarCadenaIntegridadLedger(get().ledgerInmutable),

      setPerfilTraficoSimulado: (perfil) =>
        set({ perfilTraficoSimulado: perfil }),

      simularRafagaTrafico: (cantidadRequests = 3) => {
        const state = get();
        const now = Date.now();
        const endpoints: { metodo: TrazaRequestBackend['metodo']; endpoint: string; resumen: string }[] = [
          {
            metodo: 'GET',
            endpoint: '/api/v1/equipos/tablero-kanban',
            resumen: `Query CQRS (${state.tareas.length} tareas · Redis hit)`,
          },
          {
            metodo: 'POST',
            endpoint: '/api/v1/sesiones/checkin-presencia',
            resumen: `Sync presencia (${state.miembros.length} miembros)`,
          },
          {
            metodo: 'GET',
            endpoint: '/api/v1/ledger/verify-chain',
            resumen: `Auditoría SHA-256 (${state.ledgerInmutable.length} bloques)`,
          },
        ];
        const factorLat =
          state.perfilTraficoSimulado === 'PICO_NACIONAL_STRESS'
            ? 42
            : state.perfilTraficoSimulado === 'EMPRESARIAL_ALTO'
              ? 24
              : state.perfilTraficoSimulado === 'CRECIMIENTO_PYME'
                ? 15
                : 5;
        const nuevasTrazas: TrazaRequestBackend[] = [];
        for (let i = 0; i < Math.max(1, Math.min(6, cantidadRequests)); i++) {
          const tpl = endpoints[i % endpoints.length];
          nuevasTrazas.push(
            registrarTrazaApiSimulada({
              metodo: tpl.metodo,
              endpoint: tpl.endpoint,
              actorId: state.sesionAuthActiva?.usuarioId || state.liderId,
              statusCode: 200,
              latenciaMs: factorLat + i * 3,
              resumenPayload: `${tpl.resumen} [${state.perfilTraficoSimulado}]`,
              nowTs: now + i,
            })
          );
        }
        set({
          trazasBackend: [...nuevasTrazas, ...state.trazasBackend].slice(0, 40),
        });
      },

      crearObjetivo: (input) => {
        const now = Date.now();
        const state = get();
        const actor = resolverActorActual(state);
        if (actor.actorRol === 'COLABORADOR') {
          return {
            ok: false,
            error: 'Solo Líderes o Administradores pueden crear objetivos.',
          };
        }
        const titulo = input.titulo.trim();
        if (titulo.length < 3) {
          return {
            ok: false,
            error: 'Ingresá un título descriptivo de al menos 3 caracteres.',
          };
        }
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const empId = state.empresaActivaId || (eqId ? `org-${eqId}` : 'org-local');
        const nuevo: ObjetivoSitto = {
          id: `obj-${now}-${state.objetivos.length + 1}`,
          empresaId: empId,
          equipoId: eqId || 'eq-local',
          codigo:
            input.codigo?.trim().toUpperCase() ||
            `META-${101 + state.objetivos.length}`,
          titulo,
          descripcion:
            input.descripcion?.trim() ||
            'Objetivo estratégico vinculado a la ejecución semanal del equipo.',
          indicadorClave: input.indicadorClave?.trim() || undefined,
          area: input.area?.trim() || 'Operaciones',
          rolResponsable:
            input.rolResponsable && input.rolResponsable !== 'TODOS'
              ? input.rolResponsable
              : undefined,
          responsableIds: Array.from(new Set(input.responsableIds || [])),
          sesionIds: Array.from(new Set(input.sesionIds || [])),
          espacioObjetivoNombre: input.espacioObjetivoNombre?.trim() || undefined,
          fechaLimite: input.fechaLimite || undefined,
          estado: 'ACTIVO',
          creadoPorId: actor.actorId,
          creadoEnTs: now,
        };
        const objetivosActualizados = [nuevo, ...state.objetivos];
        set({
          objetivos: objetivosActualizados,
          espaciosPorEquipo: eqId
            ? {
                ...state.espaciosPorEquipo,
                [eqId]: {
                  ...capturarSnapshotActual(state),
                  objetivos: objetivosActualizados,
                },
              }
            : state.espaciosPorEquipo,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/objetivos',
              actorId: actor.actorId,
              statusCode: 201,
              latenciaMs: 11,
              resumenPayload: `Objetivo ${nuevo.codigo}: ${nuevo.titulo}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true, objetivoId: nuevo.id };
      },

      actualizarObjetivo: (objetivoId, patch) => {
        const now = Date.now();
        const state = get();
        const actor = resolverActorActual(state);
        if (actor.actorRol === 'COLABORADOR') {
          return {
            ok: false,
            error: 'Solo Líderes o Administradores pueden editar objetivos.',
          };
        }
        const objetivosActualizados = state.objetivos.map((o) =>
          o.id === objetivoId ? { ...o, ...patch } : o
        );
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        set({
          objetivos: objetivosActualizados,
          espaciosPorEquipo: eqId
            ? {
                ...state.espaciosPorEquipo,
                [eqId]: {
                  ...capturarSnapshotActual(state),
                  objetivos: objetivosActualizados,
                },
              }
            : state.espaciosPorEquipo,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'PATCH',
              endpoint: `/api/v1/objetivos/${objetivoId}`,
              actorId: actor.actorId,
              statusCode: 200,
              latenciaMs: 9,
              resumenPayload: `Actualización de objetivo ${objetivoId}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      actualizarRelacionesTarea: (tareaId, relaciones) => {
        const now = Date.now();
        const state = get();
        const actor = resolverActorActual(state);
        if (actor.actorRol === 'COLABORADOR') {
          return {
            ok: false,
            error:
              'Solo Líderes o Administradores pueden modificar vínculos entre objetivos, sesiones y tareas.',
          };
        }
        const tareaActual = state.tareas.find((t) => t.id === tareaId);
        if (!tareaActual) {
          return { ok: false, error: 'Tarea no encontrada.' };
        }
        const objetivoIdsLimpios =
          relaciones.objetivoIds !== undefined
            ? Array.from(new Set(relaciones.objetivoIds))
            : tareaActual.objetivoIds;
        const dependeLimpios =
          relaciones.dependeDeTareaIds !== undefined
            ? Array.from(
                new Set(
                  relaciones.dependeDeTareaIds.filter((id) => id !== tareaId)
                )
              )
            : tareaActual.dependeDeTareaIds;
        const relacionadasLimpias =
          relaciones.relacionadaConTareaIds !== undefined
            ? Array.from(
                new Set(
                  relaciones.relacionadaConTareaIds.filter(
                    (id) => id !== tareaId
                  )
                )
              )
            : tareaActual.relacionadaConTareaIds;

        const nuevasTareas = state.tareas.map((t) => {
          if (t.id === tareaId) {
            return {
              ...t,
              sesionId: relaciones.sesionId || t.sesionId,
              objetivoIds: objetivoIdsLimpios,
              dependeDeTareaIds: dependeLimpios,
              relacionadaConTareaIds: relacionadasLimpias,
              ultimaAccionTs: now,
            };
          }
          if (relaciones.relacionadaConTareaIds !== undefined) {
            const debeRelacionar = (relacionadasLimpias || []).includes(t.id);
            const prevRel = t.relacionadaConTareaIds || [];
            if (debeRelacionar && !prevRel.includes(tareaId)) {
              return { ...t, relacionadaConTareaIds: [...prevRel, tareaId] };
            }
            if (!debeRelacionar && prevRel.includes(tareaId)) {
              return {
                ...t,
                relacionadaConTareaIds: prevRel.filter((id) => id !== tareaId),
              };
            }
          }
          return t;
        });

        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        set({
          tareas: nuevasTareas,
          espaciosPorEquipo: eqId
            ? {
                ...state.espaciosPorEquipo,
                [eqId]: {
                  ...capturarSnapshotActual(state),
                  tareas: nuevasTareas,
                },
              }
            : state.espaciosPorEquipo,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'PATCH',
              endpoint: `/api/v1/tareas/${tareaId}/relaciones`,
              actorId: actor.actorId,
              statusCode: 200,
              latenciaMs: 10,
              resumenPayload: `Relaciones actualizadas en ${tareaActual.codigoReferencia}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      enviarMensajeChatTarea: (tareaId, params) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) {
          return { ok: false, error: 'Tarea no encontrada.' };
        }
        const actor = resolverActorActual(state);
        if (!usuarioPuedeAccederChatTarea(tarea, actor.actorId, actor.actorRol)) {
          return {
            ok: false,
            error:
              'Canal privado restringido: solo los integrantes asignados a esta tarea y sus líderes tienen acceso.',
          };
        }

        const textoClean = params.texto.trim();
        let adjuntoConstruido: RecursoAdjuntoTarea | undefined;
        if (params.adjunto) {
          const val = validarYConstruirRecursoAdjunto(
            {
              ...params.adjunto,
              subidoPorId: actor.actorId,
            },
            now
          );
          if (!val.ok || !val.recurso) {
            return {
              ok: false,
              error: val.error || 'Archivo adjunto inválido en el chat.',
            };
          }
          adjuntoConstruido = val.recurso;
        }
        if (!textoClean && !adjuntoConstruido) {
          return {
            ok: false,
            error: 'Escribí un mensaje o adjuntá un documento para enviar.',
          };
        }

        const mensaje: MensajeChatTarea = {
          id: `msg-${now}-${(tarea.mensajesChat?.length || 0) + 1}`,
          tareaId,
          autorId: actor.actorId,
          autorNombre: actor.actorNombre,
          autorUsername: actor.actorUsername,
          autorRol: actor.actorRol,
          texto: textoClean || (adjuntoConstruido ? `Adjunto: ${adjuntoConstruido.titulo}` : ''),
          adjunto: adjuntoConstruido,
          esRevision: Boolean(params.esRevision),
          ts: now,
        };

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                mensajesChat: [...(t.mensajesChat || []), mensaje],
                ultimaAccionTs: now,
              }
            : t
        );
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        set({
          tareas: nuevasTareas,
          espaciosPorEquipo: eqId
            ? {
                ...state.espaciosPorEquipo,
                [eqId]: {
                  ...capturarSnapshotActual(state),
                  tareas: nuevasTareas,
                },
              }
            : state.espaciosPorEquipo,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: `/api/v1/chats/tareas/${tareaId}/mensajes`,
              actorId: actor.actorId,
              statusCode: 201,
              latenciaMs: 8,
              resumenPayload: `Mensaje privado en ${tarea.codigoReferencia}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      agregarComentarioRevisionTarea: (tareaId, params) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) {
          return { ok: false, error: 'Tarea no encontrada.' };
        }
        const actor = resolverActorActual(state);
        const puedeRevisar =
          actor.actorRol === 'LIDER_EQUIPO' ||
          actor.actorRol === 'ADMIN_CORP' ||
          tarea.asignadoAIds.includes(actor.actorId) ||
          tarea.creadoPorId === actor.actorId;
        if (!puedeRevisar) {
          return {
            ok: false,
            error: 'No tenés permisos para agregar revisiones a esta tarea.',
          };
        }
        const texto = params.texto.trim();
        if (!texto) {
          return {
            ok: false,
            error: 'Ingresá el comentario o nota de revisión.',
          };
        }
        let adjuntoConstruido: RecursoAdjuntoTarea | undefined;
        if (params.adjunto) {
          const val = validarYConstruirRecursoAdjunto(
            { ...params.adjunto, subidoPorId: actor.actorId },
            now
          );
          if (!val.ok || !val.recurso) {
            return { ok: false, error: val.error };
          }
          adjuntoConstruido = val.recurso;
        }
        const rev: ComentarioRevisionItem = {
          id: `rev-t-${now}-${(tarea.comentariosRevision?.length || 0) + 1}`,
          autorId: actor.actorId,
          autorNombre: actor.actorNombre,
          autorUsername: actor.actorUsername,
          autorRol: actor.actorRol,
          texto,
          tipo: params.tipo || 'REVISION',
          adjunto: adjuntoConstruido,
          ts: now,
        };
        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                comentariosRevision: [...(t.comentariosRevision || []), rev],
                ultimaAccionTs: now,
              }
            : t
        );
        const evt: EventoTelemetria = {
          id: `ev-rev-${now}`,
          ts: now,
          actorId: actor.actorId,
          categoria: 'AVANCE',
          zona: tarea.zona,
          tareaId: tarea.id,
          texto: `${actor.actorNombre} registró revisión en ${tarea.codigoReferencia}`,
        };
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        set({
          tareas: nuevasTareas,
          espaciosPorEquipo: eqId
            ? {
                ...state.espaciosPorEquipo,
                [eqId]: {
                  ...capturarSnapshotActual(state),
                  tareas: nuevasTareas,
                },
              }
            : state.espaciosPorEquipo,
          eventos: [evt, ...state.eventos],
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: `/api/v1/tareas/${tareaId}/revisiones`,
              actorId: actor.actorId,
              statusCode: 201,
              latenciaMs: 9,
              resumenPayload: `${rev.tipo} en ${tarea.codigoReferencia}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      agregarDocumentoSesion: (sesionId, input) => {
        const now = Date.now();
        const state = get();
        const actor = resolverActorActual(state);
        if (actor.actorRol === 'COLABORADOR') {
          return {
            ok: false,
            error:
              'Solo Líderes o Administradores pueden adjuntar documentos o editar la sesión.',
          };
        }
        const val = validarYConstruirRecursoAdjunto(
          { ...input, subidoPorId: actor.actorId },
          now
        );
        if (!val.ok || !val.recurso) {
          return {
            ok: false,
            error: val.error || 'No se pudo adjuntar el documento a la sesión.',
          };
        }
        const adj = val.recurso;
        const anexar = (s: SesionTrabajo): SesionTrabajo =>
          s.id === sesionId
            ? {
                ...s,
                documentosAdjuntos: [...(s.documentosAdjuntos || []), adj],
              }
            : s;
        const nuevaActiva = anexar(state.sesionActiva);
        const nuevasPlan = state.sesionesPlanificadas.map(anexar);
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        set({
          sesionActiva: nuevaActiva,
          sesionesPlanificadas: nuevasPlan,
          espaciosPorEquipo: eqId
            ? {
                ...state.espaciosPorEquipo,
                [eqId]: {
                  ...capturarSnapshotActual(state),
                  sesionActiva: nuevaActiva,
                  sesionesPlanificadas: nuevasPlan,
                },
              }
            : state.espaciosPorEquipo,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: `/api/v1/sesiones/${sesionId}/documentos`,
              actorId: actor.actorId,
              statusCode: 201,
              latenciaMs: 11,
              resumenPayload: `Documento adjunto: ${adj.titulo}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      agregarComentarioRevisionSesion: (sesionId, params) => {
        const now = Date.now();
        const state = get();
        const actor = resolverActorActual(state);
        const texto = params.texto.trim();
        if (!texto) {
          return {
            ok: false,
            error: 'Ingresá un comentario o revisión para la sesión.',
          };
        }
        const rev: ComentarioRevisionItem = {
          id: `rev-s-${now}`,
          autorId: actor.actorId,
          autorNombre: actor.actorNombre,
          autorUsername: actor.actorUsername,
          autorRol: actor.actorRol,
          texto,
          tipo: params.tipo || 'REVISION',
          ts: now,
        };
        const anexar = (s: SesionTrabajo): SesionTrabajo =>
          s.id === sesionId
            ? {
                ...s,
                comentariosRevision: [...(s.comentariosRevision || []), rev],
              }
            : s;
        const nuevaActiva = anexar(state.sesionActiva);
        const nuevasPlan = state.sesionesPlanificadas.map(anexar);
        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        set({
          sesionActiva: nuevaActiva,
          sesionesPlanificadas: nuevasPlan,
          espaciosPorEquipo: eqId
            ? {
                ...state.espaciosPorEquipo,
                [eqId]: {
                  ...capturarSnapshotActual(state),
                  sesionActiva: nuevaActiva,
                  sesionesPlanificadas: nuevasPlan,
                },
              }
            : state.espaciosPorEquipo,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: `/api/v1/sesiones/${sesionId}/revisiones`,
              actorId: actor.actorId,
              statusCode: 201,
              latenciaMs: 9,
              resumenPayload: `Revisión en sesión ${sesionId}`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      gestionarPerfilIntegrante: (miembroId, datos) => {
        const now = Date.now();
        const state = get();
        const actor = resolverActorActual(state);
        if (actor.actorRol === 'COLABORADOR') {
          return {
            ok: false,
            error:
              'Solo Líderes o Administradores pueden editar perfiles, correos o espacios del equipo.',
          };
        }
        const miembroObj = state.miembros.find((m) => m.id === miembroId);
        if (!miembroObj) {
          return { ok: false, error: 'Integrante no encontrado en el equipo.' };
        }

        let usernameFinal = miembroObj.username;
        if (datos.username !== undefined) {
          const norm = normalizarUsernameSitto(datos.username);
          if (!esUsernameValidoSitto(norm)) {
            return {
              ok: false,
              error:
                'El @usuario debe tener al menos 3 caracteres alfanuméricos válidos.',
            };
          }
          const duplicado =
            state.cuentasRegistradas.some(
              (c) =>
                c.idUsuario !== miembroId &&
                c.username.toLowerCase() === norm.toLowerCase()
            ) ||
            state.miembros.some(
              (m) =>
                m.id !== miembroId &&
                (m.username || '').toLowerCase() === norm.toLowerCase()
            );
          if (duplicado) {
            return {
              ok: false,
              error: `El @usuario @${norm} ya pertenece a otro integrante.`,
            };
          }
          usernameFinal = norm;
        }

        let emailFinal = miembroObj.email;
        if (datos.email !== undefined) {
          const emailClean = datos.email.trim().toLowerCase();
          if (!emailClean.includes('@') || emailClean.length < 5) {
            return { ok: false, error: 'Ingresá un correo / Gmail válido.' };
          }
          const dupEmail =
            state.cuentasRegistradas.some(
              (c) =>
                c.idUsuario !== miembroId &&
                c.email.toLowerCase() === emailClean
            ) ||
            state.miembros.some(
              (m) =>
                m.id !== miembroId &&
                m.email.toLowerCase() === emailClean
            );
          if (dupEmail) {
            return {
              ok: false,
              error: 'Ese correo / Gmail ya está registrado en otra cuenta.',
            };
          }
          emailFinal = emailClean;
        }

        const nombreFinal = datos.nombre?.trim() || miembroObj.nombre;
        const zonaFinal = datos.zonaActual ?? miembroObj.zonaActual;
        const espacioPrincipal =
          datos.espacioActualNombre?.trim() ||
          (datos.zonaActual
            ? ESPACIO_SUGERIDO_POR_ZONA[datos.zonaActual]
            : miembroObj.espacioActualNombre);
        const espaciosLista =
          datos.espaciosAsignados !== undefined
            ? Array.from(
                new Set(
                  [
                    espacioPrincipal,
                    ...datos.espaciosAsignados.map((s) => s.trim()),
                  ].filter(Boolean)
                )
              )
            : miembroObj.espaciosAsignados &&
                miembroObj.espaciosAsignados.length > 0
              ? Array.from(
                  new Set([espacioPrincipal, ...miembroObj.espaciosAsignados])
                )
              : [espacioPrincipal];

        const aplicarPatchMiembro = (m: MiembroEquipo): MiembroEquipo =>
          m.id === miembroId
            ? {
                ...m,
                nombre: nombreFinal,
                iniciales: calcularInicialesNombre(nombreFinal),
                username: usernameFinal,
                email: emailFinal,
                rol: datos.rol ?? m.rol,
                especialidad: datos.especialidad?.trim() || m.especialidad,
                area: datos.area?.trim() || m.area || 'Operaciones',
                zonaActual: zonaFinal,
                espacioActualNombre: espacioPrincipal,
                espaciosAsignados: espaciosLista,
                dedicacion: datos.dedicacion ?? m.dedicacion,
                horarioHabitual:
                  datos.horarioHabitual?.trim() || m.horarioHabitual,
              }
            : m;

        const miembrosActualizados = state.miembros.map(aplicarPatchMiembro);
        const miembrosPorEqActualizados = Object.fromEntries(
          Object.entries(state.miembrosPorEquipo).map(([eqKey, arr]) => [
            eqKey,
            arr.map(aplicarPatchMiembro),
          ])
        );
        const cuentasActualizadas = state.cuentasRegistradas.map((c) =>
          c.idUsuario === miembroId
            ? {
                ...c,
                nombre: nombreFinal,
                username: usernameFinal || c.username,
                email: emailFinal,
                rol: datos.rol ?? c.rol,
                especialidad: datos.especialidad?.trim() || c.especialidad,
                area: datos.area?.trim() || c.area || 'Operaciones',
                zonaPreferida: zonaFinal,
                espaciosAsignados: espaciosLista,
                dedicacion: datos.dedicacion ?? c.dedicacion,
                horarioHabitual:
                  datos.horarioHabitual?.trim() || c.horarioHabitual,
              }
            : c
        );

        const eqId = state.equipoActivoId || state.politicaModalidad.equipoId;
        const empId = state.empresaActivaId || (eqId ? `org-${eqId}` : '');
        let equipoLideres = state.equipoLideres;
        let empresaLideres = state.empresaLideres;
        if (datos.rol && eqId) {
          const esLider =
            datos.rol === 'LIDER_EQUIPO' || datos.rol === 'ADMIN_CORP';
          if (
            esLider &&
            !equipoLideres.some(
              (r) => r.equipoId === eqId && r.liderId === miembroId
            )
          ) {
            equipoLideres = [
              ...equipoLideres,
              {
                equipoId: eqId,
                liderId: miembroId,
                desdeTs: now,
              },
            ];
          }
          if (
            esLider &&
            empId &&
            !empresaLideres.some(
              (r) => r.empresaId === empId && r.liderId === miembroId
            )
          ) {
            empresaLideres = [
              ...empresaLideres,
              {
                empresaId: empId,
                liderId: miembroId,
                desdeTs: now,
              },
            ];
          }
        }

        const sesAuthAct =
          state.sesionAuthActiva?.usuarioId === miembroId
            ? {
                ...state.sesionAuthActiva,
                nombre: nombreFinal,
                username: usernameFinal || state.sesionAuthActiva.username,
                email: emailFinal,
                rol: datos.rol ?? state.sesionAuthActiva.rol,
              }
            : state.sesionAuthActiva;

        set({
          miembros: miembrosActualizados,
          miembrosPorEquipo: miembrosPorEqActualizados,
          cuentasRegistradas: cuentasActualizadas,
          equipoLideres,
          empresaLideres,
          sesionAuthActiva: sesAuthAct,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'PATCH',
              endpoint: `/api/v1/equipos/miembros/${miembroId}`,
              actorId: actor.actorId,
              statusCode: 200,
              latenciaMs: 10,
              resumenPayload: `Perfil actualizado: @${usernameFinal} (${espacioPrincipal})`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });
        return { ok: true };
      },

      resetearDemo: () => {
        const now = Date.now();
        const virgen = crearEstadoVirgen(now);
        set({
          rolActivo: 'LIDER_EQUIPO',
          vista: 'TORRE',
          liderId: '',
          operadorId: '',
          adminId: '',
          empresas: [],
          equipos: [],
          empresaLideres: [],
          empresaMiembros: [],
          equipoLideres: [],
          equipoMiembros: [],
          empresaActivaId: '',
          equipoActivoId: '',
          espaciosPorEquipo: {},
          miembrosPorEquipo: {},
          cuentasRegistradas: [],
          sesionAuthActiva: null,
          invitacionesEquipo: [],
          intentosFallidosLogin: 0,
          ultimoIntentoFallidoTs: 0,
          politicaModalidad: virgen.politicaModalidad,
          sesionActiva: virgen.sesionActiva,
          sesionesPlanificadas: [],
          perfilTraficoSimulado: 'LOCAL_DEMO',
          trazasBackend: [],
          miembros: [],
          tareas: [],
          objetivos: [],
          bloqueos: [],
          eventos: [],
          ledgerInmutable: [],
          notificaciones: [],
          toastActivo: null,
          ultimaSimulacionMacro: null,
          minutosJornadaActiva: 195,
          temaVisual: 'CLARO',
          escalaTexto: 'NORMAL',
          densidadInterfaz: 'COMODA',
          nivelCapacitacionUsuario: 'INTERMEDIO',
          techoPresupuestoMensualGs: 15_000_000,
          autoOscuro5hActivo: true,
          bloqueEnfoqueProtegidoHastaTs: null,
          paletaComandosAbierta: false,
        });
      },

      setTemaVisual: (temaVisual) => {
        const normalized = temaVisual === 'OSCURO' ? 'OSCURO' : 'CLARO';
        applySittoThemeToDom(normalized);
        set({ temaVisual: normalized });
      },
      setEscalaTexto: (escalaTexto) => set({ escalaTexto }),
      setDensidadInterfaz: (densidadInterfaz) => set({ densidadInterfaz }),
      setNivelCapacitacionUsuario: (nivelCapacitacionUsuario) =>
        set({ nivelCapacitacionUsuario }),

      registrarPausaActivaDescanso: () => {
        const now = Date.now();
        const state = get();
        const toast: NotificacionOperativa = {
          id: `notif-pausa-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: 'Pausa activa registrada',
          mensaje:
            'Tu contador ergonómico se reinició para reducir la fatiga visual en jornadas extensas.',
          codigoReferencia: 'BIENESTAR-5H',
          destinatario: 'TODOS',
          vistaDestino: state.vista,
          accionEtiqueta: 'Continuar',
          leida: false,
        };
        set({
          minutosJornadaActiva: 60,
          notificaciones: [toast, ...state.notificaciones].slice(0, 50),
          toastActivo: toast,
        });
      },

      simularJornadaExtendida5Horas: () => {
        const now = Date.now();
        const state = get();
        const toast: NotificacionOperativa = {
          id: `notif-5h-${now}`,
          ts: now,
          nivel: 'INFO_TINTA',
          titulo: 'Alerta ergonómica: +5h de uso continuo',
          mensaje:
            'Recomendamos activar Modo Oscuro y realizar una pausa activa de 10 minutos.',
          codigoReferencia: 'FATIGA-5H',
          destinatario: 'TODOS',
          vistaDestino: state.vista,
          accionEtiqueta: 'Revisar',
          leida: false,
        };
        set({
          minutosJornadaActiva: 330,
          temaVisual: state.autoOscuro5hActivo ? 'OSCURO' : state.temaVisual,
          notificaciones: [toast, ...state.notificaciones].slice(0, 50),
          toastActivo: toast,
        });
      },

      setTechoPresupuestoMensualGs: (techoGs) => {
        const normalizado = Math.max(500_000, Math.round(techoGs || 15_000_000));
        set({ techoPresupuestoMensualGs: normalizado });
      },

      reasignarYDestrabarPorSla: (tareaId, nuevoMiembroId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        const nuevoMiembro = state.miembros.find((m) => m.id === nuevoMiembroId);
        if (!tarea || !nuevoMiembro) {
          return {
            ok: false,
            error: 'No se encontró la tarea o el colaborador de reemplazo.',
          };
        }

        const actor = resolverActorActual(state);
        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                asignadoAIds: [nuevoMiembroId],
                estado: 'EN_PROGRESO' as const,
                bloqueada: false,
                motivoBloqueo: undefined,
                detalleBloqueo: undefined,
                respuestaLiderazgo: `Escalamiento SLA resuelto y reasignado a ${nuevoMiembro.nombre}`,
                resueltaPorId: actor.actorId,
                ultimaAccionTs: now,
              }
            : t
        );

        const nuevosMiembros = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );
        const { ledger } = registrarEventoEnLedger(state.ledgerInmutable, {
          idempotencyKey: `sla-reasignar-${tarea.id}-${now}`,
          ts: now,
          actorId: actor.actorId,
          tareaId: tarea.id,
          tipoEvento: 'TAREA_DESTRABADA',
          estadoAnterior: tarea.estado,
          estadoNuevo: 'EN_PROGRESO',
          modalidad: tarea.zona,
          detalle: `Escalamiento SLA: ${tarea.codigoReferencia} reasignada a ${nuevoMiembro.nombre}`,
          metadata: { sesionId: state.sesionActiva.id },
        });

        const notif: NotificacionOperativa = {
          id: `notif-sla-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `SLA resuelto en ${tarea.codigoReferencia}`,
          mensaje: `Tarea destrabada y reasignada a ${nuevoMiembro.nombre} por regla SLA.`,
          codigoReferencia: tarea.codigoReferencia,
          destinatario: 'TODOS',
          tareaId: tarea.id,
          vistaDestino: state.vista,
          accionEtiqueta: 'Ver tarea',
          leida: false,
        };

        set({
          tareas: nuevasTareas,
          miembros: nuevosMiembros,
          ledgerInmutable: ledger,
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });
        return { ok: true };
      },

      ejecutarRolloverSesionPendientes: (destinoSesionId) => {
        const now = Date.now();
        const state = get();
        const plan = planificarRolloverSesion({
          tareas: state.tareas,
          sesionActiva: state.sesionActiva,
          sesionesPlanificadas: state.sesionesPlanificadas,
          destinoSesionIdOpcional: destinoSesionId,
        });

        if (plan.tareasArrastrables.length === 0) {
          return {
            ok: false,
            movidasCount: 0,
            destinoTitulo: plan.destinoSesionTitulo,
          };
        }

        const idsArrastrar = new Set(plan.tareasArrastrables.map((t) => t.id));
        const nuevasTareas = state.tareas.map((t) =>
          idsArrastrar.has(t.id)
            ? {
                ...t,
                sesionId: plan.destinoSesionId,
                estado: 'PENDIENTE' as const,
                bloqueada: false,
                notasContexto: `${t.notasContexto ? `${t.notasContexto} · ` : ''}Rollover desde ${state.sesionActiva.tituloSesion || state.sesionActiva.id}`,
                ultimaAccionTs: now,
              }
            : t
        );

        const notif: NotificacionOperativa = {
          id: `notif-rollover-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `Rollover completado (${plan.tareasArrastrables.length} tareas)`,
          mensaje: `Se transfirieron ${plan.tareasArrastrables.length} tarea(s) hacia "${plan.destinoSesionTitulo}" conservando chats y documentos.`,
          codigoReferencia: 'ROLLOVER',
          destinatario: 'EQUIPO',
          vistaDestino: state.vista,
          accionEtiqueta: 'Revisar',
          leida: false,
        };

        set({
          tareas: nuevasTareas,
          miembros: sincronizarEquiposConTareas(state.miembros, nuevasTareas),
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });

        return {
          ok: true,
          movidasCount: plan.tareasArrastrables.length,
          destinoTitulo: plan.destinoSesionTitulo,
        };
      },

      setPaletaComandosAbierta: (paletaComandosAbierta) =>
        set({ paletaComandosAbierta }),

      firmarAprobacionEntregableTarea: (tareaId, decision, comentario) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) {
          return { ok: false, error: 'Tarea no encontrada para firma.' };
        }

        const actor = resolverActorActual(state);
        const firmaHash = generarFirmaHashEntregable({
          tareaId: tarea.id,
          autorId: actor.actorId,
          decision,
          nowTs: now,
        });

        const textoFirma =
          decision === 'APROBADO_FIRMA'
            ? `✓ Entregable APROBADO CON FIRMA (${firmaHash})${comentario ? `: ${comentario}` : ''}`
            : `↺ AJUSTES SOLICITADOS (${firmaHash})${comentario ? `: ${comentario}` : ''}`;

        const nuevoMsg: MensajeChatTarea = {
          id: `msg-firma-${now}`,
          tareaId: tarea.id,
          autorId: actor.actorId,
          autorNombre: actor.actorNombre,
          autorUsername: actor.actorUsername,
          autorRol: actor.actorRol,
          texto: textoFirma,
          esRevision: true,
          ts: now,
        };

        const nuevoRev: ComentarioRevisionItem = {
          id: `rev-firma-${now}`,
          autorId: actor.actorId,
          autorNombre: actor.actorNombre,
          autorUsername: actor.actorUsername,
          autorRol: actor.actorRol,
          texto: textoFirma,
          tipo: decision === 'APROBADO_FIRMA' ? 'CIERRE' : 'REVISION',
          ts: now,
        };

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado:
                  decision === 'APROBADO_FIRMA'
                    ? ('COMPLETADA' as const)
                    : t.estado,
                bloqueada: decision === 'APROBADO_FIRMA' ? false : t.bloqueada,
                estadoAprobacionEntregable: decision,
                aprobadoPorNombre: actor.actorNombre,
                aprobadoEnTs: now,
                firmaHashLedger: firmaHash,
                mensajesChat: [...(t.mensajesChat || []), nuevoMsg],
                comentariosRevision: [
                  ...(t.comentariosRevision || []),
                  nuevoRev,
                ],
                ultimaAccionTs: now,
              }
            : t
        );

        const { ledger } = registrarEventoEnLedger(state.ledgerInmutable, {
          idempotencyKey: `firma-entregable-${tarea.id}-${now}`,
          ts: now,
          actorId: actor.actorId,
          tareaId: tarea.id,
          tipoEvento:
            decision === 'APROBADO_FIRMA'
              ? 'TAREA_COMPLETADA'
              : 'CRITERIO_ACTUALIZADO',
          estadoAnterior: tarea.estado,
          estadoNuevo:
            decision === 'APROBADO_FIRMA' ? 'COMPLETADA' : tarea.estado,
          modalidad: tarea.zona,
          detalle: `${decision} en ${tarea.codigoReferencia} · Firma ${firmaHash}`,
          metadata: { sesionId: state.sesionActiva.id, firmaHash },
        });

        set({
          tareas: nuevasTareas,
          miembros: sincronizarEquiposConTareas(state.miembros, nuevasTareas),
          ledgerInmutable: ledger,
        });

        return { ok: true, firmaHash };
      },

      toggleAutoOscuro5h: () =>
        set((state) => ({ autoOscuro5hActivo: !state.autoOscuro5hActivo })),

      iniciarBloqueEnfoqueProtegido: (minutos = 50) => {
        const now = Date.now();
        const duracionMin = Math.max(10, Math.min(180, Math.round(minutos)));
        const hastaTs = now + duracionMin * 60_000;
        const state = get();
        const notif: NotificacionOperativa = {
          id: `notif-enfoque-${now}`,
          ts: now,
          nivel: 'INFO_TINTA',
          titulo: `Enfoque Protegido activo (${duracionMin} min)`,
          mensaje:
            'Avisos no críticos silenciados para concentración profunda estilo Viva Insights.',
          codigoReferencia: 'FOCO-50M',
          destinatario: 'TODOS',
          vistaDestino: state.vista,
          accionEtiqueta: 'Enfocado',
          leida: false,
        };
        set({
          bloqueEnfoqueProtegidoHastaTs: hastaTs,
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });
      },

      finalizarBloqueEnfoqueProtegido: () =>
        set({ bloqueEnfoqueProtegidoHastaTs: null }),

      cargarSimulacionMacro10Empresas: () => {
        const now = Date.now();
        const state = get();
        const sim = ejecutarSimulacionMacro10Empresas(now);
        const mat = sim.estadoMaterializado;
        const adminCuenta = mat.cuentasRegistradas[0];
        const mantenerSesionAdmin =
          state.sesionAuthActiva?.rol === 'ADMIN_CORP' &&
          mat.cuentasRegistradas.some(
            (c) => c.idUsuario === state.sesionAuthActiva?.usuarioId
          );

        const sesionAuthFinal: SesionAutenticadaSitto =
          mantenerSesionAdmin && state.sesionAuthActiva
            ? state.sesionAuthActiva
            : emitirTokenSesionSitto(adminCuenta, now);

        const ledgerSim = construirLedgerInicialDesdeTareas(
          mat.tareas,
          mat.sesionActiva.id,
          now
        );

        const notifSim: NotificacionOperativa = {
          id: `notif-sim-macro-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `Simulación Enterprise activa (${sim.totalEmpresas} empresas · ${sim.totalUsuarios} usuarios)`,
          mensaje: `${sim.totalEquipos} equipos, ${sim.totalTareas} tareas y ${sim.totalDocumentosDigitales} documentos digitales auditados.`,
          codigoReferencia: 'SIM-10EMP',
          destinatario: 'TODOS',
          vistaDestino: state.vista,
          accionEtiqueta: 'Auditar',
          leida: false,
        };

        set({
          cuentasRegistradas: mat.cuentasRegistradas,
          sesionAuthActiva: sesionAuthFinal,
          rolActivo: sesionAuthFinal.rol,
          adminId: adminCuenta.idUsuario,
          liderId: mat.equipoLideres[0]?.liderId || adminCuenta.idUsuario,
          operadorId:
            mat.miembros.find((m) => m.rol === 'COLABORADOR')?.id ||
            mat.miembros[0]?.id ||
            '',
          empresas: mat.empresas,
          equipos: mat.equipos,
          empresaLideres: mat.empresaLideres,
          empresaMiembros: mat.empresaMiembros,
          equipoLideres: mat.equipoLideres,
          equipoMiembros: mat.equipoMiembros,
          espaciosPorEquipo: mat.espaciosPorEquipo,
          miembrosPorEquipo: mat.miembrosPorEquipo,
          empresaActivaId: mat.empresaActivaId,
          equipoActivoId: mat.equipoActivoId,
          politicaModalidad: mat.politicaModalidad,
          sesionActiva: mat.sesionActiva,
          sesionesPlanificadas: mat.sesionesPlanificadas,
          miembros: mat.miembros,
          tareas: mat.tareas,
          objetivos: mat.objetivos,
          bloqueos: mat.bloqueos,
          ledgerInmutable: ledgerSim,
          perfilTraficoSimulado: 'EMPRESARIAL_ALTO',
          ultimaSimulacionMacro: sim,
          notificaciones: [notifSim, ...state.notificaciones].slice(0, 50),
          toastActivo: notifSim,
          trazasBackend: [
            registrarTrazaApiSimulada({
              metodo: 'POST',
              endpoint: '/api/v1/simulacion/enterprise-10-empresas',
              actorId: sesionAuthFinal.usuarioId,
              statusCode: 201,
              latenciaMs: 19,
              resumenPayload: `${sim.totalEmpresas} empresas · ${sim.totalEquipos} equipos · ${sim.totalUsuarios} usuarios`,
              nowTs: now,
            }),
            ...state.trazasBackend,
          ].slice(0, 40),
        });

        return sim;
      },

      dispararNotificacionPrueba: async () => {
        const now = Date.now();
        const state = get();
        const notif: NotificacionOperativa = {
          id: `notif-test-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: 'Notificaciones de Sitto activas',
          mensaje:
            'Recibirás alertas en tu dispositivo cuando te asignen tareas, respondan bloqueos o inicie una sesión de equipo.',
          codigoReferencia: 'SITTO-OS',
          espacioNombre: state.sesionActiva.espacioTrabajoNombre,
          destinatario: 'TODOS',
          vistaDestino: state.vista,
          accionEtiqueta: 'Entendido',
          leida: false,
        };

        const enviado = await dispararNotificacionDispositivo(notif);
        set({
          notificaciones: [notif, ...state.notificaciones].slice(0, 50),
          toastActivo: notif,
        });
        return enviado;
      },
    }),
    {
      name: 'sitto-workspace-general-v6',
      skipHydration: true,
      storage: createJSONStorage(() =>
        typeof window !== 'undefined'
          ? window.localStorage
          : {
              getItem: () => null,
              setItem: () => {},
              removeItem: () => {},
            }
      ),
      merge: (persistedState: any, currentState: SittoOpsStore) => {
        if (!persistedState || typeof persistedState !== 'object') {
          return currentState;
        }
        const rolesValidos: RolOperativo[] = [
          'LIDER_EQUIPO',
          'COLABORADOR',
          'ADMIN_CORP',
        ];
        const vistasValidas: VistaSitto[] = [
          'TORRE',
          'MODALIDAD',
          'EQUIPO',
          'PISO',
          'MI_SESION',
          'ADMIN_GOBERNANZA',
          'DATOS',
          'CHATS',
        ];

        const sesionBase =
          currentState?.sesionActiva || ESTADO_VIRGEN_SSR.sesionActiva;
        const sesionPersist =
          persistedState.sesionActiva &&
          typeof persistedState.sesionActiva === 'object'
            ? persistedState.sesionActiva
            : {};

        const sesionAuthActiva: SesionAutenticadaSitto | null =
          persistedState.sesionAuthActiva === undefined
            ? currentState.sesionAuthActiva
            : persistedState.sesionAuthActiva;

        const rolBase: RolOperativo = sesionAuthActiva
          ? sesionAuthActiva.rol
          : rolesValidos.includes(persistedState.rolActivo)
            ? persistedState.rolActivo
            : currentState.rolActivo;

        const vistaCruda: VistaSitto = vistasValidas.includes(persistedState.vista)
          ? persistedState.vista
          : currentState.vista;

        const vistaFinal = sesionAuthActiva
          ? vistaPermitidaParaRol(rolBase, vistaCruda)
          : vistaCruda;

        return {
          ...currentState,
          ...persistedState,
          rolActivo: rolBase,
          vista: vistaFinal,
          liderId: persistedState.liderId ?? currentState.liderId,
          operadorId: persistedState.operadorId ?? currentState.operadorId,
          adminId: persistedState.adminId ?? currentState.adminId,
          empresas: Array.isArray(persistedState.empresas)
            ? persistedState.empresas
            : currentState.empresas,
          equipos: Array.isArray(persistedState.equipos)
            ? persistedState.equipos
            : currentState.equipos,
          empresaLideres: Array.isArray(persistedState.empresaLideres)
            ? persistedState.empresaLideres
            : currentState.empresaLideres,
          empresaMiembros: Array.isArray(persistedState.empresaMiembros)
            ? persistedState.empresaMiembros
            : currentState.empresaMiembros,
          equipoLideres: Array.isArray(persistedState.equipoLideres)
            ? persistedState.equipoLideres
            : currentState.equipoLideres,
          equipoMiembros: Array.isArray(persistedState.equipoMiembros)
            ? persistedState.equipoMiembros
            : currentState.equipoMiembros,
          empresaActivaId:
            typeof persistedState.empresaActivaId === 'string'
              ? persistedState.empresaActivaId
              : currentState.empresaActivaId,
          equipoActivoId:
            typeof persistedState.equipoActivoId === 'string'
              ? persistedState.equipoActivoId
              : currentState.equipoActivoId,
          espaciosPorEquipo:
            persistedState.espaciosPorEquipo &&
            typeof persistedState.espaciosPorEquipo === 'object'
              ? persistedState.espaciosPorEquipo
              : currentState.espaciosPorEquipo,
          miembrosPorEquipo:
            persistedState.miembrosPorEquipo &&
            typeof persistedState.miembrosPorEquipo === 'object'
              ? persistedState.miembrosPorEquipo
              : currentState.miembrosPorEquipo,
          cuentasRegistradas: Array.isArray(persistedState.cuentasRegistradas)
            ? persistedState.cuentasRegistradas
            : currentState.cuentasRegistradas,
          invitacionesEquipo: Array.isArray(persistedState.invitacionesEquipo)
            ? persistedState.invitacionesEquipo
            : currentState.invitacionesEquipo,
          sesionAuthActiva,
          intentosFallidosLogin:
            typeof persistedState.intentosFallidosLogin === 'number'
              ? persistedState.intentosFallidosLogin
              : 0,
          ultimoIntentoFallidoTs:
            typeof persistedState.ultimoIntentoFallidoTs === 'number'
              ? persistedState.ultimoIntentoFallidoTs
              : 0,
          politicaModalidad: {
            ...currentState.politicaModalidad,
            ...(persistedState.politicaModalidad || {}),
          },
          sesionActiva: {
            ...ESTADO_VIRGEN_SSR.sesionActiva,
            ...sesionBase,
            ...sesionPersist,
            modalidadUbicacion:
              sesionPersist.modalidadUbicacion ||
              sesionBase.modalidadUbicacion ||
              'OFICINA_PROPIA',
            estadoSesion:
              sesionPersist.estadoSesion ||
              sesionBase.estadoSesion ||
              'PLANIFICADA',
          },
          sesionesPlanificadas: Array.isArray(
            persistedState.sesionesPlanificadas
          )
            ? persistedState.sesionesPlanificadas
            : currentState.sesionesPlanificadas,
          perfilTraficoSimulado:
            persistedState.perfilTraficoSimulado || 'LOCAL_DEMO',
          trazasBackend: Array.isArray(persistedState.trazasBackend)
            ? persistedState.trazasBackend
            : currentState.trazasBackend,
          miembros: Array.isArray(persistedState.miembros)
            ? persistedState.miembros
            : currentState.miembros,
          tareas: Array.isArray(persistedState.tareas)
            ? persistedState.tareas
            : currentState.tareas,
          objetivos: Array.isArray(persistedState.objetivos)
            ? persistedState.objetivos
            : currentState.objetivos,
          bloqueos: Array.isArray(persistedState.bloqueos)
            ? persistedState.bloqueos
            : currentState.bloqueos,
          eventos: Array.isArray(persistedState.eventos)
            ? persistedState.eventos
            : currentState.eventos,
          ledgerInmutable: Array.isArray(persistedState.ledgerInmutable)
            ? persistedState.ledgerInmutable
            : construirLedgerInicialDesdeTareas(
                Array.isArray(persistedState.tareas)
                  ? persistedState.tareas
                  : currentState.tareas,
                persistedState.sesionActiva?.id || currentState.sesionActiva.id
              ),
          notificaciones: Array.isArray(persistedState.notificaciones)
            ? persistedState.notificaciones
            : currentState.notificaciones,
          temaVisual:
            persistedState.temaVisual === 'OSCURO' ? 'OSCURO' : 'CLARO',
          escalaTexto:
            persistedState.escalaTexto === 'GRANDE' ? 'GRANDE' : 'NORMAL',
          densidadInterfaz:
            persistedState.densidadInterfaz === 'COMPACTA'
              ? 'COMPACTA'
              : 'COMODA',
          minutosJornadaActiva:
            typeof persistedState.minutosJornadaActiva === 'number'
              ? persistedState.minutosJornadaActiva
              : currentState.minutosJornadaActiva,
          nivelCapacitacionUsuario:
            persistedState.nivelCapacitacionUsuario === 'INICIAL' ||
            persistedState.nivelCapacitacionUsuario === 'AVANZADO'
              ? persistedState.nivelCapacitacionUsuario
              : 'INTERMEDIO',
          techoPresupuestoMensualGs:
            typeof persistedState.techoPresupuestoMensualGs === 'number'
              ? persistedState.techoPresupuestoMensualGs
              : currentState.techoPresupuestoMensualGs,
          autoOscuro5hActivo:
            typeof persistedState.autoOscuro5hActivo === 'boolean'
              ? persistedState.autoOscuro5hActivo
              : currentState.autoOscuro5hActivo,
          bloqueEnfoqueProtegidoHastaTs:
            typeof persistedState.bloqueEnfoqueProtegidoHastaTs === 'number'
              ? persistedState.bloqueEnfoqueProtegidoHastaTs
              : null,
        };
      },
      partialize: (state) => ({
        rolActivo: state.rolActivo,
        vista: state.vista,
        liderId: state.liderId,
        operadorId: state.operadorId,
        adminId: state.adminId,
        empresas: state.empresas,
        equipos: state.equipos,
        empresaLideres: state.empresaLideres,
        empresaMiembros: state.empresaMiembros,
        equipoLideres: state.equipoLideres,
        equipoMiembros: state.equipoMiembros,
        empresaActivaId: state.empresaActivaId,
        equipoActivoId: state.equipoActivoId,
        espaciosPorEquipo: state.espaciosPorEquipo,
        miembrosPorEquipo: state.miembrosPorEquipo,
        cuentasRegistradas: state.cuentasRegistradas,
        invitacionesEquipo: state.invitacionesEquipo,
        sesionAuthActiva: state.sesionAuthActiva,
        intentosFallidosLogin: state.intentosFallidosLogin,
        ultimoIntentoFallidoTs: state.ultimoIntentoFallidoTs,
        politicaModalidad: state.politicaModalidad,
        sesionActiva: state.sesionActiva,
        sesionesPlanificadas: state.sesionesPlanificadas,
        perfilTraficoSimulado: state.perfilTraficoSimulado,
        trazasBackend: state.trazasBackend,
        miembros: state.miembros,
        tareas: state.tareas,
        objetivos: state.objetivos,
        bloqueos: state.bloqueos,
        eventos: state.eventos,
        ledgerInmutable: state.ledgerInmutable,
        notificaciones: state.notificaciones,
        temaVisual: state.temaVisual,
        escalaTexto: state.escalaTexto,
        densidadInterfaz: state.densidadInterfaz,
        minutosJornadaActiva: state.minutosJornadaActiva,
        nivelCapacitacionUsuario: state.nivelCapacitacionUsuario,
        techoPresupuestoMensualGs: state.techoPresupuestoMensualGs,
        autoOscuro5hActivo: state.autoOscuro5hActivo,
        bloqueEnfoqueProtegidoHastaTs: state.bloqueEnfoqueProtegidoHastaTs,
      }),
    }
  )
);

let rehidratacionPromise: Promise<void> | null = null;

/**
 * Rehidrata el almacenamiento del cliente después de completar la hidratación
 * inicial de React, preservando arranque 100% limpio sin datos ficticios precargados.
 */
export function asegurarRehidratacionSitto(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (useSittoOpsStore.persist.hasHydrated()) {
    return Promise.resolve();
  }
  if (!rehidratacionPromise) {
    rehidratacionPromise = Promise.resolve(useSittoOpsStore.persist.rehydrate()).then(
      () => undefined
    );
  }
  return rehidratacionPromise;
}

let serverSyncInFlight: Promise<boolean> | null = null;
let lastServerSessionCheckAt = 0;
let lastServerSessionUnauthAt = 0;
const SERVER_SESSION_CHECK_TTL_MS = 45_000;
const SERVER_SESSION_UNAUTH_COOLDOWN_MS = 30_000;

export function resetServerSessionSyncCache(): void {
  lastServerSessionCheckAt = 0;
  lastServerSessionUnauthAt = 0;
}

/**
 * Sincroniza la cookie HttpOnly `sitto_id_session` (y su refresh token rotativo)
 * con el store Zustand. Detiene peticiones redundantes tras cierre de sesión explícito
 * y usa `?silent=1` para evitar errores 401 en consola en visitas anónimas.
 */
export async function sincronizarSesionServidorSiAplica(
  force = false
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  await asegurarRehidratacionSitto();
  const state = useSittoOpsStore.getState();
  const now = Date.now();

  if (!force) {
    try {
      if (window.sessionStorage.getItem('sitto_logged_out') === '1') {
        if (state.sesionAuthActiva) {
          state.purgarDatosSensiblesSesion();
        }
        return false;
      }
    } catch {
      // ignore storage errors
    }

    if (
      !state.sesionAuthActiva &&
      lastServerSessionUnauthAt > 0 &&
      now - lastServerSessionUnauthAt < SERVER_SESSION_UNAUTH_COOLDOWN_MS
    ) {
      return false;
    }

    if (
      lastServerSessionCheckAt > 0 &&
      now - lastServerSessionCheckAt < SERVER_SESSION_CHECK_TTL_MS &&
      state.sesionAuthActiva &&
      state.sesionAuthActiva.avatarUrl !== undefined
    ) {
      return true;
    }
  } else {
    try {
      window.sessionStorage.removeItem('sitto_logged_out');
    } catch {
      // ignore storage errors
    }
  }

  if (serverSyncInFlight) return serverSyncInFlight;
  serverSyncInFlight = (async () => {
    try {
      const res = await fetch('/api/v1/iam/session?silent=1', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401) {
        const activeSession = useSittoOpsStore.getState().sesionAuthActiva;
        if (
          activeSession?.tokenId === 'demo-local-session' &&
          isLocalScreenshotDemoClient()
        ) {
          return true;
        }
        lastServerSessionCheckAt = 0;
        lastServerSessionUnauthAt = Date.now();
        if (activeSession) {
          useSittoOpsStore.getState().purgarDatosSensiblesSesion();
        }
        return false;
      }
      if (!res.ok) return Boolean(useSittoOpsStore.getState().sesionAuthActiva);
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        authenticated?: boolean;
        account?: DbLoginHydrationPayload['account'] | null;
        companies?: DbLoginHydrationPayload['companies'];
        teammates?: DbLoginHydrationPayload['teammates'];
      };
      if (data.ok && data.account) {
        lastServerSessionCheckAt = Date.now();
        lastServerSessionUnauthAt = 0;
        useSittoOpsStore.getState().hidratarSesionDesdeServidor({
          account: data.account,
          companies: data.companies ?? [],
          teammates: data.teammates ?? [],
        });
        return true;
      }
      lastServerSessionCheckAt = 0;
      lastServerSessionUnauthAt = Date.now();
      if (useSittoOpsStore.getState().sesionAuthActiva) {
        useSittoOpsStore.getState().purgarDatosSensiblesSesion();
      }
      return false;
    } catch {
      return Boolean(useSittoOpsStore.getState().sesionAuthActiva);
    } finally {
      serverSyncInFlight = null;
    }
  })();
  return serverSyncInFlight;
}
