'use client';

import React from 'react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { Mod06SubNav } from './mod06-client';
import {
  Mod06OverviewHub,
  Mod06PurchaseOrdersView,
  Mod06PurchaseQuotationsView,
  Mod06PurchaseRequestsView,
  Mod06RfqCompareWizardView,
} from './Mod06PrePurchaseAndOrderViews';
import {
  Mod06GoodsReceiptsView,
  Mod06GoodsReturnsView,
  Mod06LandedCostsView,
  Mod06ReturnRequestsView,
} from './Mod06LogisticsAndReturnsViews';
import {
  Mod06ApCreditMemosView,
  Mod06ApInvoicesView,
  Mod06ApReserveInvoicesView,
  Mod06DownPaymentInvoicesView,
  Mod06DownPaymentRequestsView,
  Mod06PurchasingReportsView,
  Mod06RecurringPurchasingView,
} from './Mod06ApInvoicesAndReportsViews';
import { Mod06AutofacturasView } from './Mod06ParaguayPurchasingViews';

export function ErpPurchasingModule06Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderScreen = () => {
    switch (clean) {
      case '/erp/purchasing':
        return <Mod06OverviewHub />;
      case '/erp/purchasing/requests':
        return <Mod06PurchaseRequestsView />;
      case '/erp/purchasing/quotations':
        return <Mod06PurchaseQuotationsView />;
      case '/erp/purchasing/quotations/compare':
        return <Mod06RfqCompareWizardView />;
      case '/erp/purchasing/orders':
        return <Mod06PurchaseOrdersView />;
      case '/erp/purchasing/goods-receipts':
        return <Mod06GoodsReceiptsView />;
      case '/erp/purchasing/return-requests':
        return <Mod06ReturnRequestsView />;
      case '/erp/purchasing/goods-returns':
        return <Mod06GoodsReturnsView />;
      case '/erp/purchasing/down-payment-requests':
        return <Mod06DownPaymentRequestsView />;
      case '/erp/purchasing/down-payment-invoices':
        return <Mod06DownPaymentInvoicesView />;
      case '/erp/purchasing/invoices':
        return <Mod06ApInvoicesView />;
      case '/erp/purchasing/reserve-invoices':
        return <Mod06ApReserveInvoicesView />;
      case '/erp/purchasing/credit-memos':
        return <Mod06ApCreditMemosView />;
      case '/erp/purchasing/autofacturas':
        return <Mod06AutofacturasView />;
      case '/erp/purchasing/landed-costs':
        return <Mod06LandedCostsView />;
      case '/erp/purchasing/recurring':
        return <Mod06RecurringPurchasingView />;
      case '/erp/purchasing/reports':
        return <Mod06PurchasingReportsView />;
      default:
        return <Mod06OverviewHub />;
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
              {resolved.module.label} — Ciclo Procure-to-Pay conectado a Finanzas e Inventario
            </p>
          </div>
          {resolved.submodule?.objType && (
            <span className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11px] font-mono font-bold text-[var(--studio-ink)] shrink-0">
              ObjType {resolved.submodule.objType}
            </span>
          )}
        </div>
        <Mod06SubNav pathname={clean} />
      </div>

      {renderScreen()}
    </div>
  );
}
