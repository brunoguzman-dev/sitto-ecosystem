// ============================================================================
// SITTO WORKSPACE & ORCHESTRATION: MODELO DE DATOS Y CONTRATOS TYPESCRIPT
// Basado en la Arquitectura Oficial de Sitto (ERD 16 Entidades + Épica 2)
// Para Empresas, Líderes de Equipo, PyMEs y Equipos Freelance
// ============================================================================

export type RolOperativo =
  | 'LIDER_EQUIPO'   // Líder de Equipo / Project Manager / Scrum Master
  | 'COLABORADOR'    // Profesional / Especialista / Freelancer
  | 'ADMIN_CORP';    // Administrador de Cuenta / Operaciones

export type ModalidadUbicacion =
  | 'OFICINA_PROPIA' // Sede central u oficina propia de la empresa
  | 'COWORKING'      // Espacio de coworking aliado verificado por Sitto
  | 'CAFETERIA'      // Cafetería de trabajo verificada (Sello Sitto)
  | 'HOME';          // Trabajo remoto / Home office

/** Alias para compatibilidad semántica con selectores de ubicación/espacio */
export type ZonaId = ModalidadUbicacion;

export type TipoDinamica =
  | 'FOCO'           // Deep work y concentración individual o grupal
  | 'PLANNING'       // Planificación de sprint, objetivos o roadmap
  | 'REUNION'        // Alineación con equipo o cliente, revisión y acuerdos
  | 'EJECUCION';     // Desarrollo, diseño, operaciones y entrega continua

/** Alias para compatibilidad semántica con categorización de tareas */
export type TipoOperacion = TipoDinamica;

export type EstadoTarea =
  | 'PENDIENTE'
  | 'EN_PROGRESO'
  | 'BLOQUEADA'
  | 'COMPLETADA';

export type PrioridadTarea = 'ALTA' | 'MEDIA' | 'BAJA';

export type OrigenHerramienta =
  | 'NATIVO_SITTO'
  | 'GITHUB'
  | 'JIRA'
  | 'LINEAR'
  | 'NOTION';

export type MotivoBloqueo =
  | 'FALTA_INFORMACION'
  | 'DEPENDENCIA_EXTERNA'
  | 'BLOQUEO_TECNICO'
  | 'APROBACION_LIDER';

export type DiaSemana = 'LUN' | 'MAR' | 'MIE' | 'JUE' | 'VIE';

export type DedicacionMiembro =
  | 'FULL_TIME'
  | 'PART_TIME'
  | 'FREELANCE_EXTERNO';

export interface HorarioDiaPersonal {
  modalidad: ModalidadUbicacion;
  horario: string;
  espacio?: string;
}

export interface MiembroEquipo {
  id: string;
  nombre: string;
  username?: string;
  email: string;
  rol: RolOperativo;
  zonaActual: ModalidadUbicacion;
  espacioActualNombre: string;
  /** Derivado en tiempo real desde las tareas activas */
  tareaActivaId?: string;
  disponible: boolean;
  checkinSesion: boolean;
  iniciales: string;
  especialidad: string;
  area?: string;
  espaciosAsignados?: string[];
  telefono?: string;
  dedicacion?: DedicacionMiembro;
  horarioHabitual?: string;
  matrizSemanalPersonal?: Record<DiaSemana, HorarioDiaPersonal>;
}

export interface PoliticaModalidadEquipo {
  id: string;
  equipoId: string;
  nombreEquipo: string;
  organizacionNombre: string;
  tipoEquipo: 'EMPRESA' | 'PYME' | 'FREELANCE_SQUAD';
  modalidadPredominante: 'HIBRIDO' | 'REMOTO' | 'OFICINA';
  matrizDiasSemana: Record<DiaSemana, ModalidadUbicacion>;
  horarioNucleoSincrono: string;
  exigeObjetivoEnReserva: boolean;
  diasMinimosPresenciales: number;
  esquemaJornada?: 'L_V' | 'L_S' | 'L_D';
  matrizFinSemana?: {
    SAB?: ModalidadUbicacion;
    DOM?: ModalidadUbicacion;
  };
  turnoExtraDemanda?: {
    activo: boolean;
    nota?: string;
  };
}

export type EstadoSesionTrabajo =
  | 'PLANIFICADA'
  | 'ACTIVA'
  | 'PAUSA'
  | 'CERRADA';

