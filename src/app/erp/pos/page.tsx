import React from 'react';
import type { Metadata } from 'next';
import { ErpPosTerminalPage } from '@/components/erp/pos/ErpPosTerminalPage';
import { buildSittoPageMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = buildSittoPageMetadata({
  title: 'Caja PDV | Sitto ERP',
  description:
    'Punto de venta ágil con cobro mixto (Efectivo, SIPAP/QR, Tarjeta, Cheque), sangría, Corte X/Z y ticket térmico 80mm.',
  path: '/erp/pos',
  badge: 'Sitto ERP PDV',
});

export default function ErpPosPage() {
  return <ErpPosTerminalPage />;
}
