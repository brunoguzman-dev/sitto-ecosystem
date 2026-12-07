'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { Mod15SubNav } from './mod15-client';
import {
  Mod15FinancialProjectsView,
  Mod15ManageProjectsView,
  Mod15OverviewHub,
} from './Mod15OverviewFinancialAndManageViews';
import {
  Mod15BillingWizardView,
  Mod15GanttView,
  Mod15ReportsView,
  Mod15RevRecView,
} from './Mod15GanttBillingRevRecAndReportsViews';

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
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
          <div>
            <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
              {resolved.submodule?.label ?? resolved.module.label}
            </h1>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              {resolved.module.label} — Estructura WBS, Ruta Crítica CPM, Facturación T&M / Hitos e Ingresos NIIF 15
            </p>
          </div>
          {resolved.submodule?.objType && (
            <span className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11px] font-semibold text-[var(--studio-ink)] shrink-0">
              ObjType {resolved.submodule.objType}
            </span>
          )}
        </div>
        <Mod15SubNav pathname={clean} />
      </div>

      {renderScreen()}
    </div>
  );
}
