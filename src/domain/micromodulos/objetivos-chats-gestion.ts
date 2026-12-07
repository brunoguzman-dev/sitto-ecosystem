// ============================================================================
// MICROMÓDULO TRANSVERSAL SITTO:
// - Objetivos estratégicos y relación cruzada Objetivo ↔ Sesión ↔ Tarea ↔ Tarea
// - Canales privados de Chat por tarea + historial de documentos
// - Calendario dinámico visual y KPIs corporativos por Empresa, Equipo, Rol y Miembro
// ============================================================================

import type {
  EmpresaSitto,
  EquipoLiderRelacion,
  EquipoMiembroRelacion,
  EquipoSitto,
  EstadoObjetivoSitto,
  MiembroEquipo,
  ModalidadUbicacion,
  ObjetivoSitto,
  RecursoAdjuntoTarea,
  RegistroBloqueo,
  RolOperativo,
  SesionTrabajo,
  TareaOperativa,
} from '@/types/sitto-ops';

export interface ProgresoObjetivoSitto {
  totalTareas: number;
  completadas: number;
  enProgreso: number;
  bloqueadas: number;
  pendientes: number;
  porcentajeAvance: number;
  estadoSugerido: EstadoObjetivoSitto;
}

export interface DocumentoHistorialSitto {
  id: string;
  fuente: 'TAREA_ADJUNTO' | 'CHAT_TAREA' | 'SESION_DOCUMENTO';
  tareaId?: string;
  tareaCodigo?: string;
  tareaTitulo?: string;
  tareaEstado?: TareaOperativa['estado'];
  sesionId?: string;
  sesionTitulo?: string;
  titulo: string;
  tipo: RecursoAdjuntoTarea['tipo'];
  urlOContenido: string;
  mimeType?: string;
  tamanoBytes?: number;
  autorUsername?: string;
  ts: number;
}

export type TipoSituacionAtencion =
  | 'BLOQUEO_ACTIVO'
  | 'OBJETIVO_RIESGO'
  | 'OBJETIVO_HUERFANO'
  | 'DESBALANCE_CARGA'
  | 'EQUIPO_SIN_MIEMBROS'
  | 'EQUIPO_SIN_SESION';

export interface SituacionAtencionCorporativa {
  id: string;
  tipo: TipoSituacionAtencion;
  severidad: 'ALTA' | 'MEDIA' | 'INFO';
  titulo: string;
  detalle: string;
  equipoId?: string;
  equipoNombre?: string;
  tareaId?: string;
  objetivoId?: string;
  etiquetaAccion: string;
}

export interface KpiPorRolCorporativo {
  rol: RolOperativo;
  integrantesCount: number;
  checkinsActivos: number;
  tareasAsignadas: number;
  tareasCompletadas: number;
  tareasBloqueadas: number;
  cumplimientoPct: number;
  objetivosCount: number;
  sesionesCount: number;
}

export interface KpiPorEquipoCorporativo {
  equipoId: string;
  nombre: string;
  empresaId: string;
  empresaNombre: string;
  lideresCount: number;
  miembrosCount: number;
  colaboradoresCount: number;
  checkinsActivos: number;
  tareasCount: number;
  tareasCompletadas: number;
  tareasBloqueadas: number;
  cumplimientoPct: number;
  sesionesCount: number;
  objetivosCount: number;
  presupuestoGuaranies: number;
}

export interface KpiPorMiembroCorporativo {
  miembroId: string;
  nombre: string;
  username: string;
  rol: RolOperativo;
  area: string;
  especialidad: string;
  zonaActual: ModalidadUbicacion;
  espacioActualNombre: string;
  espaciosAsignados: string[];
  horarioHabitual: string;
  checkinSesion: boolean;
  tareasAsignadas: number;
  tareasCompletadas: number;
  tareasEnFoco: number;
  tareasPendientes: number;
  tareasBloqueadas: number;
  tiempoAcumuladoMinutos: number;
  cumplimientoPct: number;
  sesionesParticipaCount: number;
  equipoIds: string[];
  objetivosAsociados: {
    id: string;
    codigo: string;
    titulo: string;
    estado: EstadoObjetivoSitto;
    avancePct: number;
  }[];
}

export interface KpiPorEspacioCorporativo {
  espacioNombre: string;
  zona: ModalidadUbicacion;
  personasCount: number;
  sesionesCount: number;
  calificacionPromedio: number;
  pulsosCount: number;
}

export interface ResumenKpisCorporativosAdmin {
  resumenGlobal: {
    empresaActivaId?: string;
    empresaActivaNombre?: string;
    totalEmpresas: number;
    totalEquipos: number;
    totalIntegrantes: number;
    checkinsActivos: number;
    checkinsPorcentaje: number;
    totalTareas: number;
    tareasCompletadas: number;
    tareasEnProgreso: number;
    tareasBloqueadas: number;
    cumplimientoGlobalPct: number;
    totalSesiones: number;
    sesionesActivas: number;
    sesionesCerradas: number;
    totalObjetivos: number;
    objetivosLogrados: number;
    presupuestoTotalGuaranies: number;
    cupoPromedioPorAsistenteGuaranies: number;
    eficienciaPresupuestariaEstado: 'ALINEADO' | 'BAJA_ASISTENCIA' | 'SIN_TOPE';
    tiempoTotalAcumuladoMinutos: number;
  };
  porRol: KpiPorRolCorporativo[];
  porEquipo: KpiPorEquipoCorporativo[];
  porMiembro: KpiPorMiembroCorporativo[];
  porEspacio: KpiPorEspacioCorporativo[];
  situacionesAtencion: SituacionAtencionCorporativa[];
  tareasConsolidadas: TareaOperativa[];
  objetivosConsolidados: ObjetivoSitto[];
  equipoIdPorTarea: Record<string, string>;
}

