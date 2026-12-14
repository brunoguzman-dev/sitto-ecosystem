'use client';

import React from 'react';
import { ErpModuleScreenShell } from '@/components/erp/ErpModuleScreenShell';
import { ErpShellLayout } from '@/components/erp/ErpShellLayout';
import { findErpRouteNode } from '@/erp/navigation/erp-sidebar-tree';

interface SittoErpSubmodulePageProps {
  params: {
    slug?: string[];
  };
}

export default function SittoErpSubmodulePage({
  params,
}: SittoErpSubmodulePageProps) {
  const segments = Array.isArray(params?.slug) ? params.slug : [];
  const pathname = segments.length > 0 ? `/erp/${segments.join('/')}` : '/erp';
  const resolved = findErpRouteNode(pathname);

  const breadcrumbCurrent = resolved
    ? resolved.isModuleIndex
      ? resolved.module.label
      : `${resolved.module.label} / ${resolved.submodule.label}`
    : 'Ruta no registrada';

  return (
    <ErpShellLayout
      pathname={pathname}
      breadcrumbCurrent={breadcrumbCurrent}
    >
      <ErpModuleScreenShell pathname={pathname} />
    </ErpShellLayout>
  );
}
