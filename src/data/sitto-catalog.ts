import {
  DiaSemana,
  EventoTelemetria,
  MiembroEquipo,
  ModalidadUbicacion,
  MotivoBloqueo,
  NotificacionOperativa,
  OrigenHerramienta,
  PoliticaModalidadEquipo,
  PrioridadTarea,
  RegistroBloqueo,
  SesionTrabajo,
  TareaOperativa,
  TipoDinamica,
} from '@/types/sitto-ops';
import { IconName } from '@/components/brand/SittoIcon';

export const ZONAS: Record<
  ModalidadUbicacion,
  {
    nombre: string;
    corto: string;
    sub: string;
    icono: IconName;
    nomenclatura: string;
    espaciosSugeridos: string[];
  }
> = {
  OFICINA_PROPIA: {
    nombre: 'Oficinas Privadas / Sede',
    corto: 'Oficina',
    sub: 'Sede propia u oficina privada administrada por Sitto',
    icono: 'encuentro',
    nomenclatura: 'Presencial en sede u oficina privada',
    espaciosSugeridos: [
      'Sede Central — Sala Estrategia',
      'Oficina Privada Sitto — Asunción',
      'Oficina Flexible por Día / Mes',
    ],
  },
  COWORKING: {
    nombre: 'Coworkings Sitto',
    corto: 'Cowork',
    sub: 'Pases y salas en la red de Coworkings Sitto para equipos',
    icono: 'foco',
    nomenclatura: 'Coworking Sitto',
    espaciosSugeridos: [
      'Hub Coworking Central — Mesa Flexible',
      'Hub Creativo Sitto — Sala Foco',
      'Coworking Eje Corporativo — Box',
    ],
  },
  CAFETERIA: {
    nombre: 'Cafeterías Sitto',
    corto: 'Café',
    sub: 'Cafeterías de la red Sitto con WiFi validado y créditos Wallet',
    icono: 'cafe',
    nomenclatura: 'Cafetería Sitto',
    espaciosSugeridos: [
      'Cafetería Sitto — Mesa Conectada',
      'Espacio Café — Zona Silenciosa',
      'Café Work — Terraza Central',
    ],
  },
  HOME: {
    nombre: 'Remoto / Otros',
    corto: 'Remoto',
    sub: 'Trabajo remoto o espacios en categoría Otros',
    icono: 'remoto',
    nomenclatura: 'Conexión remota / Otros',
    espaciosSugeridos: [
      'Home Office — Conexión Síncrona',
      'Espacio Alternativo — Categoría Otros',
    ],
  },
};

export const ORDEN_ZONAS: ModalidadUbicacion[] = [
  'OFICINA_PROPIA',
  'COWORKING',
  'CAFETERIA',
  'HOME',
];

export const TIPOS: Record<
  TipoDinamica,
  {
    label: string;
    corto: string;
    metaMin: number;
    icono: IconName;
    flujo: string;
  }
> = {
  FOCO: {
    label: 'Trabajo de Foco (Deep Work)',
    corto: 'Foco',
    metaMin: 45,
    icono: 'foco',
    flujo: 'Concentración profunda en entregables clave sin interrupciones',
  },
  PLANNING: {
    label: 'Planificación y Objetivos',
    corto: 'Planning',
    metaMin: 30,
    icono: 'calendario',
    flujo: 'Definición de prioridades, alcance, estimación y responsables',
  },
  REUNION: {
    label: 'Reunión y Alineación',
    corto: 'Reunión',
    metaMin: 25,
    icono: 'encuentro',
    flujo: 'Sincronización de avances, revisión con cliente o toma de decisiones',
  },
  EJECUCION: {
    label: 'Ejecución y Entrega',
    corto: 'Ejecución',
    metaMin: 40,
    icono: 'confirmar',
    flujo: 'Desarrollo, diseño, gestión operativa y validación de calidad',
  },
};

export const ORDEN_TIPOS: TipoDinamica[] = [
  'FOCO',
  'EJECUCION',
  'PLANNING',
  'REUNION',
];

export const MOTIVOS: Record<
  MotivoBloqueo,
  { label: string; corto: string; solucionSugerida: string }
