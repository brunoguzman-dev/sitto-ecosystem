// ============================================================================
// SUITE ENTERPRISE SITTO — SPRINTS 1 A 4 (10 PUNTOS DE EVOLUCIÓN CORPORATIVA)
// - Sprint 1 (SAP S/4HANA): Escalamiento SLA >45m, Centros de Costo y Exportación ACDOCA (CSV/JSON-LD)
// - Sprint 2 (Jira / Linear): Camino Crítico (Dependencias), Rollover 1-Clic y Paleta Cmd+K
// - Sprint 3 (Oracle / Google): Smart Chips (@usuario, @OBJ, #DOC), Firma 1-Clic y Co-presencia / Plantillas
// - Sprint 4 (Power BI / Viva): Drill-Through interactivo en BI y Enfoque Protegido 50m + Auto-Oscuro >5h
// ============================================================================

import type {
  EmpresaSitto,
  EquipoSitto,
  EstadoTarea,
  MiembroEquipo,
  ModalidadUbicacion,
  ObjetivoSitto,
  SesionTrabajo,
  TareaOperativa,
  VistaSitto,
  WorkspaceEquipoSnapshot,
} from '@/types/sitto-ops';
import type { EventoLedgerInmutable } from '../types';
import { rankingAsignacionInteligente } from './equipo-modalidad';

// ============================================================================
// SPRINT 1 — GOBERNANZA FINANCIERA Y ESCALAMIENTO PROACTIVO (SAP S/4HANA)
// ============================================================================

export type NivelEscalamientoSla = 'EN_UMBRAL' | 'LIDER_EQUIPO' | 'ADMIN_EMPRESA_CRITICO';

export interface AlertaEscalamientoSlaSitto {
  id: string;
  tipo: 'BLOQUEO_SLA' | 'SOBRECARGA_WIP';
  tareaId: string;
  codigoReferencia: string;
  tituloTarea: string;
  minutosEnBloqueo: number;
  superaSla45m: boolean;
  nivelEscalamiento: NivelEscalamientoSla;
  responsableActualNombre: string;
  motivoResumen: string;
  candidatoReasignacion?: {
    miembroId: string;
    nombre: string;
    zonaActual: ModalidadUbicacion;
    puntajeAfinidad: number;
    etiquetaEstado: string;
  };
}

