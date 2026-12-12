'use client';

import React, { useEffect } from 'react';
import { SittoHomeView } from '@/components/home/SittoHomeView';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

export default function SittoHomePage() {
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

  return <SittoHomeView />;
}
