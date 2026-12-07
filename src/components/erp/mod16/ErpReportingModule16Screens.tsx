'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { Mod16SubNav } from './mod16-client';
import {
  Mod16OverviewHub,
  Mod16QueryManagerScreen,
  Mod16StandardCatalogScreen,
} from './Mod16CatalogAndQueryViews';
import {
  Mod16LayoutsScreen,
  Mod16SchedulesScreen,
} from './Mod16LayoutsAndSchedulesViews';
import {
  Mod16AiCopilotScreen,
  Mod16DashboardsScreen,
  Mod16PivotScreen,
} from './Mod16AnalyticsAndAiViews';

export function ErpReportingModule16Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  let screenContent: React.ReactNode;

  switch (pathname) {
    case '/erp/reports':
      screenContent = <Mod16OverviewHub />;
      break;
    case '/erp/reports/catalog':
      screenContent = <Mod16StandardCatalogScreen />;
      break;
    case '/erp/reports/query-manager':
      screenContent = <Mod16QueryManagerScreen />;
      break;
    case '/erp/reports/layouts':
      screenContent = <Mod16LayoutsScreen />;
      break;
    case '/erp/reports/dashboards':
      screenContent = <Mod16DashboardsScreen />;
      break;
    case '/erp/reports/pivot':
      screenContent = <Mod16PivotScreen />;
      break;
    case '/erp/reports/schedules':
      screenContent = <Mod16SchedulesScreen />;
      break;
    case '/erp/reports/ai-copilot':
      screenContent = <Mod16AiCopilotScreen />;
      break;
    default:
      screenContent = <Mod16OverviewHub />;
      break;
  }

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
          {resolved.submodule.label}
        </h1>
        <p className="text-[13px] text-[var(--studio-muted)]">
          Motor analítico determinístico sobre PostgreSQL con aislamiento RLS, sandbox SQL de 7 barreras y exportación en memoria controlada.
        </p>
      </header>

      <Mod16SubNav pathname={pathname} />

      {screenContent}
    </div>
  );
}
