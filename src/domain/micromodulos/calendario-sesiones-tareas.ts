// ============================================================================
// MICROMÓDULO CALENDARIO Y TAREAS RICAS (SPRINT 2)
// Entidades ERD: SESION_TRABAJO, TAREA_OBJETIVO, RECURSO_ADJUNTO_TAREA
// ============================================================================

import type {
  CadenciaSesion,
  ModalidadUbicacion,
  RecursoAdjuntoTarea,
  SesionTrabajo,
  TareaOperativa,
  TipoDinamica,
  TipoRecursoAdjunto,
} from '@/types/sitto-ops';
import { ESPACIO_SUGERIDO_POR_ZONA } from './auth-equipo-onboarding';

export const MAX_BYTES_ADJUNTO_LOCAL = 2 * 1024 * 1024;

export interface PlantillaSesionConfig {
  id: string;
  nombre: string;
  cadencia: CadenciaSesion;
  tipoDinamica: TipoDinamica;
  modalidadSugerida: ModalidadUbicacion;
  horarioSugerido: string;
  objetivoBase: string;
  hitosSugeridos: string[];
}

export const PLANTILLAS_SESION_SITTO: PlantillaSesionConfig[] = [
  {
    id: 'tpl-ses-diaria',
    nombre: 'Daily & Sincronización Operativa',
    cadencia: 'DIARIA',
    tipoDinamica: 'REUNION',
    modalidadSugerida: 'HOME',
    horarioSugerido: '09:00 a 09:45',
    objetivoBase: 'Alinear prioridades del día, desbloquear impedimentos y confirmar foco.',
    hitosSugeridos: ['Check-in rápido', 'Revisión de bloqueos', 'Compromiso del día'],
  },
  {
    id: 'tpl-ses-semanal',
    nombre: 'Sprint Semanal de Ejecución',
    cadencia: 'SEMANAL',
    tipoDinamica: 'EJECUCION',
    modalidadSugerida: 'COWORKING',
    horarioSugerido: '09:30 a 17:00',
    objetivoBase: 'Completar entregables del sprint semanal con QA y cierre documentado.',
    hitosSugeridos: ['Kickoff semanal', 'Mid-week checkpoint', 'Demo & Retro'],
  },
  {
    id: 'tpl-ses-mensual',
    nombre: 'Cierre & Revisión Mensual',
    cadencia: 'MENSUAL',
    tipoDinamica: 'PLANNING',
    modalidadSugerida: 'OFICINA_PROPIA',
    horarioSugerido: '10:00 a 17:30',
    objetivoBase: 'Evaluar métricas del mes, presupuesto ejecutado y roadmap del mes siguiente.',
    hitosSugeridos: ['Balance KPIs', 'Auditoría de calidad', 'Prioridades mes siguiente'],
  },
  {
    id: 'tpl-ses-trimestral',
    nombre: 'Planificación OKR Trimestral (Q)',
    cadencia: 'TRIMESTRAL',
    tipoDinamica: 'FOCO',
    modalidadSugerida: 'COWORKING',
    horarioSugerido: '09:00 a 18:00',
    objetivoBase: 'Definir OKRs del trimestre, capacidad por rol y presupuesto por modalidad.',
    hitosSugeridos: ['Cierre Q anterior', 'Definición de OKRs', 'Asignación de squads'],
  },
  {
    id: 'tpl-ses-semestral',
    nombre: 'Roadmap Semestral & Arquitectura',
    cadencia: 'SEMESTRAL',
    tipoDinamica: 'FOCO',
    modalidadSugerida: 'OFICINA_PROPIA',
    horarioSugerido: '09:00 a 18:00',
    objetivoBase: 'Revisar arquitectura tecnológica, escalabilidad, contratación y metas H1/H2.',
    hitosSugeridos: ['Auditoría técnica', 'Plan de capacidad', 'Aprobación ejecutiva'],
  },
  {
    id: 'tpl-ses-anual',
    nombre: 'Kickoff Anual Corporativo',
    cadencia: 'ANUAL',
    tipoDinamica: 'PLANNING',
    modalidadSugerida: 'OFICINA_PROPIA',
    horarioSugerido: '09:00 a 17:00',
    objetivoBase: 'Presentar visión anual, metas de negocio y cultura híbrida del año.',
    hitosSugeridos: ['Visión anual', 'Presupuesto maestro', 'Acuerdos de equipo'],
  },
  {
    id: 'tpl-ses-puntual',
    nombre: 'Workshop o Entrega Puntual',
    cadencia: 'PUNTUAL',
    tipoDinamica: 'EJECUCION',
    modalidadSugerida: 'CAFETERIA',
    horarioSugerido: '14:00 a 18:00',
    objetivoBase: 'Resolver un hito puntual de diseño, auditoría o lanzamiento con cliente.',
    hitosSugeridos: ['Briefing', 'Producción intensiva', 'Validación final'],
  },
];

