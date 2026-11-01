import type {
  EventoTelemetria,
  MiembroEquipo,
  MotivoBloqueo,
  NotificacionOperativa,
  PrioridadTarea,
  RegistroBloqueo,
  TareaOperativa,
  TipoOperacion,
  ZonaId,
} from '@/types/sitto-ops';
import type { IconName } from '@/components/brand/SittoIcon';

// ============================================================================
// CATÁLOGOS OPERATIVOS SITTO OPS (ATL LOGÍSTICA PARAGUAY - ROCHE Y CUENTAS ATL)
// Nomenclatura real de ubicaciones:
// - Afuera (Almacén Seco, Racks): AMU-XXX-XXX-XXX con terminación IMPAR (ej. AMU-001-021-003)
// - Adentro (Cámara de Frío):     PKC-XXX-XXX-XXX con terminación PAR   (ej. PKC-001-065-004)
// - Pallets:                      ROCHXXXX                              (ej. ROCH0108)
// ============================================================================

export const UBICACIONES_AFUERA_AMU: string[] = [
  'AMU-001-021-001',
  'AMU-001-021-003',
  'AMU-001-023-005',
  'AMU-002-015-001',
  'AMU-002-015-003',
  'AMU-003-011-005',
];

export const UBICACIONES_CAMARA_PKC: string[] = [
  'PKC-001-065-002',
  'PKC-001-065-004',
  'PKC-001-068-006',
  'PKC-002-042-002',
  'PKC-002-042-004',
  'PKC-002-048-008',
];

export const PALLETS_ROCHE_SUGERIDOS: string[] = [
  'ROCH0108',
  'ROCH0112',
  'ROCH0115',
  'ROCH0118',
  'ROCH0121',
  'ROCH0124',
];

export interface InfoZona {
  id: ZonaId;
  nombre: string;
  corto: string;
  condicion: string;
  nomenclatura: string;
  esFrio: boolean;
  icono: IconName;
  ubicaciones: string[];
}

export const ZONAS: Record<ZonaId, InfoZona> = {
  RECEPCION_INBOUND: {
    id: 'RECEPCION_INBOUND',
    nombre: 'Recepción y Verificación',
    corto: 'Recepción',
    condicion: 'Conteo físico Caja 1/N',
    nomenclatura: 'Playa Inbound - ROCHXXXX',
    esFrio: false,
    icono: 'entrada',
    ubicaciones: ['AMU-001-001-001', 'AMU-001-001-003', 'AMU-001-003-005'],
  },
  ZONA_PACKAGING: {
    id: 'ZONA_PACKAGING',
    nombre: 'Packaging y Ubicación',
    corto: 'Packaging / Ubic.',
    condicion: 'Pallet ROCHXXXX + WMS',
    nomenclatura: 'AMU (Impar) / PKC (Par)',
    esFrio: false,
    icono: 'caja',
    ubicaciones: [
      'AMU-001-021-003',
      'AMU-001-023-005',
      'PKC-001-065-004',
      'PKC-001-068-006',
    ],
  },
  CAMARA_FRIO: {
    id: 'CAMARA_FRIO',
    nombre: 'Cámara de Frío (PKC)',
    corto: 'Cámara PKC',
    condicion: 'Adentro - Posiciones Pares',
    nomenclatura: 'PKC-001-065-004 (Par)',
    esFrio: true,
    icono: 'clima',
    ubicaciones: UBICACIONES_CAMARA_PKC,
  },
  ALMACEN_GENERAL: {
    id: 'ALMACEN_GENERAL',
    nombre: 'Almacén Afuera (AMU)',
    corto: 'Afuera AMU',
    condicion: 'Afuera - Posiciones Impares',
    nomenclatura: 'AMU-001-021-003 (Impar)',
    esFrio: false,
    icono: 'rack',
    ubicaciones: UBICACIONES_AFUERA_AMU,
  },
  DESPACHO_OUTBOUND: {
    id: 'DESPACHO_OUTBOUND',
    nombre: 'Despacho Outbound',
    corto: 'Despacho',
    condicion: 'Verificación final y salida',
    nomenclatura: 'Andén Salida - AMU Impar',
    esFrio: false,
    icono: 'camion',
    ubicaciones: ['AMU-003-011-001', 'AMU-003-011-003', 'AMU-003-011-005'],
  },
};

export const ORDEN_ZONAS: ZonaId[] = [
  'RECEPCION_INBOUND',
  'ZONA_PACKAGING',
  'CAMARA_FRIO',
  'ALMACEN_GENERAL',
  'DESPACHO_OUTBOUND',
];

