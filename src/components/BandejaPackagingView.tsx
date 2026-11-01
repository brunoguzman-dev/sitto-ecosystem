'use client';

import React, { useState } from 'react';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { SittoCelda } from '@/components/brand/SittoLogo';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { TIPOS, ZONAS } from '@/data/sitto-catalog';
import { minutosTarea } from '@/lib/ops-logic';
import { PlanoAlmacenView } from '@/components/PlanoAlmacenView';

type SubVistaUbicacion = 'PLANO_INTERACTIVO' | 'TAREAS_UBICACION';

export function BandejaPackagingView() {
  const {
    tareas,
    miembros,
    iniciarTarea,
    completarTarea,
    enviarAPackaging,
    destrabarTarea,
  } = useSittoOpsStore();

  const [subVista, setSubVista] = useState<SubVistaUbicacion>('PLANO_INTERACTIVO');
  const [ubicacionEnPlano, setUbicacionEnPlano] = useState<string>('AMU-001-021-003');

  const enPalletizado = tareas.filter(
    (t) =>
      (t.tipo === 'UBICACION_PALLET' ||
        t.tipo === 'ETIQUETADO_PACKAGING' ||
        t.zona === 'ZONA_PACKAGING') &&
      t.estado !== 'COMPLETADA'
  );

  const enRecepcionPrevio = tareas.filter(
    (t) => t.tipo === 'INBOUND_RECEPCION' && t.estado !== 'COMPLETADA'
  );

  const ubicadosHoy = tareas.filter(
    (t) =>
      t.estado === 'COMPLETADA' &&
      (t.tipo === 'UBICACION_PALLET' || t.tipo === 'ETIQUETADO_PACKAGING')
  );

  const verUbicacionEnPlano = (codigo?: string) => {
    setUbicacionEnPlano(codigo || 'AMU-001-021-003');
    setSubVista('PLANO_INTERACTIVO');
  };

  return (
    <div className="space-y-4">
      {/* ====================================================================
          CABECERA BENTO + SELECTOR DE VISTAS SEPARADAS (PLANO RACKS vs TAREAS)
         ==================================================================== */}
      <section className="card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[#0E1210] text-white text-[11px] font-semibold">
              <SittoCelda tone="oliva" className="w-2.5 h-2.5 rounded-[2px]" />
              <span>LUGARES Y GUARDADO</span>
            </span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] text-[11px] font-semibold">
              Almacén Seco y Cámara de Frío
            </span>
          </div>
          <h1 className="text-[22px] sm:text-[26px] font-bold text-tinta tracking-[-0.03em] leading-tight">
            Lugares y Guardado de Mercadería
          </h1>
          <p className="text-[12px] text-stone-600 font-normal">
            Consultá el mapa de estanterías y las tareas de guardado pendientes.
          </p>
        </div>

        {/* Pestañas separadas en riel sólido Stone 100 */}
        <div
          role="tablist"
          aria-label="Vistas de Almacén y Packaging"
          className="grid grid-cols-2 gap-1 bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD] shrink-0 w-full lg:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subVista === 'PLANO_INTERACTIVO'}
            onClick={() => setSubVista('PLANO_INTERACTIVO')}
            className={`min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-[7px] text-[12px] sm:text-[13px] whitespace-nowrap flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
              subVista === 'PLANO_INTERACTIVO'
                ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                : 'text-stone-600 hover:text-tinta font-medium'
            }`}
          >
            <SittoIcon
              name="ubicacion"
              className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                subVista === 'PLANO_INTERACTIVO' ? 'text-[#B4D927]' : 'text-stone-500'
              }`}
            />
            <span className="sm:hidden">Estanterías</span>
            <span className="hidden sm:inline">Plano de estanterías</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subVista === 'TAREAS_UBICACION'}
            onClick={() => setSubVista('TAREAS_UBICACION')}
            className={`min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-[7px] text-[12px] sm:text-[13px] whitespace-nowrap flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
              subVista === 'TAREAS_UBICACION'
                ? 'bg-[#0E1210] text-white font-semibold shadow-2xs'
                : 'text-stone-600 hover:text-tinta font-medium'
            }`}
          >
            <SittoIcon
              name="caja"
              className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                subVista === 'TAREAS_UBICACION' ? 'text-[#B4D927]' : 'text-stone-500'
              }`}
            />
            <span className="sm:hidden">Guardado</span>
            <span className="hidden sm:inline">Tareas de Guardado</span>
            <span
              className={`px-1.5 py-0.2 rounded-[5px] text-[10px] sm:text-[11px] font-mono font-bold ${
                subVista === 'TAREAS_UBICACION'
                  ? 'bg-[#1F2421] text-[#B4D927]'
                  : 'bg-white border border-[#E4E2DD] text-tinta'
              }`}
            >
              {enPalletizado.length}
            </span>
          </button>
        </div>
      </section>

      {/* ====================================================================
          VISTA 1: PLANO INTERACTIVO DE RACKS Y PASILLOS (GUÍA VISUAL)
         ==================================================================== */}
      {subVista === 'PLANO_INTERACTIVO' && (
        <div className="space-y-4 animate-fade-up">
          <PlanoAlmacenView key={ubicacionEnPlano} ubicacionInicial={ubicacionEnPlano} />
        </div>
      )}

      {/* ====================================================================
          VISTA 2: TAREAS DE GUARDADO Y PACKAGING (BENTO GRID SÓLIDO)
         ==================================================================== */}
      {subVista === 'TAREAS_UBICACION' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start animate-fade-up">
          {/* Columna Principal: Tareas listas para ubicar */}
          <div className="lg:col-span-8 rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 space-y-3">
            <div className="flex items-center justify-between px-1">
              <span className="eyebrow text-tinta">
                TAREAS DE GUARDADO PENDIENTES ({enPalletizado.length})
              </span>
              <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] text-[11px] font-semibold">
                {ubicadosHoy.length} guardadas hoy
              </span>
            </div>

            {enPalletizado.length === 0 ? (
              <div className="card p-8 text-center space-y-2">
                <p className="text-[16px] font-bold text-tinta">
                  No hay tareas pendientes de guardado
                </p>
                <p className="text-[13px] text-stone-500">
                  Cuando se termine de recibir mercadería en entrada, aparecerá aquí para guardar.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {enPalletizado.map((t) => {
                  const ops = miembros.filter((m) =>
                    t.asignadoAIds.includes(m.id)
                  );
                  const mins = minutosTarea(t);

                  return (
                    <article
                      key={t.id}
                      className={`rounded-[12px] bg-white p-4 sm:p-5 space-y-4 border shadow-2xs ${
                        t.estado === 'BLOQUEADA'
                          ? 'border-vino border-2'
                          : 'border-[#E4E2DD]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-[5px] bg-[#6E8B14] text-white text-[10px] font-bold uppercase">
                              {TIPOS[t.tipo].corto}
                            </span>
                            {t.cliente && (
                              <span className="px-2 py-0.5 rounded-[5px] bg-[#EFECE6] border border-[#E4E2DD] text-[11px] font-semibold text-tinta">
                                {t.cliente}
                              </span>
                            )}
                            <span className="text-[11px] text-stone-500 font-medium">
                              {ZONAS[t.zona].corto} — {mins}m
                            </span>
                          </div>

                          <h2 className="text-[18px] font-bold text-tinta tracking-tight">
                            {t.codigoDocumentoFisico}
                          </h2>
                          <p className="text-[13px] text-stone-600 font-normal">
                            {t.titulo}
                          </p>
                        </div>

                        <div className="text-right px-3 py-1.5 rounded-[8px] bg-[#EFECE6] border border-[#E4E2DD]">
                          <span className="eyebrow text-stone-500 block">BULTOS</span>
                          <span className="font-mono text-[15px] font-bold text-tinta">
                            {t.checksFisicos.cantidadCajasBultos ?? 1} cajas
                          </span>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[#E4E2DD] flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[12px] text-stone-600">
                          <span className="text-stone-500">Responsable:</span>
                          <span className="font-semibold text-tinta">
                            {ops.map((o) => o.nombre).join(', ') || 'Sin asignar'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {t.checksFisicos.ubicacionAsignada && (
                            <button
                              type="button"
                              onClick={() =>
                                verUbicacionEnPlano(t.checksFisicos.ubicacionAsignada)
                              }
                              className="min-h-[36px] px-3 py-1.5 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-tinta text-[12px] font-semibold border border-[#E4E2DD] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <SittoIcon name="ubicacion" className="w-3.5 h-3.5 text-stone-600" />
                              <span>Ver en plano</span>
                            </button>
                          )}

                          {t.estado === 'PENDIENTE' && (
                            <button
                              type="button"
                              onClick={() => iniciarTarea(t.id, ops[0]?.id)}
                              className="min-h-[36px] px-4 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer"
                            >
                              Comenzar
                            </button>
                          )}

                          {t.estado === 'EN_EJECUCION' && (
                            <button
                              type="button"
                              onClick={() => completarTarea(t.id)}
                              className="min-h-[36px] px-4 py-1.5 rounded-[8px] bg-[#0E1210] hover:bg-[#243016] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <SittoIcon name="confirmar" className="w-3.5 h-3.5 text-[#B4D927]" />
                              <span>Terminar guardado</span>
                            </button>
                          )}

                          {t.estado === 'BLOQUEADA' && (
                            <button
                              type="button"
                              onClick={() =>
                                destrabarTarea(
                                  t.id,
                                  'Ubicación validada por supervisión.'
                                )
                              }
                              className="min-h-[36px] px-4 py-1.5 rounded-[8px] bg-vino text-white text-[12px] font-semibold cursor-pointer"
                            >
                              Resolver y continuar
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Columna Lateral: Próximos ingresos desde Recepción */}
          <div className="lg:col-span-4 rounded-card bg-[#EFECE6] border border-[#E4E2DD] p-4 space-y-3">
            <span className="eyebrow text-tinta block px-1">
              EN RECEPCIÓN DE ENTRADA ({enRecepcionPrevio.length})
            </span>

            <div className="rounded-[12px] bg-white border border-[#E4E2DD] divide-y divide-[#E4E2DD] overflow-hidden">
              {enRecepcionPrevio.length === 0 ? (
                <div className="p-5 text-center text-[12px] text-stone-500">
                  No hay mercadería ingresando en este momento.
                </div>
              ) : (
                enRecepcionPrevio.map((t) => (
                  <div
                    key={t.id}
                    className="p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-tinta truncate">
                        {t.codigoDocumentoFisico}
                      </p>
                      <p className="text-[12px] text-stone-500 truncate mt-0.5">
                        {t.checksFisicos.cantidadCajasBultos ?? 1} bultos — {t.titulo}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => enviarAPackaging(t.id)}
                      className="px-3 py-1.5 rounded-[8px] bg-[#0E1210] hover:bg-[#243016] text-white text-[11px] font-semibold shrink-0 transition-colors cursor-pointer"
                    >
                      Pasar a guardado
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
