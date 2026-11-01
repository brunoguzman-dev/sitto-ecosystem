'use client';

import React, { useState } from 'react';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { SittoCelda } from '@/components/brand/SittoLogo';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  MOTIVOS,
  ORDEN_ZONAS,
  TIPOS,
  ZONAS,
} from '@/data/sitto-catalog';
import {
  minutosBloqueoActivo,
  minutosTarea,
  siguienteEtapaOperativa,
  tareaActivaDeOperador,
} from '@/lib/ops-logic';
import { TareaOperativa, ZonaId } from '@/types/sitto-ops';
import { PlanoAlmacenView } from '@/components/PlanoAlmacenView';

interface TorreControlViewProps {
  onOpenNuevaTarea: () => void;
}

const SUGERENCIAS_DESTRABE: Record<string, string[]> = {
  FALTA_SENSOR: [
    'Sensor de contingencia #042 asignado',
    'Despacho autorizado con termo-registrador externo',
  ],
  DIFERENCIA_FISICA_PAPEL: [
    'Proceder con conteo físico y asentar en remito',
    'Conteo presencial validado por Liz',
  ],
  ESPERANDO_PACKAGING: [
    'Prioridad alta asignada en cola de rotulado',
    'Pase directo a pulmón de despacho',
  ],
  FALTA_CAJA_INSUMO: [
    'Tomar caja de estantería de reserva',
    'Reponer insumo desde depósito central',
  ],
  CONSULTA_LIDER: [
    'Aprobado según protocolo estándar Roche',
    'Consultado y validado con Manila',
  ],
};

type SubVistaSupervision = 'TABLERO_TAREAS' | 'EQUIPO_ZONAS' | 'PLANO_GUIA';

type FiltroProceso =
  | 'TODAS'
  | 'RECEPCION'
  | 'UBICACION'
  | 'PICKING'
  | 'DESPACHO';

