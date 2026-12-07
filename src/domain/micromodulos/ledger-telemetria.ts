// ============================================================================
// MICROMÓDULO 3 (SPRINT 3): LEDGER INMUTABLE, TELEMETRÍA Y PULSO DE CALIDAD
// Entidades ERD: TRANSACCION_LEDGER, AUDITORIA_CALIDAD_ESPACIO
// ============================================================================

import {
  GENESIS_HASH_SHA256,
  calcularHashIntegridadLedger,
  serializarPayloadEventoLedger,
} from '../state-machine';
import {
  AuditoriaCalidadEspacioDomain,
  EstadoCumplimientoTarea,
  EventoLedgerInmutable,
  TipoEventoLedger,
} from '../types';
import {
  ModalidadUbicacion,
  PulsoCalidadSesion,
  RegistroBloqueo,
  SesionTrabajo,
  TareaOperativa,
} from '@/types/sitto-ops';

export { calcularHashIntegridadLedger };

export interface ResultadoVerificacionLedger {
  integra: boolean;
  eventosVerificados: number;
  indiceCorrupto?: number;
}

export interface DesgloseTiemposTarea {
  tiempoTotalMinutos: number;
  tiempoBloqueoMinutos: number;
  tiempoProductivoMinutos: number;
}

export interface MetricasEjecutivasSitto {
  totalTareas: number;
  tareasCompletadas: number;
  tareasBloqueadas: number;
  porcentajeCumplimiento: number;
  mttrBloqueosMinutos: number;
  tiempoProductivoTotalMinutos: number;
  tiempoBloqueoTotalMinutos: number;
  calificacionPromedioEspacio: number;
  pulsosRegistrados: number;
}

const MIN_MS = 60_000;

/**
 * Verifica la cadena de hashes SHA-256 simulados del ledger inmutable.
 * Soporta orden cronológico inverso `[masReciente, ..., masAntiguo]` usado en ContextoDominioSitto.
 */
export function verificarCadenaIntegridadLedger(
  ledger: EventoLedgerInmutable[]
): ResultadoVerificacionLedger {
  if (ledger.length === 0) {
    return { integra: true, eventosVerificados: 0 };
  }

  // Reconstruir en orden cronológico (más antiguo primero) preservando índice original
  const cronologico = ledger
    .map((ev, idxOriginal) => ({ ev, idxOriginal }))
    .reverse();

  let expectedPrevHash = GENESIS_HASH_SHA256;
  let verificados = 0;

  for (const { ev, idxOriginal } of cronologico) {
    if (!ev.hashIntegridadSha256 || ev.prevHashSha256 !== expectedPrevHash) {
      return {
        integra: false,
        eventosVerificados: verificados,
        indiceCorrupto: idxOriginal,
      };
    }

    const hashEsperado = calcularHashIntegridadLedger(
      expectedPrevHash,
      serializarPayloadEventoLedger(ev)
    );

    if (ev.hashIntegridadSha256 !== hashEsperado) {
      return {
        integra: false,
        eventosVerificados: verificados,
        indiceCorrupto: idxOriginal,
      };
    }

    expectedPrevHash = ev.hashIntegridadSha256;
    verificados += 1;
  }

  return { integra: true, eventosVerificados: verificados };
}

/**
 * Separa el tiempo total transcurrido en tiempo de bloqueo real vs. tiempo productivo (C12).
 */
export function calcularDesgloseTiemposTarea(
  t: TareaOperativa,
  now = Date.now()
): DesgloseTiemposTarea {
  let totalMs = 0;
  if (t.estado === 'COMPLETADA') {
    if (t.inicioTs && t.finTs) {
      totalMs = Math.max(0, t.finTs - t.inicioTs);
    } else {
      totalMs = (t.tiempoAcumuladoMinutos || t.tiempoEstimadoMinutos || 0) * MIN_MS;
    }
  } else if (t.inicioTs) {
    totalMs = Math.max(0, now - t.inicioTs);
  } else {
    totalMs = (t.tiempoAcumuladoMinutos || 0) * MIN_MS;
  }

  const bloqueoActivoMs =
    t.bloqueada && t.bloqueoDesdeTs ? Math.max(0, now - t.bloqueoDesdeTs) : 0;
  const bloqueoTotalMs = (t.bloqueoTotalMs || 0) + bloqueoActivoMs;

  const tiempoTotalMinutos =
    totalMs > 0 ? Math.max(1, Math.round(totalMs / MIN_MS)) : 0;
  const tiempoBloqueoMinutos =
    bloqueoTotalMs > 0 ? Math.max(1, Math.round(bloqueoTotalMs / MIN_MS)) : 0;
  const tiempoProductivoMinutos = Math.max(
    0,
    tiempoTotalMinutos - Math.min(tiempoTotalMinutos, tiempoBloqueoMinutos)
  );

  return {
    tiempoTotalMinutos,
    tiempoBloqueoMinutos,
    tiempoProductivoMinutos,
  };
}

