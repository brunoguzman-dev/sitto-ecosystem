'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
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
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
          <div>
            <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
              {resolved.submodule?.label ?? resolved.module.label}
            </h1>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              {resolved.module.label} — Postventa, Contratos SLA, Visitas de Campo y Conocimiento
            </p>
          </div>
          {resolved.submodule?.objType && (
            <span className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11px] font-semibold text-[var(--studio-ink)] shrink-0">
              ObjType {resolved.submodule.objType}
            </span>
          )}
        </div>
        <Mod13SubNav pathname={clean} />
      </div>

      {renderScreen()}
    </div>
  );
}
