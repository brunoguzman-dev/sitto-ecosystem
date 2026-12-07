'use client';

import React from 'react';
import { ErpModuleScreenShell } from '@/components/erp/ErpModuleScreenShell';
import { ErpShellLayout } from '@/components/erp/ErpShellLayout';

export default function SittoErpPage() {
  return (
    <ErpShellLayout
      pathname="/erp"
      breadcrumbCurrent="Centro de 16 Módulos"
    >
      <ErpModuleScreenShell pathname="/erp" />
    </ErpShellLayout>
  );
}
