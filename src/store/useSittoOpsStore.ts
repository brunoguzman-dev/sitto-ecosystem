'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  EstadoSesionJornada,
  EventoTelemetria,
  MiembroEquipo,
  MotivoBloqueo,
  NotificacionOperativa,
  PrioridadTarea,
  RegistroBloqueo,
  RegistroCheckFisico,
  SesionJornadaRoche,
  TareaOperativa,
  TipoOperacion,
  ZonaId,
} from '@/types/sitto-ops';
import { crearSeed, MOTIVOS, TIPOS, ZONAS } from '@/data/sitto-catalog';
import {
  siguienteEtapaOperativa,
  sincronizarEquiposConTareas,
  validarCierreTarea,
} from '@/lib/ops-logic';
import { dispararNotificacionDispositivo } from '@/lib/dispositivo-notificaciones';

export type VistaSitto = 'TORRE' | 'PISO' | 'PACKAGING' | 'DATOS';

export interface NuevaTareaPayload {
  codigoDocumentoFisico: string;
  cliente?: string;
  titulo: string;
  tipo: TipoOperacion;
  zona: ZonaId;
  prioridad: PrioridadTarea;
  asignadoAIds: string[];
  requierePackaging: boolean;
  enlaceCarpetaNube?: string;
  notasLiderazgo?: string;
  nroPalletAsignado?: string;
  ubicacionAsignada?: string;
  cantidadCajasBultos?: number;
  iniciarAhora?: boolean;
}

interface SittoOpsStore {
  vista: VistaSitto;
  liderId: string;
  operadorId: string;
  sesionJornada: SesionJornadaRoche;
  miembros: MiembroEquipo[];
  tareas: TareaOperativa[];
  bloqueos: RegistroBloqueo[];
  eventos: EventoTelemetria[];
  notificaciones: NotificacionOperativa[];
  toastActivo: NotificacionOperativa | null;

  // Navegación
  setVista: (vista: VistaSitto) => void;
  setLider: (id: string) => void;
  setOperador: (id: string) => void;
  irATerminalOperador: (operadorId: string) => void;
  cambiarEstadoJornada: (nuevoEstado: EstadoSesionJornada) => void;

  // Sistema de Notificaciones
  marcarNotificacionLeida: (id: string) => void;
  marcarTodasNotificacionesLeidas: () => void;
  cerrarToast: () => void;
  navegarDesdeNotificacion: (notif: NotificacionOperativa) => void;

  // Acciones Operativas Conectadas (Equipos <-> Tareas <-> Zonas <-> Notificaciones)
  cambiarZonaOperador: (operadorId: string, zona: ZonaId) => void;
  crearTarea: (payload: NuevaTareaPayload) => { ok: boolean; error?: string };
  iniciarTarea: (tareaId: string, operadorId?: string) => void;
  actualizarChecks: (
    tareaId: string,
    parcial: Partial<RegistroCheckFisico>,
    actorId?: string
  ) => void;
  enviarAPackaging: (tareaId: string, actorId?: string) => void;
  avanzarEtapaTarea: (tareaId: string, actorId?: string) => void;
  recibirEnPackaging: (tareaId: string) => void;
  devolverARocheDesdePackaging: (tareaId: string) => void;
  reportarBloqueo: (
    tareaId: string,
    motivo: MotivoBloqueo,
    detalle?: string,
    actorId?: string
  ) => void;
  destrabarTarea: (tareaId: string, nota?: string, nuevoOperadorId?: string) => void;
  asignarOperadores: (tareaId: string, operadorIds: string[], zona?: ZonaId) => void;
  guardarEnAcopio: (
    tareaId: string,
    destino?: string,
    actorId?: string
  ) => void;
  liberarDespachoAcopio: (tareaId: string, actorId?: string) => void;
  completarTarea: (tareaId: string, actorId?: string) => { ok: boolean; error?: string };
  adelantarReloj: (minutos?: number) => void;
  resetearDemo: () => void;
  dispararNotificacionPrueba: () => Promise<boolean>;
}

function hhmm(ts = Date.now()) {
  return new Date(ts).toTimeString().slice(0, 5);
}

function crearSesionJornadaInicial(now = Date.now()): SesionJornadaRoche {
  return {
    id: `ses-roche-${new Date(now).toISOString().slice(0, 10)}`,
    fecha: new Date(now).toISOString().slice(0, 10),
    horarioJornada: '07:30 a 16:30',
    estado: 'OPERACION_CONTINUA',
    jefaEquipoId: 'usr-manila',
    liderEquipoId: 'usr-liz',
    desayunoTomado: true,
    almuerzoTomado: false,
    tiempoPausasAcumuladoMs: 15 * 60_000,
  };
}

