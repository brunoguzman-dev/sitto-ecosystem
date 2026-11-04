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
import { ToastNotificacion } from '@/components/common/ToastNotificacion';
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
      <div
        style={{
          minHeight: '100vh',
          backgroundColor: '#F6F5F0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Plus Jakarta Sans", "Helvetica Neue", Arial, sans-serif',
        }}
        className="min-h-screen bg-papel flex items-center justify-center p-6"
      >
        <div
          style={{
            maxWidth: '320px',
            width: '100%',
            backgroundColor: '#FFFFFF',
            border: '1px solid #E4E2DD',
            borderRadius: '16px',
            padding: '28px 24px',
            textAlign: 'center',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
          className="card p-6 text-center space-y-3 max-w-xs w-full"
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              marginBottom: '14px',
            }}
          >
            <SittoLogo
              variant="color"
              className="h-7 w-auto mx-auto"
              style={{ height: '28px', width: 'auto', maxHeight: '28px' }}
            />
          </div>
          <p
            style={{
              fontSize: '13px',
              fontWeight: 500,
              color: '#57534E',
              margin: 0,
              fontFamily: 'inherit',
              letterSpacing: '-0.01em',
            }}
            className="text-[13px] font-medium text-stone-600"
          >
            Cargando Sitto Ops...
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

        {/* 3. CONTENIDO PRINCIPAL ADAPTABLE: Zonas seguras para evitar colisiones con Notch y Barra Inferior */}
        <main className="flex-1 max-w-[1440px] w-full min-w-0 mx-auto px-4 sm:px-6 lg:px-9 xl:px-12 pt-4 sm:pt-6 lg:pt-8 pb-32 sm:pb-36 lg:pb-14">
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
      <ToastNotificacion />
    </div>
  );
}
