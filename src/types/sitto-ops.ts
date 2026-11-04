// ============================================================================
// SITTO OPS: MODELO DE DATOS Y CONTRATOS TYPESCRIPT (types/sitto-ops.ts)
// Caso ATL Logística Paraguay — Operación Roche Diagnostics
// ============================================================================

export type RolOperativo =
  | 'LIDER_EQUIPO'      // Manila
  | 'COLIDER_PISO'      // Liz
  | 'OPERADOR_ROCHE'    // Bruno, Alex, Jorge, Matías, Franco, Néstor, Fernando
  | 'EQUIPO_PACKAGING'; // Grupo satélite compartido

export type ZonaId =
  | 'CAMARA_FRIO'
  | 'ALMACEN_GENERAL'
  | 'RECEPCION_INBOUND'
  | 'DESPACHO_OUTBOUND'
  | 'ZONA_PACKAGING';

export type TipoOperacion =
  | 'INBOUND_RECEPCION'
  | 'UBICACION_PALLET'
  | 'PICKING_LISTADO'
  | 'SEPARACION_LEGAJO'
  | 'ETIQUETADO_PACKAGING'
  | 'CAJAS_Y_SENSORES'
  | 'OUTBOUND_DESPACHO';

export type EstadoTarea =
  | 'PENDIENTE'
  | 'EN_EJECUCION'
  | 'EN_PACKAGING'
  | 'EN_ACOPIO' // Guardado en acopio temporal para posterior despacho (ej. delivery Bioanálisis)
  | 'BLOQUEADA'
  | 'COMPLETADA';

export type PrioridadTarea = 'CADENA_FRIO_CRITICA' | 'URGENTE_DIA' | 'ESTANDAR';

export type MotivoBloqueo =
  | 'FALTA_SENSOR'
  | 'DIFERENCIA_FISICA_PAPEL'
  | 'ESPERANDO_PACKAGING'
  | 'FALTA_CAJA_INSUMO'
  | 'CONSULTA_LIDER';

export type EstadoPackaging =
  | 'NO_APLICA'
  | 'ESPERANDO_ROCHE'
  | 'EN_COLA_PACKAGING'
  | 'ETIQUETADO_EN_CURSO'
  | 'ETIQUETADO_LISTO';

export interface MiembroEquipo {
  id: string;
  nombre: string;
  rol: RolOperativo;
  zonaActual: ZonaId;
  /** Derivado en tiempo real desde las tareas (ver lib/ops-logic). */
  tareaActivaId?: string;
  disponible: boolean;
  iniciales: string;
  puesto: string;
}

export interface RegistroCheckFisico {
  papelVerificado: boolean;        // Confirma que tiene la hoja física / legajo en mano
  asignadoEnPDT?: boolean;         // Confirma asignación en PDT / WMS por Manila Álvarez
  nroPalletAsignado?: string;      // Ej: "PAL-042"
  ubicacionAsignada?: string;      // Ej: "RACK-B-12" o "CAMARA-PASILLO-2"
  sensoresColocados?: boolean;     // Check obligatorio en despachos refrigerados
  cantidadCajasBultos?: number;    // Conteo rápido de cierre
}

export type EstadoSesionJornada =
  | 'OPERACION_CONTINUA'
  | 'PAUSA_DESAYUNO'
  | 'PAUSA_ALMUERZO'
  | 'JORNADA_CERRADA';

export interface SesionJornadaRoche {
  id: string;
  fecha: string;
  horarioJornada: string;          // "07:30 a 16:30"
  estado: EstadoSesionJornada;
  jefaEquipoId: string;            // Manila Álvarez (WMS, PDT y Documentación)
  liderEquipoId: string;           // Liz (Intermediaria y Coordinación de Piso)
  desayunoTomado: boolean;         // ~08:30 (máx. 15 min)
  almuerzoTomado: boolean;         // Mediodía (45-60 min)
  pausaActivaDesdeTs?: number;
  tiempoPausasAcumuladoMs: number;
}

