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
    <div className="space-y-5">
      <section className="studio-card rounded-[16px] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-[20px] sm:text-[22px] font-bold text-[var(--studio-ink)] leading-tight">
              {pageTitle}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--studio-muted)]">
              <Link href={mod.path} className="font-semibold hover:text-[var(--studio-ink)]">
                {mod.label}
              </Link>
              {!isModuleIndex && parentFolder && (
                <>
                  <span>/</span>
                  <span className="font-medium">{parentFolder.label}</span>
                </>
              )}
              <span>/</span>
              <code className="font-mono text-[11.5px] px-1.5 py-0.5 rounded studio-elevated text-[var(--studio-ink)]">
                {clean}
              </code>
            </div>
          </div>

          <span className="px-2.5 py-1 rounded-[8px] studio-elevated text-[11.5px] font-bold text-[var(--studio-ink)]">
            Sprint {isModuleIndex ? 'S02' : submodule.targetSprint} · PostgreSQL RLS Activo
          </span>
        </div>

        {!isModuleIndex && (
          <FormModeToolbar
            mode={formMode}
            onModeChange={setFormMode}
            status="Abierto"
          />
        )}
      </section>

      {renderScreenBody()}
    </div>
  );
}