> = {
  FALTA_INFORMACION: {
    label: 'Falta definición o insumo clave',
    corto: 'Falta información',
    solucionSugerida: 'Compartir documento de referencia o alcance actualizado en el enlace de la tarea.',
  },
  DEPENDENCIA_EXTERNA: {
    label: 'Esperando respuesta de cliente o tercero',
    corto: 'Dependencia externa',
    solucionSugerida: 'Destrabar con criterio provisorio o reasignar prioridad mientras responde el cliente.',
  },
  BLOQUEO_TECNICO: {
    label: 'Inconveniente técnico o de accesos',
    corto: 'Bloqueo técnico',
    solucionSugerida: 'Habilitar credenciales, entorno o soporte con otro miembro del equipo.',
  },
  APROBACION_LIDER: {
    label: 'Requiere revisión o visto bueno del líder',
    corto: 'Requiere aprobación',
    solucionSugerida: 'Revisar entregable adjunto y dar el visto bueno para finalizar.',
  },
};

export const ORIGENES_HERRAMIENTA: Record<
  OrigenHerramienta,
  { label: string; badgeBg: string; badgeText: string }
> = {
  NATIVO_SITTO: {
    label: 'Nativo Sitto',
    badgeBg: 'bg-[#ECF4CE]',
    badgeText: 'text-[#243016]',
  },
  GITHUB: {
    label: 'GitHub',
    badgeBg: 'bg-[#0E1210]',
    badgeText: 'text-[#B4D927]',
  },
  LINEAR: {
    label: 'Linear',
    badgeBg: 'bg-stone-900',
    badgeText: 'text-white',
  },
  JIRA: {
    label: 'Jira',
    badgeBg: 'bg-[#E4E2DD]',
    badgeText: 'text-stone-800',
  },
  NOTION: {
    label: 'Notion',
    badgeBg: 'bg-[#EFECE6]',
    badgeText: 'text-tinta',
  },
};

export const DIAS_SEMANA_META: { id: DiaSemana; label: string; corto: string }[] = [
  { id: 'LUN', label: 'Lunes', corto: 'Lun' },
  { id: 'MAR', label: 'Martes', corto: 'Mar' },
  { id: 'MIE', label: 'Miércoles', corto: 'Mié' },
  { id: 'JUE', label: 'Jueves', corto: 'Jue' },
  { id: 'VIE', label: 'Viernes', corto: 'Vie' },
];

export const PRIORIDADES_META: Record<
  PrioridadTarea,
  { label: string; corto: string; descripcion: string }
> = {
  ALTA: {
    label: 'Prioridad Alta (Objetivo Crítico)',
    corto: 'Alta',
    descripcion: 'Impacta directamente el objetivo principal de la sesión de hoy',
  },
  MEDIA: {
    label: 'Prioridad Media (Planificado)',
    corto: 'Media',
    descripcion: 'Entregable importante dentro del flujo normal de la semana',
  },
  BAJA: {
    label: 'Prioridad Baja (Mejora / Backlog)',
    corto: 'Baja',
    descripcion: 'Tarea complementaria para tomar cuando se libere capacidad',
  },
};

export function crearPoliticaModalidadVirgen(): PoliticaModalidadEquipo {
  return {
    id: 'pol-virgen',
    equipoId: '',
    nombreEquipo: '',
    organizacionNombre: '',
    tipoEquipo: 'PYME',
    modalidadPredominante: 'HIBRIDO',
    matrizDiasSemana: {
      LUN: 'OFICINA_PROPIA',
      MAR: 'COWORKING',
      MIE: 'HOME',
      JUE: 'COWORKING',
      VIE: 'HOME',
    },
    horarioNucleoSincrono: '09:00 a 17:00',
    exigeObjetivoEnReserva: true,
    diasMinimosPresenciales: 2,
  };
}

export function crearSesionTrabajoVirgen(now = Date.now()): SesionTrabajo {
  const fechaIso = new Date(now).toISOString().slice(0, 10);
  return {
    id: 'ses-virgen',
    equipoId: '',
    creadorId: '',
    tituloSesion: '',
    tipoDinamica: 'EJECUCION',
    modalidadUbicacion: 'OFICINA_PROPIA',
    espacioTrabajoNombre: '',
    objetivoGeneralSesion: '',
    fecha: fechaIso,
    cadencia: 'SEMANAL',
    horarioProgramado: '09:00 a 17:00',
    estadoSesion: 'PLANIFICADA',
    presupuestoAutorizadoGuaranies: 0,
    participantes: [],
    pulsosCalidad: [],
  };
}

