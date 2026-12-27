'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { Mod06SubNav } from './mod06-client';

const Mod06OverviewHub = dynamic(
  () => import('./Mod06PrePurchaseAndOrderViews').then((m) => m.Mod06OverviewHub),
  { ssr: false }
);
const Mod06PurchaseRequestsView = dynamic(
  () => import('./Mod06PrePurchaseAndOrderViews').then((m) => m.Mod06PurchaseRequestsView),
  { ssr: false }
);
const Mod06PurchaseQuotationsView = dynamic(
  () => import('./Mod06PrePurchaseAndOrderViews').then((m) => m.Mod06PurchaseQuotationsView),
  { ssr: false }
);
const Mod06RfqCompareWizardView = dynamic(
  () => import('./Mod06PrePurchaseAndOrderViews').then((m) => m.Mod06RfqCompareWizardView),
  { ssr: false }
);
const Mod06PurchaseOrdersView = dynamic(
  () => import('./Mod06PrePurchaseAndOrderViews').then((m) => m.Mod06PurchaseOrdersView),
  { ssr: false }
);
const Mod06GoodsReceiptsView = dynamic(
  () => import('./Mod06LogisticsAndReturnsViews').then((m) => m.Mod06GoodsReceiptsView),
  { ssr: false }
);
const Mod06ReturnRequestsView = dynamic(
  () => import('./Mod06LogisticsAndReturnsViews').then((m) => m.Mod06ReturnRequestsView),
  { ssr: false }
);
const Mod06GoodsReturnsView = dynamic(
  () => import('./Mod06LogisticsAndReturnsViews').then((m) => m.Mod06GoodsReturnsView),
  { ssr: false }
);
const Mod06LandedCostsView = dynamic(
  () => import('./Mod06LogisticsAndReturnsViews').then((m) => m.Mod06LandedCostsView),
  { ssr: false }
);
const Mod06DownPaymentRequestsView = dynamic(
  () => import('./Mod06ApInvoicesAndReportsViews').then((m) => m.Mod06DownPaymentRequestsView),
  { ssr: false }
);
const Mod06DownPaymentInvoicesView = dynamic(
  () => import('./Mod06ApInvoicesAndReportsViews').then((m) => m.Mod06DownPaymentInvoicesView),
  { ssr: false }
);
const Mod06ApInvoicesView = dynamic(
  () => import('./Mod06ApInvoicesAndReportsViews').then((m) => m.Mod06ApInvoicesView),
  { ssr: false }
);
const Mod06ApReserveInvoicesView = dynamic(
  () => import('./Mod06ApInvoicesAndReportsViews').then((m) => m.Mod06ApReserveInvoicesView),
  { ssr: false }
);
const Mod06ApCreditMemosView = dynamic(
  () => import('./Mod06ApInvoicesAndReportsViews').then((m) => m.Mod06ApCreditMemosView),
  { ssr: false }
);
const Mod06RecurringPurchasingView = dynamic(
  () => import('./Mod06ApInvoicesAndReportsViews').then((m) => m.Mod06RecurringPurchasingView),
  { ssr: false }
);
const Mod06PurchasingReportsView = dynamic(
  () => import('./Mod06ApInvoicesAndReportsViews').then((m) => m.Mod06PurchasingReportsView),
  { ssr: false }
);
const Mod06AutofacturasView = dynamic(
  () => import('./Mod06ParaguayPurchasingViews').then((m) => m.Mod06AutofacturasView),
  { ssr: false }
);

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
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Solicitudes, pedidos, recepciones, facturas de proveedor y autofacturas."
      >
        <Mod06SubNav pathname={clean} />
      </ErpModuleHeader>

      {renderScreen()}
    </div>
  );
}
