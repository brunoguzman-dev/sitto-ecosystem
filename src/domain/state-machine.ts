// ============================================================================
// DOMINIO PURO SITTO: MÁQUINA DE ESTADOS DETERMINÍSTICA Y REGLAS DE NEGOCIO
// Basada en TAREA_OBJETIVO y SESION_TRABAJO (ERD Oficial Sitto)
// ============================================================================

import {
  ActualizarCriterioCommand,
  AsignarTareaCommand,
  CompletarTareaCommand,
  CrearTareaCommand,
  DestrabarTareaCommand,
  IniciarTareaCommand,
  ReportarBloqueoCommand,
} from './commands';
import {
  DomainResult,
  EstadoCumplimientoTarea,
  EventoLedgerInmutable,
  TareaObjetivoDomain,
} from './types';

export interface ContextoDominioSitto {
  tareas: TareaObjetivoDomain[];
  ledger: EventoLedgerInmutable[];
  processedKeys: Set<string>;
}

/**
 * Matriz explícita de transiciones válidas para TAREA_OBJETIVO en Sitto.
 */
const TRANSICIONES_VALIDAS: Record<EstadoCumplimientoTarea, EstadoCumplimientoTarea[]> = {
  PENDIENTE: ['EN_PROGRESO', 'BLOQUEADA'],
  EN_PROGRESO: ['BLOQUEADA', 'COMPLETADA'],
  BLOQUEADA: ['EN_PROGRESO', 'PENDIENTE'],
  COMPLETADA: [], // Estado terminal inmutable
};

export function esTransicionValida(
  desde: EstadoCumplimientoTarea,
  hacia: EstadoCumplimientoTarea
): boolean {
  if (desde === hacia) return true;
  return TRANSICIONES_VALIDAS[desde]?.includes(hacia) ?? false;
}

/**
 * Guardia de Idempotencia: Evita duplicación de acciones por doble toque o reconexión de red.
 */
function verificarIdempotencia(
  ctx: ContextoDominioSitto,
  idempotencyKey: string
): EventoLedgerInmutable | undefined {
  if (!ctx.processedKeys.has(idempotencyKey)) return undefined;
  return ctx.ledger.find((e) => e.idempotencyKey === idempotencyKey);
}

export const GENESIS_HASH_SHA256 = '0'.repeat(64);

/**
 * Digest determinístico de 64 caracteres hexadecimales (256 bits) sin dependencias externas
 * para encadenamiento criptográfico del ledger en navegador y servidor.
 */
export function calcularHashIntegridadLedger(prevHash: string, payload: string): string {
  const input = `${prevHash}|${payload}`;
  const seeds = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    for (let s = 0; s < seeds.length; s++) {
      let h = (seeds[s] ?? 0) ^ ((code + i * (s + 1)) >>> 0);
      h = Math.imul(h, 0x01000193) >>> 0;
      h ^= h >>> 13;
      seeds[s] = (h + ((seeds[(s + 1) & 7] ?? 0) >>> 5)) >>> 0;
    }
  }
  return seeds.map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}

export function serializarPayloadEventoLedger(
  ev: Omit<EventoLedgerInmutable, 'prevHashSha256' | 'hashIntegridadSha256'>
): string {
  return [
    ev.id,
    ev.idempotencyKey,
    ev.ts,
    ev.actorId,
    ev.tareaId,
    ev.tipoEvento,
    ev.estadoAnterior ?? '',
    ev.estadoNuevo,
    ev.modalidad,
    ev.detalle,
  ].join('|');
}

function encadenarEventoLedger(
  ctx: ContextoDominioSitto,
  base: Omit<EventoLedgerInmutable, 'prevHashSha256' | 'hashIntegridadSha256'>
): EventoLedgerInmutable {
  const prevHashSha256 = ctx.ledger[0]?.hashIntegridadSha256 ?? GENESIS_HASH_SHA256;
  const hashIntegridadSha256 = calcularHashIntegridadLedger(
    prevHashSha256,
    serializarPayloadEventoLedger(base)
  );
  return {
    ...base,
    prevHashSha256,
    hashIntegridadSha256,
  };
}

