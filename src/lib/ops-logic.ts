import {
  EventoTelemetria,
  MetricaTelemetriaSitto,
  MiembroEquipo,
  RegistroBloqueo,
  TareaOperativa,
  TipoOperacion,
  ZonaId,
} from '@/types/sitto-ops';
import { ORDEN_TIPOS } from '@/data/sitto-catalog';
import { IconName } from '@/components/brand/SittoIcon';

const MIN = 60_000;

/**
 * Analiza una ubicación WMS bajo la nomenclatura real de ATL Logística / Roche:
 * - Afuera (Almacén Seco): AMU-XXX-XXX-XXX con terminación IMPAR (ej. AMU-001-021-003)
 * - Adentro (Cámara Frío): PKC-XXX-XXX-XXX con terminación PAR   (ej. PKC-001-065-004)
 */
export interface InfoUbicacionWMS {
  codigo: string;
  sector: 'AFUERA_AMU' | 'CAMARA_PKC' | 'OTRO';
  etiquetaSector: string;
  paridadValida: boolean;
  detalleParidad: string;
}

export function analizarUbicacionWMS(raw?: string): InfoUbicacionWMS {
  const codigo = (raw || '').trim().toUpperCase();
  if (!codigo) {
    return {
      codigo: 'Sin ubicación',
      sector: 'OTRO',
      etiquetaSector: 'Pendiente WMS',
      paridadValida: false,
      detalleParidad: 'Seleccionar AMU (Impar) o PKC (Par)',
    };
  }

  const partes = codigo.split('-');
  const ultimoSegmento = partes[partes.length - 1] || '';
  const numFinal = parseInt(ultimoSegmento.replace(/\D/g, ''), 10);
  const tieneNumero = !Number.isNaN(numFinal);
  const esImpar = tieneNumero && numFinal % 2 === 1;
  const esPar = tieneNumero && numFinal % 2 === 0;

  if (codigo.startsWith('AMU')) {
    return {
      codigo,
      sector: 'AFUERA_AMU',
      etiquetaSector: 'Afuera Impar',
      paridadValida: !tieneNumero || esImpar,
      detalleParidad: esImpar
        ? 'Afuera AMU (Posición impar verificada)'
        : 'Atención: AMU (Afuera) utiliza numeración impar (ej. -001, -003)',
    };
  }

  if (codigo.startsWith('PKC')) {
    return {
      codigo,
      sector: 'CAMARA_PKC',
      etiquetaSector: 'Cámara Par',
      paridadValida: !tieneNumero || esPar,
      detalleParidad: esPar
        ? 'Cámara PKC (Posición par verificada)'
        : 'Atención: PKC (Cámara) utiliza numeración par (ej. -002, -004)',
    };
  }

  return {
    codigo,
    sector: 'OTRO',
    etiquetaSector: 'Posición WMS',
    paridadValida: true,
    detalleParidad: 'Ubicación registrada',
  };
}

/**
 * Genera un código de pallet con nomenclatura ROCHXXXX (ej. ROCH0128).
 */
export function generarPalletRoche(num?: number): string {
  const n = num ?? Math.floor(105 + (Date.now() % 890));
  return `ROCH${String(n).padStart(4, '0')}`;
}

/**
 * Minutos transcurridos reales para una tarea en curso, bloqueada o cerrada.
 */
export function minutosTarea(t: TareaOperativa, now = Date.now()): number {
  if (t.estado === 'COMPLETADA') {
    if (t.inicioTs && t.finTs) {
      return Math.max(1, Math.round((t.finTs - t.inicioTs) / MIN));
    }
    return Math.max(1, t.tiempoAcumuladoMinutos || 15);
  }
  if (t.inicioTs) {
    return Math.max(1, Math.round((now - t.inicioTs) / MIN));
  }
  return t.tiempoAcumuladoMinutos || 0;
}

/**
 * Minutos en etapa de Packaging.
 */
export function minutosPackaging(t: TareaOperativa, now = Date.now()): number {
  const base = Math.round((t.packagingTotalMs || 0) / MIN);
  if (t.estado === 'EN_PACKAGING' && t.packagingDesdeTs) {
    return Math.max(1, base + Math.round((now - t.packagingDesdeTs) / MIN));
  }
  return Math.max(base, t.estadoPackaging === 'ETIQUETADO_LISTO' ? 12 : 0);
}

/**
 * Minutos que lleva activo el bloqueo actual.
 */
export function minutosBloqueoActivo(t: TareaOperativa, now = Date.now()): number {
  if (!t.bloqueada || !t.bloqueoDesdeTs) return 1;
  return Math.max(1, Math.round((now - t.bloqueoDesdeTs) / MIN));
}

