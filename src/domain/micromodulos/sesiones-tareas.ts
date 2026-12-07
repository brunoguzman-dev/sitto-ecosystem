// ============================================================================
// MICROMÓDULO 2 (SPRINT 2): MOTOR DE SESIONES, KANBAN 1-TAP Y ADAPTADOR ING-02
// Entidades ERD: SESION_TRABAJO, TAREA_OBJETIVO, RESERVA_INFRAESTRUCTURA
// ============================================================================

import {
  EstadoSesionTrabajo,
  MiembroEquipo,
  ModalidadUbicacion,
  OrigenHerramienta,
  PrioridadTarea,
  SesionTrabajo,
  TareaOperativa,
  TipoDinamica,
} from '@/types/sitto-ops';

export interface ExternalTicketInput {
  origen: OrigenHerramienta;
  externalId: string;
  titulo: string;
  proyectoCliente?: string;
  criterioExito?: string;
  prioridad?: PrioridadTarea;
  tipoDinamica?: TipoDinamica;
  modalidadUbicacion?: ModalidadUbicacion;
  enlaceUrl?: string;
  tiempoEstimadoMinutos?: number;
  checklistTextos?: string[];
  asignadoAIds?: string[];
  notasContexto?: string;
}

export interface ResumenKanbanSesion {
  pendientes: number;
  enProgreso: number;
  bloqueadas: number;
  completadas: number;
  totalActivas: number;
  totalTareas: number;
  ticketsExternosIng02: number;
  porcentajeAvance: number;
}

const TRANSICIONES_SESION_VALIDAS: Record<
  EstadoSesionTrabajo,
  EstadoSesionTrabajo[]
> = {
  PLANIFICADA: ['ACTIVA', 'CERRADA'],
  ACTIVA: ['PAUSA', 'CERRADA'],
  PAUSA: ['ACTIVA', 'CERRADA'],
  CERRADA: [],
};

/**
 * Valida transiciones de ciclo de vida de SESION_TRABAJO y la regla
 * corporativa `exigeObjetivoEnReserva` al activar una sesión.
 */
export function validarTransicionSesion(
  sesion: SesionTrabajo,
  nuevoEstado: EstadoSesionTrabajo,
  exigeObjetivo: boolean
): { ok: boolean; error?: string } {
  if (sesion.estadoSesion === nuevoEstado) {
    if (
      nuevoEstado === 'ACTIVA' &&
      exigeObjetivo &&
      !sesion.objetivoGeneralSesion.trim()
    ) {
      return {
        ok: false,
        error:
          'La política del equipo exige definir un objetivo general antes de activar la sesión.',
      };
    }
    return { ok: true };
  }

  const permitidos = TRANSICIONES_SESION_VALIDAS[sesion.estadoSesion] ?? [];
  if (!permitidos.includes(nuevoEstado)) {
    return {
      ok: false,
      error: `Transición de sesión inválida: ${sesion.estadoSesion} → ${nuevoEstado}.`,
    };
  }

  if (
    nuevoEstado === 'ACTIVA' &&
    exigeObjetivo &&
    !sesion.objetivoGeneralSesion.trim()
  ) {
    return {
      ok: false,
      error:
        'La política del equipo exige definir un objetivo general antes de activar la sesión.',
    };
  }

  return { ok: true };
}

/**
 * Devuelve las transiciones válidas desde el estado actual de SESION_TRABAJO.
 */
export function obtenerTransicionesSesionDisponibles(
  estadoActual: EstadoSesionTrabajo
): EstadoSesionTrabajo[] {
  return [...(TRANSICIONES_SESION_VALIDAS[estadoActual] ?? [])];
}

function normalizarCodigoExterno(
  origen: OrigenHerramienta,
  externalId: string
): string {
  const limpio = externalId.trim().toUpperCase();
  if (limpio) return limpio;
  if (origen === 'GITHUB') return 'GH-NEW';
  if (origen === 'LINEAR') return 'LIN-NEW';
  if (origen === 'JIRA') return 'JIR-NEW';
  if (origen === 'NOTION') return 'NOT-NEW';
  return 'OBJ-NEW';
}

/**
 * Patrón Adapter (ING-02): Normaliza un ticket proveniente de Linear, Jira, Notion
 * o Sitto Nativo en la entidad oficial TAREA_OBJETIVO vinculada a la sesión activa.
 */
let seqTareaAdaptada = 0;

export function adaptarTicketExternoATarea(
  input: ExternalTicketInput,
  sesion: SesionTrabajo,
  actorId: string,
  now = Date.now()
): TareaOperativa {
  seqTareaAdaptada += 1;
  const seqUnica = seqTareaAdaptada;
  const codigoReferencia = normalizarCodigoExterno(
    input.origen,
    input.externalId
  );
  const textosLimpios = (input.checklistTextos ?? [])
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  const textosChecklist =
    textosLimpios.length > 0
      ? textosLimpios
      : ['Validar criterio de aceptación / entregable final'];

  return {
    id: `tar-${input.origen.toLowerCase()}-${now}-${seqUnica}`,
    sesionId: sesion.id,
    codigoReferencia,
    proyectoCliente: input.proyectoCliente?.trim() || sesion.tituloSesion,
    titulo: input.titulo.trim() || `Entregable ${codigoReferencia}`,
    criterioExitoEntregable:
      input.criterioExito?.trim() || 'Entregable revisado y aprobado en sesión',
    checklist: textosChecklist.map((texto, idx) => ({
      id: `chk-${now}-${seqUnica}-${idx + 1}`,
      texto,
      completado: false,
    })),
    tipo: input.tipoDinamica ?? sesion.tipoDinamica ?? 'EJECUCION',
    zona: input.modalidadUbicacion ?? sesion.modalidadUbicacion ?? 'COWORKING',
    prioridad: input.prioridad ?? 'MEDIA',
    origenHerramienta: input.origen,
    idTicketExternoApi:
      input.origen === 'NATIVO_SITTO' ? undefined : codigoReferencia,
    estado: 'PENDIENTE',
    creadoPorId: actorId,
    asignadoAIds: input.asignadoAIds ?? [],
    enlaceRecursoNube: input.enlaceUrl?.trim() || undefined,
    notasContexto: input.notasContexto?.trim() || undefined,
    bloqueada: false,
    fechaCreacion: new Date(now).toISOString(),
    tiempoEstimadoMinutos: input.tiempoEstimadoMinutos ?? 30,
    tiempoAcumuladoMinutos: 0,
    bloqueoTotalMs: 0,
    ultimaAccionTs: now,
  };
}

