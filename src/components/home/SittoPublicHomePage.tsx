'use client';

import React, { useEffect, useState } from 'react';
import { AboutAndDock } from '@/components/home/AboutAndDock';
import { EcosystemDirectory } from '@/components/home/EcosystemDirectory';
import { FutureRoadmapSection } from '@/components/home/FutureRoadmapSection';
import { HomeFaqAndFooter } from '@/components/home/HomeFaqAndFooter';
import { HomeHero } from '@/components/home/HomeHero';
import { HomeNavbar } from '@/components/home/HomeNavbar';
import { ModuleBentoShowcase } from '@/components/home/ModuleBentoShowcase';
import { SittoIdSection } from '@/components/home/SittoIdSection';
import { SpotlightCarousel } from '@/components/home/SpotlightCarousel';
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
  const esOscuro = temaVisual !== 'CLARO';

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('sitto-high-contrast');
    root.classList.toggle('sitto-dark', esOscuro);
    const color = esOscuro ? '#090A0C' : '#F7F8FA';
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute('content', color);
    });
  }, [esOscuro]);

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
        <AboutAndDock />
        <ModuleBentoShowcase />
        <SittoIdSection isAuthenticated={isAuthenticated} />
        <SpotlightCarousel />
        <FutureRoadmapSection />
        <EcosystemDirectory />
        <HomeFaqAndFooter isAuthenticated={isAuthenticated} />
      </main>
    </div>
  );
}
