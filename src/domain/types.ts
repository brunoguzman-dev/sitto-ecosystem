// ============================================================================
// DOMINIO PURO SITTO: CONTRATOS Y TIPOS DE DOMINIO (ERD OFICIAL SITTO)
// Cero dependencias de React, navegador o librerías externas.
// ============================================================================

export type RolAccesoSitto =
  | 'ADMIN'
  | 'LIDER'
  | 'COLABORADOR'
  | 'ALIADO'
  | 'AUDITOR';

export type ModalidadUbicacion =
  | 'OFICINA_PROPIA'
  | 'COWORKING'
  | 'CAFETERIA'
  | 'HOME';

export type TipoDinamica =
  | 'FOCO'
  | 'PLANNING'
  | 'REUNION'
  | 'EJECUCION';

export type EstadoCumplimientoTarea =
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

export type DiaSemanaDomain = 'LUN' | 'MAR' | 'MIE' | 'JUE' | 'VIE';

export type MotivoBloqueo =
  | 'FALTA_INFORMACION'
  | 'DEPENDENCIA_EXTERNA'
  | 'BLOQUEO_TECNICO'
  | 'APROBACION_LIDER';

export interface OrganizacionCorporativa {
  idOrganizacion: string;
  nombreComercial: string;
  razonSocial: string;
  rucTributario?: string;
  planSaasContratado: 'FREE_TRIAL' | 'PRO_TEAM' | 'ENTERPRISE';
  estadoCuenta: 'ACTIVA' | 'SUSPENDIDA';
}

export interface EquipoSitto {
  idEquipo: string;
  idOrganizacion: string;
  idLiderResponsable: string;
  nombreEquipo: string;
  modalidadPredominante: 'HIBRIDO' | 'REMOTO' | 'OFICINA';
}

export interface UsuarioProfesional {
  idUsuario: string;
  idOrganizacion: string;
  idEquipo: string;
  nombreCompleto: string;
  emailCorporativo: string;
  rolAcceso: RolAccesoSitto;
  modalidadAsignadaIndividual: ModalidadUbicacion;
  activo: boolean;
}

export interface SesionTrabajoDomain {
  idSesion: string;
  idEquipo: string;
  idCreadorSesion: string;
  idEspacioTrabajo?: string;
  tituloSesion: string;
  tipoDinamica: TipoDinamica;
  modalidadUbicacion: ModalidadUbicacion;
  objetivoGeneralSesion: string;
  inicioProgramado: string;
  finProgramado: string;
  presupuestoAutorizadoSesion: number;
  notaCierreResultados?: string;
  estadoSesion: 'PLANIFICADA' | 'ACTIVA' | 'PAUSA' | 'CERRADA' | 'CANCELADA';
}

export interface PoliticaModalidadEquipoDomain {
  idPoliticaModalidad: string;
  idEquipo: string;
  modalidadPredominante: 'HIBRIDO' | 'REMOTO' | 'OFICINA';
  matrizDiasSemanaJson: Record<DiaSemanaDomain, ModalidadUbicacion>;
  horarioNucleoSincrono: string;
  exigeObjetivoEnReserva: boolean;
  diasMinimosPresenciales: number;
}

export interface ParticipanteSesionDomain {
  idParticipacion: string;
  idSesion: string;
  idUsuario: string;
  rolEnSesion: 'ORGANIZADOR' | 'REQUERIDO' | 'OPCIONAL';
  modoAsistencia: 'PRESENCIAL_SITIO' | 'REMOTO_SINCRONO';
  estadoConfirmacion: 'PENDIENTE' | 'CONFIRMADO' | 'RECHAZADO';
  checkinValidado: boolean;
  checkinHora?: string;
}

export interface AsignacionPresupuestoDomain {
  idAsignacion: string;
  idBilleteraSitto: string;
  idEquipo: string;
  topeAsignadoGuaranies: number;
  consumidoPeriodoGuaranies: number;
  periodoVigencia: string;
}

export interface ReservaInfraestructuraDomain {
  idReserva: string;
  idSesion: string;
  idUnidadReservable: string;
  idEspacioTrabajo: string;
  modalidadUbicacion: ModalidadUbicacion;
  fechaReserva: string;
  estadoReserva: 'PRE_RESERVADA' | 'CONFIRMADA' | 'EN_USO' | 'LIBERADA' | 'CANCELADA';
}

export interface AuditoriaCalidadEspacioDomain {
  idAuditoria: string;
  idEspacioTrabajo: string;
  idReservaInfraestructura: string;
  idUsuarioAuditor: string;
  origenAuditoria: 'PULSO_USUARIO_SESION' | 'INSPECCION_ALIADO';
  calificacionGeneral1A5: 1 | 2 | 3 | 4 | 5;
  wifiEstable: boolean;
  confortAcustico: boolean;
  observacionesIncidencias?: string;
  ts: number;
}

export interface TareaObjetivoDomain {
  id: string;
  idSesion: string;
  codigoReferencia: string;
  tituloTareaObjetivo: string;
  criterioExitoEntregable: string;
  criterioCumplido: boolean;
  tipoDinamica: TipoDinamica;
  modalidadUbicacion: ModalidadUbicacion;
  prioridad: PrioridadTarea;
  origenHerramienta: OrigenHerramienta;
  idTicketExternoApi?: string;
  estado: EstadoCumplimientoTarea;

  creadoPorId: string;
  responsableIds: string[];

  bloqueada: boolean;
  motivoBloqueo?: MotivoBloqueo;
  detalleBloqueoOEvidencia?: string;
  respuestaLiderazgo?: string;

  creadoTs: number;
  inicioTs?: number;
  finTs?: number;
  bloqueoDesdeTs?: number;
  bloqueoAcumuladoMs: number;
  ultimaAccionTs: number;
}

export type TipoEventoLedger =
  | 'TAREA_CREADA'
  | 'TAREA_ASIGNADA'
  | 'TAREA_INICIADA'
  | 'CRITERIO_ACTUALIZADO'
  | 'BLOQUEO_REPORTADO'
  | 'TAREA_DESTRABADA'
  | 'TAREA_COMPLETADA';

export interface EventoLedgerInmutable {
  id: string;
  idempotencyKey: string;
  ts: number;
  actorId: string;
  tareaId: string;
  tipoEvento: TipoEventoLedger;
  estadoAnterior?: EstadoCumplimientoTarea;
  estadoNuevo: EstadoCumplimientoTarea;
  modalidad: ModalidadUbicacion;
  detalle: string;
  metadata?: Record<string, string | number | boolean>;
  prevHashSha256?: string;
  hashIntegridadSha256?: string;
}

export interface DomainResult<T> {
  ok: boolean;
  state: T;
  evento?: EventoLedgerInmutable;
  idempotentHit?: boolean;
  errorCodigo?:
    | 'TRANSICION_INVALIDA'
    | 'WIP_LIMITE_EXCEDIDO'
    | 'CRITERIO_EXITO_INCOMPLETO'
    | 'DATOS_OBLIGATORIOS_FALTANTES'
    | 'SIN_TAREAS_DISPONIBLES';
  errorMensaje?: string;
}