export type Flujo = 'INBOUND' | 'INTERNO' | 'OUTBOUND';

export interface InfoTipo {
  id: TipoOperacion;
  nombre: string;
  corto: string;
  etiquetaFiltro: string;
  flujo: Flujo;
  zonaSugerida: ZonaId;
  metaMin: number;
  icono: IconName;
  etapaNumero: number;
}

export const TIPOS: Record<TipoOperacion, InfoTipo> = {
  INBOUND_RECEPCION: {
    id: 'INBOUND_RECEPCION',
    nombre: 'Recepción y verificación de bultos (Caja 1/N)',
    corto: 'Recepción y Verificación',
    etiquetaFiltro: 'Recepción / Verificación',
    flujo: 'INBOUND',
    zonaSugerida: 'RECEPCION_INBOUND',
    metaMin: 25,
    icono: 'entrada',
    etapaNumero: 1,
  },
  UBICACION_PALLET: {
    id: 'UBICACION_PALLET',
    nombre: 'Packaging, Palletizado (ROCH) y Ubicación WMS',
    corto: 'Packaging y Ubicación',
    etiquetaFiltro: 'Packaging / Ubicación',
    flujo: 'INBOUND',
    zonaSugerida: 'ZONA_PACKAGING',
    metaMin: 18,
    icono: 'caja',
    etapaNumero: 2,
  },
  ETIQUETADO_PACKAGING: {
    id: 'ETIQUETADO_PACKAGING',
    nombre: 'Acondicionamiento y rotulado de pallet ROCH',
    corto: 'Packaging',
    etiquetaFiltro: 'Packaging / Ubicación',
    flujo: 'INBOUND',
    zonaSugerida: 'ZONA_PACKAGING',
    metaMin: 20,
    icono: 'etiqueta',
    etapaNumero: 2,
  },
  PICKING_LISTADO: {
    id: 'PICKING_LISTADO',
    nombre: 'Picking por ubicación (AMU / PKC)',
    corto: 'Picking',
    etiquetaFiltro: 'Picking',
    flujo: 'INTERNO',
    zonaSugerida: 'ALMACEN_GENERAL',
    metaMin: 22,
    icono: 'consumo',
    etapaNumero: 3,
  },
  SEPARACION_LEGAJO: {
    id: 'SEPARACION_LEGAJO',
    nombre: 'Verificación y separación por Packing List',
    corto: 'Verificación Packing',
    etiquetaFiltro: 'Recepción / Verificación',
    flujo: 'INTERNO',
    zonaSugerida: 'CAMARA_FRIO',
    metaMin: 20,
    icono: 'mesa',
    etapaNumero: 3,
  },
  CAJAS_Y_SENSORES: {
    id: 'CAJAS_Y_SENSORES',
    nombre: 'Preparación y armado de cajas para despacho',
    corto: 'Preparación Despacho',
    etiquetaFiltro: 'Despacho',
    flujo: 'OUTBOUND',
    zonaSugerida: 'DESPACHO_OUTBOUND',
    metaMin: 18,
    icono: 'caja',
    etapaNumero: 4,
  },
  OUTBOUND_DESPACHO: {
    id: 'OUTBOUND_DESPACHO',
    nombre: 'Verificación final y liberación de despacho',
    corto: 'Liberación Despacho',
    etiquetaFiltro: 'Despacho',
    flujo: 'OUTBOUND',
    zonaSugerida: 'DESPACHO_OUTBOUND',
    metaMin: 15,
    icono: 'camion',
    etapaNumero: 4,
  },
};

export const ORDEN_TIPOS: TipoOperacion[] = [
  'INBOUND_RECEPCION',
  'UBICACION_PALLET',
  'PICKING_LISTADO',
  'SEPARACION_LEGAJO',
  'CAJAS_Y_SENSORES',
  'OUTBOUND_DESPACHO',
];

