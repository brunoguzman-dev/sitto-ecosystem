// ============================================================================
// MICROMÓDULO 1 (SPRINT 1): EQUIPO, PRESENCIA Y MATRIZ HÍBRIDA
// Entidades ERD: EQUIPO, USUARIO_PROFESIONAL, POLITICA_MODALIDAD_EQUIPO,
// PARTICIPANTE_SESION, ASIGNACION_PRESUPUESTO
// ============================================================================

import {
  DiaSemana,
  MiembroEquipo,
  ModalidadUbicacion,
  PoliticaModalidadEquipo,
  SesionTrabajo,
  TareaOperativa,
} from '@/types/sitto-ops';

export interface EvaluacionQuorumPresencial {
  diasPresencialesSemana: number;
  cumpleMinimoSemanal: boolean;
  checkinsValidados: number;
  totalParticipantes: number;
  porcentajeAsistencia: number;
  presupuestoPorPersonaGuaranies: number;
  alertaQuorum?: string;
}

export interface ResumenPresenciaModalidad {
  totalMiembros: number;
  presentesTotal: number;
  porModalidad: Record<ModalidadUbicacion, number>;
}

/**
 * Normaliza el mínimo de días presenciales semanales al rango laboral configurado (L–V: 1..5, L–S: 1..6, L–D: 1..7).
 */
export function validarMinimoDiasPresenciales(dias: number, maxDias = 5): number {
  if (!Number.isFinite(dias)) return 1;
  return Math.max(1, Math.min(maxDias, Math.round(dias)));
}

/**
 * Resume la distribución actual del equipo por modalidad y confirmaciones de check-in.
 */
export function resumirPresenciaPorModalidad(
  miembros: MiembroEquipo[]
): ResumenPresenciaModalidad {
  const porModalidad: Record<ModalidadUbicacion, number> = {
    OFICINA_PROPIA: 0,
    COWORKING: 0,
    CAFETERIA: 0,
    HOME: 0,
  };

  let presentesTotal = 0;
  for (const m of miembros) {
    if (m.zonaActual in porModalidad) {
      porModalidad[m.zonaActual] += 1;
    }
    if (m.checkinSesion) {
      presentesTotal += 1;
    }
  }

  return {
    totalMiembros: miembros.length,
    presentesTotal,
    porModalidad,
  };
}

export interface RankingAsignacionItem {
  operador: MiembroEquipo;
  disponible: boolean;
  enMismaZona: boolean;
  checkinConfirmado: boolean;
  recomendado: boolean;
  puntajeAfinidad: number;
  etiquetaEstado: string;
}

const ORDEN_DEFAULT_MODALIDADES: ModalidadUbicacion[] = [
  'OFICINA_PROPIA',
  'COWORKING',
  'CAFETERIA',
  'HOME',
];

function esModalidadPresencial(modalidad: ModalidadUbicacion): boolean {
  return (
    modalidad === 'OFICINA_PROPIA' ||
    modalidad === 'COWORKING' ||
    modalidad === 'CAFETERIA'
  );
}

/**
 * Evalúa el cumplimiento de quórum presencial de la política del equipo,
 * la asistencia validada en la sesión y el tope presupuestario por colaborador.
 */
