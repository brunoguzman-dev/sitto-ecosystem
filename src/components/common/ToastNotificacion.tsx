'use client';

import React, { useEffect } from 'react';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { SittoIcon } from '@/components/brand/SittoIcon';

/**
 * Toast flotante global para avisos operativos en tiempo real.
 * Posicionado debajo del header superior (top-20) para no obstruir
 * la barra de navegación táctil inferior en dispositivos móviles.
 * Se auto-cierra tras 5.5 segundos o mediante interacción manual.
 */
export function ToastNotificacion() {
  const {
    toastActivo,
    cerrarToast,
    marcarNotificacionLeida,
    navegarDesdeNotificacion,
  } = useSittoOpsStore();

  useEffect(() => {
    if (!toastActivo) return;
    const timer = setTimeout(() => {
      cerrarToast();
    }, 5500);
    return () => clearTimeout(timer);
  }, [toastActivo, cerrarToast]);

  if (!toastActivo) return null;

  const esVino = toastActivo.nivel === 'CRITICA_VINO';
  const esOliva = toastActivo.nivel === 'OPERATIVA_OLIVA';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-20 right-3.5 sm:right-6 z-50 max-w-sm w-[calc(100%-1.75rem)] rounded-[16px] bg-[#0E1210] text-white border border-[#353734] shadow-pop p-4 animate-fade-up space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              esVino
                ? 'bg-vino'
                : esOliva
                ? 'bg-[#6E8B14]'
                : 'bg-[#B4D927]'
            }`}
          />
          <span className="eyebrow text-[#B4D927]">
            {esVino ? 'DESVÍO URGENTE' : esOliva ? 'RESPUESTA OFICIAL' : 'AVISO DEL EQUIPO'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            marcarNotificacionLeida(toastActivo.id);
            cerrarToast();
          }}
          className="text-stone-400 hover:text-white cursor-pointer p-0.5"
          aria-label="Cerrar notificación"
        >
          <SittoIcon name="cerrar" className="w-4 h-4" />
        </button>
      </div>

      <div>
        <p className="text-[14px] font-semibold text-white">
          {toastActivo.titulo}
        </p>
        <p className="text-[12px] text-stone-300 mt-0.5 leading-snug">
          {toastActivo.mensaje}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          {toastActivo.nroPallet && (
            <span className="px-2 py-0.5 rounded-[5px] bg-[#1F2421] border border-[#353734] font-sans tabular-nums text-[11px] text-white font-semibold">
              {toastActivo.nroPallet}
            </span>
          )}
          {toastActivo.ubicacionWMS && (
            <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] font-sans tabular-nums text-[11px] text-[#243016] font-bold">
              {toastActivo.ubicacionWMS}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            navegarDesdeNotificacion(toastActivo);
            cerrarToast();
          }}
          className="px-3 py-1 rounded-[7px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer shrink-0 transition-colors"
        >
          {toastActivo.accionEtiqueta || 'Ver en pantalla'}
        </button>
      </div>
    </div>
  );
}