/**
 * Devuelve la tarea actualmente activa de un operador (EN_EJECUCION o BLOQUEADA).
 */
export function tareaActivaDeOperador(
  operadorId: string,
  tareas: TareaOperativa[]
): TareaOperativa | undefined {
  return tareas.find(
    (t) =>
      (t.estado === 'EN_EJECUCION' || t.estado === 'BLOQUEADA') &&
      t.asignadoAIds.includes(operadorId)
  );
}

/**
 * Reconciliador determinístico Equipo <-> Tareas:
 * Garantiza que cada operador tenga `tareaActivaId` y `disponible` siempre
 * sincronizados con el estado real de las tareas en curso.
 */
export function sincronizarEquiposConTareas(
  miembros: MiembroEquipo[],
  tareas: TareaOperativa[],
  forzarZonaDeTareaActiva = false
): MiembroEquipo[] {
  return miembros.map((m) => {
    if (m.rol !== 'OPERADOR_ROCHE') {
      return { ...m, disponible: true, tareaActivaId: undefined };
    }
    const activa = tareaActivaDeOperador(m.id, tareas);
    return {
      ...m,
      tareaActivaId: activa?.id,
      disponible: !activa,
      zonaActual:
        forzarZonaDeTareaActiva && activa ? activa.zona : m.zonaActual,
    };
  });
}

/**
 * Define la transición natural entre etapas del flujo físico en ATL Logística / Roche.
 */
export interface TransicionEtapa {
  siguienteTipo: TipoOperacion;
  siguienteZona: ZonaId;
  etiquetaAccion: string;
  descripcionPase: string;
}

export function siguienteEtapaOperativa(
  tipoActual: TipoOperacion
): TransicionEtapa | null {
  switch (tipoActual) {
    case 'INBOUND_RECEPCION':
      return {
        siguienteTipo: 'UBICACION_PALLET',
        siguienteZona: 'ZONA_PACKAGING',
        etiquetaAccion: 'Pasar a Packaging y Ubicación WMS',
        descripcionPase: 'Armar pallet ROCHXXXX y ubicar en AMU (Impar) o PKC (Par)',
      };
    case 'PICKING_LISTADO':
    case 'SEPARACION_LEGAJO':
      return {
        siguienteTipo: 'CAJAS_Y_SENSORES',
        siguienteZona: 'DESPACHO_OUTBOUND',
        etiquetaAccion: 'Pasar a Preparación Despacho',
        descripcionPase: 'Enviar mercadería punteada al sector de Despacho Outbound',
      };
    case 'CAJAS_Y_SENSORES':
      return {
        siguienteTipo: 'OUTBOUND_DESPACHO',
        siguienteZona: 'DESPACHO_OUTBOUND',
        etiquetaAccion: 'Pasar a Liberación Despacho',
        descripcionPase: 'Control final de bultos 1/N y liberación con firma en papel',
      };
    default:
      return null;
  }
}

export interface AccionDinamicaTarea {
  id: string;
  etiqueta: string;
  subtitulo?: string;
  icono: IconName;
  tono: 'oliva' | 'tinta' | 'monte';
  tipoAccion: 'ACOPIO' | 'COMPLETAR' | 'AVANZAR' | 'LIBERAR';
}

/**
 * Determina las acciones dinámicas de cierre o pase según el tipo de tarea y cliente:
 * - Delivery Bioanálisis: Opción de guardar en acopio de frío para posterior despacho o despachar directo.
 * - Legajo / Inbound: Opción de pasar a palletizado o cerrar legajo firmado en papel.
 * - Picking: Opción de pasar a despacho o finalizar con planilla.
 */