export function evaluarQuorumPresencial(
  politica: PoliticaModalidadEquipo,
  miembros: MiembroEquipo[],
  sesion: SesionTrabajo
): EvaluacionQuorumPresencial {
  const dias = Object.values(politica.matrizDiasSemana);
  const diasPresencialesSemana = dias.filter(esModalidadPresencial).length;
  const cumpleMinimoSemanal =
    diasPresencialesSemana >= politica.diasMinimosPresenciales;

  const participantes = sesion.participantes || [];
  const checkinsFromParticipantes = participantes.filter(
    (p) => p.checkinValidado
  ).length;
  const checkinsFromMiembros = miembros.filter((m) => m.checkinSesion).length;

  const totalParticipantes =
    participantes.length > 0 ? participantes.length : miembros.length;
  const checkinsValidados =
    participantes.length > 0 ? checkinsFromParticipantes : checkinsFromMiembros;

  const porcentajeAsistencia =
    totalParticipantes > 0
      ? Math.round((checkinsValidados / totalParticipantes) * 100)
      : 0;

  const divisor = Math.max(1, totalParticipantes);
  const presupuestoPorPersonaGuaranies = Math.round(
    (sesion.presupuestoAutorizadoGuaranies || 0) / divisor
  );

  let alertaQuorum: string | undefined;
  if (!cumpleMinimoSemanal) {
    alertaQuorum = `La matriz actual cubre ${diasPresencialesSemana} de ${politica.diasMinimosPresenciales} días presenciales mínimos.`;
  } else if (porcentajeAsistencia < 60 && totalParticipantes > 0) {
    alertaQuorum = `Quórum de check-in bajo (${porcentajeAsistencia}% confirmado en sesión).`;
  }

  return {
    diasPresencialesSemana,
    cumpleMinimoSemanal,
    checkinsValidados,
    totalParticipantes,
    porcentajeAsistencia,
    presupuestoPorPersonaGuaranies,
    alertaQuorum,
  };
}

/**
 * Rota de manera cíclica la modalidad asignada a un día L–V.
 */
export function rotarModalidadDiaSemana(
  matriz: Record<DiaSemana, ModalidadUbicacion>,
  dia: DiaSemana,
  ordenModalidades: ModalidadUbicacion[] = ORDEN_DEFAULT_MODALIDADES
): ModalidadUbicacion {
  const actual = matriz[dia];
  const idx = ordenModalidades.indexOf(actual);
  if (idx === -1) return ordenModalidades[0] ?? 'OFICINA_PROPIA';
  return ordenModalidades[(idx + 1) % ordenModalidades.length] ?? 'OFICINA_PROPIA';
}

/**
 * Ranking determinístico de colaboradores para asignación inteligente:
 * 1° Disponible (sin tarea EN_PROGRESO o BLOQUEADA)
 * 2° Misma modalidad/espacio que la tarea
 * 3° Check-in validado en la sesión
 * 4° Orden alfabético
 */
export function rankingAsignacionInteligente(
  tarea: TareaOperativa,
  miembros: MiembroEquipo[],
  tareas: TareaOperativa[]
): RankingAsignacionItem[] {
  const colaboradores = miembros.filter((m) => m.rol === 'COLABORADOR');

  return colaboradores
    .map((op) => {
      const activa = tareas.find(
        (t) =>
          (t.estado === 'EN_PROGRESO' || t.estado === 'BLOQUEADA') &&
          t.asignadoAIds.includes(op.id)
      );
      const disponible = !activa || activa.id === tarea.id;
      const enMismaZona = op.zonaActual === tarea.zona;
      const checkinConfirmado = Boolean(op.checkinSesion);
      const recomendado = disponible && enMismaZona;

      let puntajeAfinidad = 0;
      if (disponible) puntajeAfinidad += 100;
      if (enMismaZona) puntajeAfinidad += 40;
      if (checkinConfirmado) puntajeAfinidad += 15;

      let etiquetaEstado = 'Disponible';
      if (!disponible && activa) {
        etiquetaEstado = `En ${activa.codigoReferencia}`;
      } else if (disponible && enMismaZona) {
        etiquetaEstado = 'Disponible en espacio ★';
      }

      return {
        operador: op,
        disponible,
        enMismaZona,
        checkinConfirmado,
        recomendado,
        puntajeAfinidad,
        etiquetaEstado,
      };
    })
    .sort((a, b) => {
      if (a.disponible !== b.disponible) return a.disponible ? -1 : 1;
      if (a.enMismaZona !== b.enMismaZona) return a.enMismaZona ? -1 : 1;
      if (a.checkinConfirmado !== b.checkinConfirmado) {
        return a.checkinConfirmado ? -1 : 1;
      }
      return a.operador.nombre.localeCompare(b.operador.nombre);
    });
}