/**
 * Control de acceso estricto para el canal de chat de una tarea:
 * - Solo los integrantes incluidos en la tarea (`asignadoAIds`) o que ya
 *   participaron en su hilo (`mensajesChat`) pueden observar y escribir en él.
 * - Los Líderes y Administradores Corporativos NO pueden ver chats de tareas
 *   en las que no estén incluidos.
 */
export function usuarioPuedeAccederChatTarea(
  tarea: Pick<TareaOperativa, 'asignadoAIds' | 'creadoPorId' | 'mensajesChat'>,
  usuarioId?: string,
  _rolUsuario?: RolOperativo
): boolean {
  void _rolUsuario;
  if (!usuarioId) return false;
  if (tarea.asignadoAIds.includes(usuarioId)) return true;
  if ((tarea.mensajesChat || []).some((m) => m.autorId === usuarioId)) {
    return true;
  }
  return false;
}

/**
 * Calcula avance real de un Objetivo a partir de sus tareas vinculadas (`objetivoIds`).
 */
export function calcularProgresoObjetivo(
  objetivo: ObjetivoSitto,
  tareas: TareaOperativa[]
): ProgresoObjetivoSitto {
  const vinculadas = tareas.filter((t) =>
    (t.objetivoIds || []).includes(objetivo.id)
  );
  const completadas = vinculadas.filter((t) => t.estado === 'COMPLETADA').length;
  const enProgreso = vinculadas.filter((t) => t.estado === 'EN_PROGRESO').length;
  const bloqueadas = vinculadas.filter((t) => t.estado === 'BLOQUEADA').length;
  const pendientes = vinculadas.filter((t) => t.estado === 'PENDIENTE').length;

  const porcentajeAvance =
    vinculadas.length > 0
      ? Math.round((completadas / vinculadas.length) * 100)
      : objetivo.estado === 'LOGRADO'
      ? 100
      : 0;

  let estadoSugerido: EstadoObjetivoSitto = objetivo.estado;
  if (objetivo.estado !== 'ARCHIVADO') {
    if (vinculadas.length > 0 && completadas === vinculadas.length) {
      estadoSugerido = 'LOGRADO';
    } else if (bloqueadas > 0) {
      estadoSugerido = 'EN_RIESGO';
    }
  }

  return {
    totalTareas: vinculadas.length,
    completadas,
    enProgreso,
    bloqueadas,
    pendientes,
    porcentajeAvance,
    estadoSugerido,
  };
}

/**
 * Consolida historial filtrable de archivos, imágenes y links provenientes de
 * tareas accesibles, chats privados de tareas y actas/documentos de sesiones.
 */
