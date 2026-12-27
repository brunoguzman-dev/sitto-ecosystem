'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { FileSpreadsheet } from 'lucide-react';
import { FormModeToolbar, type FormMode } from '@/components/erp/core';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';

const Mod02OverviewHub = dynamic(
  () => import('./Mod02CoaAndJournalViews').then((m) => m.Mod02OverviewHub),
  { ssr: false }
);
const Mod02ChartOfAccountsScreen = dynamic(
  () => import('./Mod02CoaAndJournalViews').then((m) => m.Mod02ChartOfAccountsScreen),
  { ssr: false }
);
const Mod02EditChartOfAccountsScreen = dynamic(
  () => import('./Mod02CoaAndJournalViews').then((m) => m.Mod02EditChartOfAccountsScreen),
  { ssr: false }
);
const Mod02JournalEntryScreen = dynamic(
  () => import('./Mod02CoaAndJournalViews').then((m) => m.Mod02JournalEntryScreen),
  { ssr: false }
);
const Mod02JournalVouchersScreen = dynamic(
  () => import('./Mod02CoaAndJournalViews').then((m) => m.Mod02JournalVouchersScreen),
  { ssr: false }
);
const Mod02PostingTemplatesScreen = dynamic(
  () => import('./Mod02CoaAndJournalViews').then((m) => m.Mod02PostingTemplatesScreen),
  { ssr: false }
);
const Mod02RecurringPostingsScreen = dynamic(
  () => import('./Mod02CoaAndJournalViews').then((m) => m.Mod02RecurringPostingsScreen),
  { ssr: false }
);
const Mod02ReverseTransactionsScreen = dynamic(
  () => import('./Mod02CoaAndJournalViews').then((m) => m.Mod02ReverseTransactionsScreen),
  { ssr: false }
);
const Mod02FixedAssetsScreen = dynamic(
  () => import('./Mod02FixedAssetsViews').then((m) => m.Mod02FixedAssetsScreen),
  { ssr: false }
);
const Mod02ParaguayTaxScreen = dynamic(
  () => import('./Mod02ParaguayTaxViews').then((m) => m.Mod02ParaguayTaxScreen),
  { ssr: false }
);
const Mod02ReconciliationsScreen = dynamic(
  () => import('./Mod02ValuationCostBudgetViews').then((m) => m.Mod02ReconciliationsScreen),
  { ssr: false }
);
const Mod02FxDifferencesScreen = dynamic(
  () => import('./Mod02ValuationCostBudgetViews').then((m) => m.Mod02FxDifferencesScreen),
  { ssr: false }
);
const Mod02ConversionDifferencesScreen = dynamic(
  () => import('./Mod02ValuationCostBudgetViews').then((m) => m.Mod02ConversionDifferencesScreen),
  { ssr: false }
);
const Mod02PeriodClosingScreen = dynamic(
  () => import('./Mod02ValuationCostBudgetViews').then((m) => m.Mod02PeriodClosingScreen),
  { ssr: false }
);
const Mod02CostAccountingScreen = dynamic(
  () => import('./Mod02ValuationCostBudgetViews').then((m) => m.Mod02CostAccountingScreen),
  { ssr: false }
);
const Mod02BudgetsScreen = dynamic(
  () => import('./Mod02ValuationCostBudgetViews').then((m) => m.Mod02BudgetsScreen),
  { ssr: false }
);
const Mod02ReportTemplatesScreen = dynamic(
  () => import('./Mod02ValuationCostBudgetViews').then((m) => m.Mod02ReportTemplatesScreen),
  { ssr: false }
);
const Mod02FinancialReportsScreen = dynamic(
  () => import('./Mod02ValuationCostBudgetViews').then((m) => m.Mod02FinancialReportsScreen),
  { ssr: false }
);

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

          <Link
            href="/erp/accounting/tax-close"
            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14] transition-colors shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
            Portal Contador RG 90
          </Link>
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
