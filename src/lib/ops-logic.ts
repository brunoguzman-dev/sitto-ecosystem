import {
  MetricaTelemetriaSitto,
  MiembroEquipo,
  RegistroBloqueo,
  SesionTrabajo,
  TareaOperativa,
  TipoDinamica,
} from '@/types/sitto-ops';
import { ORDEN_TIPOS, TIPOS } from '@/data/sitto-catalog';
import {
  evaluarQuorumPresencial,
  rankingAsignacionInteligente,
  resumirPresenciaPorModalidad,
  rotarModalidadDiaSemana,
  validarMinimoDiasPresenciales,
} from '@/domain/micromodulos/equipo-modalidad';
import {
  adaptarTicketExternoATarea,
  ExternalTicketInput,
  obtenerTransicionesSesionDisponibles,
  ResumenKanbanSesion,
  resumirKanbanSesion,
  seleccionarSiguienteTareaPull,
  validarInicioTareaWip,
  validarTransicionSesion,
} from '@/domain/micromodulos/sesiones-tareas';
import type {
  DesgloseTiemposTarea,
  MetricasEjecutivasSitto,
  RegistrarEventoLedgerInput,
  ResultadoRegistroLedger,
  ResultadoVerificacionLedger,
  ResumenCalidadEspacio,
} from '@/domain/micromodulos/ledger-telemetria';
import {
  calcularDesgloseTiemposTarea,
  calcularMetricasEjecutivasSitto,
  calcularMttrBloqueosMinutos,
  construirLedgerInicialDesdeTareas,
  proyectarPulsoAAuditoriaCalidad,
  registrarEventoEnLedger,
  resumirAuditoriasPorEspacio,
  verificarCadenaIntegridadLedger,
} from '@/domain/micromodulos/ledger-telemetria';

import type {
  CuentaUsuarioSitto,
  IdPlantillaEquipo,
  PlantillaEquipoConfig,
  RegistroCuentaEquipoInput,
  RegistroCuentaPersonalInput,
  MiembroPorIdentificadorInput,
  ResultadoAutenticacion,
  ResultadoIncorporarCuenta,
  ResultadoRegistroCuentaPersonal,
  ResultadoRegistroEquipo,
  RolSugeridoPlantilla,
  SesionAutenticadaSitto,
} from '@/domain/micromodulos/auth-equipo-onboarding';
import {
  aplicarHorarioModalidadAMiembros,
  autenticarConSsoSitto,
  autenticarCredencialesSitto,
  buscarCuentaRegistradaPorIdentificador,
  calcularInicialesNombre,
  construirMatrizPersonalPorDefecto,
  derivarHashCredencialSitto,
  emitirTokenSesionSitto,
  ESPACIO_SUGERIDO_POR_ZONA,
  esUsernameValidoSitto,
  generarInvitacionEquipoLocal,
  incorporarCuentaRegistradaAEquipo,
  normalizarUsernameSitto,
  PLANTILLAS_EQUIPO_SITTO,
  registrarCuentaPersonalSitto,
  registrarCuentaYEquipoSitto,
  validarIntentoLoginRateLimit,
} from '@/domain/micromodulos/auth-equipo-onboarding';