export interface ParticipanteSesion {
  usuarioId: string;
  rolEnSesion: 'ORGANIZADOR' | 'REQUERIDO' | 'OPCIONAL';
  modoAsistencia: 'PRESENCIAL_SITIO' | 'REMOTO_SINCRONO';
  estadoConfirmacion: 'PENDIENTE' | 'CONFIRMADO' | 'RECHAZADO';
  checkinValidado: boolean;
  checkinHora?: string;
}

export interface PulsoCalidadSesion {
  id: string;
  sesionId: string;
  espacioNombre: string;
  usuarioId: string;
  usuarioNombre: string;
  calificacionGeneral: 1 | 2 | 3 | 4 | 5;
  wifiEstable: boolean;
  confortAcustico: boolean;
  observaciones?: string;
  ts: number;
}

export type CadenciaSesion =
  | 'DIARIA'
  | 'SEMANAL'
  | 'MENSUAL'
  | 'TRIMESTRAL'
  | 'SEMESTRAL'
  | 'ANUAL'
  | 'PUNTUAL';

export interface SesionTrabajo {
  id: string;
  equipoId: string;
  creadorId: string;
  espacioTrabajoNombre: string;
  tituloSesion: string;
  tipoDinamica: TipoDinamica;
  modalidadUbicacion: ModalidadUbicacion;
  objetivoGeneralSesion: string;
  fecha: string;
  fechaFin?: string;
  cadencia?: CadenciaSesion;
  plantillaId?: string;
  hitosClave?: string[];
  horarioProgramado: string;
  presupuestoAutorizadoGuaranies: number;
  estadoSesion: EstadoSesionTrabajo;
  notaCierreResultados?: string;
  objetivoIds?: string[];
  documentosAdjuntos?: RecursoAdjuntoTarea[];
  comentariosRevision?: ComentarioRevisionItem[];
  participantes: ParticipanteSesion[];
  pulsosCalidad: PulsoCalidadSesion[];
}

export type EstadoObjetivoSitto =
  | 'ACTIVO'
  | 'EN_RIESGO'
  | 'LOGRADO'
  | 'ARCHIVADO';

export interface ObjetivoSitto {
  id: string;
  empresaId?: string;
  equipoId?: string;
  codigo: string;
  titulo: string;
  descripcion: string;
  indicadorClave?: string;
  area?: string;
  rolResponsable?: RolOperativo;
  responsableIds: string[];
  sesionIds: string[];
  espacioObjetivoNombre?: string;
  fechaLimite?: string;
  estado: EstadoObjetivoSitto;
  creadoPorId: string;
  creadoEnTs: number;
}

export interface MensajeChatTarea {
  id: string;
  tareaId: string;
  autorId: string;
  autorNombre: string;
  autorUsername: string;
  autorRol: RolOperativo;
  texto: string;
  adjunto?: RecursoAdjuntoTarea;
  esRevision?: boolean;
  ts: number;
}

export interface ComentarioRevisionItem {
  id: string;
  autorId: string;
  autorNombre: string;
  autorUsername: string;
  autorRol: RolOperativo;
  texto: string;
  tipo: 'COMENTARIO' | 'REVISION' | 'CIERRE';
  adjunto?: RecursoAdjuntoTarea;
  ts: number;
}

export type TipoRecursoAdjunto = 'LINK' | 'MATERIAL' | 'IMAGEN' | 'ARCHIVO';

export interface RecursoAdjuntoTarea {
  id: string;
  tipo: TipoRecursoAdjunto;
  titulo: string;
  urlOContenido: string;
  nombreArchivo?: string;
  mimeType?: string;
  tamanoBytes?: number;
  subidoPorId: string;
  ts: number;
}

export interface ItemChecklistEntregable {
  id: string;
  texto: string;
  completado: boolean;
}

export interface TareaOperativa {
  id: string;
  sesionId: string;
  codigoReferencia: string;        // Ej: "OBJ-101", "LIN-204", "SIT-08"
  proyectoCliente?: string;        // Ej: "Lanzamiento SaaS", "Cliente Fintech", "Operaciones Q4"
  titulo: string;
  criterioExitoEntregable: string; // Qué define que la tarea está lista (DoD)
  checklist: ItemChecklistEntregable[];
  tipo: TipoDinamica;
  zona: ModalidadUbicacion;
  prioridad: PrioridadTarea;
  origenHerramienta: OrigenHerramienta;
  idTicketExternoApi?: string;
  estado: EstadoTarea;

