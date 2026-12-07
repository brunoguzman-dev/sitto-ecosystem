'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { Mod14SubNav } from './mod14-client';
import {
  Mod14EmployeesView,
  Mod14OrgChartView,
  Mod14OverviewHub,
} from './Mod14OverviewEmployeesAndOrgViews';
import {
  Mod14AbsencesView,
  Mod14PayrollBridgeView,
  Mod14ReportsView,
  Mod14TimesheetsView,
} from './Mod14AbsencesTimesheetsPayrollAndReportsViews';

export function ErpHrModule14Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderScreen = () => {
    switch (clean) {
      case '/erp/hr':
        return <Mod14OverviewHub />;
      case '/erp/hr/employees':
        return <Mod14EmployeesView />;
      case '/erp/hr/org-chart':
        return <Mod14OrgChartView />;
      case '/erp/hr/absences':
        return <Mod14AbsencesView />;
      case '/erp/hr/timesheets':
        return <Mod14TimesheetsView />;
      case '/erp/hr/payroll-bridge':
        return <Mod14PayrollBridgeView />;
      case '/erp/hr/reports':
        return <Mod14ReportsView />;
      default:
        return <Mod14OverviewHub />;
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
              {resolved.module.label} — Legajos PII Cifrados, Organigrama Motor 6, Time Sheets e Integración de Nómina
            </p>
          </div>
          {resolved.submodule?.objType && (
            <span className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11px] font-semibold text-[var(--studio-ink)] shrink-0">
              ObjType {resolved.submodule.objType}
            </span>
          )}
        </div>
        <Mod14SubNav pathname={clean} />
      </div>

      {renderScreen()}
    </div>
  );
}
