'use client';

import { useEffect } from 'react';
import {
  SITTO_THEME_STORAGE_KEY,
  applySittoThemeToDom,
} from '@/lib/sitto-theme';
import {
  asegurarRehidratacionSitto,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

/**
 * Mantiene sincronizado el tema visual global (Claro por defecto u Oscuro)
 * entre el DOM (`html.sitto-dark`), `localStorage` y Zustand en todas las rutas.
 */
export function SittoThemeSynchronizer() {
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);

  useEffect(() => {
    let savedTheme: string | null = null;
    try {
      savedTheme = window.localStorage.getItem(SITTO_THEME_STORAGE_KEY);
      if (savedTheme !== 'OSCURO' && savedTheme !== 'CLARO') {
        const rawStore = window.localStorage.getItem('sitto-workspace-general-v6');
        if (rawStore) {
          const parsed = JSON.parse(rawStore) as {
            state?: { temaVisual?: string };
          };
          const storeTheme = parsed?.state?.temaVisual;
          if (storeTheme === 'OSCURO' || storeTheme === 'CLARO') {
            savedTheme = storeTheme;
          }
        }
      }
    } catch {
      // Ignorar errores de acceso a localStorage
    }

    if (savedTheme === 'OSCURO') {
      if (useSittoOpsStore.getState().temaVisual !== 'OSCURO') {
        useSittoOpsStore.getState().setTemaVisual('OSCURO');
      } else {
        applySittoThemeToDom('OSCURO');
      }
    } else {
      applySittoThemeToDom(useSittoOpsStore.getState().temaVisual);
    }

    void asegurarRehidratacionSitto().then(() => {
      applySittoThemeToDom(useSittoOpsStore.getState().temaVisual);
    });
  }, []);

  useEffect(() => {
    applySittoThemeToDom(temaVisual);
  }, [temaVisual]);

  return null;
}
