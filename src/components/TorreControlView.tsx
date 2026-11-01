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
  const [reasignandoId, setReasignandoId] = useState<string | null>(null);
  const [notaDestrabe, setNotaDestrabe] = useState<Record<string, string>>({});

  const lider = miembros.find((m) => m.id === liderId) ?? miembros[0];
  const operadores = miembros.filter((m) => m.rol === 'OPERADOR_ROCHE');

  // Filtrado limpio por proceso y búsqueda
  const tareasFiltradas = tareas.filter((t) => {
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
        className={`rounded-[12px] p-4 space-y-3 transition-colors ${
          esBloqueada
            ? 'bg-white border-2 border-vino shadow-2xs'
            : esEnAcopio
            ? 'bg-[#F7FAEB] border border-[#D8E99D] shadow-2xs'
            : 'bg-white border border-[#E4E2DD] hover:border-[#CFCBC2] shadow-2xs'
        }`}
      >
        {/* Cabecera del Ticket: Documento limpio con tipografía Neo-Swiss */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                esBloqueada
                  ? 'bg-vino'
                  : esEnAcopio
                  ? 'bg-[#6E8B14]'
                  : esCompletada
                  ? 'bg-[#1F7A4C]'
                  : t.estado === 'EN_EJECUCION'
                  ? 'bg-[#6E8B14]'
                  : 'bg-stone-400'
              }`}
            />
            <h4 className="text-[13px] sm:text-[14px] font-bold text-tinta tracking-tight truncate">
              {t.codigoDocumentoFisico}
            </h4>
          </div>

          <span
            className={`px-2 py-0.5 rounded-[5px] text-[10px] font-semibold tabular-nums shrink-0 ${
              esBloqueada
                ? 'bg-[#FEE4E2] text-[#B42318]'
                : esEnAcopio
                ? 'bg-[#ECF4CE] text-[#243016]'
                : esCompletada
                ? 'bg-[#E9F5EE] text-[#1F7A4C]'
                : t.estado === 'EN_EJECUCION'
                ? 'bg-[#ECF4CE] text-[#243016]'
                : 'bg-[#EFECE6] text-stone-600'
            }`}
          >
            {esBloqueada
              ? `Aviso (${minutosBloqueoActivo(t)}m)`
              : esEnAcopio
              ? 'En Acopio'
              : esCompletada
              ? 'Cerrado'
              : t.estado === 'EN_EJECUCION'
              ? `Activo ${mins}m`
              : 'Pendiente'}
          </span>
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
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                t.checksFisicos.papelVerificado ? 'bg-[#1F7A4C]' : 'bg-stone-300'
              }`}
            />
            <span>
              {t.checksFisicos.papelVerificado ? 'Hoja verificada' : 'Sin iniciar'}
            </span>
          </span>
          <span className="font-semibold text-tinta tabular-nums">
            {t.checksFisicos.cantidadCajasBultos
              ? `${t.checksFisicos.cantidadCajasBultos} bultos`
              : 'Sin conteo'}
          </span>
        </div>

        {/* Si tiene diferencia WMS, mostrar aviso sólido semántico y botón de destrabe directo */}
        {esBloqueada && (
          <div className="p-3 rounded-[10px] bg-[#FEE4E2] border border-[#FDA29B] space-y-2">
            <p className="text-[11px] text-[#B42318] font-semibold leading-snug">
              {t.motivoBloqueo
                ? MOTIVOS[t.motivoBloqueo].etiqueta
                : 'Diferencia'}
              :{' '}
              <span className="font-normal text-tinta">
                {t.detalleBloqueo || 'Revisar cantidades en el remito.'}
              </span>
            </p>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={notaDestrabe[t.id] ?? ''}
                onChange={(e) =>
                  setNotaDestrabe((p) => ({ ...p, [t.id]: e.target.value }))
                }
                placeholder="Nota de ajuste..."
                className="flex-1 min-w-0 min-h-[32px] px-2.5 rounded-[6px] bg-white border border-[#FDA29B] text-[11px] text-tinta"
              />
              <button
                type="button"
                onClick={() =>
                  destrabarTarea(
                    t.id,
                    notaDestrabe[t.id] || 'Ajustado y autorizado por supervisión'
                  )
                }
                className="min-h-[32px] px-3 rounded-[6px] bg-vino hover:bg-[#0E1210] text-white text-[11px] font-semibold cursor-pointer shrink-0 inline-flex items-center gap-1"
              >
                <SittoIcon name="confirmar" className="w-3 h-3" />
                <span>Resolver</span>
              </button>
            </div>
          </div>
        )}

        {/* Pie de tarjeta: Responsable + Acción 1-Clic */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => setReasignandoId(reasignando ? null : t.id)}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[7px] bg-[#EFECE6] border border-[#E4E2DD] hover:border-[#CFCBC2] text-[11px] font-semibold text-tinta cursor-pointer min-w-0"
            title="Cambiar operador asignado"
          >
            <span className="w-5 h-5 rounded-[5px] bg-[#0E1210] text-white text-[9px] font-bold flex items-center justify-center shrink-0">
              {ops[0]?.iniciales || '+'}
            </span>
            <span className="truncate">
              {ops.length > 0
                ? ops.map((o) => o!.nombre).join(' + ')
                : 'Asignar'}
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
                Iniciar
              </button>
            )}

            {t.estado === 'EN_EJECUCION' && siguienteEtapaOperativa(t.tipo) && (
              <button
                type="button"
                onClick={() => avanzarEtapaTarea(t.id)}
                className="min-h-[30px] px-2.5 py-1 rounded-[7px] bg-[#243016] hover:bg-[#0E1210] text-white text-[11px] font-semibold cursor-pointer"
                title={siguienteEtapaOperativa(t.tipo)!.etiquetaAccion}
              >
                Avanzar
              </button>
            )}

            {t.estado === 'EN_ACOPIO' && (
              <button
                type="button"
                onClick={() => liberarDespachoAcopio(t.id, lider.id)}
                className="min-h-[30px] px-2.5 py-1 rounded-[7px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                title="Despachar entrega a chofer"
              >
                <SittoIcon name="camion" className="w-3 h-3 text-white" />
                <span>Despachar</span>
              </button>
            )}

            {t.estado === 'EN_EJECUCION' && (
              <button
                type="button"
                onClick={() => completarTarea(t.id)}
                className="min-h-[30px] px-2.5 py-1 rounded-[7px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
              >
                <SittoIcon name="confirmar" className="w-3 h-3" />
                <span>Cerrar</span>
              </button>
            )}
          </div>
        </div>

        {/* Selector rápido de operador si se hizo clic en el responsable */}
        {reasignando && (
          <div className="p-2.5 rounded-[10px] bg-[#EFECE6] border border-[#E4E2DD] space-y-2">
            <span className="eyebrow text-stone-600 block">
              ASIGNAR OPERADOR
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
    <div className="space-y-5">
      {/* ====================================================================
          CABECERA DE ESPACIO DE TRABAJO (SaaS Moderno: Título + CTA Directo)
         ==================================================================== */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3.5 pb-0.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[6px] bg-[#ECF4CE] text-[#243016] text-[11px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-[#6E8B14]" />
              Supervisión: {lider.nombre}
            </span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-stone-600 text-[11px] font-medium">
              Sede Central ATL · Turno Activo
            </span>
          </div>
          <h1 className="text-[24px] sm:text-[28px] font-bold text-tinta tracking-[-0.03em] leading-tight">
            Gestión de Tareas y Equipo
          </h1>
          <p className="text-[13px] text-stone-600">
            Control operativo en tiempo real de recepción, almacenamiento, picking y despacho
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenNuevaTarea}
            className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold flex items-center gap-2 transition-colors cursor-pointer shadow-2xs"
          >
            <SittoIcon name="mas" className="w-3.5 h-3.5" />
            <span>Nueva tarea WMS</span>
          </button>
        </div>
      </header>

      {/* ====================================================================
          FILA SUPERIOR BENTO GRID: 3 MÓDULOS DE ALTA DENSIDAD OPERATIVA
         ==================================================================== */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3.5">
        {/* Celda Bento 1: Hero Oscuro de Avance del Turno (#0E1210 Stone 950) (5 columnas) */}
        <div className="md:col-span-2 xl:col-span-5 rounded-card bg-[#0E1210] text-white border border-[#1F2421] p-5 flex flex-col justify-between gap-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="eyebrow text-[#B4D927]">AVANCE DEL TURNO</span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#1F2421] border border-[#353734] text-[11px] font-mono font-semibold text-stone-300 tabular-nums">
              {totalCompletadas} de {totalDia} docs cerrados
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline gap-2">
              <span className="text-[36px] font-bold tracking-[-0.04em] leading-none text-white tabular-nums">
                {pctCompletado}%
              </span>
              <span className="text-[12px] text-stone-300 font-medium">
                completado hoy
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
              <span className="text-[10px] text-stone-400 block">Por iniciar</span>
              <span className="text-[15px] font-bold text-white tabular-nums">
                {colPorIniciar.length}
              </span>
            </div>
            <div className="p-2 rounded-[8px] bg-[#1F2421] border border-[#353734]">
              <span className="text-[10px] text-stone-400 block">Acopio / Alerta</span>
              <span className="text-[15px] font-bold text-[#ECF4CE] tabular-nums">
                {colAcopioYAviso.length}
              </span>
            </div>
          </div>
        </div>

        {/* Celda Bento 2: Despliegue de Operadores en Piso (4 columnas) */}
        <div className="xl:col-span-4 rounded-card bg-white border border-[#E4E2DD] p-5 flex flex-col justify-between gap-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="eyebrow text-stone-500">EQUIPO EN PISO</span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-stone-700 text-[11px] font-semibold tabular-nums">
              {operadoresActivosCount} / {operadores.length} activos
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

          <div className="pt-2 border-t border-[#E4E2DD] flex items-center justify-between">
            <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] text-[11px] font-semibold">
              {operadoresLibresCount} disponibles para asignación
            </span>
            <button
              type="button"
              onClick={() => setSubVista('EQUIPO_ZONAS')}
              className="text-[11px] font-semibold text-[#556D10] hover:underline cursor-pointer"
            >
              Ver equipo &rarr;
            </button>
          </div>
        </div>

        {/* Celda Bento 3: Avisos y Acopio Operativo (3 columnas) */}
        <div className="xl:col-span-3 rounded-card bg-white border border-[#E4E2DD] p-5 flex flex-col justify-between gap-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="eyebrow text-stone-500">AVISOS Y SEGUIMIENTO</span>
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
                casos en seguimiento
              </span>
            </div>
            <p className="text-[11px] text-stone-600 leading-snug">
              {tareas.filter((t) => t.estado === 'BLOQUEADA').length > 0
                ? `${tareas.filter((t) => t.estado === 'BLOQUEADA').length} desvío con aviso a supervisión`
                : 'Sin desvíos reportados en piso'}
            </p>
          </div>

          <div className="pt-2 border-t border-[#E4E2DD]">
            {tareas.some((t) => t.estado === 'BLOQUEADA') ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] bg-[#FEE4E2] border border-[#FDA29B] text-[#B42318] text-[11px] font-semibold">
                Requiere atención de supervisión
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] bg-[#E9F5EE] text-[#1F7A4C] text-[11px] font-semibold">
                Flujo sin desvíos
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
            <span className="sm:hidden">Tablero</span>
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
            <span className="hidden sm:inline">Equipo y Sectores</span>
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
            <span className="sm:hidden">Plano Guía</span>
            <span className="hidden sm:inline">Guía de Ubicaciones</span>
          </button>
        </div>
      </div>

      {/* ====================================================================
          TOOLBAR DE FILTROS Y BÚSQUEDA EXCLUSIVO PARA TABLERO
         ==================================================================== */}
      {subVista === 'TABLERO_TAREAS' && (
        <section className="rounded-card bg-white border border-[#E4E2DD] p-3 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-2xs">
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
                  label: 'Ubicación',
                  count: tareas.filter((t) => t.tipo.includes('UBICACION')).length,
                },
                {
                  id: 'PICKING',
                  label: 'Picking',
                  count: tareas.filter((t) => t.tipo.includes('PICKING')).length,
                },
                {
                  id: 'DESPACHO',
                  label: 'Despacho',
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

          <div className="relative min-w-0 w-full md:w-72">
            <SittoIcon
              name="buscar"
              className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por legajo, remito o persona..."
              className="w-full min-h-[36px] pl-8 pr-3 py-1 rounded-[8px] bg-[#EFECE6] focus:bg-white border border-[#E4E2DD] text-[12px] text-tinta placeholder:text-stone-400 transition-colors"
            />
          </div>
        </section>
      )}

      {/* ====================================================================
          VISTA 1: TABLERO DE TAREAS BENTO (4 COLUMNAS SÓLIDAS STONE 100)
         ==================================================================== */}
      {subVista === 'TABLERO_TAREAS' && (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-start">
          {/* Columna 1: POR INICIAR */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-3.5 space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-stone-400" />
                <h2 className="eyebrow text-tinta">POR INICIAR</h2>
              </div>
              <span className="px-2 py-0.5 rounded-[6px] bg-white border border-[#E4E2DD] text-[11px] font-bold text-tinta tabular-nums">
                {colPorIniciar.length}
              </span>
            </div>

            <div className="space-y-2.5">
              {colPorIniciar.length === 0 ? (
                <div className="rounded-[12px] bg-white border border-[#E4E2DD] p-6 text-center">
                  <p className="text-[12px] text-stone-500">
                    Sin tareas pendientes
                  </p>
                </div>
              ) : (
                colPorIniciar.map(renderTarjetaJira)
              )}
            </div>
          </div>

          {/* Columna 2: EN CURSO AHORA */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-3.5 space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#6E8B14]" />
                <h2 className="eyebrow text-tinta">EN CURSO</h2>
              </div>
              <span className="px-2 py-0.5 rounded-[6px] bg-[#ECF4CE] border border-[#D8E99D] text-[11px] font-bold text-[#243016] tabular-nums">
                {colEnCurso.length}
              </span>
            </div>

            <div className="space-y-2.5">
              {colEnCurso.length === 0 ? (
                <div className="rounded-[12px] bg-white border border-[#E4E2DD] p-6 text-center">
                  <p className="text-[12px] text-stone-500">
                    Sin tareas en ejecución
                  </p>
                </div>
              ) : (
                colEnCurso.map(renderTarjetaJira)
              )}
            </div>
          </div>

          {/* Columna 3: EN ACOPIO / CON AVISO */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-3.5 space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#B45309]" />
                <h2 className="eyebrow text-tinta">EN ACOPIO / AVISOS</h2>
              </div>
              <span className="px-2 py-0.5 rounded-[6px] bg-white border border-[#E4E2DD] text-[11px] font-bold text-tinta tabular-nums">
                {colAcopioYAviso.length}
              </span>
            </div>

            <div className="space-y-2.5">
              {colAcopioYAviso.length === 0 ? (
                <div className="rounded-[12px] bg-white border border-[#E4E2DD] p-6 text-center">
                  <p className="text-[12px] text-stone-500">
                    Sin entregas en acopio ni alertas
                  </p>
                </div>
              ) : (
                colAcopioYAviso.map(renderTarjetaJira)
              )}
            </div>
          </div>

          {/* Columna 4: COMPLETADAS */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-3.5 space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1F7A4C]" />
                <h2 className="eyebrow text-[#243016]">COMPLETADAS</h2>
              </div>
              <span className="px-2 py-0.5 rounded-[6px] bg-[#243016] text-white text-[11px] font-bold tabular-nums">
                {colCompletadas.length}
              </span>
            </div>

            <div className="space-y-2.5">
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
                      : 'bg-white hover:bg-[#F7FAEB] hover:border-[#CFCBC2] text-tinta border-[#E4E2DD]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`w-6 h-6 rounded-[6px] text-[11px] font-mono font-bold flex items-center justify-center ${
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
                <span className="eyebrow text-stone-500 block">
                  ESTADO DEL EQUIPO EN TIEMPO REAL
                </span>
                <h2 className="text-[18px] font-bold text-tinta mt-1">
                  {operadoresActivosCount} con tarea activa — {operadoresLibresCount} disponibles
                </h2>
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
                      className={`rounded-[14px] p-4 border flex flex-col justify-between gap-3 ${
                        bloq
                          ? 'bg-white border-2 border-vino'
                          : 'bg-[#EFECE6] border-[#E4E2DD]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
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
                          <div>
                            <p className="text-[15px] font-semibold text-tinta">
                              {op.nombre}
                            </p>
                            <span className="text-[11px] text-stone-600 block">
                              {misCompletadas} tareas cerradas hoy
                            </span>
                          </div>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold ${
                            bloq
                              ? 'bg-[#FEE4E2] text-[#B42318] border border-[#FDA29B]'
                              : tAct
                              ? 'bg-[#ECF4CE] text-[#243016]'
                              : 'bg-white text-[#243016] border border-[#E4E2DD]'
                          }`}
                        >
                          {bloq ? 'Con aviso' : tAct ? 'En tarea' : 'Libre'}
                        </span>
                      </div>

                      {/* Tarea que tiene en este momento */}
                      <div className="p-3 rounded-[10px] bg-white border border-[#E4E2DD] text-[12px]">
                        <span className="eyebrow text-stone-500 block">
                          TAREA ACTUAL
                        </span>
                        {tAct ? (
                          <p className="font-semibold text-tinta mt-1">
                            {tAct.codigoDocumentoFisico} —{' '}
                            <span className="font-normal text-stone-600">
                              {TIPOS[tAct.tipo].corto}
                            </span>
                          </p>
                        ) : (
                          <p className="text-stone-500 mt-1">
                            Sin documento activo en este momento
                          </p>
                        )}
                      </div>

                      {/* Cambiar de sector o abrir su vista */}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <select
                          aria-label={`Sector de ${op.nombre}`}
                          value={op.zonaActual}
                          onChange={(e) =>
                            cambiarZonaOperador(op.id, e.target.value as ZonaId)
                          }
                          className="flex-1 min-h-[34px] px-2.5 rounded-[8px] bg-white border border-[#E4E2DD] text-[12px] font-semibold text-tinta cursor-pointer"
                        >
                          {ORDEN_ZONAS.map((zId) => (
                            <option key={zId} value={zId}>
                              {ZONAS[zId].nombre}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => irATerminalOperador(op.id)}
                          className="min-h-[34px] px-3 rounded-[8px] bg-[#0E1210] hover:bg-[#243016] text-white text-[12px] font-semibold cursor-pointer shrink-0"
                        >
                          Ver tarea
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
