'use client';

import React, { useState, useEffect } from 'react';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { DestinatarioNotificacion } from '@/types/sitto-ops';
import {
  obtenerEstadoPermisoNotificacion,
  solicitarPermisoNotificacion,
  EstadoPermisoNotificacion,
} from '@/lib/dispositivo-notificaciones';

interface NotificacionesDrawerProps {
  abierto: boolean;
  onClose: () => void;
}

function haceMinutos(ts: number) {
  const diff = Math.max(1, Math.round((Date.now() - ts) / 60_000));
  return diff === 1 ? 'hace 1 min' : `hace ${diff} min`;
}

/**
 * Drawer lateral / inferior accesible para visualización y gestión de avisos y alertas operativas.
 * Responsivo: se presenta como bottom sheet en móvil y como panel de control lateral/derecho en desktop.
 */
export function NotificacionesDrawer({
  abierto,
  onClose,
}: NotificacionesDrawerProps) {
  const {
    notificaciones,
    marcarNotificacionLeida,
    marcarTodasNotificacionesLeidas,
    navegarDesdeNotificacion,
    dispararNotificacionPrueba,
  } = useSittoOpsStore();

  const [filtroNotif, setFiltroNotif] =
    useState<DestinatarioNotificacion | 'TODAS'>('TODAS');
  const [permisoNotif, setPermisoNotif] =
    useState<EstadoPermisoNotificacion>('default');

  useEffect(() => {
    setPermisoNotif(obtenerEstadoPermisoNotificacion());
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [abierto, onClose]);

  if (!abierto) return null;

  const noLeidas = notificaciones.filter((n) => !n.leida);
  const notificacionesFiltradas = notificaciones.filter((n) => {
    if (filtroNotif === 'TODAS') return true;
    return n.destinatario === filtroNotif;
  });

  const handleActivarNotificaciones = async () => {
    const ok = await solicitarPermisoNotificacion();
    const estado = obtenerEstadoPermisoNotificacion();
    setPermisoNotif(estado);
    if (ok) {
      await dispararNotificacionPrueba();
    }
  };

  const conteos: Record<string, number> = {
    TODAS: notificaciones.length,
    SUPERVISION: notificaciones.filter((n) => n.destinatario === 'SUPERVISION').length,
    PISO: notificaciones.filter((n) => n.destinatario === 'PISO').length,
    UBICACION: notificaciones.filter((n) => n.destinatario === 'UBICACION').length,
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-[#0E1210]/70 transition-opacity"
        onClick={onClose}
      />
      <section
        aria-label="Panel de avisos y notificaciones"
        className="fixed inset-x-0 bottom-0 md:bottom-auto md:top-16 md:right-5 md:left-auto md:w-[460px] z-50 rounded-t-[24px] md:rounded-[18px] bg-white border-t md:border border-[#E4E2DD] shadow-sheet md:shadow-pop p-4 sm:p-5 max-h-[88vh] md:max-h-[82vh] flex flex-col animate-sheet-up md:animate-fade-up"
      >
        {/* Manija táctil de arrastre en móvil */}
        <div className="md:hidden w-12 h-1.5 rounded-full bg-stone-300 mx-auto mb-3 shrink-0" />

        {/* Cabecera del panel */}
        <div className="flex items-center justify-between border-b border-[#E4E2DD] pb-3 shrink-0">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <h3 className="text-[17px] font-bold text-tinta tracking-tight">
                Avisos del Equipo
              </h3>
              {noLeidas.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#B42318] text-white text-[11px] font-bold tabular-nums">
                  {noLeidas.length} sin leer
                </span>
              )}
            </div>
            <p className="text-[11px] text-stone-600">
              Desvíos, autorizaciones y comunicación en tiempo real.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {noLeidas.length > 0 && (
              <button
                type="button"
                onClick={marcarTodasNotificacionesLeidas}
                className="text-[11.5px] font-semibold text-[#556D10] hover:underline cursor-pointer px-2 py-1"
              >
                Marcar leídos
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-stone-700 cursor-pointer transition-colors"
              aria-label="Cerrar avisos"
            >
              <SittoIcon name="cerrar" className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Banner de Integración con Notificaciones del Dispositivo (OS / Celular / PC) */}
        <div className="my-2.5 p-2.5 rounded-[10px] bg-[#F7FAEB] border border-[#D8E99D] flex items-center justify-between gap-2.5 text-[12px] shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <SittoIcon name="alerta" className="w-4 h-4 text-[#6E8B14] shrink-0" />
            <div className="min-w-0">
              <span className="font-bold text-[#243016] block leading-tight">
                {permisoNotif === 'granted'
                  ? 'Avisos en tu dispositivo activos'
                  : permisoNotif === 'denied'
                  ? 'Avisos en dispositivo bloqueados'
                  : 'Avisos al celular o computadora'}
              </span>
              <span className="text-[10.5px] text-stone-600 truncate block mt-0.5">
                {permisoNotif === 'granted'
                  ? 'Recibirás respuestas de supervisión y desvíos en el panel del sistema'
                  : permisoNotif === 'denied'
                  ? 'Permitilas desde el candado de la barra del navegador'
                  : 'Te avisará con sonido y vibración ante respuestas y asignaciones'}
              </span>
            </div>
          </div>
          {permisoNotif !== 'denied' && (
            <button
              type="button"
              onClick={handleActivarNotificaciones}
              className="px-2.5 py-1 rounded-[6px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11px] font-bold shrink-0 cursor-pointer transition-colors shadow-2xs"
            >
              {permisoNotif === 'granted' ? 'Probar' : 'Activar'}
            </button>
          )}
        </div>

        {/* Segmented Control por Destinatario con conteos individuales */}
        <div className="grid grid-cols-4 gap-1 bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD] my-2.5 shrink-0">
          {(
            [
              { id: 'TODAS', label: 'Todos' },
              { id: 'SUPERVISION', label: 'Supervisión' },
              { id: 'PISO', label: 'Operadores' },
              { id: 'UBICACION', label: 'Guardado' },
            ] as { id: DestinatarioNotificacion | 'TODAS'; label: string }[]
          ).map((f) => {
            const sel = filtroNotif === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFiltroNotif(f.id)}
                className={`py-1.5 px-1 rounded-[7px] text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 truncate ${
                  sel
                    ? 'bg-[#0E1210] text-white shadow-2xs'
                    : 'text-stone-600 hover:text-tinta font-medium'
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`text-[9.5px] font-bold tabular-nums px-1 py-0.2 rounded-[4px] ${
                    sel
                      ? 'bg-[#1F2421] text-stone-200'
                      : 'bg-white text-stone-600 border border-[#E4E2DD]'
                  }`}
                >
                  {conteos[f.id]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Lista Scrollable con Bloques Diferenciados de Alto Contraste */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
          {notificacionesFiltradas.length === 0 ? (
            <div className="py-12 text-center space-y-1">
              <p className="text-[14px] font-semibold text-tinta">
                Sin avisos pendientes
              </p>
              <p className="text-[12px] text-stone-500">
                No hay mensajes en esta categoría por el momento.
              </p>
            </div>
          ) : (
            notificacionesFiltradas.map((n) => {
              const esVino = n.nivel === 'CRITICA_VINO';
              const esOliva = n.nivel === 'OPERATIVA_OLIVA';

              return (
                <article
                  key={n.id}
                  className={`rounded-[14px] p-4 space-y-3 transition-colors border shadow-2xs ${
                    n.leida
                      ? 'bg-[#F6F5F0] border-[#E4E2DD] opacity-80'
                      : esVino
                      ? 'bg-[#FFF5F5] border-[#FDA29B] border-l-[5px] border-l-[#B42318]'
                      : esOliva
                      ? 'bg-[#F7FAEB] border-[#D8E99D] border-l-[5px] border-l-[#6E8B14]'
                      : 'bg-white border-[#E4E2DD] border-l-[5px] border-l-[#353734]'
                  }`}
                >
                  {/* Cabecera del aviso */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[6px] text-[10.5px] font-bold uppercase tracking-wider ${
                        n.leida
                          ? 'bg-white text-stone-600 border border-[#E4E2DD]'
                          : esVino
                          ? 'bg-[#B42318] text-white shadow-2xs'
                          : esOliva
                          ? 'bg-[#ECF4CE] text-[#243016] border border-[#8FB31A]'
                          : 'bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]'
                      }`}
                    >
                      <SittoIcon
                        name={esVino ? 'alerta' : esOliva ? 'confirmar' : 'foco'}
                        className="w-3 h-3"
                      />
                      <span>
                        {esVino
                          ? 'Desvío / Prioridad Alta'
                          : esOliva
                          ? 'Respuesta de Supervisión'
                          : 'Aviso General'}
                      </span>
                    </span>
                    <span className="text-[11px] font-sans font-medium text-stone-500 shrink-0 tabular-nums">
                      {haceMinutos(n.ts)}
                    </span>
                  </div>

                  {/* Título y Mensaje */}
                  <div className="space-y-1">
                    <h4
                      className={`text-[14.5px] font-bold leading-snug ${
                        n.leida ? 'text-stone-700' : 'text-tinta'
                      }`}
                    >
                      {n.titulo}
                    </h4>

                    {/* Si es respuesta de supervisión, bloque destacado para máxima legibilidad */}
                    {esOliva ? (
                      <div className="bg-white rounded-[10px] p-3 border border-[#D8E99D] mt-2 space-y-1 shadow-2xs">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E8B14] block">
                          Indicación Oficial de Supervisión
                        </span>
                        <p className="text-[13px] sm:text-[14px] font-semibold text-tinta leading-relaxed">
                          &ldquo;{n.mensaje}&rdquo;
                        </p>
                      </div>
                    ) : (
                      <p className="text-[12.5px] text-stone-700 leading-relaxed font-normal">
                        {n.mensaje}
                      </p>
                    )}
                  </div>

                  {/* Referencias operativas (Pallet + Ubicación) + CTA de acción directa */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1.5 border-t border-[#E4E2DD]">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {n.codigoDocumento && (
                        <span className="px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-stone-700 border border-[#E4E2DD] font-sans tabular-nums text-[10.5px] font-bold">
                          {n.codigoDocumento}
                        </span>
                      )}
                      {n.nroPallet && (
                        <span className="px-2 py-0.5 rounded-[5px] bg-[#0E1210] text-white font-sans tabular-nums text-[10.5px] font-bold">
                          {n.nroPallet}
                        </span>
                      )}
                      {n.ubicacionWMS && (
                        <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] border border-[#D8E99D] font-sans tabular-nums text-[10.5px] font-bold">
                          {n.ubicacionWMS}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        marcarNotificacionLeida(n.id);
                        navegarDesdeNotificacion(n);
                        onClose();
                      }}
                      className={`px-3 py-1.5 rounded-[7px] text-white text-[11px] font-bold transition-colors cursor-pointer self-start sm:self-auto shrink-0 shadow-2xs inline-flex items-center gap-1 ${
                        esVino
                          ? 'bg-[#B42318] hover:bg-[#911d13]'
                          : 'bg-[#0E1210] hover:bg-[#243016]'
                      }`}
                    >
                      <span>{n.accionEtiqueta || 'Ver en pantalla'}</span>
                      <span>&rarr;</span>
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    </>
  );
}