export function obtenerHistorialDocumentosEquipoYChats(params: {
  tareas: TareaOperativa[];
  sesiones: SesionTrabajo[];
  usuarioId?: string;
  rolUsuario?: RolOperativo;
  miembros?: MiembroEquipo[];
}): DocumentoHistorialSitto[] {
  const docs: DocumentoHistorialSitto[] = [];
  const miembrosMap = new Map(
    (params.miembros || []).map((m) => [m.id, m.username || m.nombre])
  );
  const sesionesMap = new Map(
    params.sesiones.map((s) => [s.id, s.tituloSesion])
  );

  for (const tarea of params.tareas) {
    const puedeChat = usuarioPuedeAccederChatTarea(
      tarea,
      params.usuarioId,
      params.rolUsuario
    );
    const sesTitulo = sesionesMap.get(tarea.sesionId);

    if (tarea.enlaceRecursoNube && tarea.enlaceRecursoNube.trim()) {
      docs.push({
        id: `nube-${tarea.id}`,
        fuente: 'TAREA_ADJUNTO',
        tareaId: tarea.id,
        tareaCodigo: tarea.codigoReferencia,
        tareaTitulo: tarea.titulo,
        tareaEstado: tarea.estado,
        sesionId: tarea.sesionId,
        sesionTitulo: sesTitulo,
        titulo: 'Enlace principal del entregable',
        tipo: 'LINK',
        urlOContenido: tarea.enlaceRecursoNube.trim(),
        autorUsername: miembrosMap.get(tarea.creadoPorId),
        ts: tarea.ultimaAccionTs || Date.now(),
      });
    }

    for (const rec of tarea.recursosAdjuntos || []) {
      docs.push({
        id: `tar-${tarea.id}-${rec.id}`,
        fuente: 'TAREA_ADJUNTO',
        tareaId: tarea.id,
        tareaCodigo: tarea.codigoReferencia,
        tareaTitulo: tarea.titulo,
        tareaEstado: tarea.estado,
        sesionId: tarea.sesionId,
        sesionTitulo: sesTitulo,
        titulo: rec.titulo,
        tipo: rec.tipo,
        urlOContenido: rec.urlOContenido,
        mimeType: rec.mimeType,
        tamanoBytes: rec.tamanoBytes,
        autorUsername: miembrosMap.get(rec.subidoPorId),
        ts: rec.ts,
      });
    }

    if (puedeChat) {
      for (const msg of tarea.mensajesChat || []) {
        if (!msg.adjunto) continue;
        docs.push({
          id: `chat-${tarea.id}-${msg.id}`,
          fuente: 'CHAT_TAREA',
          tareaId: tarea.id,
          tareaCodigo: tarea.codigoReferencia,
          tareaTitulo: tarea.titulo,
          tareaEstado: tarea.estado,
          sesionId: tarea.sesionId,
          sesionTitulo: sesTitulo,
          titulo: msg.adjunto.titulo,
          tipo: msg.adjunto.tipo,
          urlOContenido: msg.adjunto.urlOContenido,
          mimeType: msg.adjunto.mimeType,
          tamanoBytes: msg.adjunto.tamanoBytes,
          autorUsername: msg.autorUsername,
          ts: msg.ts,
        });
      }
    }
  }

  for (const ses of params.sesiones) {
    for (const rec of ses.documentosAdjuntos || []) {
      docs.push({
        id: `ses-${ses.id}-${rec.id}`,
        fuente: 'SESION_DOCUMENTO',
        sesionId: ses.id,
        sesionTitulo: ses.tituloSesion,
        titulo: rec.titulo,
        tipo: rec.tipo,
        urlOContenido: rec.urlOContenido,
        mimeType: rec.mimeType,
        tamanoBytes: rec.tamanoBytes,
        autorUsername: miembrosMap.get(rec.subidoPorId),
        ts: rec.ts,
      });
    }
  }

  return docs.sort((a, b) => b.ts - a.ts);
}

function parseISOFechaUTC(iso: string): Date {
  const [y, m, d] = iso.split('-').map((n) => Number(n));
  if (!y || !m || !d) return new Date(Date.UTC(2026, 10, 12));
  return new Date(Date.UTC(y, m - 1, d));
}

function formatDateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Devuelve los 7 días ISO (Lunes a Domingo) que contienen `fechaBaseISO`.
 */
export function obtenerSemanaISO(fechaBaseISO: string): {
  fechaISO: string;
  diaCorto: string;
  numeroDia: number;
}[] {
  const ref = parseISOFechaUTC(fechaBaseISO);
  const day = ref.getUTCDay(); // 0=Dom .. 6=Sab
  const diffToMon = day === 0 ? -6 : 1 - day;
  const lunes = new Date(ref.getTime() + diffToMon * 86_400_000);
  const etiquetas = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  return etiquetas.map((diaCorto, idx) => {
    const dt = new Date(lunes.getTime() + idx * 86_400_000);
    return {
      fechaISO: formatDateUTC(dt),
      diaCorto,
      numeroDia: dt.getUTCDate(),
    };
  });
}

/**
 * Suma `dias` a una fecha ISO YYYY-MM-DD de forma segura (sin desfases de zona horaria).
 */
export function desplazarFechaISO(fechaBaseISO: string, dias: number): string {
  const ref = parseISOFechaUTC(fechaBaseISO);
  return formatDateUTC(new Date(ref.getTime() + dias * 86_400_000));
}

/**
 * Devuelve celdas de calendario mensual (lunes a domingo) para el mes de `fechaBaseISO`.
 */
export function obtenerCeldasMesISO(fechaBaseISO: string): {
  fechaISO: string;
  numeroDia: number;
  enMesActual: boolean;
}[] {
  const ref = parseISOFechaUTC(fechaBaseISO);
  const year = ref.getUTCFullYear();
  const month = ref.getUTCMonth();
  const primero = new Date(Date.UTC(year, month, 1));
  const day = primero.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  const inicioGrid = new Date(primero.getTime() + offset * 86_400_000);

  return Array.from({ length: 35 }, (_, i) => {
    const dt = new Date(inicioGrid.getTime() + i * 86_400_000);
    return {
      fechaISO: formatDateUTC(dt),
      numeroDia: dt.getUTCDate(),
      enMesActual: dt.getUTCMonth() === month,
    };
  });
}

/**
 * Determina si una sesión cubre un día ISO dado (`fecha` <= fechaISO <= `fechaFin || fecha`).
 */
export function sesionCubreFechaISO(
  sesion: Pick<SesionTrabajo, 'fecha' | 'fechaFin'>,
  fechaISO: string
): boolean {
  const ini = sesion.fecha;
  const fin = sesion.fechaFin || sesion.fecha;
  if (!ini) return false;
  return fechaISO >= ini && fechaISO <= fin;
}

interface DatosEquipoEnJournal {
  equipo: EquipoSitto;
  miembros: MiembroEquipo[];
  tareas: TareaOperativa[];
  sesiones: SesionTrabajo[];
  objetivos: ObjetivoSitto[];
}

