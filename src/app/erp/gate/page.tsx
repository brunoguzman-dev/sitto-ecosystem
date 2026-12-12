'use client';

import React, { useEffect } from 'react';
import { SittoErpComingSoonView } from '@/components/erp/SittoErpComingSoonView';
import { SittoErpGateView } from '@/components/erp/SittoErpGateView';
import { isSittoErpEnabled } from '@/lib/sitto-public-flags';
import { asegurarRehidratacionSitto } from '@/store/useSittoOpsStore';

export default function SittoErpGatePage() {
  useEffect(() => {
    void asegurarRehidratacionSitto();
  }, []);

  if (!isSittoErpEnabled()) {
    return <SittoErpComingSoonView />;
  }

  return <SittoErpGateView />;
}