export type {
  CuentaUsuarioSitto,
  DesgloseTiemposTarea,
  ExternalTicketInput,
  IdPlantillaEquipo,
  MetricasEjecutivasSitto,
  MiembroPorIdentificadorInput,
  PlantillaEquipoConfig,
  RegistrarEventoLedgerInput,
  RegistroCuentaEquipoInput,
  RegistroCuentaPersonalInput,
  ResultadoAutenticacion,
  ResultadoIncorporarCuenta,
  ResultadoRegistroCuentaPersonal,
  ResultadoRegistroEquipo,
  ResultadoRegistroLedger,
  ResultadoVerificacionLedger,
  ResumenCalidadEspacio,
  ResumenKanbanSesion,
  RolSugeridoPlantilla,
  SesionAutenticadaSitto,
};
export {
  aplicarHorarioModalidadAMiembros,
  autenticarConSsoSitto,
  autenticarCredencialesSitto,
  buscarCuentaRegistradaPorIdentificador,
  calcularInicialesNombre,
  construirMatrizPersonalPorDefecto,
  derivarHashCredencialSitto,
  emitirTokenSesionSitto,
  ESPACIO_SUGERIDO_POR_ZONA,
  esUsernameValidoSitto,
  generarInvitacionEquipoLocal,
  incorporarCuentaRegistradaAEquipo,
  normalizarUsernameSitto,
  PLANTILLAS_EQUIPO_SITTO,
  registrarCuentaPersonalSitto,
  registrarCuentaYEquipoSitto,
  validarIntentoLoginRateLimit,
  evaluarQuorumPresencial,
  rankingAsignacionInteligente,
  resumirPresenciaPorModalidad,
  rotarModalidadDiaSemana,
  validarMinimoDiasPresenciales,
  validarTransicionSesion,
  obtenerTransicionesSesionDisponibles,
  adaptarTicketExternoATarea,
  seleccionarSiguienteTareaPull,
  validarInicioTareaWip,
  resumirKanbanSesion,
  calcularDesgloseTiemposTarea,
  calcularMttrBloqueosMinutos,
  calcularMetricasEjecutivasSitto,
  construirLedgerInicialDesdeTareas,
  proyectarPulsoAAuditoriaCalidad,
  registrarEventoEnLedger,
  resumirAuditoriasPorEspacio,
  verificarCadenaIntegridadLedger,
};

export {
  calcularFechaFinSegunCadencia,
  crearSesionCalendarioSitto,
  evaluarEstadoPlazoTarea,
  MAX_BYTES_ADJUNTO_LOCAL,
  PLANTILLAS_SESION_SITTO,
  validarYConstruirRecursoAdjunto,
  type CrearSesionCalendarioInput,
  type EstadoPlazoTarea,
  type PlantillaSesionConfig,
  type ValidarRecursoAdjuntoInput,
} from '@/domain';

export {
  ejecutarAuditoria16Perspectivas,
  proyectarEstadoATablasRelacionalesErd,
  registrarTrazaApiSimulada,
  simularMetricasClusterPorTrafico,
  type EjeAuditoriaSitto,
  type MetricasInfraestructuraSimulada,
  type PerfilTraficoSimulado,
  type PerspectivaAuditoria16,
  type ResumenTablaErdActiva,
  type TrazaRequestBackend,
} from '@/domain';

export {
  cambiarRolVinculoEnEquipoRelacional,
  crearEquipoEnEmpresa,
  derivarRelacionLiderMiembro,
  desvincularUsuarioDeEquipoRelacional,
  enmascararCorreoPrivado,
  obtenerContextosPorEmpresaUsuario,
  obtenerEmpresasYEquiposDeUsuario,
  proyectarDirectorioPublicoEquipo,
  proyectarTablasRelacionalesOficiales,
  registrarEmpresaYEquipoEnEstructura,
  resolverCapacidadesUsuarioEnContexto,
  resolverRolUsuarioEnEquipo,
  sincronizarEstadoRelacionalDesdeEquipoActual,
  validarCardinalidadesOrganizacion,
  vincularUsuarioAEquipoRelacional,
  type CapacidadesContextoUsuario,
  type EmpresaContextoUsuario,
  type EquipoContextoUsuario,
  type EstadoRelacionalOrganizacion,
  type ResolucionRolEnEquipo,
  type TablaRelacionalEntidadOficial,
} from '@/domain';

export {
  calcularKpisCorporativosAdmin,
  calcularProgresoObjetivo,
  desplazarFechaISO,
  obtenerCeldasMesISO,
  obtenerHistorialDocumentosEquipoYChats,
  obtenerSemanaISO,
  sesionCubreFechaISO,
  usuarioPuedeAccederChatTarea,
  type DocumentoHistorialSitto,
  type KpiPorEquipoCorporativo,
  type KpiPorEspacioCorporativo,
  type KpiPorMiembroCorporativo,
  type KpiPorRolCorporativo,
  type ProgresoObjetivoSitto,
  type ResumenKpisCorporativosAdmin,
  type SituacionAtencionCorporativa,
  type TipoSituacionAtencion,
} from '@/domain';