export interface CrearSesionCalendarioInput {
  tituloSesion: string;
  objetivoGeneralSesion: string;
  cadencia: CadenciaSesion;
  fecha: string;
  fechaFin?: string;
  horarioProgramado?: string;
  tipoDinamica: TipoDinamica;
  modalidadUbicacion: ModalidadUbicacion;
  espacioTrabajoNombre?: string;
  presupuestoAutorizadoGuaranies?: number;
  hitosClave?: string[];
  plantillaId?: string;
  equipoId?: string;
  creadorId?: string;
}

const DIAS_POR_CADENCIA: Record<CadenciaSesion, number> = {
  DIARIA: 0,
  SEMANAL: 4,
  MENSUAL: 29,
  TRIMESTRAL: 89,
  SEMESTRAL: 179,
  ANUAL: 364,
  PUNTUAL: 0,
};

export function calcularFechaFinSegunCadencia(
  fechaInicio: string,
  cadencia: CadenciaSesion
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fechaInicio.trim());
  if (!match) return fechaInicio;
  const [, y, m, d] = match;
  const dateUtc = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (Number.isNaN(dateUtc.getTime())) return fechaInicio;
  dateUtc.setUTCDate(dateUtc.getUTCDate() + (DIAS_POR_CADENCIA[cadencia] ?? 0));
  return dateUtc.toISOString().slice(0, 10);
}