export function TorreControlView({ onOpenNuevaTarea }: TorreControlViewProps) {
  const {
    liderId,
    miembros,
    tareas,
    iniciarTarea,
    avanzarEtapaTarea,
    completarTarea,
    destrabarTarea,
    liberarDespachoAcopio,
    asignarOperadores,
    cambiarZonaOperador,
    irATerminalOperador,
  } = useSittoOpsStore();

  const [subVista, setSubVista] = useState<SubVistaSupervision>('TABLERO_TAREAS');
  const [filtroProceso, setFiltroProceso] = useState<FiltroProceso>('TODAS');
  const [zonaSeleccionada, setZonaSeleccionada] = useState<ZonaId | 'TODAS'>('TODAS');
  const [busqueda, setBusqueda] = useState('');
  const [filtroSoloBloqueadas, setFiltroSoloBloqueadas] = useState(false);
  const [reasignandoId, setReasignandoId] = useState<string | null>(null);
  const [notaDestrabe, setNotaDestrabe] = useState<Record<string, string>>({});

  const lider = miembros.find((m) => m.id === liderId) ?? miembros[0];
  const operadores = miembros.filter((m) => m.rol === 'OPERADOR_ROCHE');

  // Filtrado limpio por proceso y búsqueda
  const tareasFiltradas = tareas.filter((t) => {
    if (filtroSoloBloqueadas && t.estado !== 'BLOQUEADA') {
      return false;
    }

    if (filtroProceso === 'RECEPCION') {
      if (t.tipo !== 'INBOUND_RECEPCION' && t.tipo !== 'SEPARACION_LEGAJO')
        return false;
    } else if (filtroProceso === 'UBICACION') {
      if (t.tipo !== 'UBICACION_PALLET' && t.tipo !== 'ETIQUETADO_PACKAGING')
        return false;
    } else if (filtroProceso === 'PICKING') {
      if (t.tipo !== 'PICKING_LISTADO') return false;
    } else if (filtroProceso === 'DESPACHO') {
      if (t.tipo !== 'CAJAS_Y_SENSORES' && t.tipo !== 'OUTBOUND_DESPACHO')
        return false;
    }

    if (busqueda.trim()) {
      const q = busqueda.toLowerCase();
      const nombresOp = t.asignadoAIds
        .map((id) => miembros.find((m) => m.id === id)?.nombre || '')
        .join(' ')
        .toLowerCase();
      if (
        !t.codigoDocumentoFisico.toLowerCase().includes(q) &&
        !t.titulo.toLowerCase().includes(q) &&
        !nombresOp.includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  // Columnas estilo Jira / Kanban
  const colPorIniciar = tareasFiltradas.filter((t) => t.estado === 'PENDIENTE');
  const colEnCurso = tareasFiltradas.filter(
    (t) => t.estado === 'EN_EJECUCION' || t.estado === 'EN_PACKAGING'
  );
  const colAcopioYAviso = tareasFiltradas.filter(
    (t) => t.estado === 'BLOQUEADA' || t.estado === 'EN_ACOPIO'
  );
  const colCompletadas = tareasFiltradas.filter((t) => t.estado === 'COMPLETADA');

  const totalDia = tareas.length;
  const totalCompletadas = tareas.filter((t) => t.estado === 'COMPLETADA').length;
  const pctCompletado =
    totalDia > 0 ? Math.round((totalCompletadas / totalDia) * 100) : 0;

  const operadoresActivosCount = operadores.filter((op) =>
    Boolean(tareaActivaDeOperador(op.id, tareas))
  ).length;
  const operadoresLibresCount = operadores.length - operadoresActivosCount;

  const toggleOperadorEnTarea = (
    tareaId: string,
    opId: string,
    actuales: string[]
  ) => {
    const nuevos = actuales.includes(opId)
      ? actuales.filter((x) => x !== opId)
      : [...actuales, opId];
    asignarOperadores(tareaId, nuevos);
  };

  const renderTarjetaJira = (t: TareaOperativa) => {
    const ops = t.asignadoAIds
      .map((id) => miembros.find((m) => m.id === id))
      .filter(Boolean);
    const mins = minutosTarea(t);
    const reasignando = reasignandoId === t.id;
    const infoTipo = TIPOS[t.tipo];
    const esBloqueada = t.estado === 'BLOQUEADA';
    const esEnAcopio = t.estado === 'EN_ACOPIO';
    const esCompletada = t.estado === 'COMPLETADA';

    return (
      <article
        key={t.id}
        className={`rounded-[14px] p-4 sm:p-5 space-y-3.5 transition-colors overflow-hidden ${
          esBloqueada
            ? 'bg-white border-2 border-vino shadow-2xs'
            : 'bg-white border border-[#E4E2DD] hover:border-[#CFCBC2] shadow-2xs'
        }`}
      >
        {/* Cabecera del Ticket: Documento limpio sin estado redundante */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-[13px] sm:text-[14px] font-bold text-tinta tracking-tight truncate">
              {t.codigoDocumentoFisico}
            </h4>
          </div>

          {/* Solo mostramos telemetría temporal o alerta, con alto contraste y sin repetir el estado que ya indica la columna */}
          {esBloqueada ? (
            <span className="px-2 py-0.5 rounded-[5px] text-[10px] font-bold tabular-nums shrink-0 bg-[#0E1210] text-[#FF5C5C] border border-[#7A1C1C]">
              Necesita ayuda ({minutosBloqueoActivo(t)} min)
            </span>
          ) : esEnAcopio ? (
            <span className="px-2 py-0.5 rounded-[5px] text-[10px] font-semibold tabular-nums shrink-0 bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]">
              Acopio
            </span>
          ) : t.estado === 'EN_EJECUCION' ? (
            <span className="px-2 py-0.5 rounded-[5px] text-[10px] font-bold tabular-nums shrink-0 bg-[#0E1210] text-[#B4D927] border border-[#1F2421]">
              En curso ({mins} min)
            </span>
          ) : esCompletada ? (
            <span className="px-2 py-0.5 rounded-[5px] text-[10px] font-bold tabular-nums shrink-0 bg-[#0E1210] text-[#B4D927] border border-[#1F2421]">
              Terminada
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-[5px] text-[10px] font-semibold tabular-nums shrink-0 bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]">
              Por iniciar
            </span>
          )}
        </div>

        {/* Proceso y Descripción */}
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#3B4D1F]">
            <SittoIcon name={infoTipo.icono} className="w-3.5 h-3.5 text-[#6E8B14]" />
            <span className="font-semibold">{infoTipo.corto}</span>
            {t.cliente && t.cliente !== 'Roche Diagnostics' && (
              <span className="text-stone-500 font-normal">/ {t.cliente}</span>
            )}
          </div>
          <p className="text-[13px] font-normal text-tinta leading-snug">
            {t.titulo.replace(/^(Roche Diagnostics|Cuenta ATL Farma)\s*[-·]\s*/i, '')}
          </p>
        </div>

        {/* Estado de conteo físico si aplica */}
        <div className="flex items-center justify-between text-[11px] text-stone-600 pt-2.5 border-t border-[#E4E2DD]">
          <span className="inline-flex items-center gap-1 font-medium">
            {t.checksFisicos.papelVerificado ? (
              <span className="inline-flex items-center gap-1 text-[#1F7A4C] font-semibold">
                <SittoIcon name="confirmar" className="w-3 h-3 text-[#1F7A4C]" />
                <span>Papel confirmado</span>
              </span>
            ) : (
              <span className="text-stone-500 font-medium">Sin iniciar</span>
            )}
          </span>
          <span className="font-semibold text-tinta tabular-nums">
            {t.checksFisicos.cantidadCajasBultos
              ? `${t.checksFisicos.cantidadCajasBultos} bultos`
              : 'Sin conteo'}
          </span>
        </div>

        {/* Si tiene un problema o desvío, mostrar aviso de ayuda con 1-Tap Auto-Destrabe optimizado */}
        {esBloqueada && (
          <div className="p-3 rounded-[12px] bg-[#FEF3F2] border border-[#FDA29B] space-y-2.5 shadow-2xs overflow-hidden">
            <div className="flex items-center justify-between gap-1.5 pb-1 border-b border-[#FDA29B]/40 min-w-0">
              <div className="flex items-center gap-1.5 text-[#B42318] text-[11px] font-bold min-w-0 flex-1">
                <SittoIcon name="alerta" className="w-3.5 h-3.5 text-[#B42318] shrink-0" />
                <span
                  className="truncate"
                  title={t.motivoBloqueo ? MOTIVOS[t.motivoBloqueo].etiqueta : 'Bloqueo Reportado'}
                >
                  {t.motivoBloqueo
                    ? MOTIVOS[t.motivoBloqueo].etiqueta
                    : 'Bloqueo Reportado'}
                </span>
              </div>
              <span className="text-[9px] font-bold text-[#B42318] uppercase tracking-wider px-1.5 py-0.5 rounded-[4px] bg-[#FEE4E2] border border-[#FDA29B] shrink-0 whitespace-nowrap">
                1-Tap
              </span>
            </div>

            {/* Mensaje de observación con contenedor blanco para máxima legibilidad y contraste */}
            <div className="bg-white rounded-[8px] p-2.5 border border-[#FDA29B]/70 border-l-[3px] border-l-[#B42318] shadow-2xs">
              <p className="text-[12px] font-medium text-tinta leading-relaxed break-words">
                {t.detalleBloqueo || 'Revisar diferencias de mercadería física vs. papel.'}
              </p>
            </div>

            {/* Chips de resolución operativa preestablecida (Poka-Yoke de supervisión) */}
            <div className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                Solución rápida recomendada:
              </span>
              <div className="space-y-1.5">
                {(
                  SUGERENCIAS_DESTRABE[t.motivoBloqueo || 'CONSULTA_LIDER'] ||
                  SUGERENCIAS_DESTRABE.CONSULTA_LIDER
                ).map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => destrabarTarea(t.id, sug)}
                    className="w-full text-left px-2.5 py-1.5 rounded-[6px] bg-white hover:bg-[#FEE4E2] border border-[#FDA29B] text-[11px] font-semibold text-[#B42318] transition-colors cursor-pointer flex items-start gap-1.5 shadow-2xs group leading-tight"
                    title={`Aplicar: ${sug}`}
                  >
                    <span className="text-[#B42318] font-bold shrink-0 mt-0.5">✓</span>
                    <span className="break-words line-clamp-2 text-stone-800 group-hover:text-[#B42318] flex-1">
                      {sug}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-0.5">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                <input
                  type="text"
                  value={notaDestrabe[t.id] ?? ''}
                  onChange={(e) =>
                    setNotaDestrabe((p) => ({ ...p, [t.id]: e.target.value }))
                  }
                  placeholder="Escribir indicación..."
                  className="min-w-0 flex-1 min-h-[32px] px-2.5 rounded-[6px] bg-white border border-[#E4E2DD] text-[11px] text-tinta placeholder:text-stone-400 focus:outline-none focus:border-[#B42318]"
                />
                <button
                  type="button"
                  onClick={() =>
                    destrabarTarea(
                      t.id,
                      notaDestrabe[t.id] || 'Revisado y resuelto por supervisión'
                    )
                  }
                  className="min-h-[32px] px-3 rounded-[6px] bg-[#B42318] hover:bg-[#911d13] text-white text-[11px] font-bold cursor-pointer inline-flex items-center justify-center gap-1 transition-colors shrink-0 shadow-2xs whitespace-nowrap"
                >
                  <SittoIcon name="confirmar" className="w-3 h-3 text-white" />
                  <span>Destrabar</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pie de tarjeta: Responsable + Acción 1-Clic */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => setReasignandoId(reasignando ? null : t.id)}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[7px] bg-[#EFECE6] border border-[#E4E2DD] hover:border-[#CFCBC2] text-[11px] font-semibold text-tinta cursor-pointer min-w-0"
            title="Cambiar persona asignada"
          >
            <span className="w-5 h-5 rounded-[5px] bg-[#0E1210] text-white text-[9px] font-bold flex items-center justify-center shrink-0">
              {ops[0]?.iniciales || '+'}
            </span>
            <span className="truncate">
              {ops.length > 0
                ? ops.map((o) => o!.nombre).join(' + ')
                : 'Asignar persona'}
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {t.estado === 'PENDIENTE' && (
              <button
                type="button"
                onClick={() =>
                  iniciarTarea(t.id, t.asignadoAIds[0] || 'usr-bruno')
                }
                className="min-h-[30px] px-3 py-1 rounded-[7px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11px] font-semibold cursor-pointer transition-colors"
              >
                Comenzar
              </button>
            )}

            {t.estado === 'EN_EJECUCION' && siguienteEtapaOperativa(t.tipo) && (
              <button
                type="button"
                onClick={() => avanzarEtapaTarea(t.id)}
                className="min-h-[30px] px-2.5 py-1 rounded-[7px] bg-[#243016] hover:bg-[#0E1210] text-white text-[11px] font-semibold cursor-pointer"
                title={siguienteEtapaOperativa(t.tipo)!.etiquetaAccion}
              >
                Siguiente paso
              </button>
            )}

            {t.estado === 'EN_ACOPIO' && (
              <button
                type="button"
                onClick={() => liberarDespachoAcopio(t.id, lider.id)}
                className="min-h-[30px] px-2.5 py-1 rounded-[7px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                title="Entregar al chofer"
              >
                <SittoIcon name="camion" className="w-3 h-3 text-white" />
                <span>Entregar</span>
              </button>
            )}

            {t.estado === 'EN_EJECUCION' && (
              <button
                type="button"
                onClick={() => completarTarea(t.id)}
                className="min-h-[30px] px-2.5 py-1 rounded-[7px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
              >
                <SittoIcon name="confirmar" className="w-3 h-3" />
                <span>Terminar</span>
              </button>
            )}
          </div>
        </div>

        {/* Selector rápido de operador si se hizo clic en el responsable */}
        {reasignando && (
          <div className="p-2.5 rounded-[10px] bg-[#EFECE6] border border-[#E4E2DD] space-y-2">
            <span className="eyebrow text-stone-600 block">
              ASIGNAR A UNA PERSONA
            </span>
            <div className="flex flex-wrap gap-1">
              {operadores.map((op) => {
                const activo = t.asignadoAIds.includes(op.id);
                return (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() =>
                      toggleOperadorEnTarea(t.id, op.id, t.asignadoAIds)
                    }
                    className={`px-2 py-1 rounded-[6px] text-[11px] font-semibold cursor-pointer border ${
                      activo
                        ? 'bg-[#0E1210] text-white border-[#0E1210]'
                        : 'bg-white text-tinta border-[#E4E2DD] hover:border-[#CFCBC2]'
                    }`}
                  >
                    {op.nombre}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* ====================================================================
          CABECERA DE ESPACIO DE TRABAJO (SaaS Moderno: Título + CTA Directo)
         ==================================================================== */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-1">
        <div className="space-y-1.5">
          <h1 className="text-[24px] sm:text-[28px] font-bold text-tinta tracking-[-0.03em] leading-tight">
            Tablero de Tareas y Equipo
          </h1>
          <p className="text-[13px] text-stone-600">
            Seguimiento simple y en tiempo real de tareas, ubicaciones y personas de tu equipo.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={onOpenNuevaTarea}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-2xs"
          >
            <SittoIcon name="mas" className="w-3.5 h-3.5" />
            <span>Nueva tarea</span>
          </button>
        </div>
      </header>

      {/* ====================================================================
          FILA SUPERIOR BENTO GRID: 3 MÓDULOS DE ALTA DENSIDAD OPERATIVA
         ==================================================================== */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4 sm:gap-5">
        {/* Celda Bento 1: Hero Oscuro de Avance del Turno (#0E1210 Stone 950) (5 columnas) */}
        <div className="md:col-span-2 xl:col-span-5 rounded-card bg-[#0E1210] text-white border border-[#1F2421] p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow text-[#B4D927]">AVANCE DE TAREAS</span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#1F2421] border border-[#353734] text-[10px] sm:text-[11px] font-sans font-semibold text-stone-300 tabular-nums whitespace-nowrap shrink-0">
              {totalCompletadas} de {totalDia} terminadas
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline gap-2">
              <span className="text-[36px] font-bold tracking-[-0.04em] leading-none text-white tabular-nums">
                {pctCompletado}%
              </span>
              <span className="text-[12px] text-stone-300 font-medium">
                del día completado
              </span>
            </div>

            <div className="w-full h-2 rounded-full bg-[#1F2421] overflow-hidden">
              <div
                className="h-full bg-[#B4D927] rounded-full transition-all"
                style={{ width: `${pctCompletado}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#1F2421]">
            <div className="p-2 rounded-[8px] bg-[#1F2421] border border-[#353734]">
              <span className="text-[10px] text-stone-400 block">En curso</span>
              <span className="text-[15px] font-bold text-[#B4D927] tabular-nums">
                {colEnCurso.length}
              </span>
            </div>
            <div className="p-2 rounded-[8px] bg-[#1F2421] border border-[#353734]">
              <span className="text-[10px] text-stone-400 block">Por hacer</span>
              <span className="text-[15px] font-bold text-white tabular-nums">
                {colPorIniciar.length}
              </span>
            </div>
            <div className="p-2 rounded-[8px] bg-[#1F2421] border border-[#353734]">
              <span className="text-[10px] text-stone-400 block">En espera</span>
              <span className="text-[15px] font-bold text-[#ECF4CE] tabular-nums">
                {colAcopioYAviso.length}
              </span>
            </div>
          </div>
        </div>

        {/* Celda Bento 2: Despliegue de Operadores en Piso (4 columnas) */}
        <div className="xl:col-span-4 rounded-card bg-white border border-[#E4E2DD] p-4 sm:p-5 flex flex-col justify-between gap-3 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow text-stone-500">PERSONAS Y LUGARES</span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-stone-700 text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0">
              {operadoresActivosCount} de {operadores.length} trabajando
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 my-auto">
            {operadores.slice(0, 4).map((op) => {
              const tActiva = tareaActivaDeOperador(op.id, tareas);
              return (
                <div
                  key={op.id}
                  className="p-2 rounded-[8px] bg-[#EFECE6] border border-[#E4E2DD] flex items-center gap-2 min-w-0"
                >
                  <span className="w-6 h-6 rounded-[5px] bg-[#0E1210] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                    {op.iniciales}
                  </span>
                  <div className="min-w-0 leading-tight">
                    <span className="text-[12px] font-semibold text-tinta block truncate">
                      {op.nombre}
                    </span>
                    <span className="text-[10px] text-stone-500 block truncate mt-0.5">
                      {tActiva ? tActiva.codigoDocumentoFisico : ZONAS[op.zonaActual].corto}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-[#E4E2DD] flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-stone-700 text-[11px] font-semibold">
              {operadoresLibresCount} disponibles
            </span>
            <button
              type="button"
              onClick={() => setSubVista('EQUIPO_ZONAS')}
              className="text-[11px] font-semibold text-[#556D10] hover:underline cursor-pointer"
            >
              Ver equipo y lugares &rarr;
            </button>
          </div>
        </div>

        {/* Celda Bento 3: Avisos y Acopio Operativo (3 columnas) */}
        <div className="xl:col-span-3 rounded-card bg-white border border-[#E4E2DD] p-4 sm:p-5 flex flex-col justify-between gap-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="eyebrow text-stone-500">ESTADO Y ALERTAS</span>
            <SittoIcon
              name="alerta"
              className={`w-4 h-4 ${
                tareas.some((t) => t.estado === 'BLOQUEADA')
                  ? 'text-vino'
                  : 'text-stone-400'
              }`}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[32px] font-bold tracking-[-0.035em] leading-none text-tinta tabular-nums">
                {colAcopioYAviso.length}
              </span>
              <span className="text-[12px] font-medium text-stone-500">
                tareas con atención
              </span>
            </div>
            <p className="text-[11px] text-stone-600 leading-snug">
              {tareas.filter((t) => t.estado === 'BLOQUEADA').length > 0
                ? `${tareas.filter((t) => t.estado === 'BLOQUEADA').length} tarea requiere ayuda o revisión`
                : 'Todo el equipo trabajando al día'}
            </p>
          </div>

          <div className="pt-2 border-t border-[#E4E2DD]">
            {tareas.some((t) => t.estado === 'BLOQUEADA') ? (
              <button
                type="button"
                onClick={() => {
                  setFiltroSoloBloqueadas((prev) => !prev);
                  setSubVista('TABLERO_TAREAS');
                }}
                className={`w-full inline-flex items-center justify-between gap-1.5 px-3 py-1.5 rounded-[10px] border text-[12px] font-bold shadow-2xs transition-colors cursor-pointer ${
                  filtroSoloBloqueadas
                    ? 'bg-[#B42318] border-[#B42318] text-white'
                    : 'bg-[#FEE4E2] border-[#FDA29B] text-[#B42318] hover:bg-[#FECDCA]'
                }`}
                title="Hacé clic para filtrar solo tareas que requieren atención"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <SittoIcon
                    name="alerta"
                    className={`w-3.5 h-3.5 shrink-0 ${
                      filtroSoloBloqueadas ? 'text-white' : 'text-[#B42318]'
                    }`}
                  />
                  <span className="truncate">Requiere atención de supervisión</span>
                </div>
                <span
                  className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-sans font-bold tabular-nums shrink-0 ${
                    filtroSoloBloqueadas
                      ? 'bg-white text-[#B42318]'
                      : 'bg-white/80 text-[#B42318]'
                  }`}
                >
                  {filtroSoloBloqueadas
                    ? 'Activo'
                    : `${tareas.filter((t) => t.estado === 'BLOQUEADA').length}`}
                </span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#ECF4CE] border border-[#D8E99D] text-[#243016] text-[12px] font-bold shadow-2xs">
                <SittoIcon name="confirmar" className="w-3.5 h-3.5 text-[#243016] shrink-0" />
                <span>Sin problemas reportados</span>
              </span>
            )}
          </div>
        </div>
      </section>

      {/* ====================================================================
          BARRA DE NAVEGACIÓN DE VISTAS (Segmented Control SaaS)
         ==================================================================== */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="w-full sm:w-auto grid grid-cols-3 sm:flex sm:items-center bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD] min-w-0">
          <button
            type="button"
            onClick={() => setSubVista('TABLERO_TAREAS')}
            className={`min-h-[36px] px-3 sm:px-4 py-1.5 rounded-[7px] text-[12px] sm:text-[13px] whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center gap-1.5 sm:gap-2 shrink-0 ${
              subVista === 'TABLERO_TAREAS'
                ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                : 'text-stone-600 hover:text-tinta font-medium'
            }`}
          >
            <SittoIcon
              name="foco"
              className={`w-3.5 h-3.5 shrink-0 ${
                subVista === 'TABLERO_TAREAS' ? 'text-[#B4D927]' : 'text-stone-500'
              }`}
            />
            <span className="sm:hidden">Tareas</span>
            <span className="hidden sm:inline">Tablero de Tareas</span>
          </button>

          <button
            type="button"
            onClick={() => setSubVista('EQUIPO_ZONAS')}
            className={`min-h-[36px] px-3 sm:px-4 py-1.5 rounded-[7px] text-[12px] sm:text-[13px] whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center gap-1.5 sm:gap-2 shrink-0 ${
              subVista === 'EQUIPO_ZONAS'
                ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                : 'text-stone-600 hover:text-tinta font-medium'
            }`}
          >
            <SittoIcon
              name="encuentro"
              className={`w-3.5 h-3.5 shrink-0 ${
                subVista === 'EQUIPO_ZONAS' ? 'text-[#B4D927]' : 'text-stone-500'
              }`}
            />
            <span className="sm:hidden">Equipo</span>
            <span className="hidden sm:inline">Personas y Lugares</span>
            <span
              className={`px-1.5 py-0.2 rounded-[5px] text-[10px] font-bold tabular-nums ${
                subVista === 'EQUIPO_ZONAS'
                  ? 'bg-[#1F2421] text-[#B4D927]'
                  : 'bg-white text-stone-700 border border-[#E4E2DD]'
              }`}
            >
              {operadores.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubVista('PLANO_GUIA')}
            className={`min-h-[36px] px-3 sm:px-4 py-1.5 rounded-[7px] text-[12px] sm:text-[13px] whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center gap-1.5 sm:gap-2 shrink-0 ${
              subVista === 'PLANO_GUIA'
                ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                : 'text-stone-600 hover:text-tinta font-medium'
            }`}
          >
            <SittoIcon
              name="ubicacion"
              className={`w-3.5 h-3.5 shrink-0 ${
                subVista === 'PLANO_GUIA' ? 'text-[#B4D927]' : 'text-stone-500'
              }`}
            />
            <span className="sm:hidden">Estanterías</span>
            <span className="hidden sm:inline">Guía de Estanterías</span>
          </button>
        </div>
      </div>

      {/* ====================================================================
          TOOLBAR DE FILTROS Y BÚSQUEDA EXCLUSIVO PARA TABLERO
         ==================================================================== */}
      {subVista === 'TABLERO_TAREAS' && (
        <section className="rounded-card bg-white border border-[#E4E2DD] p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center gap-1.5 bg-[#EFECE6] p-1 rounded-[9px] border border-[#E4E2DD] overflow-x-auto no-scrollbar min-w-0">
            {(
              [
                { id: 'TODAS', label: 'Todas', count: tareas.length },
                {
                  id: 'RECEPCION',
                  label: 'Recepción',
                  count: tareas.filter((t) => t.tipo.includes('RECEPCION')).length,
                },
                {
                  id: 'UBICACION',
                  label: 'Guardado',
                  count: tareas.filter((t) => t.tipo.includes('UBICACION')).length,
                },
                {
                  id: 'PICKING',
                  label: 'Picking',
                  count: tareas.filter((t) => t.tipo.includes('PICKING')).length,
                },
                {
                  id: 'DESPACHO',
                  label: 'Salida / Entrega',
                  count: tareas.filter((t) => t.tipo.includes('DESPACHO')).length,
                },
              ] as { id: FiltroProceso; label: string; count: number }[]
            ).map((f) => {
              const active = filtroProceso === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFiltroProceso(f.id)}
                  className={`px-3 py-1.5 rounded-[7px] text-[12px] whitespace-nowrap cursor-pointer shrink-0 transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-white text-tinta font-semibold shadow-2xs border border-[#E4E2DD]'
                      : 'text-stone-600 hover:text-tinta font-medium'
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-[4px] text-[10px] font-bold tabular-nums ${
                      active
                        ? 'bg-[#0E1210] text-white'
                        : 'bg-white text-stone-600 border border-[#E4E2DD]'
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative min-w-0 w-full xl:w-72">
            <SittoIcon
              name="buscar"
              className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por cliente, número de remito o persona..."
              className="w-full min-h-[36px] pl-8 pr-3 py-1 rounded-[8px] bg-[#EFECE6] focus:bg-white border border-[#E4E2DD] text-[12px] text-tinta placeholder:text-stone-400 transition-colors"
            />
          </div>
        </section>
      )}

      {/* Banner de Enfoque Rápido: Solo Bloqueadas */}
      {subVista === 'TABLERO_TAREAS' && filtroSoloBloqueadas && (
        <div className="rounded-[12px] bg-[#FEF3F2] border border-[#FDA29B] p-3 px-4 flex items-center justify-between gap-3 text-[#B42318] shadow-2xs animate-fade-up">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-[#B42318] shrink-0" />
            <span className="text-[13px] font-bold">
              Filtrando {tareas.filter((t) => t.estado === 'BLOQUEADA').length} tarea(s) que requieren atención de supervisión
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFiltroSoloBloqueadas(false)}
            className="px-2.5 py-1 rounded-[6px] bg-white border border-[#FDA29B] text-[11px] font-bold text-[#B42318] hover:bg-[#FEE4E2] cursor-pointer transition-colors shadow-2xs"
          >
            Quitar filtro y ver todas
          </button>
        </div>
      )}

      {/* ====================================================================
          VISTA 1: TABLERO DE TAREAS BENTO (4 COLUMNAS SÓLIDAS STONE 100 CON MÁS AIRE)
         ==================================================================== */}
      {subVista === 'TABLERO_TAREAS' && (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 xl:gap-5 items-start">
          {/* Columna 1: POR HACER */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 sm:p-4.5 space-y-3.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="eyebrow text-stone-700 font-bold tracking-wider">POR HACER</h2>
              <span className="px-2 py-0.5 rounded-[5px] bg-white border border-[#E4E2DD] text-stone-900 font-bold text-[11px] tabular-nums shadow-2xs">
                {colPorIniciar.length}
              </span>
            </div>

            <div className="space-y-3.5">
              {colPorIniciar.length === 0 ? (
                <div className="rounded-[12px] bg-white border border-[#E4E2DD] p-6 text-center">
                  <p className="text-[12px] text-stone-500">
                    No hay tareas pendientes en este momento
                  </p>
                </div>
              ) : (
                colPorIniciar.map(renderTarjetaJira)
              )}
            </div>
          </div>

          {/* Columna 2: EN CURSO AHORA */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 sm:p-4.5 space-y-3.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="eyebrow text-[#243016] font-bold tracking-wider">EN CURSO</h2>
              <span className="px-2 py-0.5 rounded-[5px] bg-[#0E1210] border border-[#1F2421] text-white font-bold text-[11px] tabular-nums shadow-2xs">
                {colEnCurso.length}
              </span>
            </div>

            <div className="space-y-3.5">
              {colEnCurso.length === 0 ? (
                <div className="rounded-[12px] bg-white border border-[#E4E2DD] p-6 text-center">
                  <p className="text-[12px] text-stone-500">
                    No hay tareas en curso ahora
                  </p>
                </div>
              ) : (
                colEnCurso.map(renderTarjetaJira)
              )}
            </div>
          </div>

          {/* Columna 3: EN ESPERA O CON AVISO */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 sm:p-4.5 space-y-3.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="eyebrow text-[#7A1C1C] font-bold tracking-wider">EN ESPERA O CON AVISO</h2>
              <span className="px-2 py-0.5 rounded-[5px] bg-[#0E1210] border border-[#7A1C1C] text-[#FF5C5C] font-bold text-[11px] tabular-nums shadow-2xs">
                {colAcopioYAviso.length}
              </span>
            </div>

            <div className="space-y-3.5">
              {colAcopioYAviso.length === 0 ? (
                <div className="rounded-[12px] bg-white border border-[#E4E2DD] p-6 text-center">
                  <p className="text-[12px] text-stone-500">
                    No hay tareas en espera ni problemas avisados
                  </p>
                </div>
              ) : (
                colAcopioYAviso.map(renderTarjetaJira)
              )}
            </div>
          </div>

          {/* Columna 4: COMPLETADAS */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 sm:p-4.5 space-y-3.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="eyebrow text-[#1F5C3B] font-bold tracking-wider">TERMINADAS</h2>
              <span className="px-2 py-0.5 rounded-[5px] bg-[#0E1210] border border-[#1F2421] text-[#B4D927] font-bold text-[11px] tabular-nums shadow-2xs">
                {colCompletadas.length}
              </span>
            </div>

            <div className="space-y-3.5">
              {colCompletadas.length === 0 ? (
                <div className="rounded-[12px] bg-white border border-[#E4E2DD] p-6 text-center">
                  <p className="text-[12px] text-stone-500">
                    Aún sin tareas cerradas
                  </p>
                </div>
              ) : (
                colCompletadas.map(renderTarjetaJira)
              )}
            </div>
          </div>
        </section>
      )}

      {/* ====================================================================
          VISTA 2: EQUIPO Y SECTORES (DEDICADA A PERSONAS Y ZONAS FÍSICAS)
         ==================================================================== */}
      {subVista === 'EQUIPO_ZONAS' && (
        <div className="space-y-4">
          {/* Filtro por los 5 Sectores Físicos del Almacén */}
          <section className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {ORDEN_ZONAS.map((zKey, idx) => {
              const z = ZONAS[zKey];
              const sel = zonaSeleccionada === zKey;
              const opsEnZona = operadores.filter((op) => op.zonaActual === zKey);

              return (
                <button
                  key={zKey}
                  type="button"
                  onClick={() => setZonaSeleccionada(sel ? 'TODAS' : zKey)}
                  className={`rounded-card p-4 text-left transition-colors flex flex-col justify-between gap-3 cursor-pointer border shadow-2xs ${
                    sel
                      ? 'bg-[#0E1210] text-white border-[#0E1210]'
                      : 'bg-white hover:bg-[#EFECE6] hover:border-[#CFCBC2] text-tinta border-[#E4E2DD]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`w-6 h-6 rounded-[6px] text-[11px] font-sans font-bold tracking-tight tabular-nums flex items-center justify-center ${
                        sel
                          ? 'bg-[#6E8B14] text-white'
                          : 'bg-[#EFECE6] text-tinta border border-[#E4E2DD]'
                      }`}
                    >
                      0{idx + 1}
                    </span>
                    <SittoIcon
                      name={z.icono}
                      className={`w-4 h-4 ${
                        sel ? 'text-[#B4D927]' : 'text-[#6E8B14]'
                      }`}
                    />
                  </div>

                  <div>
                    <p className="text-[14px] font-semibold leading-snug">
                      {z.nombre}
                    </p>
                    <p
                      className={`text-[22px] font-bold mt-1 tabular-nums ${
                        sel ? 'text-white' : 'text-tinta'
                      }`}
                    >
                      {opsEnZona.length}{' '}
                      <span
                        className={`text-[12px] font-normal ${
                          sel ? 'text-stone-300' : 'text-stone-500'
                        }`}
                      >
                        {opsEnZona.length === 1 ? 'persona' : 'personas'}
                      </span>
                    </p>
                  </div>
                </button>
              );
            })}
          </section>

          {/* Tarjetas Individuales del Equipo (7 Operadores) */}
          <section className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[18px] font-bold text-tinta">
                  {operadoresActivosCount} trabajando en piso — {operadoresLibresCount} listos para asignar
                </h2>
                <p className="text-[12px] text-stone-600 mt-0.5">
                  Estado en tiempo real de los operadores y sus sectores asignados.
                </p>
              </div>
              {zonaSeleccionada !== 'TODAS' && (
                <button
                  type="button"
                  onClick={() => setZonaSeleccionada('TODAS')}
                  className="text-[12px] font-semibold text-[#556D10] hover:underline cursor-pointer"
                >
                  Ver todo el equipo ({operadores.length})
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {operadores
                .filter(
                  (op) =>
                    zonaSeleccionada === 'TODAS' ||
                    op.zonaActual === zonaSeleccionada
                )
                .map((op) => {
                  const tAct = tareaActivaDeOperador(op.id, tareas);
                  const bloq = tAct?.estado === 'BLOQUEADA';
                  const misCompletadas = tareas.filter(
                    (t) =>
                      t.estado === 'COMPLETADA' &&
                      t.asignadoAIds.includes(op.id)
                  ).length;

                  return (
                    <div
                      key={op.id}
                      className={`rounded-[14px] p-4 border flex flex-col justify-between gap-3 min-w-0 overflow-hidden ${
                        bloq
                          ? 'bg-white border-2 border-vino shadow-2xs'
                          : 'bg-[#EFECE6] border-[#E4E2DD] shadow-2xs'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-[10px] flex items-center justify-center text-[12px] font-bold text-white shrink-0 ${
                              bloq
                                ? 'bg-vino'
                                : tAct
                                ? 'bg-[#0E1210]'
                                : 'bg-[#6E8B14]'
                            }`}
                          >
                            {op.iniciales}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[15px] font-semibold text-tinta truncate">
                              {op.nombre}
                            </p>
                            <span className="text-[11px] text-stone-600 block truncate">
                              {misCompletadas} tareas terminadas hoy
                            </span>
                          </div>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold shrink-0 whitespace-nowrap ${
                            bloq
                              ? 'bg-[#FEE4E2] text-[#B42318] border border-[#FDA29B]'
                              : tAct
                              ? 'bg-[#ECF4CE] text-[#243016]'
                              : 'bg-white text-[#243016] border border-[#E4E2DD]'
                          }`}
                        >
                          {bloq ? 'Necesita ayuda' : tAct ? 'Trabajando' : 'Disponible'}
                        </span>
                      </div>

                      {/* Tarea que tiene en este momento */}
                      <div className="p-3 rounded-[10px] bg-white border border-[#E4E2DD] text-[12px] min-w-0">
                        <span className="eyebrow text-stone-500 block">
                          TAREA ASIGNADA
                        </span>
                        {tAct ? (
                          <p className="font-semibold text-tinta mt-1 truncate">
                            {tAct.codigoDocumentoFisico} —{' '}
                            <span className="font-normal text-stone-600">
                              {TIPOS[tAct.tipo].corto}
                            </span>
                          </p>
                        ) : (
                          <p className="text-stone-500 mt-1 truncate">
                            Disponible para una nueva tarea
                          </p>
                        )}
                      </div>

                      {/* Cambiar de sector o abrir su vista (Con flecha SVG fija a la derecha y sin desfase) */}
                      <div className="flex items-center justify-between gap-2 pt-1 min-w-0">
                        <div className="relative min-w-0 flex-1 flex items-center">
                          <select
                            aria-label={`Sector de ${op.nombre}`}
                            value={op.zonaActual}
                            onChange={(e) =>
                              cambiarZonaOperador(op.id, e.target.value as ZonaId)
                            }
                            className="appearance-none w-full min-h-[34px] pl-2.5 pr-7 rounded-[8px] bg-white border border-[#E4E2DD] text-[12px] font-semibold text-tinta cursor-pointer truncate focus:outline-none focus:border-[#6E8B14]"
                          >
                            {ORDEN_ZONAS.map((zId) => (
                              <option key={zId} value={zId}>
                                {ZONAS[zId].nombre}
                              </option>
                            ))}
                          </select>
                          <SittoIcon
                            name="abajo"
                            className="w-3.5 h-3.5 text-stone-500 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => irATerminalOperador(op.id)}
                          className="min-h-[34px] px-3 rounded-[8px] bg-[#0E1210] hover:bg-[#243016] text-white text-[12px] font-semibold cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                        >
                          Ver pantalla
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </section>
        </div>
      )}

      {/* ====================================================================
          VISTA 3: GUÍA INTERACTIVA DE ALMACÉN Y RACKS (PLANO VISUAL)
         ==================================================================== */}
      {subVista === 'PLANO_GUIA' && <PlanoAlmacenView />}
    </div>
  );
}
