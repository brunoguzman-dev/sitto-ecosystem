'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { FormModeToolbar, type FormMode } from '@/components/erp/core';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import {
  Mod01AuthorizationsScreen,
  Mod01CompaniesScreen,
  Mod01CompanyDetailsScreen,
  Mod01DataOwnershipScreen,
  Mod01DocumentNumberingScreen,
  Mod01DocumentSettingsScreen,
  Mod01GeneralSettingsScreen,
  Mod01OpeningBalancesScreen,
  Mod01OverviewHub,
  Mod01PostingPeriodsScreen,
  Mod01UsersScreen,
} from './Mod01InitViews';
import {
  Mod01AlertsScreen,
  Mod01ApprovalsScreen,
  Mod01CustomizationScreen,
  Mod01DefinitionsScreen,
  Mod01ExchangeRatesScreen,
  Mod01S17RoadmapView,
  Mod01UtilitiesScreen,
} from './Mod01OpsViews';
import { Mod01ParaguayLocalizationScreen } from './Mod01ParaguayLocalizationScreen';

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