function esSesionConfigurada(s?: SesionTrabajo): s is SesionTrabajo {
  return Boolean(s && (s.tituloSesion?.trim() || !s.id.startsWith('ses-virgen')));
}

function deduplicarPorId<T extends { id: string }>(items: T[]): T[] {
  const seen = new Map<string, T>();
  for (const item of items) {
    if (!seen.has(item.id)) seen.set(item.id, item);
  }
  return Array.from(seen.values());
}

function recolectarJournalEmpresa(params: {
  equiposScope: EquipoSitto[];
  equipoActivoResuelto?: string;
  miembrosActivos: MiembroEquipo[];
  tareasActivas: TareaOperativa[];
  sesionesActivas: SesionTrabajo[];
  objetivosActivos: ObjetivoSitto[];
  espaciosPorEquipo: Record<
    string,
    {
      tareas: TareaOperativa[];
      sesionesPlanificadas: SesionTrabajo[];
      sesionActiva: SesionTrabajo;
      objetivos?: ObjetivoSitto[];
    }
  >;
  miembrosPorEquipo: Record<string, MiembroEquipo[]>;
}): Map<string, DatosEquipoEnJournal> {
  const mapa = new Map<string, DatosEquipoEnJournal>();
  for (const eq of params.equiposScope) {
    const esEquipoVivo = eq.id === params.equipoActivoResuelto;
    const snap = params.espaciosPorEquipo[eq.id];
    const eqMiembros = esEquipoVivo
      ? params.miembrosActivos
      : params.miembrosPorEquipo[eq.id] ?? [];
    const eqTareas = esEquipoVivo ? params.tareasActivas : snap?.tareas ?? [];
    const eqSesionesCrudas = esEquipoVivo
      ? params.sesionesActivas
      : snap?.sesionesPlanificadas?.length
      ? snap.sesionesPlanificadas
      : snap?.sesionActiva
      ? [snap.sesionActiva]
      : [];
    const eqSesiones = eqSesionesCrudas.filter(esSesionConfigurada);
    const eqObjetivos = esEquipoVivo
      ? params.objetivosActivos
      : snap?.objetivos ??
        params.objetivosActivos.filter((o) => o.equipoId === eq.id);
    mapa.set(eq.id, {
      equipo: eq,
      miembros: eqMiembros,
      tareas: eqTareas,
      sesiones: eqSesiones,
      objetivos: eqObjetivos,
    });
  }
  return mapa;
}