export {
  calcularAnaliticaPowerBiSitto,
  ejecutarSimulacionMacro10Empresas,
  evaluarBienestarYFatigaJornada,
  inferirNivelCapacitacionPorMiembro,
  type AnaliticaPowerBiCorporativa,
  type DensidadInterfazSitto,
  type EscalaTextoSitto,
  type EstadoFatigaJornada,
  type EvaluacionBienestarJornada,
  type NivelCapacitacionSitto,
  type ResultadoSimulacionMacro10Empresas,
  type ResumenEmpresaSimulada,
  type SegmentoDonutPowerBi,
  type SerieBarraPowerBi,
  type TemaVisualSitto,
} from '@/domain';

export {
  analizarCaminoCriticoYDependencias,
  calcularCopresenciaActivaSitto,
  construirIndiceComandosSitto,
  evaluarCentroCostoPresupuesto,
  evaluarEnfoqueProtegidoYAutoOscuro,
  evaluarEscalamientosSlaSitto,
  extraerSmartChipsMensaje,
  filtrarDrillThroughPowerBi,
  generarExportacionLedgerUniversal,
  generarFirmaHashEntregable,
  planificarRolloverSesion,
  PLANTILLAS_GUIADAS_SITTO,
  type AlertaEscalamientoSlaSitto,
  type ComandoRapidoSitto,
  type EstadoEnfoqueProtegidoSitto,
  type EstadoSemaforoPresupuesto,
  type EvaluacionCentroCostoPresupuesto,
  type FilaLedgerUniversalSitto,
  type NivelEscalamientoSla,
  type NodoCaminoCriticoTarea,
  type PlanRolloverSesion,
  type PlantillaGuiadaPokaYoke,
  type ResultadoDrillThroughPowerBi,
  type ResumenCopresenciaActiva,
  type SeleccionDrillThroughBi,
  type SmartChipTokenSitto,
} from '@/domain';

export {
  construirBaseDatosCampoReal,
  ejecutarBenchmarkCampoRealExigente,
  PERFILES_CAMPO_REAL_DB,
  type BaseDatosCampoRealMaterializada,
  type DefinicionPerfilBaseDatos,
  type ResultadoBenchmarkCampoExigente,
} from '@/domain';

const MIN = 60_000;

/**
 * Minutos transcurridos reales para una tarea en progreso, bloqueada o completada.
 */
export function minutosTarea(t: TareaOperativa, now = Date.now()): number {
  if (t.estado === 'COMPLETADA') {
    if (t.inicioTs && t.finTs) {
      return Math.max(1, Math.round((t.finTs - t.inicioTs) / MIN));
    }
    return Math.max(1, t.tiempoAcumuladoMinutos || t.tiempoEstimadoMinutos || 25);
  }
  if (t.inicioTs) {
    return Math.max(1, Math.round((now - t.inicioTs) / MIN));
  }
  return t.tiempoAcumuladoMinutos || 0;
}

/**
 * Minutos que lleva activo el bloqueo actual.
 */
export function minutosBloqueoActivo(t: TareaOperativa, now = Date.now()): number {
  if (!t.bloqueada || !t.bloqueoDesdeTs) return 1;
  return Math.max(1, Math.round((now - t.bloqueoDesdeTs) / MIN));
}

/**
 * Calcula el avance del checklist de entregables de una tarea.
 */
export function progresoChecklist(t: TareaOperativa): {
  completados: number;
  total: number;
  porcentaje: number;
} {
  const total = t.checklist?.length || 0;
  if (total === 0) {
    return {
      completados: t.estado === 'COMPLETADA' ? 1 : 0,
      total: 1,
      porcentaje: t.estado === 'COMPLETADA' ? 100 : 0,
    };
  }
  const completados = t.checklist.filter((item) => item.completado).length;
  return {
    completados,
    total,
    porcentaje: Math.round((completados / total) * 100),
  };
}

/**
 * Devuelve la tarea actualmente activa de un miembro del equipo (EN_PROGRESO o BLOQUEADA).
 */
