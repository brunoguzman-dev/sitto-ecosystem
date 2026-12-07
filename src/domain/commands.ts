// ============================================================================
// DOMINIO PURO SITTO: COMANDOS DE ORQUESTACIÓN DE TAREAS Y SESIONES
// Comandos inmutables con idempotencyKey y actorId explícito.
// ============================================================================

import {
  ModalidadUbicacion,
  MotivoBloqueo,
  OrigenHerramienta,
  PrioridadTarea,
  TipoDinamica,
} from './types';

export interface BaseCommand {
  idempotencyKey: string;
  actorId: string;
  ts: number;
}

export interface CrearTareaCommand extends BaseCommand {
  tipo: 'CREAR_TAREA';
  idSesion: string;
  codigoReferencia: string;
  tituloTareaObjetivo: string;
  criterioExitoEntregable: string;
  tipoDinamica: TipoDinamica;
  modalidadUbicacion: ModalidadUbicacion;
  prioridad: PrioridadTarea;
  origenHerramienta?: OrigenHerramienta;
  responsableId?: string;
}

export interface AsignarTareaCommand extends BaseCommand {
  tipo: 'ASIGNAR_TAREA';
  tareaId: string;
  responsableIds: string[];
}

export interface IniciarTareaCommand extends BaseCommand {
  tipo: 'INICIAR_TAREA';
  tareaId: string;
  responsableId: string;
}

export interface ActualizarCriterioCommand extends BaseCommand {
  tipo: 'ACTUALIZAR_CRITERIO';
  tareaId: string;
  criterioCumplido: boolean;
  evidencia?: string;
}

export interface ReportarBloqueoCommand extends BaseCommand {
  tipo: 'REPORTAR_BLOQUEO';
  tareaId: string;
  motivo: MotivoBloqueo;
  detalle: string;
}

export interface DestrabarTareaCommand extends BaseCommand {
  tipo: 'DESTRABAR_TAREA';
  tareaId: string;
  respuestaLiderazgo: string;
}

export interface CompletarTareaCommand extends BaseCommand {
  tipo: 'COMPLETAR_TAREA';
  tareaId: string;
  evidenciaEntrega?: string;
}

export interface TomarSiguienteTareaPullCommand extends BaseCommand {
  tipo: 'TOMAR_SIGUIENTE_TAREA_PULL';
  responsableId: string;
  modalidadActual: ModalidadUbicacion;
}

export type TareaCommand =
  | CrearTareaCommand
  | AsignarTareaCommand
  | IniciarTareaCommand
  | ActualizarCriterioCommand
  | ReportarBloqueoCommand
  | DestrabarTareaCommand
  | CompletarTareaCommand
  | TomarSiguienteTareaPullCommand;
