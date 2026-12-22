'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { FileSpreadsheet } from 'lucide-react';
import { FormModeToolbar, type FormMode } from '@/components/erp/core';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import {
  Mod02ChartOfAccountsScreen,
  Mod02EditChartOfAccountsScreen,
  Mod02JournalEntryScreen,
  Mod02JournalVouchersScreen,
  Mod02OverviewHub,
  Mod02PostingTemplatesScreen,
  Mod02RecurringPostingsScreen,
  Mod02ReverseTransactionsScreen,
} from './Mod02CoaAndJournalViews';
import { Mod02FixedAssetsScreen } from './Mod02FixedAssetsViews';
import { Mod02ParaguayTaxScreen } from './Mod02ParaguayTaxViews';
import {
  Mod02BudgetsScreen,
  Mod02ConversionDifferencesScreen,
  Mod02CostAccountingScreen,
  Mod02FinancialReportsScreen,
  Mod02FxDifferencesScreen,
  Mod02PeriodClosingScreen,
  Mod02ReconciliationsScreen,
  Mod02ReportTemplatesScreen,
} from './Mod02ValuationCostBudgetViews';

export interface ErpFinanceModule02ScreensProps {
  pathname: string;
  resolved: ErpResolvedRoute;
}

export function ErpFinanceModule02Screens({
  pathname,
  resolved,
}: ErpFinanceModule02ScreensProps) {
  const [formMode, setFormMode] = useState<FormMode>('CREATE');
  const clean = pathname.replace(/\/+$/, '') || '/erp/finance';
  const { module: mod, submodule, parentFolder, isModuleIndex } = resolved;

  const pageTitle = isModuleIndex ? '02. Finanzas' : submodule.label;

  const renderScreenBody = () => {
    switch (clean) {
      case '/erp/finance':
        return <Mod02OverviewHub />;
      case '/erp/finance/chart-of-accounts':
        return <Mod02ChartOfAccountsScreen />;
      case '/erp/finance/chart-of-accounts/edit':
        return <Mod02EditChartOfAccountsScreen />;
      case '/erp/finance/journal-entries':
        return <Mod02JournalEntryScreen />;
      case '/erp/finance/journal-vouchers':
        return <Mod02JournalVouchersScreen />;
      case '/erp/finance/posting-templates':
        return <Mod02PostingTemplatesScreen />;
      case '/erp/finance/recurring-postings':
        return <Mod02RecurringPostingsScreen />;
      case '/erp/finance/reverse-transactions':
        return <Mod02ReverseTransactionsScreen />;
      case '/erp/finance/reconciliations':
        return <Mod02ReconciliationsScreen />;
      case '/erp/finance/fx-differences':
        return <Mod02FxDifferencesScreen />;
      case '/erp/finance/conversion-differences':
        return <Mod02ConversionDifferencesScreen />;
      case '/erp/finance/period-end-closing':
        return <Mod02PeriodClosingScreen />;
      case '/erp/finance/cost-accounting':
        return <Mod02CostAccountingScreen />;
      case '/erp/finance/budgets':
        return <Mod02BudgetsScreen />;
      case '/erp/finance/fixed-assets':
        return <Mod02FixedAssetsScreen />;
      case '/erp/finance/report-templates':
        return <Mod02ReportTemplatesScreen />;
      case '/erp/finance/reports':
        return <Mod02FinancialReportsScreen />;
      case '/erp/finance/tax-paraguay':
        return <Mod02ParaguayTaxScreen />;
      default:
        return <Mod02OverviewHub />;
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
              {!isModuleIndex && submodule.objType !== undefined && (
                <span className="px-1.5 py-0.5 rounded studio-elevated font-mono text-[11px] font-bold text-[var(--studio-ink)]">
                  ObjType #{submodule.objType}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/erp/accounting/tax-close"
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#6E8B14]" />
              Portal Contador RG 90
            </Link>
            <span className="px-2.5 py-1 rounded-[8px] studio-elevated text-[11.5px] font-bold text-[var(--studio-ink)]">
              Sprint {isModuleIndex ? 'S03' : submodule.targetSprint} · Contabilidad Trimoneda
            </span>
          </div>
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