export const MOTIVOS: Record<MotivoBloqueo, { etiqueta: string; ayuda: string; icono: IconName }> = {
  DIFERENCIA_FISICA_PAPEL: {
    etiqueta: 'Sobra o falta mercadería vs. papel',
    ayuda: 'Avisar a Liz y Manila para gestionar diferencia en WMS',
    icono: 'alerta',
  },
  FALTA_CAJA_INSUMO: {
    etiqueta: 'Bulto dañado o sin etiqueta identificatoria (1/N)',
    ayuda: 'Caja golpeada o falta número de paquete',
    icono: 'caja',
  },
  ESPERANDO_PACKAGING: {
    etiqueta: 'Ubicación AMU / PKC ocupada físicamente',
    ayuda: 'La posición impresa en la hoja WMS no tiene espacio libre',
    icono: 'rack',
  },
  CONSULTA_LIDER: {
    etiqueta: 'Consulta con Liz o Manila en piso',
    ayuda: 'Necesito validación o firma antes de continuar',
    icono: 'mensaje',
  },
  FALTA_SENSOR: {
    etiqueta: 'Falta insumo de palletizado (ROCHXXXX / film)',
    ayuda: 'Se requiere reposición de elementos en el sector',
    icono: 'atencion',
  },
};

export const ORDEN_MOTIVOS: MotivoBloqueo[] = [
  'DIFERENCIA_FISICA_PAPEL',
  'FALTA_CAJA_INSUMO',
  'ESPERANDO_PACKAGING',
  'CONSULTA_LIDER',
];

export const PRIORIDADES: Record<PrioridadTarea, { etiqueta: string }> = {
  CADENA_FRIO_CRITICA: { etiqueta: 'Cámara PKC (Par)' },
  URGENTE_DIA: { etiqueta: 'Prioridad del día' },
  ESTANDAR: { etiqueta: 'Afuera AMU (Impar)' },
};

export const RECURSOS_NUBE = [
  { id: 'n1', titulo: 'Planilla Recepción y Verificación (Caja 1/N)', proveedor: 'OneDrive', url: 'https://onedrive.live.com/?id=ATL-ROCHE-INBOUND' },
  { id: 'n2', titulo: 'Mapa de Ubicaciones AMU (Impar) y PKC (Par)', proveedor: 'OneDrive', url: 'https://onedrive.live.com/?id=ATL-ROCHE-PALLETS' },
  { id: 'n3', titulo: 'Packing Lists y Legajos de Despacho', proveedor: 'Google Drive', url: 'https://drive.google.com/drive/folders/ATL-ROCHE-LEGAJOS' },
  { id: 'n4', titulo: 'Registro de Data Loggers WMS (Manila)', proveedor: 'OneDrive', url: 'https://onedrive.live.com/?id=ATL-DATALOGGERS' },
];

// ============================================================================
// SEED DATA REALISTA CON UBICACIONES AMU (IMPAR) / PKC (PAR) Y PALLETS ROCHXXXX
// ============================================================================

export const MIEMBROS_SEED: MiembroEquipo[] = [
  { id: 'usr-manila', nombre: 'Manila', rol: 'LIDER_EQUIPO', zonaActual: 'RECEPCION_INBOUND', disponible: true, iniciales: 'MA', puesto: 'Encargada WMS y Documentos' },
  { id: 'usr-liz', nombre: 'Liz', rol: 'COLIDER_PISO', zonaActual: 'ALMACEN_GENERAL', disponible: true, iniciales: 'LZ', puesto: 'Líder de Equipo en Piso' },
  { id: 'usr-bruno', nombre: 'Bruno', rol: 'OPERADOR_ROCHE', zonaActual: 'DESPACHO_OUTBOUND', disponible: false, iniciales: 'BR', puesto: 'Operador en Piso' },
  { id: 'usr-alex', nombre: 'Alex', rol: 'OPERADOR_ROCHE', zonaActual: 'ALMACEN_GENERAL', disponible: false, iniciales: 'AX', puesto: 'Operador en Piso' },
  { id: 'usr-jorge', nombre: 'Jorge', rol: 'OPERADOR_ROCHE', zonaActual: 'ZONA_PACKAGING', disponible: false, iniciales: 'JG', puesto: 'Operador en Piso' },
  { id: 'usr-matias', nombre: 'Matías', rol: 'OPERADOR_ROCHE', zonaActual: 'CAMARA_FRIO', disponible: false, iniciales: 'MT', puesto: 'Operador en Piso' },
  { id: 'usr-franco', nombre: 'Franco', rol: 'OPERADOR_ROCHE', zonaActual: 'CAMARA_FRIO', disponible: false, iniciales: 'FR', puesto: 'Operador en Piso' },
  { id: 'usr-nestor', nombre: 'Néstor', rol: 'OPERADOR_ROCHE', zonaActual: 'RECEPCION_INBOUND', disponible: false, iniciales: 'NS', puesto: 'Operador en Piso' },
  { id: 'usr-fernando', nombre: 'Fernando', rol: 'OPERADOR_ROCHE', zonaActual: 'DESPACHO_OUTBOUND', disponible: false, iniciales: 'FE', puesto: 'Operador en Piso' },
];