export function evaluarEscalamientosSlaSitto(params: {
  tareas: TareaOperativa[];
  miembros: MiembroEquipo[];
  umbralMinutosSla?: number;
  nowTs?: number;
}): {
  alertas: AlertaEscalamientoSlaSitto[];
  criticasAdminCount: number;
  enAtencionLiderCount: number;
} {
  const umbral = params.umbralMinutosSla ?? 45;
  const nowTs = params.nowTs ?? Date.now();
  const alertas: AlertaEscalamientoSlaSitto[] = [];

  for (const tarea of params.tareas) {
    if (tarea.estado === 'BLOQUEADA' || tarea.bloqueada) {
      const desde = tarea.bloqueoDesdeTs || tarea.ultimaAccionTs || nowTs - 15 * 60_000;
      const minutosEnBloqueo = Math.max(1, Math.round((nowTs - desde) / 60_000));
      const superaSla45m = minutosEnBloqueo >= umbral;
      const nivelEscalamiento: NivelEscalamientoSla = superaSla45m
        ? 'ADMIN_EMPRESA_CRITICO'
        : minutosEnBloqueo >= 20
          ? 'LIDER_EQUIPO'
          : 'EN_UMBRAL';

      const respActual = params.miembros.find((m) =>
        tarea.asignadoAIds.includes(m.id)
      );
      const ranking = rankingAsignacionInteligente(
        tarea,
        params.miembros,
        params.tareas
      ).filter((r) => !tarea.asignadoAIds.includes(r.operador.id));
      const mejor = ranking[0];

      alertas.push({
        id: `sla-bloq-${tarea.id}`,
        tipo: 'BLOQUEO_SLA',
        tareaId: tarea.id,
        codigoReferencia: tarea.codigoReferencia,
        tituloTarea: tarea.titulo,
        minutosEnBloqueo,
        superaSla45m,
        nivelEscalamiento,
        responsableActualNombre: respActual?.nombre || 'Sin responsable',
        motivoResumen:
          tarea.detalleBloqueo ||
          tarea.motivoBloqueo ||
          'Bloqueo activo reportado en sesión',
        candidatoReasignacion: mejor
          ? {
              miembroId: mejor.operador.id,
              nombre: mejor.operador.nombre,
              zonaActual: mejor.operador.zonaActual,
              puntajeAfinidad: mejor.puntajeAfinidad,
              etiquetaEstado: mejor.etiquetaEstado,
            }
          : undefined,
      });
    }
  }

  // Detectar sobrecarga WIP (>= 2 tareas EN_PROGRESO sobre el mismo miembro)
  for (const m of params.miembros) {
    const enCurso = params.tareas.filter(
      (t) => t.estado === 'EN_PROGRESO' && t.asignadoAIds.includes(m.id)
    );
    if (enCurso.length >= 2) {
      const secundaria = enCurso[1];
      const ranking = rankingAsignacionInteligente(
        secundaria,
        params.miembros,
        params.tareas
      ).filter((r) => r.operador.id !== m.id);
      const mejor = ranking[0];

      alertas.push({
        id: `sla-wip-${m.id}-${secundaria.id}`,
        tipo: 'SOBRECARGA_WIP',
        tareaId: secundaria.id,
        codigoReferencia: secundaria.codigoReferencia,
        tituloTarea: secundaria.titulo,
        minutosEnBloqueo: 0,
        superaSla45m: false,
        nivelEscalamiento: 'LIDER_EQUIPO',
        responsableActualNombre: m.nombre,
        motivoResumen: `Sobrecarga WIP (${enCurso.length} tareas simultáneas en foco)`,
        candidatoReasignacion: mejor
          ? {
              miembroId: mejor.operador.id,
              nombre: mejor.operador.nombre,
              zonaActual: mejor.operador.zonaActual,
              puntajeAfinidad: mejor.puntajeAfinidad,
              etiquetaEstado: mejor.etiquetaEstado,
            }
          : undefined,
      });
    }
  }

  return {
    alertas,
    criticasAdminCount: alertas.filter(
      (a) => a.nivelEscalamiento === 'ADMIN_EMPRESA_CRITICO'
    ).length,
    enAtencionLiderCount: alertas.filter(
      (a) => a.nivelEscalamiento !== 'ADMIN_EMPRESA_CRITICO'
    ).length,
  };
}

export type EstadoSemaforoPresupuesto =
  | 'NORMAL'
  | 'ALERTA_AMBAR_80'
  | 'EXCESO_CRITICO_100';

export interface EvaluacionCentroCostoPresupuesto {
  presupuestoAcumuladoGs: number;
  techoMensualGs: number;
  disponibleGs: number;
  desviacionGs: number;
  porcentajeUso: number;
  estadoSemaforo: EstadoSemaforoPresupuesto;
  etiquetaSemaforo: string;
  recomendacionFinanciera: string;
}

export function evaluarCentroCostoPresupuesto(params: {
  sesionActiva?: SesionTrabajo;
  sesionesPlanificadas?: SesionTrabajo[];
  techoMensualGuaranies?: number;
}): EvaluacionCentroCostoPresupuesto {
  const techoMensualGs = Math.max(
    500_000,
    params.techoMensualGuaranies ?? 15_000_000
  );
  const todas = new Map<string, SesionTrabajo>();
  if (params.sesionActiva?.id) {
    todas.set(params.sesionActiva.id, params.sesionActiva);
  }
  for (const s of params.sesionesPlanificadas || []) {
    if (s?.id) todas.set(s.id, s);
  }

  let presupuestoAcumuladoGs = 0;
  todas.forEach((s) => {
    presupuestoAcumuladoGs += Math.max(0, s.presupuestoAutorizadoGuaranies || 0);
  });

  const porcentajeUso = Math.round(
    (presupuestoAcumuladoGs / techoMensualGs) * 100
  );
  const disponibleGs = Math.max(0, techoMensualGs - presupuestoAcumuladoGs);
  const desviacionGs = Math.max(0, presupuestoAcumuladoGs - techoMensualGs);

  let estadoSemaforo: EstadoSemaforoPresupuesto = 'NORMAL';
  let etiquetaSemaforo = 'En rango (<80%)';
  let recomendacionFinanciera =
    'Centro de costo saludable dentro del techo mensual autorizado.';

  if (porcentajeUso >= 100) {
    estadoSemaforo = 'EXCESO_CRITICO_100';
    etiquetaSemaforo = `Exceso crítico (${porcentajeUso}%)`;
    recomendacionFinanciera = `Desviación de Gs. ${desviacionGs.toLocaleString('es-PY')} sobre el techo mensual. Requiere ampliación presupuestaria o sesiones remotas sin costo de sala.`;
  } else if (porcentajeUso >= 80) {
    estadoSemaforo = 'ALERTA_AMBAR_80';
    etiquetaSemaforo = `Alerta preventiva (${porcentajeUso}%)`;
    recomendacionFinanciera = `Restan Gs. ${disponibleGs.toLocaleString('es-PY')} disponibles este mes. Priorizar espacios incluidos o modalidad híbrida.`;
  }

  return {
    presupuestoAcumuladoGs,
    techoMensualGs,
    disponibleGs,
    desviacionGs,
    porcentajeUso,
    estadoSemaforo,
    etiquetaSemaforo,
    recomendacionFinanciera,
  };
}