/**
 * Estado inicial 100% virgen de Sitto: cero usuarios, cero tareas, cero sesiones
 * precargadas, cero notificaciones ni métricas simuladas.
 */
export function crearEstadoVirgen(now = Date.now()) {
  return {
    miembros: [] as MiembroEquipo[],
    politicaModalidad: crearPoliticaModalidadVirgen(),
    sesionActiva: crearSesionTrabajoVirgen(now),
    tareas: [] as TareaOperativa[],
    bloqueos: [] as RegistroBloqueo[],
    eventos: [] as EventoTelemetria[],
    notificaciones: [] as NotificacionOperativa[],
  };
}

export const MODULOS_MERCADO_ERP = [
  'Administración y Seguridad',
  'Finanzas, Costos y Activos',
  'CRM, Ventas (O2C) y Compras (P2P)',
  'Socios de Negocio 360° y Bancos',
  'Inventario Multi-Almacén y WMS',
  'Recursos Humanos y Proyectos',
  'BI, Query Manager y Producción/MRP',
] as const;

export const MODULOS_SITTO_PLUS = [
  {
    id: 'CORE_OPERATIVO',
    titulo: 'Sitto ERP · Core Ágil para MiPyMEs',
    resumen:
      'Centraliza, automatiza, gestiona y da trazabilidad a tareas, finanzas, stock, compras, ventas y RR. HH. sin rigidez.',
  },
  {
    id: 'ESPACIOS_ALIADOS',
    titulo: 'Sitto Workspaces · Acceso en Central sin Papeleo',
    resumen:
      'Cafeterías con check-in/out sin Wallet; Coworkings y Oficinas privadas con escala de asientos en una partida para HR.',
  },
  {
    id: 'BILLETERA_SITTO',
    titulo: 'Sitto Wallet · Créditos de Equipo (100% Opcional)',
    resumen:
      'Billetera de créditos para presupuestos y reservas de espacios (comisiones 5%–18%); su no-uso no afecta el ERP ni la contabilidad.',
  },
] as const;

export const CATALOGO_TIPOS_ESPACIO_ALIADO = [
  {
    id: 'COWORKING',
    titulo: 'Coworkings',
    detalle:
      'Acceso instantáneo sin papeleo a escritorios flexibles con reservas desde Sitto Wallet y asientos escalables.',
  },
  {
    id: 'OFICINA_PRIVADA',
    titulo: 'Oficinas Privadas',
    detalle:
      'Oficinas cerradas y salas por día con Sitto Wallet agrupadas en una sola partida consolidada para HR.',
  },
  {
    id: 'CAFETERIA',
    titulo: 'Cafeterías',
    detalle:
      'Beneficios walk-in mediante Check-in y Check-out sin Wallet; reservas de mesa con Sitto Wallet.',
  },
  {
    id: 'OTROS',
    titulo: 'Otros',
    detalle:
      'Auditorios modulares, cabinas insonorizadas, estudios y terrazas verificadas administradas por Sitto.',
  },
] as const;

export const MODELO_INGRESOS_SITTO = {
  DEMO: {
    etiqueta: 'Etapa DEMO / Piloto',
    softwarePrecio: 'Gs. 0 en software DEMO',
    softwareDetalle:
      'Primeros módulos de Sitto ERP y acceso inicial a Sitto Workspaces listos para organizar equipos y espacios.',
    comisionAliados: '5% comisión por servicio y beneficio en la red Sitto',
  },
  COMERCIAL: {
    etiqueta: 'Etapa Comercial (No Demo)',
    softwarePrecio: 'Desde Gs. 45.000 / usuario / mes',
    softwareDetalle:
      'Sitto ERP Cloud completo para MiPyMEs + servicio independiente Sitto Workspaces con asientos y Sitto Wallet.',
    comisionAliados: '5% a 18% por venue en consumos y reservas mensuales',
  },
} as const;

export const CANALES_SITTO = [
  'Aliados comerciales',
  'Venta directa',
  'Web App',
  'Consultoría y servicios',
  'Redes sociales',
] as const;

export const METRICAS_CLAVE_SITTO = [
  'Usuarios activos',
  'Demos confirmadas',
  'Tasa de redención',
] as const;