export function tareaActivaDeMiembro(
  miembroId: string,
  tareas: TareaOperativa[]
): TareaOperativa | undefined {
  return tareas.find(
    (t) =>
      (t.estado === 'EN_PROGRESO' || t.estado === 'BLOQUEADA') &&
      t.asignadoAIds.includes(miembroId)
  );
}

/** Alias de compatibilidad */
export const tareaActivaDeOperador = tareaActivaDeMiembro;

/**
 * Reconciliador determinístico Equipo <-> Tareas:
 * Garantiza que cada miembro tenga `tareaActivaId` y `disponible` siempre
 * sincronizados con el estado real de las tareas en progreso.
 */
export function sincronizarEquiposConTareas(
  miembros: MiembroEquipo[],
  tareas: TareaOperativa[],
  forzarModalidadDeTareaActiva = false
): MiembroEquipo[] {
  return miembros.map((m) => {
    const activa = tareaActivaDeMiembro(m.id, tareas);
    return {
      ...m,
      tareaActivaId: activa?.id,
      disponible: !activa,
      zonaActual:
        forzarModalidadDeTareaActiva && activa ? activa.zona : m.zonaActual,
    };
  });
}

/**
 * Verifica si una tarea está lista para completarse.
 */
export function validarCierreTarea(t: TareaOperativa): {
  listo: boolean;
  faltantes: string[];
} {
  const faltantes: string[] = [];

  if (t.bloqueada || t.estado === 'BLOQUEADA') {
    faltantes.push('Resolver el bloqueo activo antes de finalizar la tarea.');
  }

  return {
    listo: faltantes.length === 0,
    faltantes,
  };
}

/**
 * Calcula un puntaje determinístico de prioridad para ordenar el flujo de trabajo.
 */
export function calcularScorePrioridad(
  t: TareaOperativa,
  now = Date.now()
): number {
  let score = 0;

  if (t.estado === 'BLOQUEADA') score += 1000;

  if (t.prioridad === 'ALTA') {
    score += 500;
  } else if (t.prioridad === 'MEDIA') {
    score += 250;
  } else {
    score += 100;
  }

  const creadoMs = Date.parse(t.fechaCreacion);
  if (!Number.isNaN(creadoMs)) {
    const minsEspera = Math.max(0, Math.round((now - creadoMs) / MIN));
    score += Math.min(120, minsEspera);
  }

  return score;
}

/**
 * Ordena una lista de tareas por estado de bloqueo, prioridad y antigüedad (FIFO).
 */
export function ordenarTareasPorPrioridad(
  tareas: TareaOperativa[],
  now = Date.now()
): TareaOperativa[] {
  return [...tareas].sort(
    (a, b) => calcularScorePrioridad(b, now) - calcularScorePrioridad(a, now)
  );
}

export type NivelSla = 'CRITICO_ROJO' | 'ATENCION_AMARILLO' | 'NORMAL_VERDE';

export interface InfoSlaTarea {
  score: number;
  nivel: NivelSla;
  etiquetaSla: string;
  tiempoTranscurridoMinutos: number;
  esPrioridadAlta: boolean;
}

/**
 * Evalúa el estado de atención de una tarea según prioridad, bloqueos y tiempo estimado.
 */
export function analizarSlaTarea(
  t: TareaOperativa,
  now = Date.now()
): InfoSlaTarea {
  const score = calcularScorePrioridad(t, now);
  const esPrioridadAlta = t.prioridad === 'ALTA';
  const tiempoTranscurridoMinutos = minutosTarea(t, now);

  let nivel: NivelSla = 'NORMAL_VERDE';
  let etiquetaSla = 'En tiempo';

  if (t.estado === 'BLOQUEADA') {
    nivel = 'CRITICO_ROJO';
    etiquetaSla = 'Bloqueada';
  } else if (
    t.estado === 'EN_PROGRESO' &&
    t.tiempoEstimadoMinutos > 0 &&
    tiempoTranscurridoMinutos > t.tiempoEstimadoMinutos + 15
  ) {
    nivel = 'ATENCION_AMARILLO';
    etiquetaSla = `Excede estimado (${t.tiempoEstimadoMinutos}m)`;
  } else if (esPrioridadAlta) {
    nivel = 'ATENCION_AMARILLO';
    etiquetaSla = 'Prioridad Alta';
  }

  return {
    score,
    nivel,
    etiquetaSla,
    tiempoTranscurridoMinutos,
    esPrioridadAlta,
  };
}

