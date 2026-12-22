import React from 'react';
import type { Metadata } from 'next';
import { ErpShellLayout } from '@/components/erp/ErpShellLayout';
import { ErpTaxClosePortalPage } from '@/components/erp/accounting/ErpTaxClosePortalPage';
import { buildSittoPageMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = buildSittoPageMetadata({
  title: 'Cierre Fiscal y Portal Contador | Sitto ERP',
  description:
    'Checklist Pre-Marangatu, resumen Libro IVA RG 90 (Form. 120), exportación CSV y matriz de permisos EXTERNAL_ACCOUNTANT.',
  path: '/erp/accounting/tax-close',
  badge: 'Sitto ERP Contabilidad',
});

export default function ErpTaxClosePage() {
  return (
    <ErpShellLayout
      pathname="/erp/accounting/tax-close"
      breadcrumbCurrent="Cierre Fiscal y Portal Contador"
    >
      <ErpTaxClosePortalPage />
    </ErpShellLayout>
  );
}