export function determinarAccionesDinamicas(t: TareaOperativa): AccionDinamicaTarea[] {
  const codigo = t.codigoDocumentoFisico.toLowerCase();
  const titulo = t.titulo.toLowerCase();
  const cliente = (t.cliente || '').toLowerCase();
  const esBioanalisis =
    cliente.includes('bioanálisis') ||
    cliente.includes('bioanalisis') ||
    titulo.includes('bioanálisis') ||
    titulo.includes('bioanalisis');
  const esDelivery =
    codigo.includes('delivery') ||
    titulo.includes('delivery') ||
    t.tipo === 'CAJAS_Y_SENSORES' ||
    t.tipo === 'OUTBOUND_DESPACHO';

  if (t.estado === 'EN_ACOPIO') {
    return [
      {
        id: 'LIBERAR_ACOPIO',
        etiqueta: 'Liberar y despachar a transportista',
        subtitulo: `Entregar ${t.checksFisicos.cantidadCajasBultos || 1} bultos al chofer (${t.cliente || 'Bioanálisis'})`,
        icono: 'camion',
        tono: 'oliva',
        tipoAccion: 'LIBERAR',
      },
    ];
  }

  if (esBioanalisis || esDelivery) {
    return [
      {
        id: 'GUARDAR_ACOPIO',
        etiqueta: 'Guardar en acopio de frío',
        subtitulo: 'Almacenar temporalmente hasta llegada del transporte',
        icono: 'caja',
        tono: 'oliva',
        tipoAccion: 'ACOPIO',
      },
      {
        id: 'DESPACHAR_DIRECTO',
        etiqueta: 'Confirmar despacho con transportista',
        subtitulo: 'Chofer en dársena con documentación firmada',
        icono: 'camion',
        tono: 'tinta',
        tipoAccion: 'COMPLETAR',
      },
    ];
  }

  if (t.tipo === 'INBOUND_RECEPCION' || t.tipo === 'SEPARACION_LEGAJO') {
    return [
      {
        id: 'PASAR_PACKAGING',
        etiqueta: 'Pasar a packaging y guardado WMS',
        subtitulo: 'Mercadería verificada lista para palletizado',
        icono: 'caja',
        tono: 'oliva',
        tipoAccion: 'AVANZAR',
      },
      {
        id: 'CERRAR_LEGAJO',
        etiqueta: 'Cerrar legajo con firma en papel',
        subtitulo: 'Finalizar control físico y notificar a supervisión',
        icono: 'confirmar',
        tono: 'tinta',
        tipoAccion: 'COMPLETAR',
      },
    ];
  }

  if (t.tipo === 'PICKING_LISTADO') {
    return [
      {
        id: 'PASAR_DESPACHO',
        etiqueta: 'Pasar a mesa de armado y despacho',
        subtitulo: 'Enviar bultos recolectados al sector de salida',
        icono: 'caja',
        tono: 'oliva',
        tipoAccion: 'AVANZAR',
      },
      {
        id: 'CERRAR_LEGAJO',
        etiqueta: 'Finalizar picking con planilla firmada',
        subtitulo: 'Punteo físico completado en estantería',
        icono: 'confirmar',
        tono: 'tinta',
        tipoAccion: 'COMPLETAR',
      },
    ];
  }

  return [
    {
      id: 'CERRAR_LEGAJO',
      etiqueta: 'Terminar y confirmar hoja firmada',
      subtitulo: 'Verificación física completada',
      icono: 'confirmar',
      tono: 'tinta',
      tipoAccion: 'COMPLETAR',
    },
  ];
}

/**
 * RN-ROCHE-03: Verifica qué checks físicos faltan antes de cerrar una tarea.
 */
export function validarCierreTarea(t: TareaOperativa): {
  listo: boolean;
  faltantes: string[];
} {
  const faltantes: string[] = [];

  if (!t.checksFisicos.papelVerificado) {
    faltantes.push('Confirmar "Tengo la hoja física en mano"');
  }

  if ((t.checksFisicos.cantidadCajasBultos ?? 0) <= 0) {
    faltantes.push('Confirmar cantidad de bultos / paquetes (Caja 1/N)');
  }

  return {
    listo: faltantes.length === 0,
    faltantes,
  };
}

/**
 * Calcula un puntaje determinístico de prioridad farmacéutica para flujo continuo
 * ("como llega se procesa, priorizando desvíos y cadena de frío 2°C a 8°C").
 */
export function calcularScorePrioridad(
  t: TareaOperativa,
  now = Date.now()
): number {
  let score = 0;

  if (t.estado === 'BLOQUEADA') score += 1000;

  if (t.prioridad === 'CADENA_FRIO_CRITICA') {
    score += 500;
  } else if (t.prioridad === 'URGENTE_DIA') {
    score += 250;
  } else {
    score += 100;
  }

  // FIFO por antigüedad de creación o inicio (máx +120 pts para no superar el nivel superior)
  const creadoMs = Date.parse(t.fechaCreacion);
  if (!Number.isNaN(creadoMs)) {
    const minsEspera = Math.max(0, Math.round((now - creadoMs) / MIN));
    score += Math.min(120, minsEspera);
  }

  return score;
}

/**
 * Ordena una lista de tareas por prioridad farmacéutica y antigüedad (FIFO).
 */
export function ordenarTareasPorPrioridad(
  tareas: TareaOperativa[],
  now = Date.now()
): TareaOperativa[] {
  return [...tareas].sort(
    (a, b) => calcularScorePrioridad(b, now) - calcularScorePrioridad(a, now)
  );
}

export interface SugerenciaOperador {
  operador: MiembroEquipo;
  disponible: boolean;
  enMismaZona: boolean;
  recomendado: boolean;
  etiquetaEstado: string;
}