export interface FilaLedgerUniversalSitto {
  asientoId: string;
  empresa: string;
  equipo: string;
  sesionId: string;
  centroCostoEspacio: string;
  tareaCodigo: string;
  titulo: string;
  estado: EstadoTarea;
  presupuestoSesionGs: number;
  minutosAcumulados: number;
  aprobacionFirma: string;
  hashLedger: string;
}

export function generarExportacionLedgerUniversal(params: {
  empresaNombre: string;
  equipoNombre: string;
  sesionActiva: SesionTrabajo;
  tareas: TareaOperativa[];
  ledgerInmutable?: EventoLedgerInmutable[];
  nowTs?: number;
}): {
  filas: FilaLedgerUniversalSitto[];
  csv: string;
  jsonLd: string;
  totalPresupuestoGs: number;
  totalMinutos: number;
} {
  const nowTs = params.nowTs ?? Date.now();
  const ultimoHash =
    params.ledgerInmutable?.[0]?.hashIntegridadSha256 ||
    'GENESIS-ACDOCA-SITTO';

  const filas: FilaLedgerUniversalSitto[] = params.tareas.map((t, idx) => {
    const eventoTarea = params.ledgerInmutable?.find(
      (ev) => ev.tareaId === t.id
    );
    return {
      asientoId: `ACDOCA-${String(idx + 1).padStart(4, '0')}`,
      empresa: params.empresaNombre || 'Sitto ORG',
      equipo: params.equipoNombre || 'Equipo Operativo',
      sesionId: t.sesionId || params.sesionActiva.id,
      centroCostoEspacio:
        params.sesionActiva.espacioTrabajoNombre || t.zona || 'OFICINA_PROPIA',
      tareaCodigo: t.codigoReferencia,
      titulo: t.titulo.replace(/[\r\n,]+/g, ' ').trim(),
      estado: t.estado,
      presupuestoSesionGs:
        idx === 0 ? params.sesionActiva.presupuestoAutorizadoGuaranies || 0 : 0,
      minutosAcumulados: t.tiempoAcumuladoMinutos || t.tiempoEstimadoMinutos || 0,
      aprobacionFirma:
        t.estadoAprobacionEntregable ||
        (t.estado === 'COMPLETADA' ? 'COMPLETADA_SIN_FIRMA' : 'EN_EJECUCION'),
      hashLedger:
        t.firmaHashLedger || eventoTarea?.hashIntegridadSha256 || ultimoHash,
    };
  });

  const cabeceraCsv =
    'ASIENTO_ID,EMPRESA,EQUIPO,SESION_ID,CENTRO_COSTO_ESPACIO,TAREA_CODIGO,TITULO,ESTADO,PRESUPUESTO_SESION_GS,MINUTOS_ACUMULADOS,APROBACION_FIRMA,HASH_LEDGER';
  const lineasCsv = filas.map(
    (f) =>
      `${f.asientoId},"${f.empresa}","${f.equipo}",${f.sesionId},"${f.centroCostoEspacio}",${f.tareaCodigo},"${f.titulo}",${f.estado},${f.presupuestoSesionGs},${f.minutosAcumulados},${f.aprobacionFirma},${f.hashLedger}`
  );
  const csv = [cabeceraCsv, ...lineasCsv].join('\n');

  const jsonLdObj = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: `Sitto Universal Journal (SAP ACDOCA Compatible) — ${params.empresaNombre}`,
    dateModified: new Date(nowTs).toISOString(),
    organization: params.empresaNombre,
    department: params.equipoNombre,
    totalSeats: filas.length,
    sittoUniversalJournal: filas,
  };

  return {
    filas,
    csv,
    jsonLd: JSON.stringify(jsonLdObj, null, 2),
    totalPresupuestoGs: params.sesionActiva.presupuestoAutorizadoGuaranies || 0,
    totalMinutos: filas.reduce((acc, f) => acc + f.minutosAcumulados, 0),
  };
}