/**
 * Calcula el Mean Time To Resolve (MTTR) de bloqueos en minutos.
 */
export function calcularMttrBloqueosMinutos(
  bloqueos: RegistroBloqueo[],
  now = Date.now()
): number {
  if (bloqueos.length === 0) return 0;

  const totalMs = bloqueos.reduce((acc, b) => {
    const fin = b.hastaTs ?? now;
    return acc + Math.max(MIN_MS, fin - b.desdeTs);
  }, 0);

  return Math.max(1, Math.round(totalMs / bloqueos.length / MIN_MS));
}

/**
 * Consolida métricas ejecutivas reales de la sesión y pulsos de calidad de espacio.
 */
export function calcularMetricasEjecutivasSitto(
  tareas: TareaOperativa[],
  bloqueos: RegistroBloqueo[],
  sesion?: SesionTrabajo,
  now = Date.now()
): MetricasEjecutivasSitto {
  const totalTareas = tareas.length;
  const tareasCompletadas = tareas.filter((t) => t.estado === 'COMPLETADA').length;
  const tareasBloqueadas = tareas.filter((t) => t.estado === 'BLOQUEADA').length;
  const porcentajeCumplimiento =
    totalTareas > 0 ? Math.round((tareasCompletadas / totalTareas) * 100) : 100;

  let tiempoProductivoTotalMinutos = 0;
  let tiempoBloqueoTotalMinutos = 0;
  for (const t of tareas) {
    const desglose = calcularDesgloseTiemposTarea(t, now);
    tiempoProductivoTotalMinutos += desglose.tiempoProductivoMinutos;
    tiempoBloqueoTotalMinutos += desglose.tiempoBloqueoMinutos;
  }

  const pulsos = sesion?.pulsosCalidad || [];
  const calificacionPromedioEspacio =
    pulsos.length > 0
      ? Math.round(
          (pulsos.reduce((acc, p) => acc + p.calificacionGeneral, 0) /
            pulsos.length) *
            10
        ) / 10
      : 0;

  return {
    totalTareas,
    tareasCompletadas,
    tareasBloqueadas,
    porcentajeCumplimiento,
    mttrBloqueosMinutos: calcularMttrBloqueosMinutos(bloqueos, now),
    tiempoProductivoTotalMinutos,
    tiempoBloqueoTotalMinutos,
    calificacionPromedioEspacio,
    pulsosRegistrados: pulsos.length,
  };
}


export interface RegistrarEventoLedgerInput {
  id?: string;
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
}

export interface ResultadoRegistroLedger {
  ledger: EventoLedgerInmutable[];
  evento: EventoLedgerInmutable;
  duplicado: boolean;
}

export interface ResumenCalidadEspacio {
  espacioNombre: string;
  totalAuditorias: number;
  promedioGeneral1A5: number;
  porcentajeWifiEstable: number;
  porcentajeConfortAcustico: number;
  ultimoRegistroTs: number;
  incidenciasAbiertas: string[];
}

/**
 * Registra una transacción en el ledger inmutable SHA-256 garantizando idempotencia por clave.
 * Si la clave ya existe, retorna el evento previo sin duplicar ni alterar la cadena.
 */
