'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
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
      <ErpModuleHeader
        title={resolved.submodule.label}
        subtitle="Informes estándar, consultas, tableros, tablas dinámicas y programación."
      >
        <Mod16SubNav pathname={pathname} />
      </ErpModuleHeader>

      {screenContent}
    </div>
  );
}