  // Responsables
  creadoPorId: string;
  asignadoAIds: string[];

  // Recursos, relaciones y contexto
  objetivoIds?: string[];
  dependeDeTareaIds?: string[];
  relacionadaConTareaIds?: string[];
  enlaceRecursoNube?: string;      // Figma, Google Doc, Repo, Notion
  notasContexto?: string;
  materialesRequeridos?: string;   // Insumos, herramientas o referencias necesarias
  recursosAdjuntos?: RecursoAdjuntoTarea[];
  mensajesChat?: MensajeChatTarea[];
  comentariosRevision?: ComentarioRevisionItem[];
  respuestaLiderazgo?: string;     // Respuesta directa del líder al destrabar
  resueltaPorId?: string;
  evidenciaEntrega?: string;       // Nota o link de cierre
  estadoAprobacionEntregable?:
    | 'PENDIENTE_REVISION'
    | 'APROBADO_FIRMA'
    | 'AJUSTES_SOLICITADOS';
  aprobadoPorNombre?: string;
  aprobadoEnTs?: number;
  firmaHashLedger?: string;

  // Bloqueos e impedimentos
  bloqueada: boolean;
  motivoBloqueo?: MotivoBloqueo;
  detalleBloqueo?: string;

  // Tiempos y plazos
  fechaCreacion: string;
  fechaLimite?: string;
  horaLimite?: string;
  horaInicioReal?: string;
  horaFinReal?: string;
  tiempoEstimadoMinutos: number;
  tiempoAcumuladoMinutos: number;

  inicioTs?: number;
  finTs?: number;
  bloqueoDesdeTs?: number;
  bloqueoTotalMs: number;
  ultimaAccionTs: number;
}

export interface RegistroBloqueo {
  id: string;
  tareaId: string;
  motivo: MotivoBloqueo;
  detalle?: string;
  reportadoPorId: string;
  desdeTs: number;
  hastaTs?: number;
  resueltoPorId?: string;
  respuesta?: string;
}

export type CategoriaEvento =
  | 'SESION'
  | 'MODALIDAD'
  | 'CHECKIN'
  | 'ASIGNACION'
  | 'INICIO'
  | 'AVANCE'
  | 'BLOQUEO'
  | 'DESBLOQUEO'
  | 'CIERRE'
  | 'PULSO_CALIDAD';

export interface EventoTelemetria {
  id: string;
  ts: number;
  actorId: string;
  categoria: CategoriaEvento;
  zona: ModalidadUbicacion;
  tareaId?: string;
  texto: string;
}

export type NivelNotificacion = 'CRITICA_VINO' | 'OPERATIVA_OLIVA' | 'INFO_TINTA';

export type DestinatarioNotificacion =
  | 'LIDERAZGO'
  | 'EQUIPO'
  | 'SESION'
  | 'TODOS';

export type VistaSitto =
  | 'TORRE'            // Líder: Tablero de Equipo y Objetivos
  | 'MODALIDAD'        // Líder: Plan Semanal y Agenda de Sesiones
  | 'EQUIPO'           // Líder: Gestión de Equipo, Miembros, Horarios y Estructura
  | 'PISO'             // Miembro: Mi Foco y Entregables Hoy
  | 'MI_SESION'        // Miembro: Mi Check-in, Espacio y Pulso de Calidad
  | 'ADMIN_GOBERNANZA' // Administrador: Gobernanza, Presupuestos y Usuarios
  | 'DATOS'            // Administrador / Líder: Rendimiento, Auditoría y Bitácora
  | 'CHATS';           // Todos los roles: Canales privados por tarea y documentos

export interface NotificacionOperativa {
  id: string;
  ts: number;
  nivel: NivelNotificacion;
  titulo: string;
  mensaje: string;
  codigoReferencia?: string;
  espacioNombre?: string;
  destinatario: DestinatarioNotificacion;
  miembroDestinoId?: string;
  tareaId?: string;
  vistaDestino: VistaSitto;
  accionEtiqueta: string;
  leida: boolean;
}

export interface MetricaTelemetriaSitto {
  id: string;
  fechaSesion: string;
  totalTareasCompletadas: number;
  porcentajeCumplimientoSesion: number;
  tiempoPromedioPorDinamica: Record<TipoDinamica, number>;
  tiempoPerdidoEnBloqueosMinutos: number;
  calificacionPromedioEspacio: number;
  checkinsValidadosCount: number;
  totalParticipantesCount: number;
}