function detectarSituacionesAtencionCorporativa(params: {
  tareas: TareaOperativa[];
  objetivos: ObjetivoSitto[];
  porMiembro: KpiPorMiembroCorporativo[];
  porEquipo: KpiPorEquipoCorporativo[];
  journalEquipos: Map<string, DatosEquipoEnJournal>;
  equipoIdPorTarea: Map<string, string>;
  equiposFiltroSet?: Set<string>;
}): SituacionAtencionCorporativa[] {
  const alertas: SituacionAtencionCorporativa[] = [];
  const nombreEquipoPorId = new Map(
    params.porEquipo.map((e) => [e.equipoId, e.nombre])
  );

  for (const t of params.tareas) {
    if (t.estado !== 'BLOQUEADA') continue;
    const eqId = params.equipoIdPorTarea.get(t.id);
    alertas.push({
      id: `sit-bloq-${t.id}`,
      tipo: 'BLOQUEO_ACTIVO',
      severidad: 'ALTA',
      titulo: `Tarea bloqueada: ${t.titulo}`,
      detalle: t.motivoBloqueo
        ? `Motivo: ${t.motivoBloqueo}`
        : 'Requiere revisión del líder para destrabar avance.',
      equipoId: eqId,
      equipoNombre: eqId ? nombreEquipoPorId.get(eqId) : undefined,
      tareaId: t.id,
      etiquetaAccion: 'Abrir ficha',
    });
    if (alertas.length >= 4) break;
  }

  for (const obj of params.objetivos) {
    if (obj.estado === 'LOGRADO' || obj.estado === 'ARCHIVADO') continue;
    const prog = calcularProgresoObjetivo(obj, params.tareas);
    if (obj.estado === 'EN_RIESGO' || prog.bloqueadas > 0) {
      alertas.push({
        id: `sit-obj-riesgo-${obj.id}`,
        tipo: 'OBJETIVO_RIESGO',
        severidad: 'ALTA',
        titulo: `Objetivo en riesgo: ${obj.codigo || obj.titulo}`,
        detalle:
          prog.bloqueadas > 0
            ? `${obj.titulo} tiene ${prog.bloqueadas} ${prog.bloqueadas === 1 ? 'tarea bloqueada' : 'tareas bloqueadas'}.`
            : `${obj.titulo} fue marcado en riesgo (${prog.porcentajeAvance}% de avance).`,
        objetivoId: obj.id,
        etiquetaAccion: 'Ver objetivos',
      });
    } else if (prog.totalTareas === 0) {
      alertas.push({
        id: `sit-obj-huerfano-${obj.id}`,
        tipo: 'OBJETIVO_HUERFANO',
        severidad: 'MEDIA',
        titulo: `Objetivo sin tareas: ${obj.codigo || obj.titulo}`,
        detalle: `"${obj.titulo}" aún no tiene tareas operativas vinculadas.`,
        objetivoId: obj.id,
        etiquetaAccion: 'Ver objetivos',
      });
    }
  }

  if (params.porMiembro.length >= 2) {
    const cargas = params.porMiembro.map((m) => ({
      miembro: m,
      activas: m.tareasEnFoco + m.tareasPendientes + m.tareasBloqueadas,
    }));
    const ordenadas = [...cargas].sort((a, b) => b.activas - a.activas);
    const maximo = ordenadas[0];
    const libres = ordenadas.filter((c) => c.activas === 0);
    if (maximo && (maximo.activas >= 4 || (maximo.activas >= 3 && libres.length > 0))) {
      alertas.push({
        id: `sit-carga-${maximo.miembro.miembroId}`,
        tipo: 'DESBALANCE_CARGA',
        severidad: 'MEDIA',
        titulo: `Carga alta en @${maximo.miembro.username}`,
        detalle:
          libres.length > 0
            ? `${maximo.miembro.nombre} concentra ${maximo.activas} tareas abiertas mientras ${libres.length} ${libres.length === 1 ? 'integrante no tiene' : 'integrantes no tienen'} tareas asignadas.`
            : `${maximo.miembro.nombre} tiene ${maximo.activas} tareas activas/pendientes al mismo tiempo.`,
        etiquetaAccion: 'Revisar carga',
      });
    }
  }

  for (const eq of params.porEquipo) {
    if (params.equiposFiltroSet && !params.equiposFiltroSet.has(eq.equipoId)) {
      continue;
    }
    const datos = params.journalEquipos.get(eq.equipoId);
    if (eq.colaboradoresCount === 0 && eq.miembrosCount <= 1 && eq.lideresCount <= 1) {
      const miembrosReales = datos?.miembros.filter((m) => m.rol === 'COLABORADOR') ?? [];
      if (miembrosReales.length === 0) {
        alertas.push({
          id: `sit-eq-vacio-${eq.equipoId}`,
          tipo: 'EQUIPO_SIN_MIEMBROS',
          severidad: 'INFO',
          titulo: `"${eq.nombre}" aún no tiene colaboradores`,
          detalle: 'Sumá integrantes para asignar tareas, turnos y medir presencia.',
          equipoId: eq.equipoId,
          equipoNombre: eq.nombre,
          etiquetaAccion: 'Ir a Equipo',
        });
        continue;
      }
    }
    const tieneSesionConfigurada = (datos?.sesiones || []).some((s) =>
      Boolean(s.tituloSesion?.trim())
    );
    if (!tieneSesionConfigurada && (datos?.miembros.length || eq.miembrosCount) > 0) {
      alertas.push({
        id: `sit-eq-ses-${eq.equipoId}`,
        tipo: 'EQUIPO_SIN_SESION',
        severidad: 'INFO',
        titulo: `"${eq.nombre}" sin sesión programada`,
        detalle: 'Configurá una sesión activa o semanal para habilitar check-ins y presupuesto.',
        equipoId: eq.equipoId,
        equipoNombre: eq.nombre,
        etiquetaAccion: 'Plan semanal',
      });
    }
  }

  return alertas;
}

/**
 * Calcula KPIs corporativos completos estilo Universal Journal por Empresa Activa,
 * con soporte para filtrado interactivo por equipo (ALP), detección proactiva de
 * excepciones (Situation Handling) y control WBS de carga, tiempo y presupuesto.
 */
