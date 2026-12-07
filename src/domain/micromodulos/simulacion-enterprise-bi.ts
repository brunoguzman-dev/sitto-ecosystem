// ============================================================================
// MICROMÓDULO SPRINT 5:
// - Bienestar ergonómico y detección de fatiga en jornadas >5 horas
// - Prevención de error humano (Poka-yoke) por nivel de capacitación
// - Motor de analítica visual estilo Power BI (barras, donut, flujo digital)
// - Simulación Macro Empresarial: 10 Empresas, 12 Equipos (>7), 55 Usuarios (>50)
// ============================================================================

import type {
  DiaSemana,
  EmpresaLiderRelacion,
  EmpresaMiembroRelacion,
  EmpresaSitto,
  EquipoLiderRelacion,
  EquipoMiembroRelacion,
  EquipoSitto,
  HorarioDiaPersonal,
  MiembroEquipo,
  ModalidadUbicacion,
  ObjetivoSitto,
  PoliticaModalidadEquipo,
  RegistroBloqueo,
  RolOperativo,
  SesionTrabajo,
  TareaOperativa,
  WorkspaceEquipoSnapshot,
} from '@/types/sitto-ops';
import type { CuentaUsuarioSitto } from './auth-equipo-onboarding';
import {
  construirMatrizPersonalPorDefecto,
  derivarHashCredencialSitto,
  PLANTILLAS_EQUIPO_SITTO,
} from './auth-equipo-onboarding';
import { validarCardinalidadesOrganizacion } from './estructura-empresa-equipo';
import {
  calcularProgresoObjetivo,
  obtenerHistorialDocumentosEquipoYChats,
} from './objetivos-chats-gestion';

export type NivelCapacitacionSitto = 'INICIAL' | 'INTERMEDIO' | 'AVANZADO';
export type EstadoFatigaJornada =
  | 'OPTIMO'
  | 'PAUSA_SUGERIDA'
  | 'FATIGA_EXTENDIDA_5H';

export type TemaVisualSitto = 'CLARO' | 'OSCURO' | 'ALTO_CONTRASTE';
export type EscalaTextoSitto = 'NORMAL' | 'GRANDE';
export type DensidadInterfazSitto = 'COMODA' | 'COMPACTA';

export interface EvaluacionBienestarJornada {
  usuarioId: string;
  nombre: string;
  minutosActivosJornada: number;
  horasActivasFormateadas: string;
  superaCincoHoras: boolean;
  estadoFatiga: EstadoFatigaJornada;
  indiceCargaCognitiva: number;
  nivelCapacitacion: NivelCapacitacionSitto;
  horarioLaboralPromedio: string;
  recomendacionErgonomica: string;
  modoPokaYokeGuiado: boolean;
}

export interface SerieBarraPowerBi {
  id: string;
  etiqueta: string;
  subetiqueta: string;
  completadas: number;
  enProgreso: number;
  pendientes: number;
  bloqueadas: number;
  cumplimientoPct: number;
  documentosDigitales: number;
  mensajesChat: number;
  presupuestoGs: number;
}

export interface SegmentoDonutPowerBi {
  id: string;
  etiqueta: string;
  valor: number;
  porcentaje: number;
  colorHex: string;
}

export interface AnaliticaPowerBiCorporativa {
  seriesPorEquipo: SerieBarraPowerBi[];
  distribucionEstadosTarea: SegmentoDonutPowerBi[];
  distribucionModalidad: SegmentoDonutPowerBi[];
  distribucionBienestarJornada: {
    optimo: number;
    pausaSugerida: number;
    fatiga5h: number;
    porcentajeSaludable: number;
  };
  distribucionCapacitacion: {
    inicial: number;
    intermedio: number;
    avanzado: number;
  };
  flujoTrabajoDigital: {
    totalDocumentos: number;
    totalMensajesChat: number;
    totalRevisiones: number;
    promedioDocsPorTarea: number;
    indiceTrazabilidadDigitalPct: number;
  };
  eficienciaPresupuestoGlobalPct: number;
  cumplimientoObjetivosGlobalPct: number;
}

export interface ResumenEmpresaSimulada {
  empresaId: string;
  nombre: string;
  rubro: string;
  equiposCount: number;
  usuariosCount: number;
  tareasActivas: number;
  tareasCompletadas: number;
  sesionesActivas: number;
  objetivosActivos: number;
  documentosDigitales: number;
  mensajesChatInterno: number;
  usuariosMasDe5h: number;
  horarioPromedio: string;
}

export interface ResultadoSimulacionMacro10Empresas {
  generadoEnTs: number;
  totalEmpresas: number;
  totalEquipos: number;
  totalUsuarios: number;
  totalTareas: number;
  totalSesiones: number;
  totalObjetivos: number;
  totalDocumentosDigitales: number;
  totalMensajesChat: number;
  distribucionHorarios: {
    turnoManana08a17: number;
    turnoCentral09a18: number;
    turnoFlexible10a19: number;
  };
  bienestarJornada: {
    usuariosOptimos: number;
    usuariosEnPausaSugerida: number;
    usuariosMasDe5Horas: number;
    alertasDescansoEmitidas: number;
  };
  nivelesCapacitacion: {
    inicial: number;
    intermedio: number;
    avanzado: number;
    tasaAdopcionGuiadaPct: number;
  };
  integridadRelacionalOk: boolean;
  resumenPorEmpresa: ResumenEmpresaSimulada[];
  estadoMaterializado: {
    cuentasRegistradas: CuentaUsuarioSitto[];
    empresas: EmpresaSitto[];
    equipos: EquipoSitto[];
    empresaLideres: EmpresaLiderRelacion[];
    empresaMiembros: EmpresaMiembroRelacion[];
    equipoLideres: EquipoLiderRelacion[];
    equipoMiembros: EquipoMiembroRelacion[];
    espaciosPorEquipo: Record<string, WorkspaceEquipoSnapshot>;
    miembrosPorEquipo: Record<string, MiembroEquipo[]>;
    empresaActivaId: string;
    equipoActivoId: string;
    politicaModalidad: PoliticaModalidadEquipo;
    sesionActiva: SesionTrabajo;
    sesionesPlanificadas: SesionTrabajo[];
    miembros: MiembroEquipo[];
    tareas: TareaOperativa[];
    objetivos: ObjetivoSitto[];
    bloqueos: RegistroBloqueo[];
  };
}