// ============================================================================
// SPRINT 2 — FLUJO ÁGIL, CAMINO CRÍTICO Y PALETA CMD+K (JIRA / LINEAR)
// ============================================================================

export interface NodoCaminoCriticoTarea {
  tareaId: string;
  codigoReferencia: string;
  titulo: string;
  estado: EstadoTarea;
  bloqueadaPorIds: string[];
  bloqueadaPorCodigos: string[];
  retieneATareaIds: string[];
  retieneACodigos: string[];
  impactaObjetivosCodigos: string[];
  esCuelloDeBotellaCritico: boolean;
}

export function analizarCaminoCriticoYDependencias(params: {
  tareas: TareaOperativa[];
  objetivos: ObjetivoSitto[];
}): {
  porTareaId: Record<string, NodoCaminoCriticoTarea>;
  nodosCriticos: NodoCaminoCriticoTarea[];
  totalEnCaminoCritico: number;
  totalRetenidasEnCascada: number;
} {
  const mapaTareas = new Map<string, TareaOperativa>();
  params.tareas.forEach((t) => mapaTareas.set(t.id, t));
  const mapaObjetivos = new Map<string, ObjetivoSitto>();
  params.objetivos.forEach((o) => mapaObjetivos.set(o.id, o));

  // Mapa inverso: qué tareas dependen de X
  const dependientesDe = new Map<string, TareaOperativa[]>();
  for (const t of params.tareas) {
    for (const depId of t.dependeDeTareaIds || []) {
      const lista = dependientesDe.get(depId) || [];
      lista.push(t);
      dependientesDe.set(depId, lista);
    }
  }

  const porTareaId: Record<string, NodoCaminoCriticoTarea> = {};
  let totalEnCaminoCritico = 0;
  let totalRetenidasEnCascada = 0;

  for (const t of params.tareas) {
    const depsNoCompletadas = (t.dependeDeTareaIds || [])
      .map((id) => mapaTareas.get(id))
      .filter((d): d is TareaOperativa => Boolean(d && d.estado !== 'COMPLETADA'));

    const hijasRetenidas = (dependientesDe.get(t.id) || []).filter(
      (h) => t.estado !== 'COMPLETADA' && h.estado !== 'COMPLETADA'
    );

    const objetivosImpactados = (t.objetivoIds || [])
      .map((oid) => mapaObjetivos.get(oid)?.codigo)
      .filter((c): c is string => Boolean(c));

    const esCuelloDeBotellaCritico =
      t.estado !== 'COMPLETADA' &&
      (t.estado === 'BLOQUEADA' ||
        hijasRetenidas.length > 0 ||
        (t.prioridad === 'ALTA' && objetivosImpactados.length > 0));

    if (esCuelloDeBotellaCritico) totalEnCaminoCritico += 1;
    if (depsNoCompletadas.length > 0 && t.estado !== 'COMPLETADA') {
      totalRetenidasEnCascada += 1;
    }

    porTareaId[t.id] = {
      tareaId: t.id,
      codigoReferencia: t.codigoReferencia,
      titulo: t.titulo,
      estado: t.estado,
      bloqueadaPorIds: depsNoCompletadas.map((d) => d.id),
      bloqueadaPorCodigos: depsNoCompletadas.map((d) => d.codigoReferencia),
      retieneATareaIds: hijasRetenidas.map((h) => h.id),
      retieneACodigos: hijasRetenidas.map((h) => h.codigoReferencia),
      impactaObjetivosCodigos: objetivosImpactados,
      esCuelloDeBotellaCritico,
    };
  }

  return {
    porTareaId,
    nodosCriticos: Object.values(porTareaId).filter(
      (n) => n.esCuelloDeBotellaCritico || n.bloqueadaPorCodigos.length > 0
    ),
    totalEnCaminoCritico,
    totalRetenidasEnCascada,
  };
}