export function calcularKpisCorporativosAdmin(params: {
  empresas: EmpresaSitto[];
  equipos: EquipoSitto[];
  equipoLideres: EquipoLiderRelacion[];
  equipoMiembros: EquipoMiembroRelacion[];
  miembros: MiembroEquipo[];
  tareas: TareaOperativa[];
  sesiones: SesionTrabajo[];
  objetivos: ObjetivoSitto[];
  bloqueos?: RegistroBloqueo[];
  empresaActivaId?: string;
  equipoActivoId?: string;
  filtroEquipoId?: string;
  espaciosPorEquipo?: Record<
    string,
    {
      tareas: TareaOperativa[];
      sesionesPlanificadas: SesionTrabajo[];
      sesionActiva: SesionTrabajo;
      objetivos?: ObjetivoSitto[];
    }
  >;
  miembrosPorEquipo?: Record<string, MiembroEquipo[]>;
}): ResumenKpisCorporativosAdmin {
  const {
    empresas,
    equipos,
    equipoLideres,
    equipoMiembros,
    miembros,
    tareas,
    sesiones,
    objetivos,
    empresaActivaId,
    equipoActivoId,
    filtroEquipoId,
    espaciosPorEquipo = {},
    miembrosPorEquipo = {},
  } = params;

  const equipoActivoResuelto =
    equipoActivoId ||
    equipos.find((e) => !espaciosPorEquipo[e.id])?.id ||
    equipos[0]?.id;

  const empresaObjetivoId =
    empresaActivaId &&
    (empresas.some((e) => e.id === empresaActivaId) ||
      equipos.some((eq) => eq.empresaId === empresaActivaId))
      ? empresaActivaId
      : equipos.find((eq) => eq.id === equipoActivoResuelto)?.empresaId;

  const equiposEnEmpresa =
    empresaObjetivoId && equipos.length > 0
      ? equipos.filter((eq) => eq.empresaId === empresaObjetivoId)
      : equipos;
  const empresaObj = empresas.find((e) => e.id === empresaObjetivoId);

  const journalEquipos = recolectarJournalEmpresa({
    equiposScope: equiposEnEmpresa,
    equipoActivoResuelto,
    miembrosActivos: miembros,
    tareasActivas: tareas,
    sesionesActivas: sesiones,
    objetivosActivos: objetivos,
    espaciosPorEquipo,
    miembrosPorEquipo,
  });

  const empresasMap = new Map(empresas.map((e) => [e.id, e.nombre]));
  const equipoIdPorTareaMap = new Map<string, string>();
  const porEquipo: KpiPorEquipoCorporativo[] = equiposEnEmpresa.map((eq) => {
    const datos = journalEquipos.get(eq.id);
    const eqTareas = datos?.tareas ?? [];
    for (const t of eqTareas) {
      if (!equipoIdPorTareaMap.has(t.id)) {
        equipoIdPorTareaMap.set(t.id, eq.id);
      }
    }
    const eqSesiones = datos?.sesiones ?? [];
    const eqObjetivos = datos?.objetivos ?? [];
    const eqMiembros = datos?.miembros ?? [];
    const comp = eqTareas.filter((t) => t.estado === 'COMPLETADA').length;
    const bloq = eqTareas.filter((t) => t.estado === 'BLOQUEADA').length;
    const lidCount = equipoLideres.filter((r) => r.equipoId === eq.id).length;
    const colabRelCount = equipoMiembros.filter((r) => r.equipoId === eq.id).length;
    const mbrCount = colabRelCount + lidCount > 0 ? new Set([
      ...equipoLideres.filter((r) => r.equipoId === eq.id).map((r) => r.liderId),
      ...equipoMiembros.filter((r) => r.equipoId === eq.id).map((r) => r.miembroId),
    ]).size : eqMiembros.length;
    const checkinsEq = eqMiembros.filter((m) => m.checkinSesion).length;
    const presupuestoEq = eqSesiones.reduce(
      (acc, s) => acc + (s.presupuestoAutorizadoGuaranies || 0),
      0
    );

    return {
      equipoId: eq.id,
      nombre: eq.nombre,
      empresaId: eq.empresaId,
      empresaNombre: empresasMap.get(eq.empresaId) || empresaObj?.nombre || 'Empresa Principal',
      lideresCount: lidCount,
      miembrosCount: Math.max(mbrCount, eqMiembros.length),
      colaboradoresCount: colabRelCount,
      checkinsActivos: checkinsEq,
      tareasCount: eqTareas.length,
      tareasCompletadas: comp,
      tareasBloqueadas: bloq,
      cumplimientoPct:
        eqTareas.length > 0 ? Math.round((comp / eqTareas.length) * 100) : 0,
      sesionesCount: eqSesiones.length,
      objetivosCount: eqObjetivos.length,
      presupuestoGuaranies: presupuestoEq,
    };
  });

  const hayFiltroEquipo = Boolean(
    filtroEquipoId &&
      filtroEquipoId !== 'TODOS' &&
      equiposEnEmpresa.some((eq) => eq.id === filtroEquipoId)
  );
  const equiposParaMetricas = hayFiltroEquipo
    ? equiposEnEmpresa.filter((eq) => eq.id === filtroEquipoId)
    : equiposEnEmpresa;

  let tareasConsolid: TareaOperativa[] = [];
  let sesionesConsolid: SesionTrabajo[] = [];
  let objetivosConsolid: ObjetivoSitto[] = [];
  const miembrosMapa = new Map<
    string,
    { miembro: MiembroEquipo; equipoIds: string[] }
  >();

  if (equiposParaMetricas.length === 0) {
    tareasConsolid = tareas;
    sesionesConsolid = sesiones;
    objetivosConsolid = objetivos;
    for (const m of miembros) {
      miembrosMapa.set(m.id, { miembro: m, equipoIds: [] });
    }
  } else {
    const tareasAll: TareaOperativa[] = [];
    const sesionesAll: SesionTrabajo[] = [];
    const objetivosAll: ObjetivoSitto[] = [...objetivos];

    for (const eq of equiposParaMetricas) {
      const datos = journalEquipos.get(eq.id);
      if (!datos) continue;
      tareasAll.push(...datos.tareas);
      sesionesAll.push(...datos.sesiones);
      objetivosAll.push(...datos.objetivos);
      for (const m of datos.miembros) {
        const prev = miembrosMapa.get(m.id);
        if (!prev) {
          miembrosMapa.set(m.id, { miembro: m, equipoIds: [eq.id] });
        } else {
          prev.equipoIds.push(eq.id);
          if (m.checkinSesion && !prev.miembro.checkinSesion) {
            prev.miembro = { ...prev.miembro, checkinSesion: true };
          }
        }
      }
    }

    const eqScopeIds = new Set(equiposParaMetricas.map((e) => e.id));
    tareasConsolid = deduplicarPorId(tareasAll);
    sesionesConsolid = deduplicarPorId(sesionesAll);
    objetivosConsolid = deduplicarPorId(objetivosAll).filter(
      (o) =>
        (!o.empresaId || !empresaObjetivoId || o.empresaId === empresaObjetivoId) &&
        (!o.equipoId || eqScopeIds.has(o.equipoId))
    );
  }

  const miembrosConsolid = Array.from(miembrosMapa.values()).map((x) => x.miembro);

  const totalTareas = tareasConsolid.length;
  const tareasCompletadas = tareasConsolid.filter((t) => t.estado === 'COMPLETADA').length;
  const tareasEnProgreso = tareasConsolid.filter((t) => t.estado === 'EN_PROGRESO').length;
  const tareasBloqueadas = tareasConsolid.filter((t) => t.estado === 'BLOQUEADA').length;
  const cumplimientoGlobalPct =
    totalTareas > 0 ? Math.round((tareasCompletadas / totalTareas) * 100) : 0;

  const sesionesActivas = sesionesConsolid.filter((s) => s.estadoSesion === 'ACTIVA').length;
  const sesionesCerradas = sesionesConsolid.filter((s) => s.estadoSesion === 'CERRADA').length;
  const presupuestoTotalGuaranies = sesionesConsolid.reduce(
    (acc, s) => acc + (s.presupuestoAutorizadoGuaranies || 0),
    0
  );

  const objetivosLogrados = objetivosConsolid.filter((o) => {
    const prog = calcularProgresoObjetivo(o, tareasConsolid);
    return o.estado === 'LOGRADO' || prog.estadoSugerido === 'LOGRADO';
  }).length;

  const checkinsActivos = miembrosConsolid.filter((m) => m.checkinSesion).length;
  const checkinsPorcentaje =
    miembrosConsolid.length > 0
      ? Math.round((checkinsActivos / miembrosConsolid.length) * 100)
      : 0;
  const presencialesEnPago = miembrosConsolid.filter(
    (m) =>
      m.checkinSesion &&
      (m.zonaActual === 'COWORKING' || m.zonaActual === 'CAFETERIA')
  ).length;
  const divisorCupo =
    presencialesEnPago > 0
      ? presencialesEnPago
      : checkinsActivos > 0
      ? checkinsActivos
      : 0;
  const cupoPromedioPorAsistenteGuaranies =
    divisorCupo > 0
      ? Math.round(presupuestoTotalGuaranies / divisorCupo)
      : presupuestoTotalGuaranies;
  const eficienciaPresupuestariaEstado: 'ALINEADO' | 'BAJA_ASISTENCIA' | 'SIN_TOPE' =
    presupuestoTotalGuaranies <= 0
      ? 'SIN_TOPE'
      : miembrosConsolid.length > 0 && checkinsPorcentaje < 50
      ? 'BAJA_ASISTENCIA'
      : 'ALINEADO';

  const tiempoTotalAcumuladoMinutos = tareasConsolid.reduce(
    (acc, t) => acc + (t.tiempoAcumuladoMinutos || 0),
    0
  );

  const roles: RolOperativo[] = ['LIDER_EQUIPO', 'COLABORADOR', 'ADMIN_CORP'];
  const porRol: KpiPorRolCorporativo[] = roles.map((rol) => {
    const integrs = miembrosConsolid.filter((m) => m.rol === rol);
    const ids = new Set(integrs.map((m) => m.id));
    const tareasRol = tareasConsolid.filter(
      (t) =>
        t.asignadoAIds.some((id) => ids.has(id)) ||
        (rol === 'LIDER_EQUIPO' && ids.has(t.creadoPorId))
    );
    const comp = tareasRol.filter((t) => t.estado === 'COMPLETADA').length;
    const bloq = tareasRol.filter((t) => t.estado === 'BLOQUEADA').length;
    const objRol = objetivosConsolid.filter(
      (o) =>
        o.rolResponsable === rol ||
        o.responsableIds.some((id) => ids.has(id))
    ).length;
    const sesRol = sesionesConsolid.filter(
      (s) =>
        ids.has(s.creadorId) ||
        (s.participantes || []).some((p) => ids.has(p.usuarioId))
    ).length;

    return {
      rol,
      integrantesCount: integrs.length,
      checkinsActivos: integrs.filter((m) => m.checkinSesion).length,
      tareasAsignadas: tareasRol.length,
      tareasCompletadas: comp,
      tareasBloqueadas: bloq,
      cumplimientoPct:
        tareasRol.length > 0 ? Math.round((comp / tareasRol.length) * 100) : 0,
      objetivosCount: objRol,
      sesionesCount: sesRol,
    };
  });

  const porMiembro: KpiPorMiembroCorporativo[] = Array.from(miembrosMapa.entries()).map(
    ([id, entry]) => {
      const m = entry.miembro;
      const susTareas = tareasConsolid.filter((t) => t.asignadoAIds.includes(id));
      const comp = susTareas.filter((t) => t.estado === 'COMPLETADA').length;
      const enFoco = susTareas.filter((t) => t.estado === 'EN_PROGRESO').length;
      const pendientes = susTareas.filter((t) => t.estado === 'PENDIENTE').length;
      const bloq = susTareas.filter((t) => t.estado === 'BLOQUEADA').length;
      const mins = susTareas.reduce(
        (acc, t) => acc + (t.tiempoAcumuladoMinutos || 0),
        0
      );
      const sesPart = sesionesConsolid.filter(
        (s) =>
          s.creadorId === m.id ||
          (s.participantes || []).some((p) => p.usuarioId === m.id)
      ).length;

      const objsDeMiembro = objetivosConsolid.filter((o) => {
        if (o.responsableIds.includes(m.id)) return true;
        if (o.rolResponsable === m.rol) return true;
        return susTareas.some((t) => (t.objetivoIds || []).includes(o.id));
      });

      return {
        miembroId: m.id,
        nombre: m.nombre,
        username: m.username || m.nombre.toLowerCase().replace(/\s+/g, '.'),
        rol: m.rol,
        area: m.area || 'Operaciones',
        especialidad: m.especialidad,
        zonaActual: m.zonaActual,
        espacioActualNombre: m.espacioActualNombre,
        espaciosAsignados:
          m.espaciosAsignados && m.espaciosAsignados.length > 0
            ? m.espaciosAsignados
            : [m.espacioActualNombre],
        horarioHabitual: m.horarioHabitual || '09:00 a 17:00',
        checkinSesion: m.checkinSesion,
        tareasAsignadas: susTareas.length,
        tareasCompletadas: comp,
        tareasEnFoco: enFoco,
        tareasPendientes: pendientes,
        tareasBloqueadas: bloq,
        tiempoAcumuladoMinutos: mins,
        cumplimientoPct:
          susTareas.length > 0 ? Math.round((comp / susTareas.length) * 100) : 0,
        sesionesParticipaCount: sesPart,
        equipoIds: entry.equipoIds,
        objetivosAsociados: objsDeMiembro.map((o) => ({
          id: o.id,
          codigo: o.codigo,
          titulo: o.titulo,
          estado: o.estado,
          avancePct: calcularProgresoObjetivo(o, tareasConsolid).porcentajeAvance,
        })),
      };
    }
  );

  const espacioMap = new Map<string, KpiPorEspacioCorporativo>();
  for (const m of miembrosConsolid) {
    const key = `${m.zonaActual}::${m.espacioActualNombre}`;
    const prev = espacioMap.get(key) || {
      espacioNombre: m.espacioActualNombre,
      zona: m.zonaActual,
      personasCount: 0,
      sesionesCount: 0,
      calificacionPromedio: 0,
      pulsosCount: 0,
    };
    prev.personasCount += 1;
    espacioMap.set(key, prev);
  }
  for (const ses of sesionesConsolid) {
    const espNom = ses.espacioTrabajoNombre || 'Espacio de trabajo';
    const key = `${ses.modalidadUbicacion}::${espNom}`;
    const prev = espacioMap.get(key) || {
      espacioNombre: espNom,
      zona: ses.modalidadUbicacion,
      personasCount: 0,
      sesionesCount: 0,
      calificacionPromedio: 0,
      pulsosCount: 0,
    };
    prev.sesionesCount += 1;
    const pulsos = ses.pulsosCalidad || [];
    if (pulsos.length > 0) {
      const sumaPrev = prev.calificacionPromedio * prev.pulsosCount;
      const sumaNuevos = pulsos.reduce((a, p) => a + p.calificacionGeneral, 0);
      prev.pulsosCount += pulsos.length;
      prev.calificacionPromedio = Number(
        ((sumaPrev + sumaNuevos) / prev.pulsosCount).toFixed(1)
      );
    }
    espacioMap.set(key, prev);
  }

  const equiposFiltroSet = hayFiltroEquipo
    ? new Set([filtroEquipoId!])
    : undefined;
  const situacionesAtencion = detectarSituacionesAtencionCorporativa({
    tareas: tareasConsolid,
    objetivos: objetivosConsolid,
    porMiembro,
    porEquipo,
    journalEquipos,
    equipoIdPorTarea: equipoIdPorTareaMap,
    equiposFiltroSet,
  });

  return {
    resumenGlobal: {
      empresaActivaId: empresaObjetivoId,
      empresaActivaNombre: empresaObj?.nombre,
      totalEmpresas: empresas.length,
      totalEquipos: equiposEnEmpresa.length,
      totalIntegrantes: miembrosConsolid.length,
      checkinsActivos,
      checkinsPorcentaje,
      totalTareas,
      tareasCompletadas,
      tareasEnProgreso,
      tareasBloqueadas,
      cumplimientoGlobalPct,
      totalSesiones: sesionesConsolid.length,
      sesionesActivas,
      sesionesCerradas,
      totalObjetivos: objetivosConsolid.length,
      objetivosLogrados,
      presupuestoTotalGuaranies,
      cupoPromedioPorAsistenteGuaranies,
      eficienciaPresupuestariaEstado,
      tiempoTotalAcumuladoMinutos,
    },
    porRol,
    porEquipo,
    porMiembro,
    porEspacio: Array.from(espacioMap.values()),
    situacionesAtencion,
    tareasConsolidadas: tareasConsolid,
    objetivosConsolidados: objetivosConsolid,
    equipoIdPorTarea: Object.fromEntries(equipoIdPorTareaMap),
  };
}
