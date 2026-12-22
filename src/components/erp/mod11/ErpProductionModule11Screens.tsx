'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod11SubNav } from './mod11-client';
import {
  Mod11BomManagementView,
  Mod11BomMasterView,
  Mod11OverviewHub,
} from './Mod11OverviewAndBomViews';
import {
  Mod11IssueForProductionView,
  Mod11ProductionOrdersView,
  Mod11ProductionReportsView,
  Mod11ReceiptFromProductionView,
} from './Mod11OrdersExecutionAndReportsViews';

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