export interface PlanRolloverSesion {
  tareasArrastrables: TareaOperativa[];
  pendientesCount: number;
  bloqueadasCount: number;
  destinoSesionId: string;
  destinoSesionTitulo: string;
}

export function planificarRolloverSesion(params: {
  tareas: TareaOperativa[];
  sesionActiva: SesionTrabajo;
  sesionesPlanificadas: SesionTrabajo[];
  destinoSesionIdOpcional?: string;
}): PlanRolloverSesion {
  const arrastrables = params.tareas.filter(
    (t) => t.estado === 'PENDIENTE' || t.estado === 'BLOQUEADA'
  );
  const otrasSesiones = params.sesionesPlanificadas.filter(
    (s) => s.id !== params.sesionActiva.id && s.estadoSesion !== 'CERRADA'
  );
  const sesionDestino = params.destinoSesionIdOpcional
    ? params.sesionesPlanificadas.find(
        (s) => s.id === params.destinoSesionIdOpcional
      )
    : otrasSesiones[0];

  return {
    tareasArrastrables: arrastrables,
    pendientesCount: arrastrables.filter((t) => t.estado === 'PENDIENTE').length,
    bloqueadasCount: arrastrables.filter((t) => t.estado === 'BLOQUEADA').length,
    destinoSesionId: sesionDestino?.id || 'COLA_CONTINUIDAD_EQUIPO',
    destinoSesionTitulo:
      sesionDestino?.tituloSesion || 'Cola de Continuidad del Equipo',
  };
}

export interface ComandoRapidoSitto {
  id: string;
  categoria: 'EQUIPO' | 'VISTA' | 'TAREA' | 'ACCION';
  titulo: string;
  subtitulo: string;
  atajo?: string;
  vistaDestino?: VistaSitto;
  equipoId?: string;
  tareaId?: string;
  accionId?:
    | 'TOGGLE_DARK_MODE'
    | 'PAUSA_ACTIVA_5H'
    | 'ENFOQUE_PROTEGIDO_50M'
    | 'ROLLOVER_PENDIENTES'
    | 'EXPORTAR_LEDGER_CSV'
    | 'SIMULAR_10_EMPRESAS';
}