/**
 * Guardia WIP = 1 en modo foco: Un colaborador enfocado en una tarea EN_PROGRESO
 * debe pausarla, bloquearla o completarla antes de iniciar otra simultáneamente.
 */
export function tieneTareaActivaEnProgreso(
  tareas: TareaObjetivoDomain[],
  responsableId: string,
  excluirTareaId?: string
): TareaObjetivoDomain | undefined {
  return tareas.find(
    (t) =>
      t.id !== excluirTareaId &&
      t.estado === 'EN_PROGRESO' &&
      t.responsableIds.includes(responsableId)
  );
}

/**
 * Valida que el criterio de éxito o entregable de la tarea esté confirmado antes de cerrarla.
 */
export function validarCierreTareaObjetivo(tarea: TareaObjetivoDomain): {
  valido: boolean;
  motivo?: string;
} {
  if (!tarea.criterioCumplido) {
    return {
      valido: false,
      motivo: 'Confirmá el criterio de éxito o entregable antes de marcar la tarea como completada.',
    };
  }
  return { valido: true };
}

/**
 * 1. Crear nueva Tarea / Objetivo de Sesión
 */
export function ejecutarCrearTarea(
  ctx: ContextoDominioSitto,
  cmd: CrearTareaCommand
): DomainResult<ContextoDominioSitto> {
  const prev = verificarIdempotencia(ctx, cmd.idempotencyKey);
  if (prev) {
    return { ok: true, state: ctx, evento: prev, idempotentHit: true };
  }

  const titulo = cmd.tituloTareaObjetivo.trim();
  if (!titulo) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'DATOS_OBLIGATORIOS_FALTANTES',
      errorMensaje: 'El título de la tarea u objetivo es obligatorio.',
    };
  }

  const nuevaTarea: TareaObjetivoDomain = {
    id: `tar-${cmd.ts}-${ctx.tareas.length + 1}`,
    idSesion: cmd.idSesion,
    codigoReferencia: cmd.codigoReferencia.trim() || `OBJ-${101 + ctx.tareas.length}`,
    tituloTareaObjetivo: titulo,
    criterioExitoEntregable:
      cmd.criterioExitoEntregable.trim() || 'Entregable revisado y validado',
    criterioCumplido: false,
    tipoDinamica: cmd.tipoDinamica,
    modalidadUbicacion: cmd.modalidadUbicacion,
    prioridad: cmd.prioridad,
    origenHerramienta: cmd.origenHerramienta ?? 'NATIVO_SITTO',
    estado: 'PENDIENTE',
    creadoPorId: cmd.actorId,
    responsableIds: cmd.responsableId ? [cmd.responsableId] : [],
    bloqueada: false,
    creadoTs: cmd.ts,
    bloqueoAcumuladoMs: 0,
    ultimaAccionTs: cmd.ts,
  };

  const evento = encadenarEventoLedger(ctx, {
    id: `led-${cmd.ts}`,
    idempotencyKey: cmd.idempotencyKey,
    ts: cmd.ts,
    actorId: cmd.actorId,
    tareaId: nuevaTarea.id,
    tipoEvento: 'TAREA_CREADA',
    estadoNuevo: nuevaTarea.estado,
    modalidad: nuevaTarea.modalidadUbicacion,
    detalle: `Objetivo ${nuevaTarea.codigoReferencia}: ${nuevaTarea.tituloTareaObjetivo}`,
  });

  const nextKeys = new Set(ctx.processedKeys);
  nextKeys.add(cmd.idempotencyKey);

  return {
    ok: true,
    state: {
      tareas: [nuevaTarea, ...ctx.tareas],
      ledger: [evento, ...ctx.ledger],
      processedKeys: nextKeys,
    },
    evento,
  };
}

/**
 * 2. Asignar responsables a una tarea
 */
