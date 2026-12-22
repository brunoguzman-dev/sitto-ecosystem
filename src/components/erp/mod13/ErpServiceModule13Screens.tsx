'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod13SubNav } from './mod13-client';
import {
  Mod13CallsView,
  Mod13EquipmentCardsView,
  Mod13OverviewHub,
} from './Mod13OverviewCallsAndEquipmentViews';
import {
  Mod13ContractsView,
  Mod13MonitorView,
  Mod13ReportsView,
  Mod13SolutionsView,
} from './Mod13ContractsSolutionsMonitorAndReportsViews';

export function ErpServiceModule13Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderScreen = () => {
    switch (clean) {
      case '/erp/service':
        return <Mod13OverviewHub />;
      case '/erp/service/calls':
        return <Mod13CallsView />;
      case '/erp/service/equipment-cards':
        return <Mod13EquipmentCardsView />;
      case '/erp/service/contracts':
        return <Mod13ContractsView />;
      case '/erp/service/solutions':
        return <Mod13SolutionsView />;
      case '/erp/service/monitor':
        return <Mod13MonitorView />;
      case '/erp/service/reports':
        return <Mod13ReportsView />;
      default:
        return <Mod13OverviewHub />;
    }
  };

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Postventa, llamadas de servicio, contratos SLA y base de conocimiento."
      >
        <Mod13SubNav pathname={clean} />
      </ErpModuleHeader>

      {renderScreen()}
    </div>
  );
}
