'use client';

import React, { useEffect } from 'react';
import { AccountSegmentOnboardingModal } from '@/components/auth/AccountSegmentOnboardingModal';
import { ToastNotificacion } from '@/components/common/ToastNotificacion';
import { DualWorkspaceConnectSummary } from '@/components/overview/DualWorkspaceConnectSummary';
import { OverviewEcosystemBento } from '@/components/overview/OverviewEcosystemBento';
import { OverviewHeader } from '@/components/overview/OverviewHeader';
import { OverviewPulseMetrics } from '@/components/overview/OverviewPulseMetrics';
import { OverviewSupportStrip } from '@/components/overview/OverviewSupportStrip';
import { OverviewTopBar } from '@/components/overview/OverviewTopBar';
import type {
  OverviewConnectSummary,
  OverviewUserProfile,
  OverviewWorkSummary,
} from '@/components/overview/overview-types';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

export function SittoOverviewClient({
  user,
  workSummary,
  connectSummary,
}: {
  user: OverviewUserProfile;
  workSummary: OverviewWorkSummary;
  connectSummary: OverviewConnectSummary;
}) {
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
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
    void asegurarRehidratacionSitto().then(() =>
      sincronizarSesionServidorSiAplica(Boolean(user.needsClientRefresh))
    );
  }, [user.needsClientRefresh]);

  return (
    <div className="studio-canvas min-h-screen flex flex-col">
      <OverviewTopBar user={user} connectSummary={connectSummary} />

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-7 sm:py-10 space-y-9">
        <OverviewHeader user={user} connectSummary={connectSummary} />
        <OverviewPulseMetrics
          workSummary={workSummary}
          connectSummary={connectSummary}
        />
        <DualWorkspaceConnectSummary
          workSummary={workSummary}
          connectSummary={connectSummary}
        />
        <OverviewEcosystemBento />
        <OverviewSupportStrip handle={user.handle} />
      </main>

      <AccountSegmentOnboardingModal />
      <ToastNotificacion />
    </div>
  );
}
