'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod13SubNav } from './mod13-client';

const Mod13OverviewHub = dynamic(
  () => import('./Mod13OverviewCallsAndEquipmentViews').then((m) => m.Mod13OverviewHub),
  { ssr: false }
);
const Mod13CallsView = dynamic(
  () => import('./Mod13OverviewCallsAndEquipmentViews').then((m) => m.Mod13CallsView),
  { ssr: false }
);
const Mod13EquipmentCardsView = dynamic(
  () => import('./Mod13OverviewCallsAndEquipmentViews').then((m) => m.Mod13EquipmentCardsView),
  { ssr: false }
);
const Mod13ContractsView = dynamic(
  () => import('./Mod13ContractsSolutionsMonitorAndReportsViews').then((m) => m.Mod13ContractsView),
  { ssr: false }
);
const Mod13SolutionsView = dynamic(
  () => import('./Mod13ContractsSolutionsMonitorAndReportsViews').then((m) => m.Mod13SolutionsView),
  { ssr: false }
);
const Mod13MonitorView = dynamic(
  () => import('./Mod13ContractsSolutionsMonitorAndReportsViews').then((m) => m.Mod13MonitorView),
  { ssr: false }
);
const Mod13ReportsView = dynamic(
  () => import('./Mod13ContractsSolutionsMonitorAndReportsViews').then((m) => m.Mod13ReportsView),
  { ssr: false }
);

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