export function crearSesionCalendarioSitto(
  input: CrearSesionCalendarioInput,
  nowTs: number = Date.now()
): { ok: boolean; error?: string; sesion?: SesionTrabajo } {
  const titulo = input.tituloSesion.trim();
  const objetivo = input.objetivoGeneralSesion.trim();
  const fecha = input.fecha.trim();

  if (titulo.length < 3) {
    return { ok: false, error: 'Ingresá un título descriptivo para la sesión.' };
  }
  if (objetivo.length < 4) {
    return {
      ok: false,
      error: 'Definí un objetivo general para orientar al equipo en esta sesión.',
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return { ok: false, error: 'Seleccioná una fecha de inicio válida (YYYY-MM-DD).' };
  }

  const fechaFin =
    input.fechaFin?.trim() && /^\d{4}-\d{2}-\d{2}$/.test(input.fechaFin.trim())
      ? input.fechaFin.trim()
      : calcularFechaFinSegunCadencia(fecha, input.cadencia);

  const espacio =
    input.espacioTrabajoNombre?.trim() ||
    ESPACIO_SUGERIDO_POR_ZONA[input.modalidadUbicacion];

  const sesion: SesionTrabajo = {
    id: `ses-cal-${nowTs}`,
    equipoId: input.equipoId || '',
    creadorId: input.creadorId || '',
    tituloSesion: titulo,
    tipoDinamica: input.tipoDinamica,
    modalidadUbicacion: input.modalidadUbicacion,
    espacioTrabajoNombre: espacio,
    objetivoGeneralSesion: objetivo,
    fecha,
    fechaFin,
    cadencia: input.cadencia,
    horarioProgramado: input.horarioProgramado?.trim() || '09:00 a 17:00',
    estadoSesion: 'PLANIFICADA',
    presupuestoAutorizadoGuaranies: Math.max(
      0,
      Math.round(input.presupuestoAutorizadoGuaranies ?? 450_000)
    ),
    participantes: [],
    pulsosCalidad: [],
    plantillaId: input.plantillaId,
    hitosClave: (input.hitosClave || []).map((h) => h.trim()).filter(Boolean),
  };

  return { ok: true, sesion };
}

export interface ValidarRecursoAdjuntoInput {
  titulo: string;
  tipo: TipoRecursoAdjunto;
  urlODataUri: string;
  mimeType?: string;
  tamanoBytes?: number;
  subidoPorId: string;
}

const PROTOCOLOS_BLOQUEADOS = [
  'javascript:',
  'vbscript:',
  'data:text/html',
  'data:text/javascript',
  'data:application/javascript',
  'data:image/svg+xml',
];

export function validarYConstruirRecursoAdjunto(
  input: ValidarRecursoAdjuntoInput,
  nowTs: number = Date.now()
): { ok: boolean; error?: string; recurso?: RecursoAdjuntoTarea } {
  const titulo = input.titulo.trim();
  let recursoValor = input.urlODataUri.trim();

  if (!titulo) {
    return { ok: false, error: 'Ingresá un nombre o descripción para el recurso.' };
  }
  if (!recursoValor) {
    return { ok: false, error: 'Ingresá una URL válida o seleccioná un archivo local.' };
  }

  if (
    typeof input.tamanoBytes === 'number' &&
    input.tamanoBytes > MAX_BYTES_ADJUNTO_LOCAL
  ) {
    return {
      ok: false,
      error: 'El archivo supera el límite seguro de 2 MB para almacenamiento local.',
    };
  }

  const lower = recursoValor.toLowerCase().replace(/\s+/g, '');
  if (PROTOCOLOS_BLOQUEADOS.some((p) => lower.startsWith(p))) {
    return {
      ok: false,
      error: 'Esquema de URL/archivo bloqueado por seguridad (XSS/script no permitido).',
    };
  }

  if (input.tipo === 'LINK') {
    if (!/^https?:\/\//i.test(recursoValor)) {
      if (recursoValor.includes('.') && !recursoValor.includes(':')) {
        recursoValor = `https://${recursoValor}`;
      } else {
        return {
          ok: false,
          error: 'Los enlaces deben iniciar con https:// o http://.',
        };
      }
    }
  } else if (input.tipo === 'IMAGEN') {
    const esUrlHttp = /^https?:\/\//i.test(recursoValor);
    const esDataImagenSegura = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(
      recursoValor
    );
    if (!esUrlHttp && !esDataImagenSegura) {
      return {
        ok: false,
        error:
          'Solo se admiten imágenes PNG, JPG, WEBP, GIF o enlaces https://.',
      };
    }
    if (recursoValor.length > 2_900_000) {
      return {
        ok: false,
        error: 'La imagen codificada supera el límite permitido en demo local.',
      };
    }
  } else {
    // ARCHIVO o MATERIAL
    const esHttp = /^https?:\/\//i.test(recursoValor);
    const esLocalMeta = /^local-meta:\/\//i.test(recursoValor);
    const esDataPermitido =
      /^data:(application\/pdf|text\/plain|text\/csv|application\/json|application\/vnd\.|application\/octet-stream);/i.test(
        recursoValor
      );
    if (!esHttp && !esLocalMeta && !esDataPermitido) {
      return {
        ok: false,
        error:
          'Formato no permitido. Usá un enlace https:// o archivos PDF/TXT/CSV/Ofimática hasta 2 MB.',
      };
    }
    if (recursoValor.length > 2_900_000) {
      return {
        ok: false,
        error: 'El archivo codificado supera el límite seguro de 2 MB.',
      };
    }
  }

  return {
    ok: true,
    recurso: {
      id: `rec-${nowTs}-${Math.abs(titulo.length * 31)}`,
      tipo: input.tipo,
      titulo,
      urlOContenido: recursoValor,
      mimeType: input.mimeType,
      tamanoBytes: input.tamanoBytes,
      subidoPorId: input.subidoPorId,
      ts: nowTs,
    },
  };
}

export type EstadoPlazoTarea =
  | 'SIN_PLAZO'
  | 'EN_FECHA'
  | 'VENCE_HOY'
  | 'VENCIDA'
  | 'CUMPLIDA';

export function evaluarEstadoPlazoTarea(
  tarea: Pick<TareaOperativa, 'fechaLimite' | 'horaLimite' | 'estado'>,
  fechaReferenciaISO: string = '2026-11-12'
): EstadoPlazoTarea {
  if (!tarea.fechaLimite) return 'SIN_PLAZO';
  if (tarea.estado === 'COMPLETADA') return 'CUMPLIDA';
  if (tarea.fechaLimite < fechaReferenciaISO) return 'VENCIDA';
  if (tarea.fechaLimite === fechaReferenciaISO) return 'VENCE_HOY';
  return 'EN_FECHA';
}
