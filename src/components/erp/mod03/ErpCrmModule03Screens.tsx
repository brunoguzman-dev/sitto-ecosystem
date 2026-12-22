'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod03SubNav } from './mod03-client';
import {
  Mod03ActivitiesScreen,
  Mod03CalendarScreen,
  Mod03OverviewHub,
} from './Mod03ActivitiesAndCalendarViews';
import {
  Mod03CampaignWizardScreen,
  Mod03CampaignsScreen,
  Mod03CrmReportsScreen,
  Mod03TargetGroupsScreen,
} from './Mod03CampaignsAndReportsViews';

export function ErpCrmModule03Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  let content: React.ReactNode;

  switch (pathname) {
    case '/erp/crm':
      content = <Mod03OverviewHub />;
      break;
    case '/erp/crm/activities':
      content = <Mod03ActivitiesScreen />;
      break;
    case '/erp/crm/calendar':
      content = <Mod03CalendarScreen />;
      break;
    case '/erp/crm/campaigns/wizard':
      content = <Mod03CampaignWizardScreen />;
      break;
    case '/erp/crm/campaigns':
      content = <Mod03CampaignsScreen />;
      break;
    case '/erp/crm/target-groups':
      content = <Mod03TargetGroupsScreen />;
      break;
    case '/erp/crm/reports':
      content = <Mod03CrmReportsScreen />;
      break;
    default:
      content = <Mod03OverviewHub />;
      break;
  }

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule.label}
        subtitle="Actividades, calendario comercial, campañas y grupos objetivo."
      >
        <Mod03SubNav pathname={pathname} />
      </ErpModuleHeader>

      {content}
    </div>
  );
}
