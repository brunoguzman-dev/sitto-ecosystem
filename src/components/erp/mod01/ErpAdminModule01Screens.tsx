'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { FormModeToolbar, type FormMode } from '@/components/erp/core';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';

const Mod01OverviewHub = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01OverviewHub),
  { ssr: false }
);
const Mod01CompaniesScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01CompaniesScreen),
  { ssr: false }
);
const Mod01CompanyDetailsScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01CompanyDetailsScreen),
  { ssr: false }
);
const Mod01GeneralSettingsScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01GeneralSettingsScreen),
  { ssr: false }
);
const Mod01PostingPeriodsScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01PostingPeriodsScreen),
  { ssr: false }
);
const Mod01DocumentNumberingScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01DocumentNumberingScreen),
  { ssr: false }
);
const Mod01DocumentSettingsScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01DocumentSettingsScreen),
  { ssr: false }
);
const Mod01UsersScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01UsersScreen),
  { ssr: false }
);
const Mod01AuthorizationsScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01AuthorizationsScreen),
  { ssr: false }
);
const Mod01DataOwnershipScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01DataOwnershipScreen),
  { ssr: false }
);
const Mod01OpeningBalancesScreen = dynamic(
  () => import('./Mod01InitViews').then((m) => m.Mod01OpeningBalancesScreen),
  { ssr: false }
);
const Mod01DefinitionsScreen = dynamic(
  () => import('./Mod01OpsViews').then((m) => m.Mod01DefinitionsScreen),
  { ssr: false }
);
const Mod01ExchangeRatesScreen = dynamic(
  () => import('./Mod01OpsViews').then((m) => m.Mod01ExchangeRatesScreen),
  { ssr: false }
);
const Mod01ApprovalsScreen = dynamic(
  () => import('./Mod01OpsViews').then((m) => m.Mod01ApprovalsScreen),
  { ssr: false }
);
const Mod01AlertsScreen = dynamic(
  () => import('./Mod01OpsViews').then((m) => m.Mod01AlertsScreen),
  { ssr: false }
);
const Mod01CustomizationScreen = dynamic(
  () => import('./Mod01OpsViews').then((m) => m.Mod01CustomizationScreen),
  { ssr: false }
);
const Mod01UtilitiesScreen = dynamic(
  () => import('./Mod01OpsViews').then((m) => m.Mod01UtilitiesScreen),
  { ssr: false }
);
const Mod01S17RoadmapView = dynamic(
  () => import('./Mod01OpsViews').then((m) => m.Mod01S17RoadmapView),
  { ssr: false }
);
const Mod01ParaguayLocalizationScreen = dynamic(
  () => import('./Mod01ParaguayLocalizationScreen').then((m) => m.Mod01ParaguayLocalizationScreen),
  { ssr: false }
);

export interface ErpAdminModule01ScreensProps {
  pathname: string;
  resolved: ErpResolvedRoute;
}

export function ErpAdminModule01Screens({
  pathname,
  resolved,
}: ErpAdminModule01ScreensProps) {
  const [formMode, setFormMode] = useState<FormMode>('VIEW_EDIT');
  const clean = pathname.replace(/\/+$/, '') || '/erp/admin';
  const normalized = clean === '/erp/admin/users' ? '/erp/admin/init/users' : clean;
  const { module: mod, submodule, parentFolder, isModuleIndex } = resolved;

  const pageTitle = isModuleIndex ? '01. Gestión y Administración' : submodule.label;

  const renderScreenBody = () => {
    switch (normalized) {
      case '/erp/admin':
        return <Mod01OverviewHub />;
      case '/erp/admin/companies':
        return <Mod01CompaniesScreen />;
      case '/erp/admin/init/company-details':
        return <Mod01CompanyDetailsScreen />;
      case '/erp/admin/init/general-settings':
        return <Mod01GeneralSettingsScreen />;
      case '/erp/admin/init/posting-periods':
        return <Mod01PostingPeriodsScreen />;
      case '/erp/admin/init/document-numbering':
        return <Mod01DocumentNumberingScreen />;
      case '/erp/admin/init/document-settings':
        return <Mod01DocumentSettingsScreen />;
      case '/erp/admin/init/users':
        return <Mod01UsersScreen />;
      case '/erp/admin/init/authorizations':
        return <Mod01AuthorizationsScreen />;
      case '/erp/admin/init/data-ownership':
        return <Mod01DataOwnershipScreen />;
      case '/erp/admin/init/opening-balances':
        return <Mod01OpeningBalancesScreen />;
      case '/erp/admin/definitions':
        return <Mod01DefinitionsScreen />;
      case '/erp/admin/exchange-rates':
        return <Mod01ExchangeRatesScreen />;
      case '/erp/admin/approvals':
        return <Mod01ApprovalsScreen />;
      case '/erp/admin/alerts':
        return <Mod01AlertsScreen />;
      case '/erp/admin/customization':
        return <Mod01CustomizationScreen />;
      case '/erp/admin/utilities':
        return <Mod01UtilitiesScreen />;
      case '/erp/admin/dtw':
        return <Mod01S17RoadmapView pathname={normalized} />;
      case '/erp/admin/localization':
        return <Mod01ParaguayLocalizationScreen />;
      default:
        return <Mod01OverviewHub />;
    }
  };

  return (
    <div className="space-y-4">
      <header className="space-y-3 border-b border-[var(--studio-border)] pb-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.025em] text-[var(--studio-ink)] leading-tight">
              {pageTitle}
            </h1>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              <Link href={mod.path} className="hover:text-[var(--studio-ink)] transition-colors">
                {mod.label}
              </Link>
              {!isModuleIndex && parentFolder && (
                <>
                  {' / '}
                  <span>{parentFolder.label}</span>
                </>
              )}
            </p>
          </div>
        </div>

        {!isModuleIndex && (
          <FormModeToolbar
            mode={formMode}
            onModeChange={setFormMode}
            status="Abierto"
          />
        )}
      </header>

      {renderScreenBody()}
    </div>
  );
}