export function registrarEventoEnLedger(
  ledgerActual: EventoLedgerInmutable[],
  input: RegistrarEventoLedgerInput
): ResultadoRegistroLedger {
  const existente = ledgerActual.find(
    (evt) => evt.idempotencyKey === input.idempotencyKey
  );
  if (existente) {
    return {
      ledger: ledgerActual,
      evento: existente,
      duplicado: true,
    };
  }

  // Mantiene orden cronológico inverso [masReciente, ..., masAntiguo] compatible con ContextoDominioSitto
  const previo = ledgerActual[0];
  const prevHashSha256 = previo?.hashIntegridadSha256 ?? GENESIS_HASH_SHA256;

  const eventoBase: Omit<
    EventoLedgerInmutable,
    'prevHashSha256' | 'hashIntegridadSha256'
  > = {
    id: input.id ?? `led-${ledgerActual.length + 1}-${input.tareaId}-${input.ts}`,
    idempotencyKey: input.idempotencyKey,
    ts: input.ts,
    actorId: input.actorId,
    tareaId: input.tareaId,
    tipoEvento: input.tipoEvento,
    estadoAnterior: input.estadoAnterior,
    estadoNuevo: input.estadoNuevo,
    modalidad: input.modalidad,
    detalle: input.detalle,
    metadata: input.metadata,
  };

  const payloadSerializado = serializarPayloadEventoLedger(eventoBase);
  const hashIntegridadSha256 = calcularHashIntegridadLedger(
    prevHashSha256,
    payloadSerializado
  );

  const evento: EventoLedgerInmutable = {
    ...eventoBase,
    prevHashSha256,
    hashIntegridadSha256,
  };

  return {
    ledger: [evento, ...ledgerActual],
    evento,
    duplicado: false,
  };
}

/**
 * Construye una cadena inicial determinista de eventos SHA-256 a partir de las tareas semilla
 * para SSR y reinicio de sesión sin discrepancias de hidratación.
 */
export function construirLedgerInicialDesdeTareas(
  tareas: TareaOperativa[],
  sesionId: string,
  baseTs: number = Date.UTC(2026, 10, 12, 12, 0, 0)
): EventoLedgerInmutable[] {
  let ledger: EventoLedgerInmutable[] = [];

  tareas.forEach((tarea, index) => {
    const actorInicial =
      tarea.asignadoAIds[0] ?? tarea.creadoPorId ?? 'lider-1';
    const modalidad: ModalidadUbicacion = tarea.zona;
    const tsCreacion = baseTs + index * 60_000;

    ledger = registrarEventoEnLedger(ledger, {
      idempotencyKey: `seed-${sesionId}-create-${tarea.id}`,
      ts: tsCreacion,
      actorId: tarea.creadoPorId || 'lider-1',
      tareaId: tarea.id,
      tipoEvento: 'TAREA_CREADA',
      estadoNuevo: 'PENDIENTE',
      modalidad,
      detalle: `Seed inicial ${tarea.codigoReferencia}: ${tarea.titulo}`,
      metadata: {
        sesionId,
        codigo: tarea.codigoReferencia,
      },
    }).ledger;

    const tsInicio = tarea.inicioTs ?? tsCreacion + 15_000;
    if (
      tarea.estado === 'EN_PROGRESO' ||
      tarea.estado === 'BLOQUEADA' ||
      tarea.estado === 'COMPLETADA'
    ) {
      ledger = registrarEventoEnLedger(ledger, {
        idempotencyKey: `seed-${sesionId}-start-${tarea.id}`,
        ts: tsInicio,
        actorId: actorInicial,
        tareaId: tarea.id,
        tipoEvento: 'TAREA_INICIADA',
        estadoAnterior: 'PENDIENTE',
        estadoNuevo: 'EN_PROGRESO',
        modalidad,
        detalle: `Inicio en sesión de ${tarea.codigoReferencia}`,
        metadata: { sesionId },
      }).ledger;
    }

    if (tarea.estado === 'BLOQUEADA') {
      const tsBloqueo = tarea.bloqueoDesdeTs ?? tsInicio + 15_000;
      ledger = registrarEventoEnLedger(ledger, {
        idempotencyKey: `seed-${sesionId}-block-${tarea.id}`,
        ts: tsBloqueo,
        actorId: actorInicial,
        tareaId: tarea.id,
        tipoEvento: 'BLOQUEO_REPORTADO',
        estadoAnterior: 'EN_PROGRESO',
        estadoNuevo: 'BLOQUEADA',
        modalidad,
        detalle:
          tarea.detalleBloqueo ??
          `Bloqueo activo en ${tarea.codigoReferencia}`,
        metadata: { sesionId },
      }).ledger;
    }

    if (tarea.estado === 'COMPLETADA') {
      const tsFin = tarea.finTs ?? tsInicio + 30_000;
      ledger = registrarEventoEnLedger(ledger, {
        idempotencyKey: `seed-${sesionId}-complete-${tarea.id}`,
        ts: tsFin,
        actorId: actorInicial,
        tareaId: tarea.id,
        tipoEvento: 'TAREA_COMPLETADA',
        estadoAnterior: 'EN_PROGRESO',
        estadoNuevo: 'COMPLETADA',
        modalidad,
        detalle: `Entrega validada de ${tarea.codigoReferencia}`,
        metadata: { sesionId },
      }).ledger;
    }
  });

  return ledger;
}

