'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod15SubNav } from './mod15-client';

const Mod15OverviewHub = dynamic(
  () => import('./Mod15OverviewFinancialAndManageViews').then((m) => m.Mod15OverviewHub),
  { ssr: false }
);
const Mod15FinancialProjectsView = dynamic(
  () => import('./Mod15OverviewFinancialAndManageViews').then((m) => m.Mod15FinancialProjectsView),
  { ssr: false }
);
const Mod15ManageProjectsView = dynamic(
  () => import('./Mod15OverviewFinancialAndManageViews').then((m) => m.Mod15ManageProjectsView),
  { ssr: false }
);
const Mod15GanttView = dynamic(
  () => import('./Mod15GanttBillingRevRecAndReportsViews').then((m) => m.Mod15GanttView),
  { ssr: false }
);
const Mod15BillingWizardView = dynamic(
  () => import('./Mod15GanttBillingRevRecAndReportsViews').then((m) => m.Mod15BillingWizardView),
  { ssr: false }
);
const Mod15RevRecView = dynamic(
  () => import('./Mod15GanttBillingRevRecAndReportsViews').then((m) => m.Mod15RevRecView),
  { ssr: false }
);
const Mod15ReportsView = dynamic(
  () => import('./Mod15GanttBillingRevRecAndReportsViews').then((m) => m.Mod15ReportsView),
  { ssr: false }
);

export function ErpProjectsModule15Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderScreen = () => {
    switch (clean) {
      case '/erp/projects':
        return <Mod15OverviewHub />;
      case '/erp/projects/financial-projects':
        return <Mod15FinancialProjectsView />;
      case '/erp/projects/manage':
        return <Mod15ManageProjectsView />;
      case '/erp/projects/gantt':
        return <Mod15GanttView />;
      case '/erp/projects/billing-wizard':
        return <Mod15BillingWizardView />;
      case '/erp/projects/revenue-recognition':
        return <Mod15RevRecView />;
      case '/erp/projects/reports':
        return <Mod15ReportsView />;
      default:
        return <Mod15OverviewHub />;
    }
  };

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Estructura de proyectos, cronograma, facturación y reconocimiento de ingresos."
      >
        <Mod15SubNav pathname={clean} />
      </ErpModuleHeader>

      {renderScreen()}
    </div>
  );
}