const MIN = 60_000;

function hhmm(ts: number) {
  return new Date(ts).toTimeString().slice(0, 5);
}

type SeedTarea = Partial<TareaOperativa> &
  Pick<TareaOperativa, 'id' | 'codigoDocumentoFisico' | 'titulo' | 'tipo' | 'zona' | 'prioridad' | 'estado' | 'asignadoAIds'>;

function tarea(now: number, t: SeedTarea): TareaOperativa {
  const inicioTs = t.inicioTs;
  const finTs = t.finTs;
  return {
    creadoPorId: 'usr-manila',
    cliente: 'Roche Diagnostics',
    requierePackaging: false,
    estadoPackaging: 'NO_APLICA',
    checksFisicos: { papelVerificado: false, cantidadCajasBultos: 0 },
    bloqueada: false,
    fechaCreacion: new Date((inicioTs ?? now) - 10 * MIN).toISOString(),
    tiempoAcumuladoMinutos: inicioTs && finTs ? Math.round((finTs - inicioTs) / MIN) : 0,
    bloqueoTotalMs: 0,
    packagingTotalMs: 0,
    ultimaAccionTs: finTs ?? inicioTs ?? now - 30 * MIN,
    horaInicioReal: inicioTs ? hhmm(inicioTs) : undefined,
    horaFinReal: finTs ? hhmm(finTs) : undefined,
    ...t,
  };
}

export interface SeedData {
  miembros: MiembroEquipo[];
  tareas: TareaOperativa[];
  bloqueos: RegistroBloqueo[];
  eventos: EventoTelemetria[];
  notificaciones: NotificacionOperativa[];
}