/**
 * Guardia operativa de Foco (WIP = 1) y ciclo de SESION_TRABAJO/TAREA_OBJETIVO
 * al iniciar o tomar una tarea desde Kanban 1-Tap o sistema Pull.
 */
export function validarInicioTareaWip(
  tarea: TareaOperativa,
  miembroId: string,
  tareas: TareaOperativa[],
  sesion?: SesionTrabajo,
  miembros?: MiembroEquipo[]
): { ok: boolean; error?: string } {
  if (sesion?.estadoSesion === 'CERRADA') {
    return {
      ok: false,
      error:
        'La sesión actual está cerrada. Iniciá una nueva sesión para trabajar más objetivos.',
    };
  }
  if (tarea.estado === 'COMPLETADA') {
    return {
      ok: false,
      error: 'Este objetivo ya está completado.',
    };
  }
  if (tarea.estado === 'BLOQUEADA') {
    return {
      ok: false,
      error: 'Esta tarea está detenida. Destrabala antes de retomar foco.',
    };
  }

  const ocupada = tareas.find(
    (t) =>
      t.id !== tarea.id &&
      (t.estado === 'EN_PROGRESO' || t.estado === 'BLOQUEADA') &&
      t.asignadoAIds.includes(miembroId)
  );
  if (ocupada) {
    const nombre =
      miembros?.find((m) => m.id === miembroId)?.nombre.split(' ')[0] ||
      'Este integrante';
    return {
      ok: false,
      error: `${nombre} ya tiene ${ocupada.codigoReferencia} ${
        ocupada.estado === 'BLOQUEADA' ? 'detenida' : 'en foco'
      } (máx. 1 a la vez).`,
    };
  }

  return { ok: true };
}

/**
 * Resume métricas del tablero Kanban 1-Tap y tickets ING-02 vinculados a la sesión.
 */
export function resumirKanbanSesion(
  tareas: TareaOperativa[],
  sesion?: SesionTrabajo
): ResumenKanbanSesion {
  const alcance = sesion
    ? tareas.filter((t) => !t.sesionId || t.sesionId === sesion.id)
    : tareas;
  const pendientes = alcance.filter((t) => t.estado === 'PENDIENTE').length;
  const enProgreso = alcance.filter((t) => t.estado === 'EN_PROGRESO').length;
  const bloqueadas = alcance.filter((t) => t.estado === 'BLOQUEADA').length;
  const completadas = alcance.filter((t) => t.estado === 'COMPLETADA').length;
  const totalTareas = alcance.length;
  const ticketsExternosIng02 = alcance.filter(
    (t) => t.origenHerramienta !== 'NATIVO_SITTO'
  ).length;
  const porcentajeAvance =
    totalTareas > 0 ? Math.round((completadas / totalTareas) * 100) : 0;

  return {
    pendientes,
    enProgreso,
    bloqueadas,
    completadas,
    totalActivas: enProgreso + bloqueadas,
    totalTareas,
    ticketsExternosIng02,
    porcentajeAvance,
  };
}

/**
 * Sistema Pull determinístico ("Dame la siguiente tarea"):
 * Respeta WIP = 1 y prioriza tareas PENDIENTE asignadas al miembro o en cola abierta,
 * ponderando prioridad, afinidad de espacio/modalidad y antigüedad FIFO.
 */
export function seleccionarSiguienteTareaPull(
  miembro: MiembroEquipo,
  tareas: TareaOperativa[],
  now = Date.now()
): TareaOperativa | undefined {
  const tieneActiva = tareas.some(
    (t) =>
      (t.estado === 'EN_PROGRESO' || t.estado === 'BLOQUEADA') &&
      t.asignadoAIds.includes(miembro.id)
  );
  if (tieneActiva) return undefined;

  const candidatas = tareas.filter(
    (t) =>
      t.estado === 'PENDIENTE' &&
      (t.asignadoAIds.includes(miembro.id) || t.asignadoAIds.length === 0)
  );
  if (candidatas.length === 0) return undefined;

  const scorePull = (t: TareaOperativa): number => {
    let score = 0;
    if (t.prioridad === 'ALTA') score += 500;
    else if (t.prioridad === 'MEDIA') score += 250;
    else score += 100;

    if (t.asignadoAIds.includes(miembro.id)) score += 120;
    if (t.zona === miembro.zonaActual) score += 80;

    const creadoMs = Date.parse(t.fechaCreacion);
    if (!Number.isNaN(creadoMs)) {
      const mins = Math.max(0, Math.round((now - creadoMs) / 60_000));
      score += Math.min(120, mins);
    }
    return score;
  };

  return [...candidatas].sort((a, b) => scorePull(b) - scorePull(a))[0];
}