function formatearHorasMinutos(minutos: number): string {
  const safe = Math.max(0, Math.round(minutos));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${hrs}h ${mins.toString().padStart(2, '0')}m`;
}

export function inferirNivelCapacitacionPorMiembro(
  miembroId: string,
  tareasCompletadasCount: number,
  rol?: RolOperativo
): NivelCapacitacionSitto {
  if (rol === 'ADMIN_CORP' || tareasCompletadasCount >= 3) return 'AVANZADO';
  const sum = miembroId
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  if (tareasCompletadasCount >= 1 || sum % 3 === 1) return 'INTERMEDIO';
  return sum % 3 === 0 ? 'AVANZADO' : 'INICIAL';
}

export function evaluarBienestarYFatigaJornada(params: {
  usuarioId: string;
  nombre: string;
  tareasAsignadas: TareaOperativa[];
  horarioHabitual?: string;
  minutosBaseJornada?: number;
  nivelCapacitacion?: NivelCapacitacionSitto;
  nowTs?: number;
}): EvaluacionBienestarJornada {
  const nowTs = params.nowTs ?? Date.now();
  const minutosTareas = params.tareasAsignadas.reduce((acc, t) => {
    const enCurso =
      t.estado === 'EN_PROGRESO' && t.inicioTs
        ? Math.max(0, Math.round((nowTs - t.inicioTs) / 60_000))
        : 0;
    return acc + (t.tiempoAcumuladoMinutos || 0) + Math.min(enCurso, 180);
  }, 0);

  const minutosBase =
    typeof params.minutosBaseJornada === 'number'
      ? params.minutosBaseJornada
      : 145;
  const minutosActivosJornada = Math.max(30, minutosBase + minutosTareas);
  const superaCincoHoras = minutosActivosJornada >= 300;
  const nivelCapacitacion = params.nivelCapacitacion ?? 'INTERMEDIO';

  let estadoFatiga: EstadoFatigaJornada = 'OPTIMO';
  let recomendacionErgonomica =
    'Ritmo saludable. Mantené hidratación y micro-pausa visual de 2 min cada hora.';

  if (superaCincoHoras) {
    estadoFatiga = 'FATIGA_EXTENDIDA_5H';
    recomendacionErgonomica =
      'Superaste 5h de exposición continua: activá el Modo Oscuro o Alto Contraste y tomá 10 min de pausa activa.';
  } else if (minutosActivosJornada >= 210) {
    estadoFatiga = 'PAUSA_SUGERIDA';
    recomendacionErgonomica =
      'Llevás más de 3h30m de foco: sugerimos 5 min de descanso visual y revisión rápida de prioridades.';
  }

  const bloqueadasCount = params.tareasAsignadas.filter(
    (t) => t.estado === 'BLOQUEADA'
  ).length;
  const cargaBase = Math.min(75, Math.round((minutosActivosJornada / 420) * 75));
  const indiceCargaCognitiva = Math.min(
    100,
    cargaBase + bloqueadasCount * 12 + (nivelCapacitacion === 'INICIAL' ? 10 : 0)
  );

  return {
    usuarioId: params.usuarioId,
    nombre: params.nombre,
    minutosActivosJornada,
    horasActivasFormateadas: formatearHorasMinutos(minutosActivosJornada),
    superaCincoHoras,
    estadoFatiga,
    indiceCargaCognitiva,
    nivelCapacitacion,
    horarioLaboralPromedio: params.horarioHabitual || '09:00 a 18:00',
    recomendacionErgonomica,
    modoPokaYokeGuiado: nivelCapacitacion === 'INICIAL' || superaCincoHoras,
  };
}

export function calcularAnaliticaPowerBiSitto(params: {
  empresas: EmpresaSitto[];
  equipos: EquipoSitto[];
  equipoActivoId: string;
  politicaModalidad: PoliticaModalidadEquipo;
  sesionActiva: SesionTrabajo;
  sesionesPlanificadas: SesionTrabajo[];
  miembros: MiembroEquipo[];
  tareas: TareaOperativa[];
  objetivos: ObjetivoSitto[];
  espaciosPorEquipo: Record<string, WorkspaceEquipoSnapshot>;
  miembrosPorEquipo: Record<string, MiembroEquipo[]>;
  minutosBaseJornada?: number;
  nowTs?: number;
}): AnaliticaPowerBiCorporativa {
  const nowTs = params.nowTs ?? Date.now();
  const equiposLista =
    params.equipos.length > 0
      ? params.equipos
      : [
          {
            id: params.equipoActivoId || 'eq-actual',
            empresaId: params.empresas[0]?.id || 'emp-actual',
            nombre: params.politicaModalidad.nombreEquipo || 'Equipo Activo',
            tipoEquipo: params.politicaModalidad.tipoEquipo,
            creadoPorId: 'sistema',
            creadoEnTs: nowTs,
          },
        ];

  const todasTareas: TareaOperativa[] = [];
  const todosMiembrosUnicos = new Map<string, MiembroEquipo>();
  const todosObjetivos: ObjetivoSitto[] = [];
  const todasSesiones: SesionTrabajo[] = [];

  const seriesPorEquipo: SerieBarraPowerBi[] = equiposLista.map((eq) => {
    const esActivo = eq.id === params.equipoActivoId;
    const snap = esActivo ? undefined : params.espaciosPorEquipo[eq.id];
    const tareasEq = esActivo ? params.tareas : snap?.tareas || [];
    const miembrosEq = esActivo
      ? params.miembros
      : params.miembrosPorEquipo[eq.id] || [];
    const sesionEq = esActivo ? params.sesionActiva : snap?.sesionActiva;
    const sesionesEq = esActivo
      ? [params.sesionActiva, ...params.sesionesPlanificadas]
      : [
          ...(snap?.sesionActiva ? [snap.sesionActiva] : []),
          ...(snap?.sesionesPlanificadas || []),
        ];
    const objetivosEq = esActivo ? params.objetivos : snap?.objetivos || [];

    tareasEq.forEach((t) => todasTareas.push(t));
    miembrosEq.forEach((m) => todosMiembrosUnicos.set(m.id, m));
    objetivosEq.forEach((o) => todosObjetivos.push(o));
    sesionesEq.forEach((s) => todasSesiones.push(s));

    const completadas = tareasEq.filter((t) => t.estado === 'COMPLETADA').length;
    const enProgreso = tareasEq.filter((t) => t.estado === 'EN_PROGRESO').length;
    const pendientes = tareasEq.filter((t) => t.estado === 'PENDIENTE').length;
    const bloqueadas = tareasEq.filter((t) => t.estado === 'BLOQUEADA').length;
    const cumplimientoPct =
      tareasEq.length > 0 ? Math.round((completadas / tareasEq.length) * 100) : 0;

    const docs = obtenerHistorialDocumentosEquipoYChats({
      tareas: tareasEq,
      sesiones: sesionesEq,
    });
    const mensajesChat = tareasEq.reduce(
      (acc, t) => acc + (t.mensajesChat?.length || 0),
      0
    );
    const emp = params.empresas.find((e) => e.id === eq.empresaId);

    return {
      id: eq.id,
      etiqueta: eq.nombre,
      subetiqueta: emp?.nombre || params.politicaModalidad.organizacionNombre || 'Sitto',
      completadas,
      enProgreso,
      pendientes,
      bloqueadas,
      cumplimientoPct,
      documentosDigitales: docs.length,
      mensajesChat,
      presupuestoGs: sesionEq?.presupuestoAutorizadoGuaranies || 0,
    };
  });

  const totalT = todasTareas.length || 1;
  const totComp = todasTareas.filter((t) => t.estado === 'COMPLETADA').length;
  const totProg = todasTareas.filter((t) => t.estado === 'EN_PROGRESO').length;
  const totPend = todasTareas.filter((t) => t.estado === 'PENDIENTE').length;
  const totBloq = todasTareas.filter((t) => t.estado === 'BLOQUEADA').length;

  const distribucionEstadosTarea: SegmentoDonutPowerBi[] = [
    {
      id: 'COMPLETADA',
      etiqueta: 'Completadas',
      valor: totComp,
      porcentaje: Math.round((totComp / totalT) * 100),
      colorHex: '#6E8B14',
    },
    {
      id: 'EN_PROGRESO',
      etiqueta: 'En progreso',
      valor: totProg,
      porcentaje: Math.round((totProg / totalT) * 100),
      colorHex: '#0E1210',
    },
    {
      id: 'PENDIENTE',
      etiqueta: 'Pendientes',
      valor: totPend,
      porcentaje: Math.round((totPend / totalT) * 100),
      colorHex: '#94A3B8',
    },
    {
      id: 'BLOQUEADA',
      etiqueta: 'Bloqueadas',
      valor: totBloq,
      porcentaje: Math.round((totBloq / totalT) * 100),
      colorHex: '#B42318',
    },
  ];

  const listaMiembrosUnicos = Array.from(todosMiembrosUnicos.values());
  const totalM = listaMiembrosUnicos.length || 1;
  const zonasMeta: { id: ModalidadUbicacion; label: string; color: string }[] = [
    { id: 'OFICINA_PROPIA', label: 'Oficina propia', color: '#0E1210' },
    { id: 'COWORKING', label: 'Coworking aliado', color: '#6E8B14' },
    { id: 'HOME', label: 'Remoto / Home', color: '#475569' },
    { id: 'CAFETERIA', label: 'Cafetería Sitto', color: '#D97706' },
  ];

  const distribucionModalidad: SegmentoDonutPowerBi[] = zonasMeta.map((z) => {
    const valor = listaMiembrosUnicos.filter((m) => m.zonaActual === z.id).length;
    return {
      id: z.id,
      etiqueta: z.label,
      valor,
      porcentaje: Math.round((valor / totalM) * 100),
      colorHex: z.color,
    };
  });

  let optimo = 0;
  let pausaSugerida = 0;
  let fatiga5h = 0;
  let capInicial = 0;
  let capIntermedio = 0;
  let capAvanzado = 0;

  listaMiembrosUnicos.forEach((m, idx) => {
    const tareasMiembro = todasTareas.filter((t) =>
      t.asignadoAIds.includes(m.id)
    );
    const completadasMiembro = tareasMiembro.filter(
      (t) => t.estado === 'COMPLETADA'
    ).length;
    const nivel = inferirNivelCapacitacionPorMiembro(
      m.id,
      completadasMiembro,
      m.rol
    );
    if (nivel === 'INICIAL') capInicial += 1;
    else if (nivel === 'INTERMEDIO') capIntermedio += 1;
    else capAvanzado += 1;

    const minBaseSim =
      idx % 5 === 0 ? 315 : idx % 3 === 0 ? 220 : params.minutosBaseJornada ?? 140;
    const evalBienestar = evaluarBienestarYFatigaJornada({
      usuarioId: m.id,
      nombre: m.nombre,
      tareasAsignadas: tareasMiembro,
      horarioHabitual: m.horarioHabitual,
      minutosBaseJornada: minBaseSim,
      nivelCapacitacion: nivel,
      nowTs,
    });
    if (evalBienestar.estadoFatiga === 'FATIGA_EXTENDIDA_5H') fatiga5h += 1;
    else if (evalBienestar.estadoFatiga === 'PAUSA_SUGERIDA') pausaSugerida += 1;
    else optimo += 1;
  });

  const docsTotales = obtenerHistorialDocumentosEquipoYChats({
    tareas: todasTareas,
    sesiones: todasSesiones,
  });
  const totalMensajesChat = todasTareas.reduce(
    (acc, t) => acc + (t.mensajesChat?.length || 0),
    0
  );
  const totalRevisiones =
    todasTareas.reduce(
      (acc, t) => acc + (t.comentariosRevision?.length || 0),
      0
    ) +
    todasSesiones.reduce(
      (acc, s) => acc + (s.comentariosRevision?.length || 0),
      0
    );
  const tareasConTraza = todasTareas.filter(
    (t) =>
      (t.recursosAdjuntos?.length || 0) > 0 ||
      (t.mensajesChat?.length || 0) > 0 ||
      Boolean(t.enlaceRecursoNube)
  ).length;

  const totalPresupuesto = seriesPorEquipo.reduce(
    (acc, s) => acc + s.presupuestoGs,
    0
  );
  const eficienciaPresupuestoGlobalPct =
    totalPresupuesto > 0
      ? Math.min(100, Math.round(((totComp + totProg * 0.5) / totalT) * 100))
      : 100;

  const cumplimientoObjetivosGlobalPct =
    todosObjetivos.length > 0
      ? Math.round(
          todosObjetivos.reduce(
            (acc, o) => acc + calcularProgresoObjetivo(o, todasTareas).porcentajeAvance,
            0
          ) / todosObjetivos.length
        )
      : Math.round((totComp / totalT) * 100);

  return {
    seriesPorEquipo,
    distribucionEstadosTarea,
    distribucionModalidad,
    distribucionBienestarJornada: {
      optimo,
      pausaSugerida,
      fatiga5h,
      porcentajeSaludable: Math.round(((optimo + pausaSugerida) / totalM) * 100),
    },
    distribucionCapacitacion: {
      inicial: capInicial,
      intermedio: capIntermedio,
      avanzado: capAvanzado,
    },
    flujoTrabajoDigital: {
      totalDocumentos: docsTotales.length,
      totalMensajesChat,
      totalRevisiones,
      promedioDocsPorTarea:
        todasTareas.length > 0
          ? Number((docsTotales.length / todasTareas.length).toFixed(1))
          : 0,
      indiceTrazabilidadDigitalPct:
        todasTareas.length > 0
          ? Math.round((tareasConTraza / todasTareas.length) * 100)
          : 0,
    },
    eficienciaPresupuestoGlobalPct,
    cumplimientoObjetivosGlobalPct,
  };
}

const CATALOGO_EMPRESAS_SIMULACION: {
  id: string;
  nombre: string;
  rubro: string;
  equipos: string[];
  horarioBase: string;
  zonaPreferida: ModalidadUbicacion;
}[] = [
  {
    id: 'emp-sim-01',
    nombre: 'Sitto Tech Holding',
    rubro: 'Software & Cloud ERP',
    equipos: ['Core Platform ERP', 'Experiencia & Producto'],
    horarioBase: '09:00 a 18:00',
    zonaPreferida: 'COWORKING',
  },
  {
    id: 'emp-sim-02',
    nombre: 'Banco Atlas Digital',
    rubro: 'Fintech & Banca',
    equipos: ['Banca Móvil', 'Riesgo y Cumplimiento'],
    horarioBase: '08:00 a 17:00',
    zonaPreferida: 'OFICINA_PROPIA',
  },
  {
    id: 'emp-sim-03',
    nombre: 'Logística del Sur S.A.',
    rubro: 'Cadena de Suministro',
    equipos: ['Centro de Despacho'],
    horarioBase: '08:00 a 17:00',
    zonaPreferida: 'OFICINA_PROPIA',
  },
  {
    id: 'emp-sim-04',
    nombre: 'Salud & BioMed Latam',
    rubro: 'Healthtech & Clínicas',
    equipos: ['Gestión Clínica Digital'],
    horarioBase: '09:00 a 18:00',
    zonaPreferida: 'HOME',
  },
  {
    id: 'emp-sim-05',
    nombre: 'Retail OmniCorp',
    rubro: 'Comercio Omnicanal',
    equipos: ['E-Commerce & Catálogo'],
    horarioBase: '09:00 a 18:00',
    zonaPreferida: 'COWORKING',
  },
  {
    id: 'emp-sim-06',
    nombre: 'AgroIndustria Guaraní',
    rubro: 'Agronegocios & Trazabilidad',
    equipos: ['Operaciones Agrícolas'],
    horarioBase: '08:00 a 17:00',
    zonaPreferida: 'OFICINA_PROPIA',
  },
  {
    id: 'emp-sim-07',
    nombre: 'Consultora Estratégica Nexo',
    rubro: 'Auditoría & SAP Advisory',
    equipos: ['Implementación B2B'],
    horarioBase: '10:00 a 19:00',
    zonaPreferida: 'CAFETERIA',
  },
  {
    id: 'emp-sim-08',
    nombre: 'Educación & EdTech ConoSur',
    rubro: 'Capacitación Corporativa',
    equipos: ['Campus Virtual & Contenidos'],
    horarioBase: '09:00 a 18:00',
    zonaPreferida: 'HOME',
  },
  {
    id: 'emp-sim-09',
    nombre: 'Energía Limpia Itaipú-Lab',
    rubro: 'Ingeniería & Smart Grids',
    equipos: ['Telemetría Energética'],
    horarioBase: '08:00 a 17:00',
    zonaPreferida: 'OFICINA_PROPIA',
  },
  {
    id: 'emp-sim-10',
    nombre: 'Estudio Creativo & Media Sur',
    rubro: 'Diseño & Comunicación',
    equipos: ['Producción Audiovisual'],
    horarioBase: '10:00 a 19:00',
    zonaPreferida: 'COWORKING',
  },
];

/**
 * Ejecuta y audita una simulación empresarial completa con:
 * - 10 Empresas
 * - 12 Equipos (> 7)
 * - 55 Usuarios registrados (> 50), con perfiles N:M compartidos entre empresas/equipos
 * - Sesiones activas y planificadas, flujo de documentos digitales, chats internos,
 *   horarios laborales promedio, fatiga en jornadas >5h y niveles de capacitación.
 */
export function ejecutarSimulacionMacro10Empresas(
  nowTs = 1_794_600_000_000
): ResultadoSimulacionMacro10Empresas {
  const cuentasRegistradas: CuentaUsuarioSitto[] = [];
  const empresas: EmpresaSitto[] = [];
  const equipos: EquipoSitto[] = [];
  const empresaLideres: EmpresaLiderRelacion[] = [];
  const empresaMiembros: EmpresaMiembroRelacion[] = [];
  const equipoLideres: EquipoLiderRelacion[] = [];
  const equipoMiembros: EquipoMiembroRelacion[] = [];
  const espaciosPorEquipo: Record<string, WorkspaceEquipoSnapshot> = {};
  const miembrosPorEquipo: Record<string, MiembroEquipo[]> = {};

  const resumenPorEmpresa: ResumenEmpresaSimulada[] = [];

  let contadorUsuarios = 0;
  let contadorEquipos = 0;
  let totalTareas = 0;
  let totalSesiones = 0;
  let totalObjetivos = 0;
  let totalDocumentosDigitales = 0;
  let totalMensajesChat = 0;

  let turnoManana08a17 = 0;
  let turnoCentral09a18 = 0;
  let turnoFlexible10a19 = 0;

  let usuariosOptimos = 0;
  let usuariosEnPausaSugerida = 0;
  let usuariosMasDe5Horas = 0;

  let capInicial = 0;
  let capIntermedio = 0;
  let capAvanzado = 0;

  const plantillaBase = PLANTILLAS_EQUIPO_SITTO[3] || PLANTILLAS_EQUIPO_SITTO[0];
  const fechaHoyIso = new Date(nowTs).toISOString().slice(0, 10);
  const diasSemana: DiaSemana[] = ['LUN', 'MAR', 'MIE', 'JUE', 'VIE'];

  // Crear 55 usuarios globales con perfiles reales (algunos operan N:M en varias empresas)
  const usuariosGlobalesMeta: {
    id: string;
    nombre: string;
    username: string;
    email: string;
    rolBase: RolOperativo;
    especialidad: string;
    horario: string;
    zona: ModalidadUbicacion;
    minutosJornadaBase: number;
    capacitacion: NivelCapacitacionSitto;
  }[] = [];

  const ESPECIALIDADES = [
    'Arquitectura ERP',
    'Producto Digital',
    'Operaciones & QA',
    'Datos & Power BI',
    'Finanzas & Presupuesto',
    'Diseño UX/UI',
    'Infraestructura Cloud',
  ];

  const HORARIOS = ['08:00 a 17:00', '09:00 a 18:00', '10:00 a 19:00'];
  const ZONAS_ROTACION: ModalidadUbicacion[] = [
    'OFICINA_PROPIA',
    'COWORKING',
    'HOME',
    'CAFETERIA',
  ];

  for (let i = 1; i <= 55; i += 1) {
    const id = `usr-sim-${i.toString().padStart(2, '0')}`;
    const rolBase: RolOperativo =
      i <= 2 ? 'ADMIN_CORP' : i <= 14 ? 'LIDER_EQUIPO' : 'COLABORADOR';
    const horario = HORARIOS[(i - 1) % HORARIOS.length];
    if (horario === '08:00 a 17:00') turnoManana08a17 += 1;
    else if (horario === '09:00 a 18:00') turnoCentral09a18 += 1;
    else turnoFlexible10a19 += 1;

    // Simular carga realista: 11 usuarios (>20%) en jornada extendida >5h (305-375m)
    const minutosJornadaBase =
      i % 5 === 0 ? 315 + (i % 4) * 15 : i % 3 === 0 ? 225 : 140 + (i % 5) * 10;

    const capacitacion: NivelCapacitacionSitto =
      rolBase !== 'COLABORADOR' || i % 3 === 0
        ? 'AVANZADO'
        : i % 3 === 1
          ? 'INTERMEDIO'
          : 'INICIAL';

    if (capacitacion === 'INICIAL') capInicial += 1;
    else if (capacitacion === 'INTERMEDIO') capIntermedio += 1;
    else capAvanzado += 1;

    usuariosGlobalesMeta.push({
      id,
      nombre: `Integrante Demo ${i.toString().padStart(2, '0')}`,
      username: `sitto.u${i.toString().padStart(2, '0')}`,
      email: `u${i}@simulacion-sitto.org`,
      rolBase,
      especialidad: ESPECIALIDADES[(i - 1) % ESPECIALIDADES.length],
      horario,
      zona: ZONAS_ROTACION[(i - 1) % ZONAS_ROTACION.length],
      minutosJornadaBase,
      capacitacion,
    });
  }

  let cursorColab = 14; // Los primeros 14 son Admin/Líderes

  CATALOGO_EMPRESAS_SIMULACION.forEach((empDef, empIdx) => {
    const adminPropietario = usuariosGlobalesMeta[empIdx % 2];
    empresas.push({
      id: empDef.id,
      nombre: empDef.nombre,
      tipoEmpresa: empIdx < 5 ? 'EMPRESA' : 'PYME',
      creadaPorId: adminPropietario.id,
      creadaEnTs: nowTs - empIdx * 10_000,
    });

    let empTareasActivas = 0;
    let empTareasComp = 0;
    let empSesionesActivas = 0;
    let empObjetivosActivos = 0;
    let empDocs = 0;
    let empChats = 0;
    let empUsuarios5h = 0;
    const empUsuariosSet = new Set<string>();

    empDef.equipos.forEach((nombreEquipo, eqLocalIdx) => {
      contadorEquipos += 1;
      const equipoId = `eq-sim-${contadorEquipos.toString().padStart(2, '0')}`;
      const liderPrincipal = usuariosGlobalesMeta[2 + (contadorEquipos - 1)];

      equipos.push({
        id: equipoId,
        empresaId: empDef.id,
        nombre: nombreEquipo,
        tipoEquipo: empIdx < 5 ? 'EMPRESA' : 'PYME',
        creadoPorId: liderPrincipal.id,
        creadoEnTs: nowTs - contadorEquipos * 5_000,
      });

      // Vínculos relacionales oficiales (N:M)
      empresaLideres.push({
        empresaId: empDef.id,
        liderId: liderPrincipal.id,
        desdeTs: nowTs,
      });
      equipoLideres.push({
        equipoId,
        liderId: liderPrincipal.id,
        desdeTs: nowTs,
      });
      empUsuariosSet.add(liderPrincipal.id);

      // Asignar 3 o 4 colaboradores únicos a este equipo para cubrir los 55 usuarios
      const miembrosEquipoMeta = [liderPrincipal];
      const cantidadColabsEquipo = contadorEquipos <= 5 ? 4 : 3;
      for (let k = 0; k < cantidadColabsEquipo; k += 1) {
        const meta =
          usuariosGlobalesMeta[cursorColab < 55 ? cursorColab : 14 + ((cursorColab + k) % 41)];
        if (cursorColab < 55) cursorColab += 1;
        if (!miembrosEquipoMeta.some((u) => u.id === meta.id)) {
          miembrosEquipoMeta.push(meta);
        }
      }
      // Añadir además vínculo N:M transversal del primer colaborador para demostrar multi-empresa
      const multiEmpresaUsuario = usuariosGlobalesMeta[14];
      if (!miembrosEquipoMeta.some((u) => u.id === multiEmpresaUsuario.id)) {
        miembrosEquipoMeta.push(multiEmpresaUsuario);
      }

      miembrosEquipoMeta.slice(1).forEach((mMeta) => {
        if (
          !empresaMiembros.some(
            (r) => r.empresaId === empDef.id && r.miembroId === mMeta.id
          )
        ) {
          empresaMiembros.push({
            empresaId: empDef.id,
            miembroId: mMeta.id,
            desdeTs: nowTs,
          });
        }
        equipoMiembros.push({
          equipoId,
          miembroId: mMeta.id,
          zonaPreferida: mMeta.zona,
          horarioHabitual: mMeta.horario,
          desdeTs: nowTs,
        });
        empUsuariosSet.add(mMeta.id);
      });

      const sesionId = `ses-sim-${contadorEquipos.toString().padStart(2, '0')}`;
      const objId = `obj-sim-${contadorEquipos.toString().padStart(2, '0')}`;
      const colab1 = miembrosEquipoMeta[1] || liderPrincipal;
      const colab2 = miembrosEquipoMeta[2] || colab1;

      const tareasEquipo: TareaOperativa[] = [
        {
          id: `t-sim-${contadorEquipos}-1`,
          sesionId,
          codigoReferencia: `SIM-${contadorEquipos}01`,
          proyectoCliente: empDef.nombre,
          titulo: `Entrega operativa · ${nombreEquipo}`,
          criterioExitoEntregable: 'Documento digital validado y revisado por liderazgo.',
          checklist: [
            { id: `chk-${contadorEquipos}-1a`, texto: 'Revisar especificaciones', completado: true },
            { id: `chk-${contadorEquipos}-1b`, texto: 'Subir informe digital', completado: true },
          ],
          tipo: 'EJECUCION',
          zona: colab1.zona,
          prioridad: 'ALTA',
          origenHerramienta: 'NATIVO_SITTO',
          estado: 'COMPLETADA',
          creadoPorId: liderPrincipal.id,
          asignadoAIds: [colab1.id],
          objetivoIds: [objId],
          enlaceRecursoNube: `https://docs.sitto.org/${equipoId}/acta-entrega`,
          recursosAdjuntos: [
            {
              id: `doc-${contadorEquipos}-1`,
              tipo: 'ARCHIVO',
              titulo: `Informe_${equipoId}_v1.pdf`,
              urlOContenido: `https://docs.sitto.org/${equipoId}/informe-v1.pdf`,
              mimeType: 'application/pdf',
              tamanoBytes: 184_000,
              subidoPorId: colab1.id,
              ts: nowTs - 3_600_000,
            },
          ],
          mensajesChat: [
            {
              id: `msg-${contadorEquipos}-1`,
              tareaId: `t-sim-${contadorEquipos}-1`,
              autorId: colab1.id,
              autorNombre: colab1.nombre,
              autorUsername: colab1.username,
              autorRol: 'COLABORADOR',
              texto: 'Informe digital cargado y listo para auditoría interna.',
              ts: nowTs - 1_800_000,
            },
          ],
          comentariosRevision: [
            {
              id: `rev-${contadorEquipos}-1`,
              autorId: liderPrincipal.id,
              autorNombre: liderPrincipal.nombre,
              autorUsername: liderPrincipal.username,
              autorRol: 'LIDER_EQUIPO',
              texto: 'Aprobado sin observaciones.',
              tipo: 'REVISION',
              ts: nowTs - 1_200_000,
            },
          ],
          bloqueada: false,
          fechaCreacion: fechaHoyIso,
          tiempoEstimadoMinutos: 90,
          tiempoAcumuladoMinutos: 85,
          inicioTs: nowTs - 5_400_000,
          finTs: nowTs - 300_000,
          bloqueoTotalMs: 0,
          ultimaAccionTs: nowTs - 300_000,
        },
        {
          id: `t-sim-${contadorEquipos}-2`,
          sesionId,
          codigoReferencia: `SIM-${contadorEquipos}02`,
          proyectoCliente: empDef.nombre,
          titulo: `Sincronización flujo documental · ${nombreEquipo}`,
          criterioExitoEntregable: 'Checklist completo y verificación en canal privado.',
          checklist: [
            { id: `chk-${contadorEquipos}-2a`, texto: 'Validar entradas', completado: true },
            { id: `chk-${contadorEquipos}-2b`, texto: 'Cerrar revisión cruzada', completado: false },
          ],
          tipo: 'FOCO',
          zona: colab2.zona,
          prioridad: 'ALTA',
          origenHerramienta: contadorEquipos % 2 === 0 ? 'JIRA' : 'NATIVO_SITTO',
          estado: 'EN_PROGRESO',
          creadoPorId: liderPrincipal.id,
          asignadoAIds: [colab2.id],
          objetivoIds: [objId],
          recursosAdjuntos: [
            {
              id: `doc-${contadorEquipos}-2`,
              tipo: 'LINK',
              titulo: `Especificación ${nombreEquipo}`,
              urlOContenido: `https://workspace.sitto.org/${equipoId}/spec`,
              subidoPorId: liderPrincipal.id,
              ts: nowTs - 2_400_000,
            },
          ],
          mensajesChat: [
            {
              id: `msg-${contadorEquipos}-2`,
              tareaId: `t-sim-${contadorEquipos}-2`,
              autorId: liderPrincipal.id,
              autorNombre: liderPrincipal.nombre,
              autorUsername: liderPrincipal.username,
              autorRol: 'LIDER_EQUIPO',
              texto: 'Priorizar cierre antes de las 17:00 y recordar pausa visual si superan 5h.',
              ts: nowTs - 900_000,
            },
          ],
          bloqueada: false,
          fechaCreacion: fechaHoyIso,
          tiempoEstimadoMinutos: 75,
          tiempoAcumuladoMinutos: 42,
          inicioTs: nowTs - 2_520_000,
          bloqueoTotalMs: 0,
          ultimaAccionTs: nowTs - 900_000,
        },
        {
          id: `t-sim-${contadorEquipos}-3`,
          sesionId,
          codigoReferencia: `SIM-${contadorEquipos}03`,
          proyectoCliente: empDef.nombre,
          titulo: `Auditoría de métricas y presupuesto · ${nombreEquipo}`,
          criterioExitoEntregable: 'Reporte KPI validado.',
          checklist: [
            { id: `chk-${contadorEquipos}-3a`, texto: 'Consolidar indicadores', completado: false },
          ],
          tipo: 'PLANNING',
          zona: empDef.zonaPreferida,
          prioridad: 'MEDIA',
          origenHerramienta: 'NOTION',
          estado: contadorEquipos % 4 === 0 ? 'BLOQUEADA' : 'PENDIENTE',
          bloqueada: contadorEquipos % 4 === 0,
          motivoBloqueo: contadorEquipos % 4 === 0 ? 'FALTA_INFORMACION' : undefined,
          detalleBloqueo:
            contadorEquipos % 4 === 0
              ? 'Esperando confirmación del área contable.'
              : undefined,
          creadoPorId: liderPrincipal.id,
          asignadoAIds: [colab1.id],
          objetivoIds: [objId],
          bloqueoTotalMs: 0,
          fechaCreacion: fechaHoyIso,
          tiempoEstimadoMinutos: 45,
          tiempoAcumuladoMinutos: 0,
          ultimaAccionTs: nowTs - 600_000,
        },
      ];

      const objetivoEquipo: ObjetivoSitto = {
        id: objId,
        empresaId: empDef.id,
        equipoId,
        codigo: `OKR-${contadorEquipos.toString().padStart(2, '0')}`,
        titulo: `Eficiencia operativa y trazabilidad digital en ${nombreEquipo}`,
        descripcion: `Objetivo trimestral vinculado a ${empDef.nombre}.`,
        indicadorClave: '>= 85% cumplimiento documental',
        area: empDef.rubro,
        rolResponsable: 'LIDER_EQUIPO',
        responsableIds: [liderPrincipal.id, colab1.id],
        sesionIds: [sesionId],
        espacioObjetivoNombre: `${empDef.nombre} · Sede`,
        fechaLimite: fechaHoyIso,
        estado: contadorEquipos % 4 === 0 ? 'EN_RIESGO' : 'ACTIVO',
        creadoPorId: adminPropietario.id,
        creadoEnTs: nowTs,
      };

      const sesionEquipo: SesionTrabajo = {
        id: sesionId,
        equipoId,
        creadorId: liderPrincipal.id,
        espacioTrabajoNombre: `${empDef.nombre} · Hub ${nombreEquipo}`,
        tituloSesion: `Jornada Operativa · ${nombreEquipo}`,
        tipoDinamica: 'EJECUCION',
        modalidadUbicacion: empDef.zonaPreferida,
        objetivoGeneralSesion: objetivoEquipo.titulo,
        fecha: fechaHoyIso,
        fechaFin: fechaHoyIso,
        cadencia: 'SEMANAL',
        horarioProgramado: empDef.horarioBase,
        presupuestoAutorizadoGuaranies: 420_000 + contadorEquipos * 25_000,
        estadoSesion: 'ACTIVA',
        objetivoIds: [objId],
        documentosAdjuntos: [
          {
            id: `sdoc-${contadorEquipos}`,
            tipo: 'ARCHIVO',
            titulo: `Minuta_Arranque_${equipoId}.pdf`,
            urlOContenido: `https://docs.sitto.org/${equipoId}/minuta.pdf`,
            subidoPorId: liderPrincipal.id,
            ts: nowTs - 3_000_000,
          },
        ],
        participantes: miembrosEquipoMeta.map((m, idx) => ({
          usuarioId: m.id,
          rolEnSesion: idx === 0 ? 'ORGANIZADOR' : 'REQUERIDO',
          modoAsistencia:
            m.zona === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
          estadoConfirmacion: 'CONFIRMADO',
          checkinValidado: true,
          checkinHora: empDef.horarioBase.slice(0, 5),
        })),
        pulsosCalidad: [
          {
            id: `pulso-${contadorEquipos}`,
            sesionId,
            espacioNombre: `${empDef.nombre} · Hub`,
            usuarioId: colab1.id,
            usuarioNombre: colab1.nombre,
            calificacionGeneral: 5,
            wifiEstable: true,
            confortAcustico: true,
            ts: nowTs - 1_000_000,
          },
        ],
      };

      const politicaEquipo: PoliticaModalidadEquipo = {
        id: `pol-${equipoId}`,
        equipoId,
        nombreEquipo,
        organizacionNombre: empDef.nombre,
        tipoEquipo: empIdx < 5 ? 'EMPRESA' : 'PYME',
        modalidadPredominante: plantillaBase.modalidadPredominante,
        matrizDiasSemana: { ...plantillaBase.matrizDiasSemana },
        horarioNucleoSincrono: empDef.horarioBase,
        exigeObjetivoEnReserva: true,
        diasMinimosPresenciales: 3,
      };

      const miembrosSnapshot: MiembroEquipo[] = miembrosEquipoMeta.map((m, idx) => {
        const matriz: Record<DiaSemana, HorarioDiaPersonal> =
          construirMatrizPersonalPorDefecto(
            {
              LUN: m.zona,
              MAR: m.zona,
              MIE: empDef.zonaPreferida,
              JUE: empDef.zonaPreferida,
              VIE: m.zona,
            },
            m.horario
          );
        diasSemana.forEach((d) => {
          matriz[d] = { ...matriz[d], horario: m.horario };
        });
        return {
          id: m.id,
          nombre: m.nombre,
          username: m.username,
          email: m.email,
          rol: idx === 0 ? 'LIDER_EQUIPO' : 'COLABORADOR',
          zonaActual: m.zona,
          espacioActualNombre: `${empDef.nombre} · ${nombreEquipo}`,
          disponible: idx !== 2,
          checkinSesion: true,
          iniciales: `U${m.id.slice(-2)}`,
          especialidad: m.especialidad,
          area: empDef.rubro,
          dedicacion: 'FULL_TIME',
          horarioHabitual: m.horario,
          matrizSemanalPersonal: matriz,
        };
      });

      espaciosPorEquipo[equipoId] = {
        politicaModalidad: politicaEquipo,
        sesionActiva: sesionEquipo,
        sesionesPlanificadas: [],
        objetivos: [objetivoEquipo],
        tareas: tareasEquipo,
        bloqueos: [],
      };
      miembrosPorEquipo[equipoId] = miembrosSnapshot;

      totalTareas += tareasEquipo.length;
      totalSesiones += 1;
      totalObjetivos += 1;
      const docsEq = obtenerHistorialDocumentosEquipoYChats({
        tareas: tareasEquipo,
        sesiones: [sesionEquipo],
      });
      const chatsEq = tareasEquipo.reduce(
        (acc, t) => acc + (t.mensajesChat?.length || 0),
        0
      );
      totalDocumentosDigitales += docsEq.length;
      totalMensajesChat += chatsEq;

      empTareasActivas += tareasEquipo.filter((t) => t.estado !== 'COMPLETADA').length;
      empTareasComp += tareasEquipo.filter((t) => t.estado === 'COMPLETADA').length;
      empSesionesActivas += 1;
      empObjetivosActivos += 1;
      empDocs += docsEq.length;
      empChats += chatsEq;
    });

    empUsuariosSet.forEach((uid) => {
      const meta = usuariosGlobalesMeta.find((u) => u.id === uid);
      if (meta && meta.minutosJornadaBase >= 300) {
        empUsuarios5h += 1;
      }
    });

    resumenPorEmpresa.push({
      empresaId: empDef.id,
      nombre: empDef.nombre,
      rubro: empDef.rubro,
      equiposCount: empDef.equipos.length,
      usuariosCount: empUsuariosSet.size,
      tareasActivas: empTareasActivas,
      tareasCompletadas: empTareasComp,
      sesionesActivas: empSesionesActivas,
      objetivosActivos: empObjetivosActivos,
      documentosDigitales: empDocs,
      mensajesChatInterno: empChats,
      usuariosMasDe5h: empUsuarios5h,
      horarioPromedio: empDef.horarioBase,
    });
  });

  // Materializar las 55 cuentas registradas
  usuariosGlobalesMeta.forEach((u, idx) => {
    contadorUsuarios += 1;
    const eqAsignado = equipos[idx % equipos.length];
    const salt = `salt-${u.id}`;
    const passwordHash = derivarHashCredencialSitto('Simulacion2026!', salt);
    cuentasRegistradas.push({
      idUsuario: u.id,
      username: u.username,
      email: u.email,
      nombre: u.nombre,
      passwordHash,
      salt,
      rol: u.rolBase,
      especialidad: u.especialidad,
      area: 'Operaciones Simuladas',
      dedicacion: 'FULL_TIME',
      zonaPreferida: u.zona,
      horarioHabitual: u.horario,
      organizacionId: eqAsignado.empresaId,
      equipoId: eqAsignado.id,
      creadoEnTs: nowTs - idx * 1000,
    });

    const evalU = evaluarBienestarYFatigaJornada({
      usuarioId: u.id,
      nombre: u.nombre,
      tareasAsignadas: [],
      horarioHabitual: u.horario,
      minutosBaseJornada: u.minutosJornadaBase,
      nivelCapacitacion: u.capacitacion,
      nowTs,
    });
    if (evalU.estadoFatiga === 'FATIGA_EXTENDIDA_5H') usuariosMasDe5Horas += 1;
    else if (evalU.estadoFatiga === 'PAUSA_SUGERIDA')
      usuariosEnPausaSugerida += 1;
    else usuariosOptimos += 1;
  });

  // Vincular a los 2 administradores corporativos en todas las empresas para gobierno multi-holding
  usuariosGlobalesMeta.slice(0, 2).forEach((adm) => {
    empresas.forEach((emp) => {
      if (
        !empresaLideres.some(
          (r) => r.empresaId === emp.id && r.liderId === adm.id
        )
      ) {
        empresaLideres.push({
          empresaId: emp.id,
          liderId: adm.id,
          desdeTs: nowTs,
        });
      }
    });
  });

  const validacion = validarCardinalidadesOrganizacion({
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
  });

  const primerEquipoId = equipos[0].id;
  const primerSnap = espaciosPorEquipo[primerEquipoId];
  const primerosMiembros = miembrosPorEquipo[primerEquipoId];

  return {
    generadoEnTs: nowTs,
    totalEmpresas: empresas.length,
    totalEquipos: equipos.length,
    totalUsuarios: contadorUsuarios,
    totalTareas,
    totalSesiones,
    totalObjetivos,
    totalDocumentosDigitales,
    totalMensajesChat,
    distribucionHorarios: {
      turnoManana08a17,
      turnoCentral09a18,
      turnoFlexible10a19,
    },
    bienestarJornada: {
      usuariosOptimos,
      usuariosEnPausaSugerida,
      usuariosMasDe5Horas,
      alertasDescansoEmitidas: usuariosMasDe5Horas,
    },
    nivelesCapacitacion: {
      inicial: capInicial,
      intermedio: capIntermedio,
      avanzado: capAvanzado,
      tasaAdopcionGuiadaPct: Math.round(
        ((capIntermedio + capAvanzado) / Math.max(1, contadorUsuarios)) * 100
      ),
    },
    integridadRelacionalOk: validacion.valida,
    resumenPorEmpresa,
    estadoMaterializado: {
      cuentasRegistradas,
      empresas,
      equipos,
      empresaLideres,
      empresaMiembros,
      equipoLideres,
      equipoMiembros,
      espaciosPorEquipo,
      miembrosPorEquipo,
      empresaActivaId: empresas[0].id,
      equipoActivoId: primerEquipoId,
      politicaModalidad: primerSnap.politicaModalidad,
      sesionActiva: primerSnap.sesionActiva,
      sesionesPlanificadas: primerSnap.sesionesPlanificadas,
      miembros: primerosMiembros,
      tareas: primerSnap.tareas,
      objetivos: primerSnap.objetivos || [],
      bloqueos: primerSnap.bloqueos,
    },
  };
}
