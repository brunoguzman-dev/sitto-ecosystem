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
  ordenarTareasPorPrioridad,
  siguienteEtapaOperativa,
  sugerirOperadoresParaTarea,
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
    setLider,
    sesionJornada,
    cambiarEstadoJornada,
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

  // Columnas estilo Jira / Kanban (ordenadas automáticamente por prioridad farmacéutica + llegada FIFO)
  const colPorIniciar = ordenarTareasPorPrioridad(
    tareasFiltradas.filter((t) => t.estado === 'PENDIENTE')
  );
  const colEnCurso = ordenarTareasPorPrioridad(
    tareasFiltradas.filter(
      (t) => t.estado === 'EN_EJECUCION' || t.estado === 'EN_PACKAGING'
    )
  );
  const colAcopioYAviso = ordenarTareasPorPrioridad(
    tareasFiltradas.filter(
      (t) => t.estado === 'BLOQUEADA' || t.estado === 'EN_ACOPIO'
    )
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
        {/* Cabecera del Ticket: Título 100% visible sin truncar y telemetría compacta de alto contraste */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h4 className="text-[14px] sm:text-[15px] font-bold text-tinta tracking-tight leading-snug">
              {t.codigoDocumentoFisico}
            </h4>
          </div>

          {/* Telemetría compacta sin repetir el estado que ya indica la columna */}
          {esBloqueada ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[10.5px] font-bold tabular-nums shrink-0 bg-[#B42318] text-white shadow-2xs">
              <span>⚠️</span>
              <span>{minutosBloqueoActivo(t)} min</span>
            </span>
          ) : esEnAcopio ? (
            <span className="px-2 py-0.5 rounded-[5px] text-[10.5px] font-bold tabular-nums shrink-0 bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]">
              Acopio
            </span>
          ) : t.estado === 'EN_EJECUCION' ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[10.5px] font-bold tabular-nums shrink-0 bg-[#0E1210] text-[#B4D927]">
              <span>⏱</span>
              <span>{mins} min</span>
            </span>
          ) : esCompletada ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[10.5px] font-bold tabular-nums shrink-0 bg-[#ECF4CE] text-[#243016] border border-[#8FB31A]">
              ✓ Listo
            </span>
          ) : null}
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

        {/* Aviso de problema / Solicitud de ayuda: Diseño compacto 1-Tap con alto contraste */}
        {esBloqueada && (
          <div className="p-3 rounded-[10px] bg-[#FEE4E2] border border-[#FDA29B] space-y-2 shadow-2xs">
            {/* Cabecera del aviso */}
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#FECDCA]">
              <div className="flex items-center gap-1.5 text-[#B42318] text-[11px] font-bold min-w-0">
                <SittoIcon name="alerta" className="w-3.5 h-3.5 text-[#B42318] shrink-0" />
                <span className="truncate">
                  {t.motivoBloqueo ? MOTIVOS[t.motivoBloqueo].etiqueta : 'Problema avisado'}
                </span>
              </div>
              <span className="text-[10px] font-bold text-[#B42318] px-1.5 py-0.5 rounded-[4px] bg-white border border-[#FDA29B] shrink-0">
                Aviso
              </span>
            </div>

            {/* Mensaje de observación reportado desde el piso */}
            <div className="bg-white rounded-[7px] p-2 border border-[#FECDCA] border-l-[3px] border-l-[#B42318]">
              <p className="text-[12px] font-medium text-tinta leading-snug">
                {t.detalleBloqueo || 'Diferencia o bloqueo físico reportado por el operador.'}
              </p>
            </div>

            {/* Acción de destrabe 1-Tap directo */}
            <div className="space-y-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  const primeraSugerencia =
                    (SUGERENCIAS_DESTRABE[t.motivoBloqueo || 'CONSULTA_LIDER'] || [])[0] ||
                    'Revisado y aprobado por supervisión';
                  destrabarTarea(t.id, primeraSugerencia);
                }}
                className="w-full min-h-[34px] px-3 py-1.5 rounded-[7px] bg-[#B42318] hover:bg-[#911d13] text-white text-[11.5px] font-bold cursor-pointer flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                title="Destrabar en 1 toque aplicando la solución recomendada"
              >
                <SittoIcon name="confirmar" className="w-3.5 h-3.5 text-white" />
                <span>⚡ Auto-destrabar (1-Tap)</span>
              </button>

              {/* Acordeón para opciones avanzadas o mensaje personalizado */}
              <details className="text-[11px] group">
                <summary className="text-[#B42318] hover:underline font-semibold cursor-pointer py-0.5 flex items-center gap-1 select-none">
                  <span>Más opciones de resolución</span>
                  <SittoIcon name="abajo" className="w-3 h-3 group-open:rotate-180 transition-transform" />
                </summary>
                <div className="mt-2 space-y-1.5 pt-1 border-t border-[#FECDCA]">
                  {(
                    SUGERENCIAS_DESTRABE[t.motivoBloqueo || 'CONSULTA_LIDER'] ||
                    SUGERENCIAS_DESTRABE.CONSULTA_LIDER
                  ).map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => destrabarTarea(t.id, sug)}
                      className="w-full text-left px-2 py-1.5 rounded-[6px] bg-white hover:bg-[#FEE4E2] border border-[#FDA29B] text-[11px] font-semibold text-tinta hover:text-[#B42318] transition-colors cursor-pointer flex items-center justify-between gap-1 shadow-2xs"
                    >
                      <span className="truncate">{sug}</span>
                      <span className="text-[#B42318] font-bold shrink-0">Aplicar</span>
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      value={notaDestrabe[t.id] ?? ''}
                      onChange={(e) =>
                        setNotaDestrabe((p) => ({ ...p, [t.id]: e.target.value }))
                      }
                      placeholder="Indicación personalizada..."
                      className="min-w-0 flex-1 min-h-[30px] px-2 rounded-[6px] bg-white border border-[#E4E2DD] text-[11px] text-tinta placeholder:text-stone-400 focus:outline-none focus:border-[#B42318]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        destrabarTarea(
                          t.id,
                          notaDestrabe[t.id] || 'Revisado y resuelto por supervisión'
                        )
                      }
                      className="min-h-[30px] px-2.5 rounded-[6px] bg-[#0E1210] hover:bg-[#243016] text-white text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      Enviar
                    </button>
                  </div>
                </div>
              </details>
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

        {/* Selector rápido de operador sugerido (Liz / Manila: 1° Libre en zona, 2° Libre, 3° Ocupado) */}
        {reasignando && (
          <div className="p-2.5 rounded-[10px] bg-[#EFECE6] border border-[#E4E2DD] space-y-2">
            <span className="eyebrow text-stone-600 block">
              ASIGNAR OPERADOR (SUGERENCIA DE MICRO-EQUIPO)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {sugerirOperadoresParaTarea(t, miembros, tareas).map((sug) => {
                const op = sug.operador;
                const activo = t.asignadoAIds.includes(op.id);
                return (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() =>
                      toggleOperadorEnTarea(t.id, op.id, t.asignadoAIds)
                    }
                    className={`px-2 py-1 rounded-[6px] text-[11px] font-semibold cursor-pointer border inline-flex items-center gap-1.5 ${
                      activo
                        ? 'bg-[#0E1210] text-white border-[#0E1210]'
                        : sug.recomendado
                        ? 'bg-[#ECF4CE] text-[#243016] border-[#D8E99D] hover:bg-[#D8E99D]/60'
                        : sug.disponible
                        ? 'bg-white text-tinta border-[#E4E2DD] hover:border-[#CFCBC2]'
                        : 'bg-stone-100 text-stone-500 border-[#E4E2DD]'
                    }`}
                  >
                    <span>{op.nombre}</span>
                    <span className="text-[9.5px] opacity-80 font-medium">
                      · {sug.etiquetaEstado}
                    </span>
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
            ATL Logística S.A. · Equipo Roche Diagnostics · Flujo continuo por demanda farmacéutica (07:30 a 16:30).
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
          BARRA DE SESIÓN DE JORNADA (07:30 A 16:30) Y CADENA DE MANDO ROCHE
         ==================================================================== */}
      <section className="rounded-card bg-white border border-[#E4E2DD] p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="eyebrow text-stone-500 mr-1">CADENA DE MANDO:</span>
          <button
            type="button"
            onClick={() => setLider('usr-manila')}
            className={`px-3 py-1.5 rounded-[8px] text-[11.5px] font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              liderId === 'usr-manila'
                ? 'bg-[#0E1210] text-white border-[#0E1210]'
                : 'bg-[#EFECE6] text-tinta border-[#E4E2DD] hover:bg-[#E4E2DD]'
            }`}
            title="Jefa de Equipo Roche: Documentación, asignación en PDT y gestión de WMS"
          >
            <span className="w-4 h-4 rounded-[4px] bg-[#B4D927] text-[#0E1210] text-[9px] font-bold flex items-center justify-center">
              MA
            </span>
            <span>Manila Álvarez · Jefa de Equipo (WMS / PDT)</span>
          </button>

          <button
            type="button"
            onClick={() => setLider('usr-liz')}
            className={`px-3 py-1.5 rounded-[8px] text-[11.5px] font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              liderId === 'usr-liz'
                ? 'bg-[#0E1210] text-white border-[#0E1210]'
                : 'bg-[#EFECE6] text-tinta border-[#E4E2DD] hover:bg-[#E4E2DD]'
            }`}
            title="Líder de Equipo: Intermediaria y coordinación directa de mano de obra en piso"
          >
            <span className="w-4 h-4 rounded-[4px] bg-[#ECF4CE] text-[#243016] text-[9px] font-bold flex items-center justify-center">
              LZ
            </span>
            <span>Liz · Líder de Equipo (Piso)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-stone-500 mr-1">
            Jornada 07:30–16:30:
          </span>
          {(
            [
              {
                id: 'OPERACION_CONTINUA',
                label: 'Flujo continuo activo',
              },
              {
                id: 'PAUSA_DESAYUNO',
                label: 'Desayuno ~08:30 (15m)',
              },
              {
                id: 'PAUSA_ALMUERZO',
                label: 'Almuerzo (45–60m)',
              },
            ] as const
          ).map((est) => {
            const activo = sesionJornada?.estado === est.id;
            return (
              <button
                key={est.id}
                type="button"
                onClick={() => cambiarEstadoJornada(est.id)}
                className={`px-2.5 py-1 rounded-[7px] text-[11px] font-semibold border transition-colors cursor-pointer ${
                  activo
                    ? 'bg-[#ECF4CE] text-[#243016] border-[#6E8B14]'
                    : 'bg-[#F6F5F0] text-stone-600 border-[#E4E2DD] hover:text-tinta'
                }`}
              >
                {est.label}
              </button>
            );
          })}
        </div>
      </section>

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
                      : 'bg-white text-[#B42318]'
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
          VISTA 1: TABLERO DE TAREAS BENTO (4 COLUMNAS ESTANDARIZADAS CON MÁS AIRE)
         ==================================================================== */}
      {subVista === 'TABLERO_TAREAS' && (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 xl:gap-5 items-start">
          {/* Columna 1: POR HACER */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 sm:p-4.5 space-y-3.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="eyebrow text-stone-700 font-bold tracking-wider">POR HACER</h2>
              <span className="min-w-[22px] h-5 px-1.5 rounded-[5px] bg-white border border-[#E4E2DD] text-stone-800 font-bold text-[11px] tabular-nums flex items-center justify-center shadow-2xs">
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

          {/* Columna 2: EN CURSO */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 sm:p-4.5 space-y-3.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="eyebrow text-stone-700 font-bold tracking-wider">EN CURSO</h2>
              <span className="min-w-[22px] h-5 px-1.5 rounded-[5px] bg-[#0E1210] text-[#B4D927] font-bold text-[11px] tabular-nums flex items-center justify-center shadow-2xs">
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

          {/* Columna 3: EN ESPERA */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 sm:p-4.5 space-y-3.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="eyebrow text-stone-700 font-bold tracking-wider">EN ESPERA</h2>
              <span
                className={`min-w-[22px] h-5 px-1.5 rounded-[5px] font-bold text-[11px] tabular-nums flex items-center justify-center shadow-2xs ${
                  colAcopioYAviso.length > 0
                    ? 'bg-[#B42318] text-white'
                    : 'bg-white border border-[#E4E2DD] text-stone-700'
                }`}
              >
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

          {/* Columna 4: TERMINADAS */}
          <div className="rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 sm:p-4.5 space-y-3.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="eyebrow text-stone-700 font-bold tracking-wider">TERMINADAS</h2>
              <span className="min-w-[22px] h-5 px-1.5 rounded-[5px] bg-[#0E1210] text-[#B4D927] font-bold text-[11px] tabular-nums flex items-center justify-center shadow-2xs">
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
                            className="appearance-none w-full min-h-[34px] pl-2.5 pr-8 rounded-[8px] bg-white border border-[#E4E2DD] text-[12px] font-semibold text-tinta cursor-pointer truncate focus:outline-none focus:border-[#6E8B14]"
                          >
                            {ORDEN_ZONAS.map((zId) => (
                              <option key={zId} value={zId}>
                                {ZONAS[zId].corto}
                              </option>
                            ))}
                          </select>
                          <SittoIcon
                            name="abajo"
                            className="w-3.5 h-3.5 text-stone-600 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