export interface SugerenciaMiembro {
  operador: MiembroEquipo;
  disponible: boolean;
  enMismaZona: boolean;
  recomendado: boolean;
  etiquetaEstado: string;
}

/**
 * Sugiere al Líder el orden óptimo de miembros del equipo para asignar una tarea:
 * 1° Disponible y en la misma modalidad/espacio de la tarea.
 * 2° Disponible en otra modalidad.
 * 3° Enfocado en otra tarea activa.
 */
export function sugerirOperadoresParaTarea(
  tarea: TareaOperativa,
  miembros: MiembroEquipo[],
  tareas: TareaOperativa[]
): SugerenciaMiembro[] {
  return rankingAsignacionInteligente(tarea, miembros, tareas).map((item) => ({
    operador: item.operador,
    disponible: item.disponible,
    enMismaZona: item.enMismaZona,
    recomendado: item.recomendado,
    etiquetaEstado: item.etiquetaEstado,
  }));
}

/**
 * Calcula las métricas de rendimiento de la sesión y del equipo en tiempo real.
 */
export function calcularTelemetria(
  tareas: TareaOperativa[],
  bloqueos: RegistroBloqueo[],
  sesion?: SesionTrabajo,
  now = Date.now(),
  baseCompletadas = 0
): MetricaTelemetriaSitto {
  const completadas = tareas.filter((t) => t.estado === 'COMPLETADA');
  const totalTareasCompletadas = baseCompletadas + completadas.length;
  const porcentajeCumplimientoSesion =
    tareas.length > 0
      ? Math.round((completadas.length / tareas.length) * 100)
      : 0;

  const tiemposCompletadas: Record<TipoDinamica, number[]> = {
    FOCO: [],
    PLANNING: [],
    REUNION: [],
    EJECUCION: [],
  };

  for (const t of completadas) {
    const mins = minutosTarea(t, now);
    if (mins > 0 && tiemposCompletadas[t.tipo]) {
      tiemposCompletadas[t.tipo].push(mins);
    }
  }

  const tiempoPromedioPorDinamica = ORDEN_TIPOS.reduce((acc, tipo) => {
    const arr = tiemposCompletadas[tipo];
    if (arr.length > 0) {
      const sum = arr.reduce((a, b) => a + b, 0);
      acc[tipo] = Math.round(sum / arr.length);
    } else {
      acc[tipo] = 0;
    }
    return acc;
  }, {} as Record<TipoDinamica, number>);

  const msBloqueos = bloqueos.reduce((acc, b) => {
    const fin = b.hastaTs ?? now;
    return acc + Math.max(MIN, fin - b.desdeTs);
  }, 0);
  const tiempoPerdidoEnBloqueosMinutos = Math.max(0, Math.round(msBloqueos / MIN));

  const pulsos = sesion?.pulsosCalidad || [];
  const metricasS3 = calcularMetricasEjecutivasSitto(
    tareas,
    bloqueos,
    sesion,
    now
  );
  const calificacionPromedioEspacio =
    pulsos.length > 0 ? metricasS3.calificacionPromedioEspacio : 0;

  const participantes = sesion?.participantes || [];
  const checkinsValidadosCount = participantes.filter(
    (p) => p.checkinValidado
  ).length;

  return {
    id: 'telemetria-sitto-sesion',
    fechaSesion: new Date(now).toISOString().slice(0, 10),
    totalTareasCompletadas,
    porcentajeCumplimientoSesion,
    tiempoPromedioPorDinamica,
    tiempoPerdidoEnBloqueosMinutos,
    calificacionPromedioEspacio,
    checkinsValidadosCount,
    totalParticipantesCount: participantes.length,
  };
}
