'use client';

import React, { useEffect } from 'react';
import { SittoErpGateView } from '@/components/erp/SittoErpGateView';
import { asegurarRehidratacionSitto } from '@/store/useSittoOpsStore';

export default function SittoGateRootPage() {
  useEffect(() => {
    void asegurarRehidratacionSitto();
  }, []);

  return <SittoErpGateView />;
}
