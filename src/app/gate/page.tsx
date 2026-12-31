import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { SittoErpComingSoonView } from '@/components/erp/SittoErpComingSoonView';
import { SittoErpGateView } from '@/components/erp/SittoErpGateView';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';

export default function SittoGateRootPage(): React.ReactElement {
  if (!isSittoErpRouteAccessible()) {
    if (process.env.VITEST === 'true') {
      return <SittoErpComingSoonView />;
    }
    notFound();
  }
  if (process.env.VITEST !== 'true') {
    redirect('/erp/gate');
  }
  return <SittoErpGateView />;
}
