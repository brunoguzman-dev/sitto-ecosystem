'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod04SubNav } from './mod04-client';
import {
  Mod04OpportunitiesOverviewHub,
  Mod04OpportunityManageScreen,
} from './Mod04ManageAndHubViews';
import {
  Mod04OpportunitiesReportsScreen,
  Mod04PipelineFunnelScreen,
} from './Mod04PipelineAndReportsViews';

export function ErpOpportunitiesModule04Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  let content: React.ReactNode;

  switch (pathname) {
    case '/erp/opportunities':
      content = <Mod04OpportunitiesOverviewHub />;
      break;
    case '/erp/opportunities/manage':
      content = <Mod04OpportunityManageScreen />;
      break;
    case '/erp/opportunities/pipeline':
      content = <Mod04PipelineFunnelScreen />;
      break;
    case '/erp/opportunities/reports':
      content = <Mod04OpportunitiesReportsScreen />;
      break;
    default:
      content = <Mod04OpportunitiesOverviewHub />;
      break;
  }

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule.label}
        subtitle="Seguimiento de oportunidades, embudo comercial y trazabilidad."
      >
        <Mod04SubNav pathname={pathname} />
      </ErpModuleHeader>

      {content}
    </div>
  );
}