export function construirIndiceComandosSitto(params: {
  empresas: EmpresaSitto[];
  equipos: EquipoSitto[];
  tareas: TareaOperativa[];
  vistasPermitidas: VistaSitto[];
  busqueda?: string;
}): ComandoRapidoSitto[] {
  const comandos: ComandoRapidoSitto[] = [];

  const etiquetasVista: Record<VistaSitto, { titulo: string; sub: string }> = {
    TORRE: { titulo: 'Ir a Tablero de Equipo', sub: 'Kanban, bloqueos y entregas' },
    MODALIDAD: { titulo: 'Ir a Plan Semanal y Sesiones', sub: 'Calendario, modalidad y agenda' },
    EQUIPO: { titulo: 'Ir a Gestión de Equipo', sub: 'Miembros, horarios y estructura' },
    PISO: { titulo: 'Ir a Mi Foco Hoy', sub: 'Tarea activa, checklist y bienestar' },
    MI_SESION: { titulo: 'Ir a Mi Sesión y Semana', sub: 'Check-in, horario y pulso' },
    ADMIN_GOBERNANZA: {
      titulo: 'Ir a Empresa y KPIs (Gobernanza)',
      sub: 'BI Dinámico, centros de costo y estructura 360°',
    },
    DATOS: {
      titulo: 'Ir a Telemetría y Auditoría',
      sub: 'Ledger inmutable, SLA y simulación 10 empresas',
    },
    CHATS: {
      titulo: 'Ir a Chats y Documentos',
      sub: 'Canales por tarea, smart chips y firmas',
    },
  };

  for (const v of params.vistasPermitidas) {
    const meta = etiquetasVista[v];
    if (meta) {
      comandos.push({
        id: `cmd-vista-${v}`,
        categoria: 'VISTA',
        titulo: meta.titulo,
        subtitulo: meta.sub,
        vistaDestino: v,
      });
    }
  }

  for (const eq of params.equipos) {
    const emp = params.empresas.find((e) => e.id === eq.empresaId);
    comandos.push({
      id: `cmd-eq-${eq.id}`,
      categoria: 'EQUIPO',
      titulo: `Cambiar a equipo: ${eq.nombre}`,
      subtitulo: emp ? `Empresa: ${emp.nombre}` : 'Espacio de trabajo Sitto',
      equipoId: eq.id,
    });
  }

  for (const t of params.tareas.slice(0, 20)) {
    comandos.push({
      id: `cmd-tarea-${t.id}`,
      categoria: 'TAREA',
      titulo: `${t.codigoReferencia} · ${t.titulo}`,
      subtitulo: `Estado: ${t.estado} · Abrir ficha y chat`,
      tareaId: t.id,
    });
  }

  comandos.push(
    {
      id: 'cmd-acc-dark',
      categoria: 'ACCION',
      titulo: 'Alternar Modo Oscuro / Claro',
      subtitulo: 'Ergonomía visual para jornadas >5h',
      atajo: 'Alt+D',
      accionId: 'TOGGLE_DARK_MODE',
    },
    {
      id: 'cmd-acc-enfoque',
      categoria: 'ACCION',
      titulo: 'Activar Bloque de Enfoque Protegido (50 min)',
      subtitulo: 'Silencia avisos no críticos estilo Microsoft Viva Insights',
      atajo: 'Alt+F',
      accionId: 'ENFOQUE_PROTEGIDO_50M',
    },
    {
      id: 'cmd-acc-pausa',
      categoria: 'ACCION',
      titulo: 'Registrar Pausa Activa (>5h)',
      subtitulo: 'Reinicia el contador ergonómico de fatiga visual',
      accionId: 'PAUSA_ACTIVA_5H',
    },
    {
      id: 'cmd-acc-rollover',
      categoria: 'ACCION',
      titulo: 'Arrastrar Pendientes (Session Rollover 1-Clic)',
      subtitulo: 'Transfiere tareas pendientes o bloqueadas a la siguiente sesión',
      accionId: 'ROLLOVER_PENDIENTES',
    },
    {
      id: 'cmd-acc-csv',
      categoria: 'ACCION',
      titulo: 'Exportar Ledger Contable CSV (SAP ACDOCA)',
      subtitulo: 'Descarga asientos de sesión, centro de costo y firmas',
      accionId: 'EXPORTAR_LEDGER_CSV',
    }
  );

  const q = (params.busqueda || '').trim().toLowerCase();
  if (!q) return comandos;
  return comandos.filter(
    (c) =>
      c.titulo.toLowerCase().includes(q) ||
      c.subtitulo.toLowerCase().includes(q) ||
      c.categoria.toLowerCase().includes(q)
  );
}

// ============================================================================
// SPRINT 3 — SMART CANVAS, FIRMA 1-CLIC Y CO-PRESENCIA (ORACLE / GOOGLE)
// ============================================================================

export interface SmartChipTokenSitto {
  texto: string;
  tipo: 'TEXTO' | 'USUARIO' | 'OBJETIVO' | 'DOCUMENTO';
  referenciaCodigo?: string;
}

export function extraerSmartChipsMensaje(texto: string): SmartChipTokenSitto[] {
  if (!texto) return [];
  const partes = texto.split(/(\s+)/);
  return partes
    .filter((p) => p.length > 0)
    .map((parte) => {
      const limpio = parte.replace(/[.,;:!?)]+$/, '');
      if (/^@obj[-_a-z0-9]+/i.test(limpio)) {
        return {
          texto: parte,
          tipo: 'OBJETIVO',
          referenciaCodigo: limpio.slice(1).toUpperCase(),
        };
      }
      if (/^@[a-z0-9._-]+/i.test(limpio)) {
        return {
          texto: parte,
          tipo: 'USUARIO',
          referenciaCodigo: limpio.slice(1),
        };
      }
      if (/^#(doc|arch|fig|ent)[-a-z0-9_]*/i.test(limpio) || /^#[a-z0-9._-]+/i.test(limpio)) {
        return {
          texto: parte,
          tipo: 'DOCUMENTO',
          referenciaCodigo: limpio.slice(1),
        };
      }
      return { texto: parte, tipo: 'TEXTO' };
    });
}

