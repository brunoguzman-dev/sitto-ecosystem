'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { Mod12SubNav } from './mod12-client';
import {
  Mod12ForecastsView,
  Mod12OverviewHub,
} from './Mod12OverviewAndForecastsViews';
import {
  Mod12RecommendationsView,
  Mod12ReportsView,
  Mod12WizardView,
} from './Mod12WizardRecommendationsAndReportsViews';

export function ErpMrpModule12Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderScreen = () => {
    switch (clean) {
      case '/erp/mrp':
        return <Mod12OverviewHub />;
      case '/erp/mrp/forecasts':
        return <Mod12ForecastsView />;
      case '/erp/mrp/wizard':
        return <Mod12WizardView />;
      case '/erp/mrp/recommendations':
        return <Mod12RecommendationsView />;
      case '/erp/mrp/reports':
        return <Mod12ReportsView />;
      default:
        return <Mod12OverviewHub />;
    }
  };

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
          <div>
            <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
              {resolved.submodule?.label ?? resolved.module.label}
            </h1>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              {resolved.module.label} — Planificación de Materiales, Pegging Multinivel y Recomendaciones
            </p>
          </div>
          {resolved.submodule?.objType && (
            <span className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11px] font-semibold text-[var(--studio-ink)] shrink-0">
              ObjType {resolved.submodule.objType}
            </span>
          )}
        </div>
        <Mod12SubNav pathname={clean} />
      </div>

      {renderScreen()}
    </div>
  );
}