const seedInicial = crearSeed();

export const useSittoOpsStore = create<SittoOpsStore>()(
  persist(
    (set, get) => ({
      vista: 'TORRE',
      liderId: 'usr-manila',
      operadorId: 'usr-bruno',
      sesionJornada: crearSesionJornadaInicial(),
      miembros: sincronizarEquiposConTareas(
        seedInicial.miembros,
        seedInicial.tareas,
        true
      ),
      tareas: seedInicial.tareas,
      bloqueos: seedInicial.bloqueos,
      eventos: seedInicial.eventos,
      notificaciones: seedInicial.notificaciones,
      toastActivo: null,

      setVista: (vista) => set({ vista }),

      setLider: (id) => set({ liderId: id, vista: 'TORRE' }),

      setOperador: (id) => set({ operadorId: id }),

      irATerminalOperador: (id) => set({ operadorId: id, vista: 'PISO' }),

      cambiarEstadoJornada: (nuevoEstado) => {
        const now = Date.now();
        const state = get();
        const ses = state.sesionJornada;
        const actor =
          state.miembros.find((m) => m.id === state.liderId)?.nombre ||
          'Supervisión';

        const deltaPausa =
          ses.pausaActivaDesdeTs && nuevoEstado === 'OPERACION_CONTINUA'
            ? now - ses.pausaActivaDesdeTs
            : 0;

        const etiquetaEstado =
          nuevoEstado === 'PAUSA_DESAYUNO'
            ? 'Pausa de Desayuno (máx. 15 min)'
            : nuevoEstado === 'PAUSA_ALMUERZO'
            ? 'Pausa de Almuerzo (45-60 min)'
            : nuevoEstado === 'JORNADA_CERRADA'
            ? 'Cierre de Jornada (16:30)'
            : 'Operación Continua (Flujo Roche)';

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'PAUSA_JORNADA',
          zona: 'ALMACEN_GENERAL',
          texto: `${actor} actualizó estado de jornada a: ${etiquetaEstado}`,
        };

        set({
          sesionJornada: {
            ...ses,
            estado: nuevoEstado,
            desayunoTomado:
              ses.desayunoTomado || nuevoEstado === 'PAUSA_DESAYUNO',
            almuerzoTomado:
              ses.almuerzoTomado || nuevoEstado === 'PAUSA_ALMUERZO',
            pausaActivaDesdeTs:
              nuevoEstado === 'PAUSA_DESAYUNO' ||
              nuevoEstado === 'PAUSA_ALMUERZO'
                ? now
                : undefined,
            tiempoPausasAcumuladoMs: ses.tiempoPausasAcumuladoMs + deltaPausa,
          },
          eventos: [evt, ...state.eventos].slice(0, 500),
        });
      },

      marcarNotificacionLeida: (id) => {
        const state = get();
        set({
          notificaciones: state.notificaciones.map((n) =>
            n.id === id ? { ...n, leida: true } : n
          ),
          toastActivo:
            state.toastActivo?.id === id ? null : state.toastActivo,
        });
      },

      marcarTodasNotificacionesLeidas: () => {
        const state = get();
        set({
          notificaciones: state.notificaciones.map((n) => ({
            ...n,
            leida: true,
          })),
          toastActivo: null,
        });
      },

      cerrarToast: () => set({ toastActivo: null }),

      navegarDesdeNotificacion: (notif) => {
        const state = get();
        set({
          vista: notif.vistaDestino,
          operadorId: notif.operadorDestinoId || state.operadorId,
          notificaciones: state.notificaciones.map((n) =>
            n.id === notif.id ? { ...n, leida: true } : n
          ),
          toastActivo: null,
        });
      },

      cambiarZonaOperador: (operadorId, zona) => {
        const now = Date.now();
        const state = get();
        const op = state.miembros.find((m) => m.id === operadorId);
        if (!op) return;

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: operadorId,
          categoria: 'UBICACION',
          zona,
          texto: `${op.nombre} se trasladó a ${ZONAS[zona].corto}`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'INFO_TINTA',
          titulo: `${op.nombre} cambió a ${ZONAS[zona].corto}`,
          mensaje: `Movimiento supervisado hacia ${ZONAS[zona].nombre} (${ZONAS[zona].nomenclatura}).`,
          destinatario: 'SUPERVISION',
          operadorDestinoId: operadorId,
          vistaDestino: 'TORRE',
          accionEtiqueta: 'Ver equipo',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          miembros: state.miembros.map((m) =>
            m.id === operadorId ? { ...m, zonaActual: zona } : m
          ),
          eventos: [evt, ...state.eventos].slice(0, 80),
          notificaciones: [notif, ...state.notificaciones].slice(0, 40),
          toastActivo: notif,
        });
      },

      crearTarea: (payload) => {
        const codigo = payload.codigoDocumentoFisico.trim();
        if (!codigo) {
          return {
            ok: false,
            error: 'Ingresá el código del documento físico (ej. Remito #522).',
          };
        }

        const now = Date.now();
        const state = get();
        const enCurso = Boolean(payload.iniciarAhora && payload.asignadoAIds.length > 0);
        const pallet =
          payload.nroPalletAsignado?.trim() ||
          `ROCH${String(120 + state.tareas.length).padStart(4, '0')}`;
        const ubic =
          payload.ubicacionAsignada?.trim() ||
          ZONAS[payload.zona].ubicaciones[0];

        const nueva: TareaOperativa = {
          id: `tar-${now}`,
          codigoDocumentoFisico: codigo,
          cliente: payload.cliente || 'Roche Diagnostics',
          titulo: payload.titulo.trim() || `${TIPOS[payload.tipo].corto} - ${codigo}`,
          tipo: payload.tipo,
          zona: payload.zona,
          prioridad: payload.prioridad,
          estado: enCurso ? 'EN_EJECUCION' : 'PENDIENTE',
          creadoPorId: state.liderId,
          asignadoAIds: payload.asignadoAIds,
          requierePackaging: payload.requierePackaging,
          estadoPackaging: payload.requierePackaging ? 'ESPERANDO_ROCHE' : 'NO_APLICA',
          checksFisicos: {
            papelVerificado: enCurso,
            nroPalletAsignado: pallet,
            ubicacionAsignada: ubic,
            sensoresColocados: false,
            cantidadCajasBultos: payload.cantidadCajasBultos ?? 0,
          },
          enlaceCarpetaNube: payload.enlaceCarpetaNube?.trim() || undefined,
          notasLiderazgo: payload.notasLiderazgo?.trim() || undefined,
          bloqueada: false,
          fechaCreacion: new Date(now).toISOString(),
          horaInicioReal: enCurso ? hhmm(now) : undefined,
          tiempoAcumuladoMinutos: enCurso ? 1 : 0,
          inicioTs: enCurso ? now : undefined,
          bloqueoTotalMs: 0,
          packagingTotalMs: 0,
          ultimaAccionTs: now,
        };

        const nuevasTareas = [nueva, ...state.tareas];
        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros.map((m) =>
            enCurso && payload.asignadoAIds.includes(m.id)
              ? { ...m, zonaActual: payload.zona }
              : m
          ),
          nuevasTareas
        );

        const nombresOp = payload.asignadoAIds
          .map((id) => state.miembros.find((m) => m.id === id)?.nombre)
          .filter(Boolean)
          .join(' + ');

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'ASIGNACION',
          zona: payload.zona,
          tareaId: nueva.id,
          texto: `Cargó ${nueva.codigoDocumentoFisico} (${pallet} - ${ubic})`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `Nuevo documento: ${codigo}`,
          mensaje: `${TIPOS[payload.tipo].corto} en ${ubic} - Pallet ${pallet}${
            nombresOp ? ` - Asignado a ${nombresOp}` : ''
          }.`,
          codigoDocumento: codigo,
          nroPallet: pallet,
          ubicacionWMS: ubic,
          destinatario: 'PISO',
          operadorDestinoId: payload.asignadoAIds[0],
          tareaId: nueva.id,
          vistaDestino: payload.asignadoAIds[0] ? 'PISO' : 'TORRE',
          accionEtiqueta: payload.asignadoAIds[0]
            ? `Abrir móvil de ${nombresOp}`
            : 'Ver en Supervisión',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos].slice(0, 80),
          notificaciones: [notif, ...state.notificaciones].slice(0, 40),
          toastActivo: notif,
        });

        return { ok: true };
      },

      iniciarTarea: (tareaId, operadorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const opId = operadorId || state.operadorId;
        const opNombre =
          state.miembros.find((m) => m.id === opId)?.nombre || 'Operador';
        const asignados =
          tarea.asignadoAIds.length === 0
            ? [opId]
            : tarea.asignadoAIds.includes(opId)
            ? tarea.asignadoAIds
            : [...tarea.asignadoAIds, opId];

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'EN_EJECUCION' as const,
                bloqueada: false,
                asignadoAIds: asignados,
                inicioTs: t.inicioTs ?? now,
                horaInicioReal: t.horaInicioReal ?? hhmm(now),
                ultimaAccionTs: now,
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros.map((m) =>
            asignados.includes(m.id) ? { ...m, zonaActual: tarea.zona } : m
          ),
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: opId,
          categoria: 'INICIO',
          zona: tarea.zona,
          tareaId: tarea.id,
          texto: `${opNombre} inició ${tarea.codigoDocumentoFisico} en ${ZONAS[tarea.zona].corto}`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'INFO_TINTA',
          titulo: `${opNombre} tomó ${tarea.codigoDocumentoFisico}`,
          mensaje: `En ejecución en ${ZONAS[tarea.zona].nombre} - ${
            tarea.checksFisicos.ubicacionAsignada || ''
          }.`,
          codigoDocumento: tarea.codigoDocumentoFisico,
          nroPallet: tarea.checksFisicos.nroPalletAsignado,
          ubicacionWMS: tarea.checksFisicos.ubicacionAsignada,
          destinatario: 'SUPERVISION',
          operadorDestinoId: opId,
          tareaId: tarea.id,
          vistaDestino: 'PISO',
          accionEtiqueta: 'Ver tarea activa',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos].slice(0, 80),
          notificaciones: [notif, ...state.notificaciones].slice(0, 40),
          toastActivo: notif,
        });
      },

      actualizarChecks: (tareaId, parcial, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const opId = actorId || state.operadorId;
        const nuevosChecks = { ...tarea.checksFisicos, ...parcial };

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: opId,
          categoria: 'CHECK',
          zona: tarea.zona,
          tareaId: tarea.id,
          texto: `Actualizó verificación física en ${tarea.codigoDocumentoFisico}`,
        };

        set({
          tareas: state.tareas.map((t) =>
            t.id === tareaId
              ? { ...t, checksFisicos: nuevosChecks, ultimaAccionTs: now }
              : t
          ),
          eventos: [evt, ...state.eventos].slice(0, 80),
        });
      },

      enviarAPackaging: (tareaId, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const opId = actorId || tarea.asignadoAIds[0] || state.operadorId;
        const pallet =
          tarea.checksFisicos.nroPalletAsignado ||
          `ROCH${String(110 + state.tareas.length).padStart(4, '0')}`;
        const ubic =
          tarea.checksFisicos.ubicacionAsignada || 'AMU-001-021-003';

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                tipo: 'UBICACION_PALLET' as const,
                zona: 'ZONA_PACKAGING' as const,
                estado: 'EN_EJECUCION' as const,
                requierePackaging: true,
                estadoPackaging: 'ETIQUETADO_EN_CURSO' as const,
                derivadoPorId: opId,
                bloqueada: false,
                packagingDesdeTs: now,
                ultimaAccionTs: now,
                checksFisicos: {
                  ...t.checksFisicos,
                  nroPalletAsignado: pallet,
                  ubicacionAsignada: ubic,
                },
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros.map((m) =>
            m.id === opId ? { ...m, zonaActual: 'ZONA_PACKAGING' } : m
          ),
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: opId,
          categoria: 'PACKAGING',
          zona: 'ZONA_PACKAGING',
          tareaId: tarea.id,
          texto: `Pasó ${tarea.codigoDocumentoFisico} a Packaging y Ubicación (${pallet})`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `Pase a Ubicación: ${tarea.codigoDocumentoFisico}`,
          mensaje: `Recepción verificó ${
            tarea.checksFisicos.cantidadCajasBultos || 1
          } bultos. Listo para ubicar pallet ${pallet} en ${ubic}.`,
          codigoDocumento: tarea.codigoDocumentoFisico,
          nroPallet: pallet,
          ubicacionWMS: ubic,
          destinatario: 'UBICACION',
          operadorDestinoId: opId,
          tareaId: tarea.id,
          vistaDestino: 'PACKAGING',
          accionEtiqueta: 'Ir a Packaging y Ubicación',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos].slice(0, 80),
          notificaciones: [notif, ...state.notificaciones].slice(0, 40),
          toastActivo: notif,
        });
      },

      avanzarEtapaTarea: (tareaId, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const transicion = siguienteEtapaOperativa(tarea.tipo);
        if (!transicion) return;

        if (transicion.siguienteTipo === 'UBICACION_PALLET') {
          state.enviarAPackaging(tareaId, actorId);
          return;
        }

        const opId = actorId || tarea.asignadoAIds[0] || state.operadorId;
        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                tipo: transicion.siguienteTipo,
                zona: transicion.siguienteZona,
                estado: 'EN_EJECUCION' as const,
                ultimaAccionTs: now,
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros.map((m) =>
            tarea.asignadoAIds.includes(m.id)
              ? { ...m, zonaActual: transicion.siguienteZona }
              : m
          ),
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: opId,
          categoria: 'UBICACION',
          zona: transicion.siguienteZona,
          tareaId: tarea.id,
          texto: `Avanzó ${tarea.codigoDocumentoFisico} a ${TIPOS[transicion.siguienteTipo].corto}`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `${tarea.codigoDocumentoFisico} pasó a ${TIPOS[transicion.siguienteTipo].corto}`,
          mensaje: transicion.descripcionPase,
          codigoDocumento: tarea.codigoDocumentoFisico,
          nroPallet: tarea.checksFisicos.nroPalletAsignado,
          ubicacionWMS: tarea.checksFisicos.ubicacionAsignada,
          destinatario: 'PISO',
          operadorDestinoId: opId,
          tareaId: tarea.id,
          vistaDestino: 'PISO',
          accionEtiqueta: 'Seguir etapa en móvil',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos].slice(0, 80),
          notificaciones: [notif, ...state.notificaciones].slice(0, 40),
          toastActivo: notif,
        });
      },

      recibirEnPackaging: (tareaId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'CUSTODIA_PACKAGING',
          zona: 'ZONA_PACKAGING',
          tareaId: tarea.id,
          texto: `Packaging recibió custodia física de ${tarea.codigoDocumentoFisico} (${tarea.checksFisicos.nroPalletAsignado || 'Pallet Roche'})`,
        };

        set({
          tareas: state.tareas.map((t) =>
            t.id === tareaId
              ? {
                  ...t,
                  estado: 'EN_PACKAGING',
                  estadoPackaging: 'ETIQUETADO_EN_CURSO',
                  packagingDesdeTs: t.packagingDesdeTs ?? now,
                  packagingRecibidoTs: now,
                  ultimaAccionTs: now,
                }
              : t
          ),
          eventos: [evt, ...state.eventos].slice(0, 500),
        });
      },

      devolverARocheDesdePackaging: (tareaId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const deltaMs = tarea.packagingDesdeTs ? now - tarea.packagingDesdeTs : 12 * 60_000;

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'CUSTODIA_PACKAGING',
          zona: 'ZONA_PACKAGING',
          tareaId: tarea.id,
          texto: `Packaging devolvió custodia etiquetada de ${tarea.codigoDocumentoFisico} al equipo Roche`,
        };

        set({
          tareas: state.tareas.map((t) =>
            t.id === tareaId
              ? {
                  ...t,
                  estado: 'EN_EJECUCION',
                  estadoPackaging: 'ETIQUETADO_LISTO',
                  packagingTotalMs: (t.packagingTotalMs || 0) + deltaMs,
                  packagingDesdeTs: undefined,
                  ultimaAccionTs: now,
                }
              : t
          ),
          eventos: [evt, ...state.eventos].slice(0, 500),
        });
      },

      reportarBloqueo: (tareaId, motivo, detalle, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const opId = actorId || state.operadorId;
        const opNombre =
          state.miembros.find((m) => m.id === opId)?.nombre || 'Operador';
        const detalleTexto = detalle?.trim() || MOTIVOS[motivo].ayuda;

        const nuevoBloqueo: RegistroBloqueo = {
          id: `blq-${now}`,
          tareaId,
          motivo,
          reportadoPorId: opId,
          desdeTs: now,
        };

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'BLOQUEADA' as const,
                bloqueada: true,
                motivoBloqueo: motivo,
                detalleBloqueo: detalleTexto,
                bloqueoDesdeTs: now,
                ultimaAccionTs: now,
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: opId,
          categoria: 'BLOQUEO',
          zona: tarea.zona,
          tareaId,
          texto: `Aviso en ${tarea.codigoDocumentoFisico}: ${MOTIVOS[motivo].etiqueta}`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'CRITICA_VINO',
          titulo: `🚨 Requiere atención de supervisión · ${tarea.codigoDocumentoFisico}`,
          mensaje: `${MOTIVOS[motivo].etiqueta}: ${detalleTexto} (Reportado por ${opNombre})`,
          codigoDocumento: tarea.codigoDocumentoFisico,
          nroPallet: tarea.checksFisicos.nroPalletAsignado,
          ubicacionWMS: tarea.checksFisicos.ubicacionAsignada,
          destinatario: 'SUPERVISION',
          operadorDestinoId: opId,
          tareaId: tarea.id,
          vistaDestino: 'TORRE',
          accionEtiqueta: 'Resolver en Supervisión',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          bloqueos: [nuevoBloqueo, ...state.bloqueos],
          eventos: [evt, ...state.eventos].slice(0, 80),
          notificaciones: [notif, ...state.notificaciones].slice(0, 40),
          toastActivo: notif,
        });
      },

      destrabarTarea: (tareaId, nota, nuevoOperadorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const liderNombre =
          state.miembros.find((m) => m.id === state.liderId)?.nombre ||
          'Supervisión';
        const deltaMs = tarea.bloqueoDesdeTs ? now - tarea.bloqueoDesdeTs : 4 * 60_000;
        const asignados = nuevoOperadorId ? [nuevoOperadorId] : tarea.asignadoAIds;
        const notaLimpia = nota?.trim();

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'EN_EJECUCION' as const,
                bloqueada: false,
                motivoBloqueo: undefined,
                detalleBloqueo: undefined,
                bloqueoDesdeTs: undefined,
                bloqueoTotalMs: (t.bloqueoTotalMs || 0) + deltaMs,
                asignadoAIds: asignados,
                respuestaSupervision: notaLimpia || `Resuelto por ${liderNombre}`,
                resueltaPorId: state.liderId,
                notasLiderazgo: notaLimpia ? notaLimpia : t.notasLiderazgo,
                ultimaAccionTs: now,
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'DESBLOQUEO',
          zona: tarea.zona,
          tareaId,
          texto: `${liderNombre} destrabó ${tarea.codigoDocumentoFisico}${notaLimpia ? ` - ${notaLimpia}` : ''}`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `✅ Respuesta de supervisión · ${tarea.codigoDocumentoFisico}`,
          mensaje:
            notaLimpia ||
            `Ajuste confirmado por ${liderNombre}. El equipo puede continuar la tarea en el piso.`,
          codigoDocumento: tarea.codigoDocumentoFisico,
          nroPallet: tarea.checksFisicos.nroPalletAsignado,
          ubicacionWMS: tarea.checksFisicos.ubicacionAsignada,
          destinatario: 'PISO',
          operadorDestinoId: asignados[0],
          tareaId: tarea.id,
          vistaDestino: 'PISO',
          accionEtiqueta: 'Continuar en móvil',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          bloqueos: state.bloqueos.map((b) =>
            b.tareaId === tareaId && !b.hastaTs
              ? { ...b, hastaTs: now, resueltoPorId: state.liderId }
              : b
          ),
          eventos: [evt, ...state.eventos].slice(0, 500),
          notificaciones: [notif, ...state.notificaciones].slice(0, 120),
          toastActivo: notif,
        });
      },

      asignarOperadores: (tareaId, operadorIds, zona) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const zonaFinal = zona ?? tarea.zona;
        const coordNombre =
          state.miembros.find((m) => m.id === state.liderId)?.nombre ||
          'Supervisión';

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                asignadoAIds: operadorIds,
                asignadaPorId: state.liderId,
                zona: zonaFinal,
                ultimaAccionTs: now,
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros.map((m) =>
            operadorIds.includes(m.id) ? { ...m, zonaActual: zonaFinal } : m
          ),
          nuevasTareas
        );

        const nombresOp = operadorIds
          .map((id) => state.miembros.find((m) => m.id === id)?.nombre)
          .filter(Boolean)
          .join(' + ');

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: state.liderId,
          categoria: 'ASIGNACION',
          zona: zonaFinal,
          tareaId,
          texto: `${coordNombre} asignó ${tarea.codigoDocumentoFisico} a ${nombresOp || 'Sin asignar'}`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'INFO_TINTA',
          titulo: `Asignación (${coordNombre}): ${tarea.codigoDocumentoFisico}`,
          mensaje: `${nombresOp || 'Sin operador'} asignado en ${
            ZONAS[zonaFinal].nombre
          } (${tarea.checksFisicos.ubicacionAsignada || 'WMS'}).`,
          codigoDocumento: tarea.codigoDocumentoFisico,
          nroPallet: tarea.checksFisicos.nroPalletAsignado,
          ubicacionWMS: tarea.checksFisicos.ubicacionAsignada,
          destinatario: 'PISO',
          operadorDestinoId: operadorIds[0],
          tareaId: tarea.id,
          vistaDestino: 'PISO',
          accionEtiqueta: 'Ver en móvil',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos].slice(0, 500),
          notificaciones: [notif, ...state.notificaciones].slice(0, 120),
          toastActivo: notif,
        });
      },

      guardarEnAcopio: (tareaId, destino, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const opId = actorId || state.operadorId;
        const opNombre =
          state.miembros.find((m) => m.id === opId)?.nombre || 'Operador';
        const clienteNombre = tarea.cliente || 'Bioanálisis';
        const destinoFinal = destino || `Pulmón Despacho - ${clienteNombre}`;

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'EN_ACOPIO' as const,
                guardadoEnAcopio: true,
                destinoAcopio: destinoFinal,
                zona: 'DESPACHO_OUTBOUND' as const,
                ultimaAccionTs: now,
              }
            : t
        );

        // Al pasar a acopio, se desocupa al operador para que pueda tomar otra tarea
        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: opId,
          categoria: 'ACOPIO',
          zona: 'DESPACHO_OUTBOUND',
          tareaId: tarea.id,
          texto: `Guardó ${tarea.codigoDocumentoFisico} en ${destinoFinal} para posterior despacho`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `📦 ${tarea.codigoDocumentoFisico} guardado en acopio`,
          mensaje: `${opNombre} preparó y guardó ${tarea.codigoDocumentoFisico} (${tarea.checksFisicos.cantidadCajasBultos || 1} bultos para ${clienteNombre}). Queda en espera de chofer.`,
          codigoDocumento: tarea.codigoDocumentoFisico,
          nroPallet: tarea.checksFisicos.nroPalletAsignado,
          ubicacionWMS: tarea.checksFisicos.ubicacionAsignada,
          destinatario: 'SUPERVISION',
          operadorDestinoId: opId,
          tareaId: tarea.id,
          vistaDestino: 'TORRE',
          accionEtiqueta: 'Ver en tablero',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos].slice(0, 80),
          notificaciones: [notif, ...state.notificaciones].slice(0, 40),
          toastActivo: notif,
        });
      },

      liberarDespachoAcopio: (tareaId, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return;

        const opId = actorId || state.operadorId;
        const actorNombre =
          state.miembros.find((m) => m.id === opId)?.nombre || 'Equipo';

        const mins = tarea.inicioTs
          ? Math.max(1, Math.round((now - tarea.inicioTs) / 60_000))
          : Math.max(15, tarea.tiempoAcumuladoMinutos || 15);

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'COMPLETADA' as const,
                guardadoEnAcopio: false,
                bloqueada: false,
                finTs: now,
                horaFinReal: hhmm(now),
                tiempoAcumuladoMinutos: mins,
                ultimaAccionTs: now,
              }
            : t
        );

        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: opId,
          categoria: 'DESPACHO_ACOPIO',
          zona: 'DESPACHO_OUTBOUND',
          tareaId: tarea.id,
          texto: `Liberó y entregó a transportista ${tarea.codigoDocumentoFisico} (${tarea.cliente || 'Bioanálisis'})`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `🚚 Despachado: ${tarea.codigoDocumentoFisico}`,
          mensaje: `${actorNombre} entregó a chofer los bultos de ${tarea.codigoDocumentoFisico} (${tarea.cliente || 'Bioanálisis'}).`,
          codigoDocumento: tarea.codigoDocumentoFisico,
          destinatario: 'TODOS',
          tareaId: tarea.id,
          vistaDestino: 'TORRE',
          accionEtiqueta: 'Ver en tablero',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos].slice(0, 80),
          notificaciones: [notif, ...state.notificaciones].slice(0, 40),
          toastActivo: notif,
        });
      },

      completarTarea: (tareaId, actorId) => {
        const now = Date.now();
        const state = get();
        const tarea = state.tareas.find((t) => t.id === tareaId);
        if (!tarea) return { ok: false, error: 'Tarea no encontrada.' };

        const validacion = validarCierreTarea(tarea);
        if (!validacion.listo) {
          return {
            ok: false,
            error: validacion.faltantes[0] || 'Faltan pasos por confirmar.',
          };
        }

        const opId = actorId || state.operadorId;
        const opNombre =
          state.miembros.find((m) => m.id === opId)?.nombre || 'Equipo';
        const mins = tarea.inicioTs
          ? Math.max(1, Math.round((now - tarea.inicioTs) / 60_000))
          : Math.max(12, tarea.tiempoAcumuladoMinutos || 15);

        const nuevasTareas = state.tareas.map((t) =>
          t.id === tareaId
            ? {
                ...t,
                estado: 'COMPLETADA' as const,
                bloqueada: false,
                motivoBloqueo: undefined,
                detalleBloqueo: undefined,
                finTs: now,
                horaFinReal: hhmm(now),
                tiempoAcumuladoMinutos: mins,
                ultimaAccionTs: now,
              }
            : t
        );

        // Sincronización intrínseca: libera automáticamente al operador si no tiene otra tarea activa
        const miembrosActualizados = sincronizarEquiposConTareas(
          state.miembros,
          nuevasTareas
        );

        const evt: EventoTelemetria = {
          id: `ev-${now}`,
          ts: now,
          actorId: opId,
          categoria: 'CIERRE',
          zona: tarea.zona,
          tareaId: tarea.id,
          texto: `Cerró ${tarea.codigoDocumentoFisico} con firma en papel (${
            tarea.checksFisicos.cantidadCajasBultos || 1
          } bultos)`,
        };

        const notif: NotificacionOperativa = {
          id: `notif-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: `✓ ${tarea.codigoDocumentoFisico} completado`,
          mensaje: `${opNombre} cerró ${tarea.codigoDocumentoFisico} (${
            tarea.checksFisicos.cantidadCajasBultos || 1
          } bultos - ${tarea.checksFisicos.nroPalletAsignado || 'ROCH'} - ${
            tarea.checksFisicos.ubicacionAsignada || 'WMS'
          }) en ${mins} min.`,
          codigoDocumento: tarea.codigoDocumentoFisico,
          nroPallet: tarea.checksFisicos.nroPalletAsignado,
          ubicacionWMS: tarea.checksFisicos.ubicacionAsignada,
          destinatario: 'SUPERVISION',
          operadorDestinoId: opId,
          tareaId: tarea.id,
          vistaDestino: 'DATOS',
          accionEtiqueta: 'Ver rendimiento',
          leida: false,
        };

        dispararNotificacionDispositivo(notif);

        set({
          tareas: nuevasTareas,
          miembros: miembrosActualizados,
          eventos: [evt, ...state.eventos].slice(0, 80),
          notificaciones: [notif, ...state.notificaciones].slice(0, 40),
          toastActivo: notif,
        });

        return { ok: true };
      },

      adelantarReloj: (minutos = 5) => {
        const delta = minutos * 60_000;
        const state = get();
        set({
          tareas: state.tareas.map((t) => ({
            ...t,
            inicioTs: t.inicioTs ? t.inicioTs - delta : undefined,
            bloqueoDesdeTs: t.bloqueoDesdeTs ? t.bloqueoDesdeTs - delta : undefined,
            packagingDesdeTs: t.packagingDesdeTs ? t.packagingDesdeTs - delta : undefined,
          })),
          bloqueos: state.bloqueos.map((b) => ({
            ...b,
            desdeTs: b.desdeTs - delta,
            hastaTs: b.hastaTs ? b.hastaTs - delta : undefined,
          })),
        });
      },

      dispararNotificacionPrueba: async () => {
        const now = Date.now();
        const notifPrueba: NotificacionOperativa = {
          id: `test-${now}`,
          ts: now,
          nivel: 'OPERATIVA_OLIVA',
          titulo: 'Sitto Ops • Aviso de Dispositivo',
          mensaje: '¡Panel activo! Recibirás avisos de supervisión, designación de tareas y desvíos aquí.',
          destinatario: 'TODOS',
          vistaDestino: get().vista,
          accionEtiqueta: 'Entendido',
          leida: false,
        };
        const ok = await dispararNotificacionDispositivo(notifPrueba);
        set((state) => ({
          notificaciones: [notifPrueba, ...state.notificaciones].slice(0, 40),
          toastActivo: notifPrueba,
        }));
        return ok;
      },

      resetearDemo: () => {
        const fresh = crearSeed(Date.now());
        set({
          vista: 'TORRE',
          liderId: 'usr-manila',
          operadorId: 'usr-bruno',
          sesionJornada: crearSesionJornadaInicial(Date.now()),
          miembros: sincronizarEquiposConTareas(
            fresh.miembros,
            fresh.tareas,
            true
          ),
          tareas: fresh.tareas,
          bloqueos: fresh.bloqueos,
          eventos: fresh.eventos,
          notificaciones: fresh.notificaciones,
          toastActivo: null,
        });
      },
    }),
    {
      name: 'sitto-ops-bento-v8',
      storage: createJSONStorage(() => localStorage),
    }
  )
);