export function generarFirmaHashEntregable(params: {
  tareaId: string;
  autorId: string;
  decision: 'APROBADO_FIRMA' | 'AJUSTES_SOLICITADOS';
  nowTs: number;
}): string {
  const semilla = `${params.tareaId}|${params.autorId}|${params.decision}|${params.nowTs}`;
  let h = 2166136261;
  for (let i = 0; i < semilla.length; i++) {
    h ^= semilla.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `SIG-${hex}-${String(params.nowTs).slice(-4)}`;
}

export interface PlantillaGuiadaPokaYoke {
  id: 'ENTREGA_ESTANDAR' | 'REPORTE_BLOQUEO_CLARO' | 'CRITERIO_EXITO_DOD';
  titulo: string;
  descripcionCorta: string;
  textoPlantilla: string;
}

export const PLANTILLAS_GUIADAS_SITTO: PlantillaGuiadaPokaYoke[] = [
  {
    id: 'ENTREGA_ESTANDAR',
    titulo: 'Acta corta de entrega verificada',
    descripcionCorta: 'Estructura clara con link, validación y alcance completado.',
    textoPlantilla:
      'Entregable validado: [Enlace/Archivo #DOC-01] · Pruebas OK · Alineado con @OBJ-101.',
  },
  {
    id: 'REPORTE_BLOQUEO_CLARO',
    titulo: 'Reporte estructurado de bloqueo',
    descripcionCorta: 'Indica causa exacta, impacto y de quién se requiere apoyo.',
    textoPlantilla:
      'Impedimento en paso actual: falta definición/acceso en #DOC-01. Solicito apoyo de liderazgo para destrabar.',
  },
  {
    id: 'CRITERIO_EXITO_DOD',
    titulo: 'Criterio de éxito (Definition of Done)',
    descripcionCorta: 'Evita ambigüedad en la revisión final del entregable.',
    textoPlantilla:
      '1) Funcionalidad probada sin errores · 2) Evidencia adjunta en tarea · 3) Validado por líder de equipo.',
  },
];

export interface ResumenCopresenciaActiva {
  zonaActualUsuario: ModalidadUbicacion;
  companerosEnMismaZona: {
    id: string;
    nombre: string;
    username: string;
    rol: string;
    checkinSesion: boolean;
  }[];
  companerosEnCanalTarea: {
    id: string;
    nombre: string;
    username: string;
    zonaActual: ModalidadUbicacion;
  }[];
}

export function calcularCopresenciaActivaSitto(params: {
  usuarioActualId: string;
  miembros: MiembroEquipo[];
  tareaSeleccionada?: TareaOperativa | null;
}): ResumenCopresenciaActiva {
  const actual =
    params.miembros.find((m) => m.id === params.usuarioActualId) ||
    params.miembros[0];
  const zonaActualUsuario: ModalidadUbicacion =
    actual?.zonaActual || 'OFICINA_PROPIA';

  const companerosEnMismaZona = params.miembros
    .filter((m) => m.id !== actual?.id && m.zonaActual === zonaActualUsuario)
    .map((m) => ({
      id: m.id,
      nombre: m.nombre,
      username: m.username || m.iniciales.toLowerCase(),
      rol: m.rol,
      checkinSesion: m.checkinSesion,
    }));

  const idsEnCanal = new Set<string>();
  if (params.tareaSeleccionada) {
    params.tareaSeleccionada.asignadoAIds.forEach((id) => idsEnCanal.add(id));
    if (params.tareaSeleccionada.creadoPorId) {
      idsEnCanal.add(params.tareaSeleccionada.creadoPorId);
    }
  }
  const companerosEnCanalTarea = params.miembros
    .filter((m) => idsEnCanal.has(m.id) && m.id !== actual?.id)
    .map((m) => ({
      id: m.id,
      nombre: m.nombre,
      username: m.username || m.iniciales.toLowerCase(),
      zonaActual: m.zonaActual,
    }));

  return {
    zonaActualUsuario,
    companerosEnMismaZona,
    companerosEnCanalTarea,
  };
}

// ============================================================================
// SPRINT 4 — DRILL-THROUGH POWER BI Y ENFOQUE PROTEGIDO >5H (MICROSOFT VIVA)
// ============================================================================

export interface SeleccionDrillThroughBi {
  tipo: 'EQUIPO' | 'ESTADO_TAREA' | 'MODALIDAD';
  valorId: string;
  etiqueta: string;
}

export interface ResultadoDrillThroughPowerBi {
  seleccion: SeleccionDrillThroughBi;
  tareasFiltradas: TareaOperativa[];
  miembrosFiltrados: MiembroEquipo[];
  documentosCount: number;
  chatsCount: number;
  bloqueadasCount: number;
  aprobadasConFirmaCount: number;
}

export function filtrarDrillThroughPowerBi(params: {
  seleccion: SeleccionDrillThroughBi;
  equipos: EquipoSitto[];
  equipoActivoId: string;
  tareas: TareaOperativa[];
  miembros: MiembroEquipo[];
  espaciosPorEquipo: Record<string, WorkspaceEquipoSnapshot>;
  miembrosPorEquipo: Record<string, MiembroEquipo[]>;
}): ResultadoDrillThroughPowerBi {
  const todasTareas: TareaOperativa[] = [];
  const todosMiembros = new Map<string, MiembroEquipo>();

  const listaEquipos =
    params.equipos.length > 0
      ? params.equipos
      : [{ id: params.equipoActivoId || 'eq-activo' } as EquipoSitto];

  for (const eq of listaEquipos) {
    const esActivo = eq.id === params.equipoActivoId;
    const snap = esActivo ? undefined : params.espaciosPorEquipo[eq.id];
    const tEq = esActivo ? params.tareas : snap?.tareas || [];
    const mEq = esActivo
      ? params.miembros
      : params.miembrosPorEquipo[eq.id] || [];

    if (
      params.seleccion.tipo !== 'EQUIPO' ||
      params.seleccion.valorId === eq.id
    ) {
      tEq.forEach((t) => todasTareas.push(t));
      mEq.forEach((m) => todosMiembros.set(m.id, m));
    }
  }

  let tareasFiltradas = todasTareas;
  let miembrosFiltrados = Array.from(todosMiembros.values());

  if (params.seleccion.tipo === 'ESTADO_TAREA') {
    tareasFiltradas = todasTareas.filter(
      (t) => t.estado === params.seleccion.valorId
    );
  } else if (params.seleccion.tipo === 'MODALIDAD') {
    tareasFiltradas = todasTareas.filter(
      (t) => t.zona === params.seleccion.valorId
    );
    miembrosFiltrados = miembrosFiltrados.filter(
      (m) => m.zonaActual === params.seleccion.valorId
    );
  }

  const documentosCount = tareasFiltradas.reduce(
    (acc, t) =>
      acc +
      (t.recursosAdjuntos?.length || 0) +
      (t.enlaceRecursoNube ? 1 : 0),
    0
  );
  const chatsCount = tareasFiltradas.reduce(
    (acc, t) => acc + (t.mensajesChat?.length || 0),
    0
  );

  return {
    seleccion: params.seleccion,
    tareasFiltradas,
    miembrosFiltrados,
    documentosCount,
    chatsCount,
    bloqueadasCount: tareasFiltradas.filter((t) => t.estado === 'BLOQUEADA')
      .length,
    aprobadasConFirmaCount: tareasFiltradas.filter(
      (t) => t.estadoAprobacionEntregable === 'APROBADO_FIRMA'
    ).length,
  };
}

export interface EstadoEnfoqueProtegidoSitto {
  activo: boolean;
  minutosRestantes: number;
  silenciarNotificacionesNoCriticas: boolean;
  debeActivarOscuroAutomatico: boolean;
  etiquetaEstado: string;
}

export function evaluarEnfoqueProtegidoYAutoOscuro(params: {
  bloqueEnfoqueProtegidoHastaTs: number | null;
  autoOscuro5hActivo: boolean;
  minutosJornadaActiva: number;
  temaVisualActual: string;
  nowTs?: number;
}): EstadoEnfoqueProtegidoSitto {
  const nowTs = params.nowTs ?? Date.now();
  const hasta = params.bloqueEnfoqueProtegidoHastaTs;
  const activo = Boolean(hasta && hasta > nowTs);
  const minutosRestantes =
    activo && hasta ? Math.max(1, Math.round((hasta - nowTs) / 60_000)) : 0;

  const debeActivarOscuroAutomatico =
    params.autoOscuro5hActivo &&
    params.minutosJornadaActiva >= 300 &&
    params.temaVisualActual === 'CLARO';

  return {
    activo,
    minutosRestantes,
    silenciarNotificacionesNoCriticas: activo,
    debeActivarOscuroAutomatico,
    etiquetaEstado: activo
      ? `Enfoque protegido activo (${minutosRestantes} min restantes)`
      : 'Sin bloque de silencio activo',
  };
}
