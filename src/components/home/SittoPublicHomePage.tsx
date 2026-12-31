'use client';

import React, { useEffect, useState } from 'react';
import { FutureRoadmapSection } from '@/components/home/FutureRoadmapSection';
import { HomeFaqAndFooter } from '@/components/home/HomeFaqAndFooter';
import { HomeHero } from '@/components/home/HomeHero';
import { HomeNavbar } from '@/components/home/HomeNavbar';
import { HomeSolutionsGrid } from '@/components/home/HomeSolutionsGrid';
import { SittoIdSection } from '@/components/home/SittoIdSection';
import { applySittoThemeToDom } from '@/lib/sitto-theme';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

export function SittoPublicHomePage({
  initialAuthenticated = false,
}: {
  initialAuthenticated?: boolean;
}) {
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const [clientSynced, setClientSynced] = useState(false);

  useEffect(() => {
    applySittoThemeToDom(temaVisual);
  }, [temaVisual]);

  useEffect(() => {
    let active = true;
    void asegurarRehidratacionSitto()
      .then(() => sincronizarSesionServidorSiAplica(false))
      .finally(() => {
        if (active) {
          setClientSynced(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const isAuthenticated = clientSynced
    ? Boolean(sesionAuthActiva)
    : initialAuthenticated || Boolean(sesionAuthActiva);

  return (
    <div className="studio-canvas min-h-screen flex flex-col">
      <HomeNavbar isAuthenticated={isAuthenticated} />
      <main className="flex-1">
        <HomeHero isAuthenticated={isAuthenticated} />
        <HomeSolutionsGrid />
        <FutureRoadmapSection />
        <SittoIdSection isAuthenticated={isAuthenticated} />
        <HomeFaqAndFooter isAuthenticated={isAuthenticated} />
      </main>
    </div>
  );
}