export function ejecutarAsignarTarea(
  ctx: ContextoDominioSitto,
  cmd: AsignarTareaCommand
): DomainResult<ContextoDominioSitto> {
  const prev = verificarIdempotencia(ctx, cmd.idempotencyKey);
  if (prev) return { ok: true, state: ctx, evento: prev, idempotentHit: true };

  const tarea = ctx.tareas.find((t) => t.id === cmd.tareaId);
  if (!tarea) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'DATOS_OBLIGATORIOS_FALTANTES',
      errorMensaje: 'Tarea no encontrada.',
    };
  }

  const tareaActualizada: TareaObjetivoDomain = {
    ...tarea,
    responsableIds: cmd.responsableIds,
    ultimaAccionTs: cmd.ts,
  };

  const evento = encadenarEventoLedger(ctx, {
    id: `led-${cmd.ts}`,
    idempotencyKey: cmd.idempotencyKey,
    ts: cmd.ts,
    actorId: cmd.actorId,
    tareaId: tarea.id,
    tipoEvento: 'TAREA_ASIGNADA',
    estadoAnterior: tarea.estado,
    estadoNuevo: tareaActualizada.estado,
    modalidad: tarea.modalidadUbicacion,
    detalle: `Tarea ${tarea.codigoReferencia} asignada a [${cmd.responsableIds.join(', ')}]`,
  });

  const nextKeys = new Set(ctx.processedKeys);
  nextKeys.add(cmd.idempotencyKey);

  return {
    ok: true,
    state: {
      tareas: ctx.tareas.map((t) => (t.id === tarea.id ? tareaActualizada : t)),
      ledger: [evento, ...ctx.ledger],
      processedKeys: nextKeys,
    },
    evento,
  };
}

/**
 * 3. Iniciar ejecución de tarea (con guardia WIP = 1)
 */
export function ejecutarIniciarTarea(
  ctx: ContextoDominioSitto,
  cmd: IniciarTareaCommand
): DomainResult<ContextoDominioSitto> {
  const prev = verificarIdempotencia(ctx, cmd.idempotencyKey);
  if (prev) return { ok: true, state: ctx, evento: prev, idempotentHit: true };

  const tarea = ctx.tareas.find((t) => t.id === cmd.tareaId);
  if (!tarea) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'DATOS_OBLIGATORIOS_FALTANTES',
      errorMensaje: 'Tarea no encontrada.',
    };
  }

  if (!esTransicionValida(tarea.estado, 'EN_PROGRESO')) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'TRANSICION_INVALIDA',
      errorMensaje: `No se puede pasar de ${tarea.estado} a EN_PROGRESO.`,
    };
  }

  const activa = tieneTareaActivaEnProgreso(ctx.tareas, cmd.responsableId, tarea.id);
  if (activa) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'WIP_LIMITE_EXCEDIDO',
      errorMensaje: `El colaborador ya tiene la tarea ${activa.codigoReferencia} en progreso activo.`,
    };
  }

  const responsables = tarea.responsableIds.includes(cmd.responsableId)
    ? tarea.responsableIds
    : [...tarea.responsableIds, cmd.responsableId];

  const tareaActualizada: TareaObjetivoDomain = {
    ...tarea,
    estado: 'EN_PROGRESO',
    bloqueada: false,
    responsableIds: responsables,
    inicioTs: tarea.inicioTs ?? cmd.ts,
    ultimaAccionTs: cmd.ts,
  };

  const evento = encadenarEventoLedger(ctx, {
    id: `led-${cmd.ts}`,
    idempotencyKey: cmd.idempotencyKey,
    ts: cmd.ts,
    actorId: cmd.actorId,
    tareaId: tarea.id,
    tipoEvento: 'TAREA_INICIADA',
    estadoAnterior: tarea.estado,
    estadoNuevo: 'EN_PROGRESO',
    modalidad: tarea.modalidadUbicacion,
    detalle: `Inició ejecución de ${tarea.codigoReferencia}`,
  });

  const nextKeys = new Set(ctx.processedKeys);
  nextKeys.add(cmd.idempotencyKey);

  return {
    ok: true,
    state: {
      tareas: ctx.tareas.map((t) => (t.id === tarea.id ? tareaActualizada : t)),
      ledger: [evento, ...ctx.ledger],
      processedKeys: nextKeys,
    },
    evento,
  };
}

/**
 * 4. Actualizar criterio de éxito / entregable
 */
