'use client';

import React, { useEffect, useState } from 'react';
import { SittoIcon } from '@/components/brand/SittoIcon';

export function PwaRegistrar() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    // 1. Registro del Service Worker
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          console.info('[PWA] Service Worker registrado con alcance:', reg.scope);
        })
        .catch((err) => {
          console.warn('[PWA] Error registrando Service Worker:', err);
        });
    }

    // 2. Monitoreo de conectividad real en piso
    const handleOnline = () => setOffline(false);
    const handleOffline = () => setOffline(true);

    if (typeof window !== 'undefined') {
      setOffline(!navigator.onLine);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!offline) return null;

  return (
    <aside
      aria-label="Estado de conexión en almacén"
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92%] sm:w-auto px-4 py-2.5 rounded-[12px] bg-[#0E1210] border border-[#243016] text-white shadow-xl flex items-center justify-between gap-3 animate-fade-up"
    >
      <div className="flex items-center gap-2.5">
        <span className="w-2.5 h-2.5 rounded-full bg-[#B4D927] animate-pulse shrink-0" />
        <p className="text-[12px] sm:text-[13px] font-medium leading-tight">
          <span className="font-bold text-[#B4D927]">Modo Cámara de Frío (Sin señal):</span>{' '}
          Tus acciones se guardan en el dispositivo.
        </p>
      </div>
      <span className="px-2 py-0.5 rounded-[5px] bg-[#243016] border border-[#3B4D1F] text-[10px] font-bold text-[#B4D927] uppercase tracking-wider shrink-0">
        Offline OK
      </span>
    </aside>
  );
}
