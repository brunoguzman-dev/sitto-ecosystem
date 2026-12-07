'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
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
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
          <div>
            <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
              {resolved.submodule?.label ?? resolved.module.label}
            </h1>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              {resolved.module.label} — Capacidad Productiva y Absorción WIP
            </p>
          </div>
          {resolved.submodule?.objType && (
            <span className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11px] font-mono font-bold text-[var(--studio-ink)] shrink-0">
              ObjType {resolved.submodule.objType}
            </span>
          )}
        </div>
        <Mod10SubNav pathname={clean} />
      </div>

      {renderScreen()}
    </div>
  );
}
