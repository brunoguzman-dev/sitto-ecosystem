'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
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
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Planificación de materiales, previsiones y recomendaciones."
      >
        <Mod12SubNav pathname={clean} />
      </ErpModuleHeader>

      {renderScreen()}
    </div>
  );
}
