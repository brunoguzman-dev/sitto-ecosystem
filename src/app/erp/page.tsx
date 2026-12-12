'use client';

import React from 'react';
import { ErpRootDashboard } from '@/components/erp/ErpRootDashboard';
import { ErpShellLayout } from '@/components/erp/ErpShellLayout';

export default function SittoErpPage() {
  return (
    <ErpShellLayout
      pathname="/erp"
      breadcrumbCurrent="Centro de 16 Módulos"
    >
      <ErpRootDashboard />
    </ErpShellLayout>
  );
}
