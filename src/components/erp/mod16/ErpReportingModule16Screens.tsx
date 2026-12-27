'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod16SubNav } from './mod16-client';

const Mod16OverviewHub = dynamic(
  () => import('./Mod16CatalogAndQueryViews').then((m) => m.Mod16OverviewHub),
  { ssr: false }
);
const Mod16StandardCatalogScreen = dynamic(
  () => import('./Mod16CatalogAndQueryViews').then((m) => m.Mod16StandardCatalogScreen),
  { ssr: false }
);
const Mod16QueryManagerScreen = dynamic(
  () => import('./Mod16CatalogAndQueryViews').then((m) => m.Mod16QueryManagerScreen),
  { ssr: false }
);
const Mod16LayoutsScreen = dynamic(
  () => import('./Mod16LayoutsAndSchedulesViews').then((m) => m.Mod16LayoutsScreen),
  { ssr: false }
);
const Mod16SchedulesScreen = dynamic(
  () => import('./Mod16LayoutsAndSchedulesViews').then((m) => m.Mod16SchedulesScreen),
  { ssr: false }
);
const Mod16DashboardsScreen = dynamic(
  () => import('./Mod16AnalyticsAndAiViews').then((m) => m.Mod16DashboardsScreen),
  { ssr: false }
);
const Mod16PivotScreen = dynamic(
  () => import('./Mod16AnalyticsAndAiViews').then((m) => m.Mod16PivotScreen),
  { ssr: false }
);
const Mod16AiCopilotScreen = dynamic(
  () => import('./Mod16AnalyticsAndAiViews').then((m) => m.Mod16AiCopilotScreen),
  { ssr: false }
);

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
