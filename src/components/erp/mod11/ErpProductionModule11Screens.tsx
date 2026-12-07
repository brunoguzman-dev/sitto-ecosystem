'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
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
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
          <div>
            <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
              {resolved.submodule?.label ?? resolved.module.label}
            </h1>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              {resolved.module.label} — Control de Planta, Backflush y Varianzas WIP
            </p>
          </div>
          {resolved.submodule?.objType && (
            <span className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11px] font-semibold text-[var(--studio-ink)] shrink-0">
              ObjType {resolved.submodule.objType}
            </span>
          )}
        </div>
        <Mod11SubNav pathname={clean} />
      </div>

      {renderScreen()}
    </div>
  );
}
