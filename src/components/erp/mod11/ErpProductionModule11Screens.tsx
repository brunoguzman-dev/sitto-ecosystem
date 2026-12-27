'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod11SubNav } from './mod11-client';

const Mod11OverviewHub = dynamic(
  () => import('./Mod11OverviewAndBomViews').then((m) => m.Mod11OverviewHub),
  { ssr: false }
);
const Mod11BomMasterView = dynamic(
  () => import('./Mod11OverviewAndBomViews').then((m) => m.Mod11BomMasterView),
  { ssr: false }
);
const Mod11BomManagementView = dynamic(
  () => import('./Mod11OverviewAndBomViews').then((m) => m.Mod11BomManagementView),
  { ssr: false }
);
const Mod11ProductionOrdersView = dynamic(
  () => import('./Mod11OrdersExecutionAndReportsViews').then((m) => m.Mod11ProductionOrdersView),
  { ssr: false }
);
const Mod11IssueForProductionView = dynamic(
  () => import('./Mod11OrdersExecutionAndReportsViews').then((m) => m.Mod11IssueForProductionView),
  { ssr: false }
);
const Mod11ReceiptFromProductionView = dynamic(
  () => import('./Mod11OrdersExecutionAndReportsViews').then((m) => m.Mod11ReceiptFromProductionView),
  { ssr: false }
);
const Mod11ProductionReportsView = dynamic(
  () => import('./Mod11OrdersExecutionAndReportsViews').then((m) => m.Mod11ProductionReportsView),
  { ssr: false }
);

export function ErpProductionModule11Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderScreen = () => {
    switch (clean) {
      case '/erp/production':
        return <Mod11OverviewHub />;
      case '/erp/production/boms':
        return <Mod11BomMasterView />;
      case '/erp/production/boms/management':
        return <Mod11BomManagementView />;
      case '/erp/production/orders':
        return <Mod11ProductionOrdersView />;
      case '/erp/production/issue':
        return <Mod11IssueForProductionView />;
      case '/erp/production/receipt':
        return <Mod11ReceiptFromProductionView />;
      case '/erp/production/reports':
        return <Mod11ProductionReportsView />;
      default:
        return <Mod11OverviewHub />;
    }
  };

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Listas de materiales, órdenes de fabricación y control de planta."
      >
        <Mod11SubNav pathname={clean} />
      </ErpModuleHeader>

      {renderScreen()}
    </div>
  );
}
