'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod10SubNav } from './mod10-client';
import {
  Mod10OverviewHub,
  Mod10ResourceMasterView,
} from './Mod10OverviewAndMasterViews';
import {
  Mod10ResourceCapacitiesView,
  Mod10ResourceReportsView,
} from './Mod10CapacitiesAndReportsViews';

export function ErpResourcesModule10Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderScreen = () => {
    switch (clean) {
      case '/erp/resources':
        return <Mod10OverviewHub />;
      case '/erp/resources/master':
        return <Mod10ResourceMasterView />;
      case '/erp/resources/capacities':
        return <Mod10ResourceCapacitiesView />;
      case '/erp/resources/reports':
        return <Mod10ResourceReportsView />;
      default:
        return <Mod10OverviewHub />;
    }
  };

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Recursos productivos, capacidad diaria y costos de planta."
      >
        <Mod10SubNav pathname={clean} />
      </ErpModuleHeader>

      {renderScreen()}
    </div>
  );
}
