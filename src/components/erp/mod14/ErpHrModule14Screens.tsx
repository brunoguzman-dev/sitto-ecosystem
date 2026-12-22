'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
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
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Legajos, organigrama, ausencias, hojas de horas y nómina."
      >
        <Mod14SubNav pathname={clean} />
      </ErpModuleHeader>

      {renderScreen()}
    </div>
  );
}
