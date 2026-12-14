'use client';

import React, { useEffect, useState } from 'react';
import { SittoAuthenticatedHomeView } from '@/components/home/SittoAuthenticatedHomeView';
import { SittoHomeView } from '@/components/home/SittoHomeView';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

export default function SittoHomePage() {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const [verLandingPublica, setVerLandingPublica] = useState(false);

  useEffect(() => {
    let activo = true;
    void asegurarRehidratacionSitto()
      .then(() => sincronizarSesionServidorSiAplica(false))
      .then(() => {
        if (!activo || typeof window === 'undefined') return;
        const params = new URLSearchParams(window.location.search);
        const vistaParam = params.get('vista')?.toUpperCase();
        const sesionActual = useSittoOpsStore.getState().sesionAuthActiva;
        if (!sesionActual || !vistaParam) return;

        const tareaParam = params.get('tareaId');
        const tareaSuffix = tareaParam ? `&tareaId=${encodeURIComponent(tareaParam)}` : '';

        if (vistaParam === 'ADMIN_GOBERNANZA' || vistaParam === 'DATOS') {
          window.location.replace(
            vistaParam === 'DATOS' ? '/erp?modulo=ERP_CONTABILIDAD_BI' : '/erp'
          );
          return;
        }

        if (
          vistaParam === 'TORRE' ||
          vistaParam === 'PISO' ||
          vistaParam === 'MI_SESION' ||
          vistaParam === 'MODALIDAD' ||
          vistaParam === 'EQUIPO' ||
          vistaParam === 'CHATS'
        ) {
          const seccionDestino =
            vistaParam === 'MODALIDAD'
              ? 'CALENDARIO'
              : vistaParam === 'EQUIPO'
                ? 'EQUIPO'
                : vistaParam === 'CHATS'
                  ? 'CHATS'
                  : vistaParam === 'MI_SESION'
                    ? 'MI_ESPACIO'
                    : 'TAREAS';
          window.location.replace(`/workspaces?seccion=${seccionDestino}${tareaSuffix}`);
        }
      });
    return () => {
      activo = false;
    };
  }, []);

  if (sesionAuthActiva && !verLandingPublica) {
    return (
      <SittoAuthenticatedHomeView
        onViewPublicLanding={() => setVerLandingPublica(true)}
      />
    );
  }

  return (
    <>
      {sesionAuthActiva && verLandingPublica && (
        <div className="sticky top-0 z-50 border-b border-[var(--studio-border)] bg-[var(--studio-rail)] px-4 py-2 flex items-center justify-between gap-2 text-[12px]">
          <span className="text-[var(--studio-body)] truncate">
            Sesión iniciada como <strong className="text-[var(--studio-ink)]">{sesionAuthActiva.nombre}</strong>
          </span>
          <button
            type="button"
            onClick={() => setVerLandingPublica(false)}
            className="px-3 py-1 rounded-[8px] bg-[#6E8B14] text-white font-semibold cursor-pointer shrink-0"
          >
            Volver a mi panel de inicio
          </button>
        </div>
      )}
      <SittoHomeView />
    </>
  );
}