/**
 * Proyecta un pulso de sesión operativa a la entidad oficial AUDITORIA_CALIDAD_ESPACIO.
 */
export function proyectarPulsoAAuditoriaCalidad(
  pulso: PulsoCalidadSesion,
  idReservaInfraestructura?: string
): AuditoriaCalidadEspacioDomain {
  return {
    idAuditoria: pulso.id,
    idEspacioTrabajo: pulso.espacioNombre,
    idReservaInfraestructura:
      idReservaInfraestructura ?? `res-${pulso.sesionId}`,
    idUsuarioAuditor: pulso.usuarioId,
    origenAuditoria: 'PULSO_USUARIO_SESION',
    calificacionGeneral1A5: pulso.calificacionGeneral,
    wifiEstable: pulso.wifiEstable,
    confortAcustico: pulso.confortAcustico,
    observacionesIncidencias: pulso.observaciones,
    ts: pulso.ts,
  };
}

/**
 * Consolida los pulsos de calidad en métricas por espacio físico (AUDITORIA_CALIDAD_ESPACIO).
 */
export function resumirAuditoriasPorEspacio(
  pulsos: PulsoCalidadSesion[],
  idReservaInfraestructura?: string
): ResumenCalidadEspacio[] {
  if (pulsos.length === 0) return [];

  const grupos = new Map<string, AuditoriaCalidadEspacioDomain[]>();
  for (const pulso of pulsos) {
    const auditoria = proyectarPulsoAAuditoriaCalidad(
      pulso,
      idReservaInfraestructura
    );
    const lista = grupos.get(auditoria.idEspacioTrabajo) ?? [];
    lista.push(auditoria);
    grupos.set(auditoria.idEspacioTrabajo, lista);
  }

  const resumenes: ResumenCalidadEspacio[] = [];
  grupos.forEach((items, espacioNombre) => {
    const total = items.length;
    const sumaCalificacion = items.reduce(
      (acc, item) => acc + item.calificacionGeneral1A5,
      0
    );
    const wifiOk = items.filter((item) => item.wifiEstable).length;
    const acusticaOk = items.filter((item) => item.confortAcustico).length;
    const ultimoRegistroTs = items.reduce(
      (maxTs, item) => (item.ts > maxTs ? item.ts : maxTs),
      0
    );
    const incidenciasAbiertas = items
      .map((item) => item.observacionesIncidencias?.trim() ?? '')
      .filter((obs) => obs.length > 0);

    resumenes.push({
      espacioNombre,
      totalAuditorias: total,
      promedioGeneral1A5: Math.round((sumaCalificacion / total) * 10) / 10,
      porcentajeWifiEstable: Math.round((wifiOk / total) * 100),
      porcentajeConfortAcustico: Math.round((acusticaOk / total) * 100),
      ultimoRegistroTs,
      incidenciasAbiertas,
    });
  });

  return resumenes.sort((a, b) => {
    if (b.promedioGeneral1A5 !== a.promedioGeneral1A5) {
      return b.promedioGeneral1A5 - a.promedioGeneral1A5;
    }
    if (b.totalAuditorias !== a.totalAuditorias) {
      return b.totalAuditorias - a.totalAuditorias;
    }
    return a.espacioNombre.localeCompare(b.espacioNombre);
  });
}