export interface TareaOperativa {
  id: string;
  codigoDocumentoFisico: string;   // Puente con el papel: "Legajo #4092", "Remito #881"
  cliente?: string;                // Cuenta / Cliente: "Roche Diagnostics", "Cuenta ATL Farma", etc.
  titulo: string;
  tipo: TipoOperacion;
  etapaPrevia?: TipoOperacion;     // Conserva la etapa anterior al pasar a Packaging/Despacho
  zona: ZonaId;
  prioridad: PrioridadTarea;
  estado: EstadoTarea;

  // Responsables
  creadoPorId: string;
  asignadaPorId?: string;          // Quién asignó/coordinó (Manila o Liz)
  asignadoAIds: string[];
  requierePackaging: boolean;
  estadoPackaging?: EstadoPackaging;
  derivadoPorId?: string;

  // Control físico rápido (sin reemplazar el papel)
  checksFisicos: RegistroCheckFisico;

  // Integración no intrusiva (Zero-Copy Link)
  enlaceCarpetaNube?: string;
  notasLiderazgo?: string;
  respuestaSupervision?: string;   // Respuesta trazable de Manila/Liz sin pisar la nota original
  resueltaPorId?: string;

  // Bloqueos
  bloqueada: boolean;
  motivoBloqueo?: MotivoBloqueo;
  detalleBloqueo?: string;

  // Flujo dinámico: Acopio y espera de transporte
  guardadoEnAcopio?: boolean;
  destinoAcopio?: string; // ej. "Pulmón Despacho - Bioanálisis"

  // Tiempos (ISO para contrato + epoch ms para cálculo exacto)
  fechaCreacion: string;
  horaInicioReal?: string;
  horaFinReal?: string;
  tiempoAcumuladoMinutos: number;

  inicioTs?: number;
  finTs?: number;
  bloqueoDesdeTs?: number;
  bloqueoTotalMs: number;
  packagingDesdeTs?: number;
  packagingRecibidoTs?: number;
  packagingTotalMs: number;
  ultimaAccionTs: number;
}

export interface RegistroBloqueo {
  id: string;
  tareaId: string;
  motivo: MotivoBloqueo;
  reportadoPorId: string;
  desdeTs: number;
  hastaTs?: number;
  resueltoPorId?: string;
}

export type CategoriaEvento =
  | 'ASIGNACION'
  | 'INICIO'
  | 'CHECK'
  | 'PACKAGING'
  | 'CUSTODIA_PACKAGING'
  | 'BLOQUEO'
  | 'DESBLOQUEO'
  | 'ACOPIO'
  | 'DESPACHO_ACOPIO'
  | 'CIERRE'
  | 'UBICACION'
  | 'PAUSA_JORNADA';

export interface EventoTelemetria {
  id: string;
  ts: number;
  actorId: string;
  categoria: CategoriaEvento;
  zona: ZonaId;
  tareaId?: string;
  texto: string;
}

export type NivelNotificacion = 'CRITICA_VINO' | 'OPERATIVA_OLIVA' | 'INFO_TINTA';

export type DestinatarioNotificacion =
  | 'SUPERVISION' // Manila y Liz
  | 'PISO'        // Operadores en piso
  | 'UBICACION'   // Packaging / Ubicación WMS
  | 'TODOS';

export interface NotificacionOperativa {
  id: string;
  ts: number;
  nivel: NivelNotificacion;
  titulo: string;
  mensaje: string;
  codigoDocumento?: string;
  nroPallet?: string;
  ubicacionWMS?: string;
  destinatario: DestinatarioNotificacion;
  operadorDestinoId?: string;
  tareaId?: string;
  vistaDestino: 'TORRE' | 'PISO' | 'PACKAGING' | 'DATOS';
  accionEtiqueta: string;
  leida: boolean;
}

export interface MetricaTelemetriaSitto {
  id: string;
  fechaTurno: string;
  totalTareasCompletadas: number;
  tiempoPromedioPorTipo: Record<TipoOperacion, number>;
  tiempoPerdidoEnBloqueosMinutos: number;
  tasaCumplimientoCadenaFrio: number;
  interaccionesPorTareaPromedio: number; // Mide qué tan "sin fricción" fue el uso de la app
}
