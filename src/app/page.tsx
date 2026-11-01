'use client';

import React, { useEffect, useState } from 'react';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { HeaderSitto } from '@/components/HeaderSitto';
import { SidebarSitto } from '@/components/SidebarSitto';
import { TorreControlView } from '@/components/TorreControlView';
import { TerminalPisoView } from '@/components/TerminalPisoView';
import { BandejaPackagingView } from '@/components/BandejaPackagingView';
import { TelemetriaSittoView } from '@/components/TelemetriaSittoView';
import {
  ModalNuevaTarea,
  ModalNube,
  ModalReporteOsvaldo,
} from '@/components/ModalesSitto';
import { SittoLogo } from '@/components/brand/SittoLogo';

export default function SittoOpsApp() {
  const { vista } = useSittoOpsStore();

  const [mounted, setMounted] = useState(false);
  const [modalNuevaTarea, setModalNuevaTarea] = useState(false);
  const [modalNube, setModalNube] = useState(false);
  const [modalOsvaldo, setModalOsvaldo] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const v = params.get('vista')?.toUpperCase();
      if (v === 'PISO' || v === 'TORRE' || v === 'PACKAGING' || v === 'DATOS') {
        useSittoOpsStore.getState().setVista(v as any);
      }
      const op = params.get('op');
      if (op) {
        useSittoOpsStore.getState().setOperador(op);
      }
    }
    const interval = setInterval(() => {
      setTick((t) => t + 1);
    }, 30_000);
    return () => clearInterval(interval);
  }, []);

  if (!mounted) {
    return (
      <div className="min-h-screen bg-papel flex items-center justify-center p-6">
        <div className="card p-6 text-center space-y-3 max-w-xs w-full">
          <SittoLogo variant="color" className="h-7 w-auto mx-auto" />
          <p className="text-[13px] font-medium text-stone-600">
            Cargando plataforma operativa...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-papel flex flex-col">
      {/* 1. NAVEGADOR LATERAL IZQUIERDO PARA PANTALLAS GRANDES (Desktop / SaaS Layout estilo SaasCa) */}
      <SidebarSitto
        onOpenNuevaTarea={() => setModalNuevaTarea(true)}
        onOpenNube={() => setModalNube(true)}
        onOpenReporteOsvaldo={() => setModalOsvaldo(true)}
      />

      <div className="flex-1 flex flex-col min-w-0 w-full lg:pl-60">
        {/* 2. HEADER MÓVIL Y TABLET (<1024px) */}
        <HeaderSitto
          onOpenNuevaTarea={() => setModalNuevaTarea(true)}
          onOpenNube={() => setModalNube(true)}
          onOpenReporteOsvaldo={() => setModalOsvaldo(true)}
        />

        {/* 3. CONTENIDO PRINCIPAL ADAPTABLE (Aprovecha todo el ancho de monitores grandes) */}
        <main className="flex-1 max-w-[1400px] w-full min-w-0 mx-auto px-3.5 sm:px-6 lg:px-8 xl:px-10 pt-4 sm:pt-6 pb-24 lg:pb-12">
          {vista === 'TORRE' && (
            <TorreControlView
              onOpenNuevaTarea={() => setModalNuevaTarea(true)}
            />
          )}
          {vista === 'PISO' && <TerminalPisoView />}
          {vista === 'PACKAGING' && <BandejaPackagingView />}
          {vista === 'DATOS' && <TelemetriaSittoView />}
        </main>
      </div>

      <ModalNuevaTarea
        abierto={modalNuevaTarea}
        onClose={() => setModalNuevaTarea(false)}
      />
      <ModalNube
        abierto={modalNube}
        onClose={() => setModalNube(false)}
      />
      <ModalReporteOsvaldo
        abierto={modalOsvaldo}
        onClose={() => setModalOsvaldo(false)}
      />
    </div>
  );
}