/**
 * Sugiere a Liz (Líder) y Manila (Jefa de Equipo) el orden óptimo de operadores
 * para asignar una tarea sin perder tiempo organizando el micro-equipo:
 * 1° Disponible y ya ubicado en la misma zona.
 * 2° Disponible en otra zona.
 * 3° Ocupado con otra tarea activa.
 */
export function sugerirOperadoresParaTarea(
  tarea: TareaOperativa,
  miembros: MiembroEquipo[],
  tareas: TareaOperativa[]
): SugerenciaOperador[] {
  const operadores = miembros.filter((m) => m.rol === 'OPERADOR_ROCHE');

  return operadores
    .map((op) => {
      const activa = tareaActivaDeOperador(op.id, tareas);
      const disponible = !activa || activa.id === tarea.id;
      const enMismaZona = op.zonaActual === tarea.zona;
      const recomendado = disponible && enMismaZona;

      let etiquetaEstado = 'Disponible';
      if (!disponible && activa) {
        etiquetaEstado = `En ${activa.codigoDocumentoFisico}`;
      } else if (disponible && enMismaZona) {
        etiquetaEstado = 'Libre en zona ★';
      } else if (disponible) {
        etiquetaEstado = 'Libre';
      }

      return {
        operador: op,
        disponible,
        enMismaZona,
        recomendado,
        etiquetaEstado,
      };
    })
    .sort((a, b) => {
      if (a.disponible !== b.disponible) return a.disponible ? -1 : 1;
      if (a.enMismaZona !== b.enMismaZona) return a.enMismaZona ? -1 : 1;
      return a.operador.nombre.localeCompare(b.operador.nombre);
    });
}

/**
 * Calcula el contrato MetricaTelemetriaSitto en vivo a partir de las tareas, bloqueos y eventos.
 */
export function calcularTelemetria(
  tareas: TareaOperativa[],
  bloqueos: RegistroBloqueo[],
  eventos: EventoTelemetria[],
  now = Date.now(),
  baseCompletadasTurno = 10
): MetricaTelemetriaSitto {
  const completadas = tareas.filter((t) => t.estado === 'COMPLETADA');
  const totalTareasCompletadas = baseCompletadasTurno + completadas.length;

  const baseTiempos: Record<TipoOperacion, number[]> = {
    INBOUND_RECEPCION: [23],
    UBICACION_PALLET: [17],
    PICKING_LISTADO: [21],
    SEPARACION_LEGAJO: [19],
    ETIQUETADO_PACKAGING: [22],
    CAJAS_Y_SENSORES: [16],
    OUTBOUND_DESPACHO: [14],
  };

  for (const t of tareas) {
    const mins = minutosTarea(t, now);
    if (mins > 0) {
      baseTiempos[t.tipo].push(mins);
    }
  }

  const tiempoPromedioPorTipo = ORDEN_TIPOS.reduce((acc, tipo) => {
    const arr = baseTiempos[tipo];
    const sum = arr.reduce((a, b) => a + b, 0);
    acc[tipo] = Math.round(sum / arr.length);
    return acc;
  }, {} as Record<TipoOperacion, number>);

  const msBloqueos = bloqueos.reduce((acc, b) => {
    const fin = b.hastaTs ?? now;
    return acc + Math.max(MIN, fin - b.desdeTs);
  }, 0);
  const tiempoPerdidoEnBloqueosMinutos = Math.max(1, Math.round(msBloqueos / MIN));

  const tareasFrio = tareas.filter(
    (t) => t.prioridad === 'CADENA_FRIO_CRITICA' || t.zona === 'CAMARA_FRIO'
  );
  const cumplidasFrio = tareasFrio.filter(
    (t) =>
      !t.bloqueada &&
      (t.estado === 'PENDIENTE' ||
        t.checksFisicos.papelVerificado ||
        t.checksFisicos.sensoresColocados)
  );
  const tasaCumplimientoCadenaFrio =
    tareasFrio.length > 0
      ? Math.round((cumplidasFrio.length / tareasFrio.length) * 100)
      : 100;

  const interaccionesPorTareaPromedio =
    tareas.length > 0
      ? Math.round((eventos.length / tareas.length) * 10) / 10
      : 2.4;

  return {
    id: 'telemetria-sitto-turno',
    fechaTurno: new Date(now).toISOString().slice(0, 10),
    totalTareasCompletadas,
    tiempoPromedioPorTipo,
    tiempoPerdidoEnBloqueosMinutos,
    tasaCumplimientoCadenaFrio,
    interaccionesPorTareaPromedio,
  };
}