export function crearSeed(now = Date.now()): SeedData {
  const m = (min: number) => now - min * MIN;

  const tareas: TareaOperativa[] = [
    // ---------------- EN EJECUCIÓN EN PISO ----------------
    tarea(now, {
      id: 'tar-901',
      codigoDocumentoFisico: 'Packing List #901',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Verificación y armado de cajas (Bultos 1/6 a 6/6)',
      tipo: 'CAJAS_Y_SENSORES',
      zona: 'DESPACHO_OUTBOUND',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'EN_EJECUCION',
      asignadoAIds: ['usr-bruno'],
      inicioTs: m(14),
      checksFisicos: {
        papelVerificado: true,
        sensoresColocados: true,
        nroPalletAsignado: 'ROCH0118',
        ubicacionAsignada: 'AMU-003-011-003',
        cantidadCajasBultos: 6,
      },
      enlaceCarpetaNube: 'https://onedrive.live.com/?id=ATL-ROCHE-LEGAJO-901',
      notasLiderazgo: 'Verificar que cada bulto lleve su rótulo 1/6 a 6/6 y firmar planilla.',
    }),
    tarea(now, {
      id: 'tar-bio-204',
      codigoDocumentoFisico: 'Delivery #Bio-204',
      cliente: 'Bioanálisis',
      titulo: 'Bioanálisis - Acondicionamiento y verificación con data logger (Guardar en acopio para posterior despacho)',
      tipo: 'CAJAS_Y_SENSORES',
      zona: 'DESPACHO_OUTBOUND',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'EN_EJECUCION',
      asignadoAIds: ['usr-fernando'],
      inicioTs: m(8),
      checksFisicos: {
        papelVerificado: true,
        sensoresColocados: true,
        nroPalletAsignado: 'ROCH0119',
        ubicacionAsignada: 'PKC-001-065-004',
        cantidadCajasBultos: 4,
      },
      notasLiderazgo: 'Cliente Bioanálisis: Al terminar de empaquetar, guardar en acopio de frío hasta llegada de chofer.',
    }),
    tarea(now, {
      id: 'tar-302',
      codigoDocumentoFisico: 'Remito #302',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Packaging y ubicación en Almacén Afuera',
      tipo: 'UBICACION_PALLET',
      zona: 'ZONA_PACKAGING',
      prioridad: 'URGENTE_DIA',
      estado: 'BLOQUEADA',
      asignadoAIds: ['usr-jorge'],
      creadoPorId: 'usr-liz',
      inicioTs: m(19),
      bloqueada: true,
      motivoBloqueo: 'DIFERENCIA_FISICA_PAPEL',
      bloqueoDesdeTs: m(4),
      ultimaAccionTs: m(4),
      detalleBloqueo: 'El remito impreso indica 12 cajas (1/12 a 12/12); físicamente llegaron 11 bultos.',
      checksFisicos: {
        papelVerificado: true,
        nroPalletAsignado: 'ROCH0108',
        ubicacionAsignada: 'AMU-001-021-003',
        cantidadCajasBultos: 11,
      },
    }),
    tarea(now, {
      id: 'tar-304',
      codigoDocumentoFisico: 'Hoja Picking #304',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Picking en Almacén Seco (14 bultos)',
      tipo: 'PICKING_LISTADO',
      zona: 'ALMACEN_GENERAL',
      prioridad: 'ESTANDAR',
      estado: 'EN_EJECUCION',
      asignadoAIds: ['usr-alex'],
      creadoPorId: 'usr-liz',
      inicioTs: m(18),
      checksFisicos: {
        papelVerificado: true,
        nroPalletAsignado: 'ROCH0110',
        ubicacionAsignada: 'AMU-001-021-001',
        cantidadCajasBultos: 14,
      },
    }),
    tarea(now, {
      id: 'tar-905',
      codigoDocumentoFisico: 'Packing List #905',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Verificación y separación en Cámara de Frío',
      tipo: 'SEPARACION_LEGAJO',
      zona: 'CAMARA_FRIO',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'EN_EJECUCION',
      asignadoAIds: ['usr-matias', 'usr-franco'],
      inicioTs: m(11),
      checksFisicos: {
        papelVerificado: true,
        nroPalletAsignado: 'ROCH0109',
        ubicacionAsignada: 'PKC-001-065-004',
        cantidadCajasBultos: 8,
      },
      enlaceCarpetaNube: 'https://onedrive.live.com/?id=ATL-ROCHE-LEGAJO-905',
      notasLiderazgo: 'Puntear bulto por bulto con bolígrafo sobre la planilla.',
    }),
    tarea(now, {
      id: 'tar-518',
      codigoDocumentoFisico: 'Remito #518',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Recepción y verificación de paquetes (Caja 1/18 a 18/18)',
      tipo: 'INBOUND_RECEPCION',
      zona: 'RECEPCION_INBOUND',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'EN_EJECUCION',
      asignadoAIds: ['usr-nestor'],
      inicioTs: m(9),
      checksFisicos: {
        papelVerificado: true,
        nroPalletAsignado: 'ROCH0112',
        ubicacionAsignada: 'PKC-001-068-006',
        cantidadCajasBultos: 18,
      },
      enlaceCarpetaNube: 'https://onedrive.live.com/?id=ATL-ROCHE-INBOUND-518',
      notasLiderazgo: 'Al terminar verificación de cantidades, pasar a Packaging y Ubicación.',
    }),
    // ---------------- EN ACOPIO TEMPORAL (ESPERA DE TRANSPORTE CLIENTE) ----------------
    tarea(now, {
      id: 'tar-bio-198',
      codigoDocumentoFisico: 'Delivery #Bio-198',
      cliente: 'Bioanálisis',
      titulo: 'Bioanálisis - Reactivos para laboratorio en espera de móvil',
      tipo: 'OUTBOUND_DESPACHO',
      zona: 'DESPACHO_OUTBOUND',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'EN_ACOPIO',
      guardadoEnAcopio: true,
      destinoAcopio: 'Pulmón Frío - Bioanálisis',
      asignadoAIds: [],
      inicioTs: m(45),
      checksFisicos: {
        papelVerificado: true,
        sensoresColocados: true,
        nroPalletAsignado: 'ROCH0114',
        ubicacionAsignada: 'PKC-001-065-002',
        cantidadCajasBultos: 5,
      },
      notasLiderazgo: 'Guardado en acopio. Listo para entregar a chofer en cuanto arribe a ATL.',
    }),
    // ---------------- PENDIENTES DE INICIAR (IMPRESOS POR MANILA EN WMS) ----------------
    tarea(now, {
      id: 'tar-leg-4012',
      codigoDocumentoFisico: 'Legajo #4012',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Recepción y punteo de legajo físico con remito (Cerrar con firma)',
      tipo: 'INBOUND_RECEPCION',
      zona: 'RECEPCION_INBOUND',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'PENDIENTE',
      asignadoAIds: ['usr-nestor'],
      creadoPorId: 'usr-manila',
      ultimaAccionTs: m(15),
      checksFisicos: {
        papelVerificado: false,
        nroPalletAsignado: 'ROCH0128',
        ubicacionAsignada: 'PKC-001-065-004',
        cantidadCajasBultos: 14,
      },
      notasLiderazgo: 'Puntear remito a mano con bolígrafo y cerrar legajo para alta WMS.',
    }),
    tarea(now, {
      id: 'tar-504',
      codigoDocumentoFisico: 'Remito #504',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Palletizado y guardado en Cámara de Frío',
      tipo: 'UBICACION_PALLET',
      zona: 'ZONA_PACKAGING',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'PENDIENTE',
      asignadoAIds: ['usr-bruno'],
      creadoPorId: 'usr-manila',
      ultimaAccionTs: m(17),
      checksFisicos: {
        papelVerificado: false,
        nroPalletAsignado: 'ROCH0115',
        ubicacionAsignada: 'PKC-001-065-004',
        cantidadCajasBultos: 9,
      },
    }),
    tarea(now, {
      id: 'tar-912',
      codigoDocumentoFisico: 'Packing List #912',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Picking de reactivos en Cámara de Frío',
      tipo: 'PICKING_LISTADO',
      zona: 'CAMARA_FRIO',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'PENDIENTE',
      asignadoAIds: ['usr-matias'],
      creadoPorId: 'usr-liz',
      ultimaAccionTs: m(20),
      checksFisicos: {
        papelVerificado: false,
        nroPalletAsignado: 'ROCH0121',
        ubicacionAsignada: 'PKC-002-042-002',
        cantidadCajasBultos: 6,
      },
      notasLiderazgo: 'Documento impreso por Manila en carpeta de Cámara.',
    }),
    tarea(now, {
      id: 'tar-910',
      codigoDocumentoFisico: 'Packing List #910',
      cliente: 'Cuenta ATL Farma',
      titulo: 'Cuenta ATL - Despacho consolidado (Caja 1/5 a 5/5)',
      tipo: 'OUTBOUND_DESPACHO',
      zona: 'DESPACHO_OUTBOUND',
      prioridad: 'URGENTE_DIA',
      estado: 'PENDIENTE',
      asignadoAIds: [],
      ultimaAccionTs: m(12),
      checksFisicos: {
        papelVerificado: false,
        nroPalletAsignado: 'ROCH0122',
        ubicacionAsignada: 'AMU-003-011-001',
        cantidadCajasBultos: 5,
      },
      notasLiderazgo: 'Hoja impresa en mesa de supervisión lista para asignar.',
    }),
    tarea(now, {
      id: 'tar-520',
      codigoDocumentoFisico: 'Remito #520',
      cliente: 'Cuenta ATL Farma',
      titulo: 'Cuenta ATL - Recepción de mercadería y verificación de bultos',
      tipo: 'INBOUND_RECEPCION',
      zona: 'RECEPCION_INBOUND',
      prioridad: 'ESTANDAR',
      estado: 'PENDIENTE',
      asignadoAIds: [],
      ultimaAccionTs: m(6),
      checksFisicos: {
        papelVerificado: false,
        nroPalletAsignado: 'ROCH0124',
        ubicacionAsignada: 'AMU-001-021-003',
        cantidadCajasBultos: 10,
      },
    }),
    // ---------------- TERMINADAS HOY CON FIRMA EN PAPEL ----------------
    tarea(now, {
      id: 'tar-898',
      codigoDocumentoFisico: 'Packing List #898',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Liberación de despacho (10 bultos verificados)',
      tipo: 'OUTBOUND_DESPACHO',
      zona: 'DESPACHO_OUTBOUND',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'COMPLETADA',
      asignadoAIds: ['usr-bruno', 'usr-fernando'],
      inicioTs: m(118),
      finTs: m(92),
      checksFisicos: {
        papelVerificado: true,
        sensoresColocados: true,
        nroPalletAsignado: 'ROCH0099',
        ubicacionAsignada: 'AMU-003-011-005',
        cantidadCajasBultos: 10,
      },
    }),
    tarea(now, {
      id: 'tar-399',
      codigoDocumentoFisico: 'Remito #399',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Recepción y verificación completa (24/24 bultos)',
      tipo: 'INBOUND_RECEPCION',
      zona: 'RECEPCION_INBOUND',
      prioridad: 'ESTANDAR',
      estado: 'COMPLETADA',
      asignadoAIds: ['usr-nestor'],
      inicioTs: m(130),
      finTs: m(108),
      checksFisicos: {
        papelVerificado: true,
        nroPalletAsignado: 'ROCH0101',
        ubicacionAsignada: 'AMU-001-021-001',
        cantidadCajasBultos: 24,
      },
    }),
    tarea(now, {
      id: 'tar-401',
      codigoDocumentoFisico: 'Remito #401',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Packaging y guardado en Almacén Seco',
      tipo: 'UBICACION_PALLET',
      zona: 'ZONA_PACKAGING',
      prioridad: 'ESTANDAR',
      estado: 'COMPLETADA',
      asignadoAIds: ['usr-jorge'],
      inicioTs: m(84),
      finTs: m(62),
      bloqueoTotalMs: 6 * MIN,
      checksFisicos: {
        papelVerificado: true,
        nroPalletAsignado: 'ROCH0104',
        ubicacionAsignada: 'AMU-001-023-005',
        cantidadCajasBultos: 16,
      },
    }),
    tarea(now, {
      id: 'tar-298',
      codigoDocumentoFisico: 'Hoja Picking #298',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Picking en estantería externa (7 bultos)',
      tipo: 'PICKING_LISTADO',
      zona: 'ALMACEN_GENERAL',
      prioridad: 'ESTANDAR',
      estado: 'COMPLETADA',
      asignadoAIds: ['usr-alex'],
      inicioTs: m(96),
      finTs: m(75),
      bloqueoTotalMs: 3 * MIN,
      checksFisicos: {
        papelVerificado: true,
        nroPalletAsignado: 'ROCH0103',
        ubicacionAsignada: 'AMU-002-015-003',
        cantidadCajasBultos: 7,
      },
    }),
    tarea(now, {
      id: 'tar-895',
      codigoDocumentoFisico: 'Packing List #895',
      cliente: 'Cuenta ATL Farma',
      titulo: 'Cuenta ATL - Armado y verificación de cajas (5/5 bultos)',
      tipo: 'CAJAS_Y_SENSORES',
      zona: 'DESPACHO_OUTBOUND',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'COMPLETADA',
      asignadoAIds: ['usr-fernando'],
      inicioTs: m(150),
      finTs: m(128),
      bloqueoTotalMs: 5 * MIN,
      checksFisicos: {
        papelVerificado: true,
        sensoresColocados: true,
        nroPalletAsignado: 'ROCH0095',
        ubicacionAsignada: 'AMU-003-011-001',
        cantidadCajasBultos: 5,
      },
    }),
    tarea(now, {
      id: 'tar-893',
      codigoDocumentoFisico: 'Packing List #893',
      cliente: 'Roche Diagnostics',
      titulo: 'Roche Diagnostics - Separación en Cámara de Frío (9/9 bultos)',
      tipo: 'SEPARACION_LEGAJO',
      zona: 'CAMARA_FRIO',
      prioridad: 'CADENA_FRIO_CRITICA',
      estado: 'COMPLETADA',
      asignadoAIds: ['usr-matias', 'usr-franco'],
      inicioTs: m(105),
      finTs: m(70),
      checksFisicos: {
        papelVerificado: true,
        nroPalletAsignado: 'ROCH0102',
        ubicacionAsignada: 'PKC-001-065-002',
        cantidadCajasBultos: 9,
      },
    }),
  ];

  const bloqueos: RegistroBloqueo[] = [
    { id: 'blq-1', tareaId: 'tar-401', motivo: 'DIFERENCIA_FISICA_PAPEL', reportadoPorId: 'usr-jorge', desdeTs: m(76), hastaTs: m(70), resueltoPorId: 'usr-manila' },
    { id: 'blq-2', tareaId: 'tar-302', motivo: 'DIFERENCIA_FISICA_PAPEL', reportadoPorId: 'usr-jorge', desdeTs: m(4) },
  ];

  const eventos: EventoTelemetria[] = [];
  let n = 0;
  const ev = (e: Omit<EventoTelemetria, 'id'>) => eventos.push({ ...e, id: `seed-${n++}` });

  for (const t of tareas) {
    const actor = t.asignadoAIds[0] ?? t.creadoPorId;
    ev({ ts: t.ultimaAccionTs - 30 * MIN, actorId: t.creadoPorId, categoria: 'ASIGNACION', zona: t.zona, tareaId: t.id, texto: `Imprimió y asignó ${t.codigoDocumentoFisico}` });
    if (t.inicioTs) {
      ev({ ts: t.inicioTs, actorId: actor, categoria: 'INICIO', zona: t.zona, tareaId: t.id, texto: `Inició ${t.codigoDocumentoFisico}` });
      if (t.checksFisicos.papelVerificado) {
        ev({ ts: t.inicioTs + 2 * MIN, actorId: actor, categoria: 'CHECK', zona: t.zona, tareaId: t.id, texto: 'Confirmó documento físico en mano' });
      }
    }
    if (t.finTs) {
      ev({ ts: t.finTs, actorId: actor, categoria: 'CIERRE', zona: t.zona, tareaId: t.id, texto: `Completó ${t.codigoDocumentoFisico} con firma en papel` });
    }
  }
  for (const b of bloqueos) {
    const t = tareas.find((x) => x.id === b.tareaId)!;
    ev({ ts: b.desdeTs, actorId: b.reportadoPorId, categoria: 'BLOQUEO', zona: t.zona, tareaId: t.id, texto: `Aviso: ${MOTIVOS[b.motivo].etiqueta}` });
    if (b.hastaTs && b.resueltoPorId) {
      ev({ ts: b.hastaTs, actorId: b.resueltoPorId, categoria: 'DESBLOQUEO', zona: t.zona, tareaId: t.id, texto: `Gestionó en WMS y destrabó ${t.codigoDocumentoFisico}` });
    }
  }
  eventos.sort((a, b) => b.ts - a.ts);

  const notificaciones: NotificacionOperativa[] = [
    {
      id: 'notif-seed-1',
      ts: m(4),
      nivel: 'CRITICA_VINO',
      titulo: 'Diferencia física en Remito #302',
      mensaje:
        'Jorge reportó 11/12 bultos en AMU-001-021-003 (Afuera Impar) - Pallet ROCH0108. Requiere ajuste WMS de Manila/Liz.',
      codigoDocumento: 'Remito #302',
      nroPallet: 'ROCH0108',
      ubicacionWMS: 'AMU-001-021-003',
      destinatario: 'SUPERVISION',
      tareaId: 'tar-302',
      vistaDestino: 'TORRE',
      accionEtiqueta: 'Resolver en Supervisión',
      leida: false,
    },
    {
      id: 'notif-seed-2',
      ts: m(9),
      nivel: 'OPERATIVA_OLIVA',
      titulo: 'Pallet ROCH0115 listo para ubicar',
      mensaje:
        'Remito #504 (9 bultos) asignado a Bruno para ubicación en Cámara PKC-001-065-004 (Par).',
      codigoDocumento: 'Remito #504',
      nroPallet: 'ROCH0115',
      ubicacionWMS: 'PKC-001-065-004',
      destinatario: 'UBICACION',
      operadorDestinoId: 'usr-bruno',
      tareaId: 'tar-504',
      vistaDestino: 'PACKAGING',
      accionEtiqueta: 'Ir a Ubicación WMS',
      leida: false,
    },
    {
      id: 'notif-seed-3',
      ts: m(14),
      nivel: 'INFO_TINTA',
      titulo: 'Packing List #901 en preparación',
      mensaje:
        'Bruno + Fernando verifican 6/6 bultos del pallet ROCH0118 en AMU-003-011-003 (Afuera Impar).',
      codigoDocumento: 'Packing List #901',
      nroPallet: 'ROCH0118',
      ubicacionWMS: 'AMU-003-011-003',
      destinatario: 'PISO',
      operadorDestinoId: 'usr-bruno',
      tareaId: 'tar-901',
      vistaDestino: 'PISO',
      accionEtiqueta: 'Ver en terminal móvil',
      leida: false,
    },
    {
      id: 'notif-seed-4',
      ts: m(20),
      nivel: 'OPERATIVA_OLIVA',
      titulo: 'Nuevo documento en carpeta de Cámara',
      mensaje:
        'Manila imprimió Packing List #912 - Picking en PKC-002-042-002 (Par) - Pallet ROCH0121.',
      codigoDocumento: 'Packing List #912',
      nroPallet: 'ROCH0121',
      ubicacionWMS: 'PKC-002-042-002',
      destinatario: 'PISO',
      operadorDestinoId: 'usr-matias',
      tareaId: 'tar-912',
      vistaDestino: 'PISO',
      accionEtiqueta: 'Abrir móvil de Matías',
      leida: true,
    },
  ];

  return {
    miembros: MIEMBROS_SEED.map((x) => ({ ...x })),
    tareas,
    bloqueos,
    eventos,
    notificaciones,
  };
}