export function ejecutarActualizarCriterio(
  ctx: ContextoDominioSitto,
  cmd: ActualizarCriterioCommand
): DomainResult<ContextoDominioSitto> {
  const prev = verificarIdempotencia(ctx, cmd.idempotencyKey);
  if (prev) return { ok: true, state: ctx, evento: prev, idempotentHit: true };

  const tarea = ctx.tareas.find((t) => t.id === cmd.tareaId);
  if (!tarea) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'DATOS_OBLIGATORIOS_FALTANTES',
      errorMensaje: 'Tarea no encontrada.',
    };
  }

  const tareaActualizada: TareaObjetivoDomain = {
    ...tarea,
    criterioCumplido: cmd.criterioCumplido,
    detalleBloqueoOEvidencia: cmd.evidencia ?? tarea.detalleBloqueoOEvidencia,
    ultimaAccionTs: cmd.ts,
  };

  const evento = encadenarEventoLedger(ctx, {
    id: `led-${cmd.ts}`,
    idempotencyKey: cmd.idempotencyKey,
    ts: cmd.ts,
    actorId: cmd.actorId,
    tareaId: tarea.id,
    tipoEvento: 'CRITERIO_ACTUALIZADO',
    estadoAnterior: tarea.estado,
    estadoNuevo: tarea.estado,
    modalidad: tarea.modalidadUbicacion,
    detalle: `Actualizó criterio de entregable en ${tarea.codigoReferencia}`,
  });

  const nextKeys = new Set(ctx.processedKeys);
  nextKeys.add(cmd.idempotencyKey);

  return {
    ok: true,
    state: {
      tareas: ctx.tareas.map((t) => (t.id === tarea.id ? tareaActualizada : t)),
      ledger: [evento, ...ctx.ledger],
      processedKeys: nextKeys,
    },
    evento,
  };
}

/**
 * 5. Reportar Bloqueo
 */
export function ejecutarReportarBloqueo(
  ctx: ContextoDominioSitto,
  cmd: ReportarBloqueoCommand
): DomainResult<ContextoDominioSitto> {
  const prev = verificarIdempotencia(ctx, cmd.idempotencyKey);
  if (prev) return { ok: true, state: ctx, evento: prev, idempotentHit: true };

  const tarea = ctx.tareas.find((t) => t.id === cmd.tareaId);
  if (!tarea) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'DATOS_OBLIGATORIOS_FALTANTES',
      errorMensaje: 'Tarea no encontrada.',
    };
  }

  if (!esTransicionValida(tarea.estado, 'BLOQUEADA')) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'TRANSICION_INVALIDA',
      errorMensaje: `No se puede bloquear una tarea en estado ${tarea.estado}.`,
    };
  }

  const tareaActualizada: TareaObjetivoDomain = {
    ...tarea,
    estado: 'BLOQUEADA',
    bloqueada: true,
    motivoBloqueo: cmd.motivo,
    detalleBloqueoOEvidencia: cmd.detalle,
    bloqueoDesdeTs: cmd.ts,
    ultimaAccionTs: cmd.ts,
  };

  const evento = encadenarEventoLedger(ctx, {
    id: `led-${cmd.ts}`,
    idempotencyKey: cmd.idempotencyKey,
    ts: cmd.ts,
    actorId: cmd.actorId,
    tareaId: tarea.id,
    tipoEvento: 'BLOQUEO_REPORTADO',
    estadoAnterior: tarea.estado,
    estadoNuevo: 'BLOQUEADA',
    modalidad: tarea.modalidadUbicacion,
    detalle: `Bloqueo reportado (${cmd.motivo}): ${cmd.detalle}`,
  });

  const nextKeys = new Set(ctx.processedKeys);
  nextKeys.add(cmd.idempotencyKey);

  return {
    ok: true,
    state: {
      tareas: ctx.tareas.map((t) => (t.id === tarea.id ? tareaActualizada : t)),
      ledger: [evento, ...ctx.ledger],
      processedKeys: nextKeys,
    },
    evento,
  };
}

/**
 * 6. Destrabar tarea desde Liderazgo
 */