export interface InvitacionEquipoLocal {
  id: string;
  codigo: string;
  equipoId: string;
  equipoNombre: string;
  organizacionNombre: string;
  creadoPorId: string;
  emailInvitado?: string;
  enlaceLocal: string;
  creadoEnTs: number;
  usadaPorId?: string;
  estado: 'PENDIENTE' | 'ACEPTADA' | 'REVOCADA';
}


// ============================================================================
// MODELO RELACIONAL OFICIAL SITTO: EMPRESA — EQUIPO — LÍDER — MIEMBRO
// - EMPRESA — EQUIPO (1 : N)
// - EMPRESA — LÍDER (N : M)
// - EMPRESA — MIEMBRO (N : M)
// - EQUIPO — LÍDER (N : M)
// - EQUIPO — MIEMBRO (N : M)
// - LÍDER — MIEMBRO (N : M derivada vía EQUIPO)
// ============================================================================

export interface EmpresaSitto {
  id: string;
  nombre: string;
  tipoEmpresa: 'EMPRESA' | 'PYME' | 'FREELANCE_SQUAD';
  creadaPorId: string;
  creadaEnTs: number;
}

export interface EquipoSitto {
  id: string;
  /** Relación obligatoria 1..1: cada Equipo pertenece a una única Empresa */
  empresaId: string;
  nombre: string;
  tipoEquipo: 'EMPRESA' | 'PYME' | 'FREELANCE_SQUAD';
  creadoPorId: string;
  creadoEnTs: number;
}

export interface EmpresaLiderRelacion {
  empresaId: string;
  liderId: string;
  desdeTs: number;
}

export interface EmpresaMiembroRelacion {
  empresaId: string;
  miembroId: string;
  desdeTs: number;
}

export interface EquipoLiderRelacion {
  equipoId: string;
  liderId: string;
  desdeTs: number;
}

export interface EquipoMiembroRelacion {
  equipoId: string;
  miembroId: string;
  zonaPreferida?: ModalidadUbicacion;
  horarioHabitual?: string;
  desdeTs: number;
}

/** Relación derivada LÍDER — MIEMBRO (N:M) obtenida exclusivamente vía EQUIPO */
export interface RelacionLiderMiembroDerivada {
  liderId: string;
  miembroId: string;
  equipoIds: string[];
  empresaIds: string[];
}

export interface ResultadoValidacionCardinalidades {
  valida: boolean;
  errores: string[];
  advertencias: string[];
  resumenCardinalidades: {
    empresaEquipo_1aN: boolean;
    empresaLider_NaM: boolean;
    empresaMiembro_NaM: boolean;
    equipoLider_NaM: boolean;
    equipoMiembro_NaM: boolean;
    liderMiembro_DerivadaViaEquipo: boolean;
  };
}

/**
 * Proyección pública de miembro/líder visible entre colaboradores, líderes y
 * administradores. Excluye estrictamente credenciales, hashes, teléfonos y
 * correos privados.
 */
export interface PerfilMiembroPublico {
  id: string;
  nombre: string;
  username: string;
  iniciales: string;
  especialidad: string;
  area?: string;
  espaciosAsignados?: string[];
  rol: RolOperativo;
  dedicacion?: DedicacionMiembro;
  horarioHabitual?: string;
  matrizSemanalPersonal?: Record<DiaSemana, HorarioDiaPersonal>;
  zonaActual: ModalidadUbicacion;
  espacioActualNombre: string;
  checkinSesion: boolean;
  disponible: boolean;
  tareaActivaId?: string;
  tareaActivaTitulo?: string;
  cumplimientoPersonalPct?: number;
  sesionesAsociadasCount?: number;
  objetivosAsociados?: {
    id: string;
    codigo: string;
    titulo: string;
    estado: EstadoObjetivoSitto;
  }[];
  empresas: { id: string; nombre: string }[];
  equipos: { id: string; nombre: string; empresaId: string }[];
  lideresReporta: { id: string; nombre: string; username: string; equipoIds: string[] }[];
  miembrosSupervisa: { id: string; nombre: string; username: string; equipoIds: string[] }[];
}

export interface WorkspaceEquipoSnapshot {
  politicaModalidad: PoliticaModalidadEquipo;
  sesionActiva: SesionTrabajo;
  sesionesPlanificadas: SesionTrabajo[];
  objetivos?: ObjetivoSitto[];
  tareas: TareaOperativa[];
  bloqueos: RegistroBloqueo[];
}