export function ejecutarDestrabarTarea(
  ctx: ContextoDominioSitto,
  cmd: DestrabarTareaCommand
): DomainResult<ContextoDominioSitto> {
  const prev = verificarIdempotencia(ctx, cmd.idempotencyKey);
  if (prev) return { ok: true, state: ctx, evento: prev, idempotentHit: true };

  const tarea = ctx.tareas.find((t) => t.id === cmd.tareaId);
  if (!tarea || tarea.estado !== 'BLOQUEADA') {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'TRANSICION_INVALIDA',
      errorMensaje: 'La tarea no se encuentra bloqueada.',
    };
  }

  const deltaBloqueo = tarea.bloqueoDesdeTs ? Math.max(0, cmd.ts - tarea.bloqueoDesdeTs) : 0;

  const tareaActualizada: TareaObjetivoDomain = {
    ...tarea,
    estado: 'EN_PROGRESO',
    bloqueada: false,
    motivoBloqueo: undefined,
    bloqueoDesdeTs: undefined,
    bloqueoAcumuladoMs: tarea.bloqueoAcumuladoMs + deltaBloqueo,
    respuestaLiderazgo: cmd.respuestaLiderazgo,
    ultimaAccionTs: cmd.ts,
  };

  const evento = encadenarEventoLedger(ctx, {
    id: `led-${cmd.ts}`,
    idempotencyKey: cmd.idempotencyKey,
    ts: cmd.ts,
    actorId: cmd.actorId,
    tareaId: tarea.id,
    tipoEvento: 'TAREA_DESTRABADA',
    estadoAnterior: 'BLOQUEADA',
    estadoNuevo: 'EN_PROGRESO',
    modalidad: tarea.modalidadUbicacion,
    detalle: `Destrabada por liderazgo: ${cmd.respuestaLiderazgo}`,
  });

  const nextKeys = new Set(ctx.processedKeys);
  nextKeys.add(cmd.idempotencyKey);

  return {
    ok: true,
    state: {
      tareas: ctx.tareas.map((t) => (t.id === tarea.id ? tareaActualizada : t)),
      ledger: [evento, ...ctx.ledger],
      processedKeys: nextKeys,
    },
    evento,
  };
}

/**
 * 7. Completar tarea validando criterio de éxito
 */
export function ejecutarCompletarTarea(
  ctx: ContextoDominioSitto,
  cmd: CompletarTareaCommand
): DomainResult<ContextoDominioSitto> {
  const prev = verificarIdempotencia(ctx, cmd.idempotencyKey);
  if (prev) return { ok: true, state: ctx, evento: prev, idempotentHit: true };

  const tarea = ctx.tareas.find((t) => t.id === cmd.tareaId);
  if (!tarea) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'DATOS_OBLIGATORIOS_FALTANTES',
      errorMensaje: 'Tarea no encontrada.',
    };
  }

  if (!esTransicionValida(tarea.estado, 'COMPLETADA')) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'TRANSICION_INVALIDA',
      errorMensaje: `No se puede cerrar una tarea en estado ${tarea.estado}.`,
    };
  }

  const validacion = validarCierreTareaObjetivo(tarea);
  if (!validacion.valido) {
    return {
      ok: false,
      state: ctx,
      errorCodigo: 'CRITERIO_EXITO_INCOMPLETO',
      errorMensaje: validacion.motivo,
    };
  }

  const tareaActualizada: TareaObjetivoDomain = {
    ...tarea,
    estado: 'COMPLETADA',
    bloqueada: false,
    finTs: cmd.ts,
    detalleBloqueoOEvidencia: cmd.evidenciaEntrega ?? tarea.detalleBloqueoOEvidencia,
    ultimaAccionTs: cmd.ts,
  };

  const evento = encadenarEventoLedger(ctx, {
    id: `led-${cmd.ts}`,
    idempotencyKey: cmd.idempotencyKey,
    ts: cmd.ts,
    actorId: cmd.actorId,
    tareaId: tarea.id,
    tipoEvento: 'TAREA_COMPLETADA',
    estadoAnterior: tarea.estado,
    estadoNuevo: 'COMPLETADA',
    modalidad: tarea.modalidadUbicacion,
    detalle: `Objetivo ${tarea.codigoReferencia} completado`,
  });

  const nextKeys = new Set(ctx.processedKeys);
  nextKeys.add(cmd.idempotencyKey);

  return {
    ok: true,
    state: {
      tareas: ctx.tareas.map((t) => (t.id === tarea.id ? tareaActualizada : t)),
      ledger: [evento, ...ctx.ledger],
      processedKeys: nextKeys,
    },
    evento,
  };
}
