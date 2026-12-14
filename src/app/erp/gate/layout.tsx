import React from 'react';
import type { Metadata } from 'next';
import { resolveErpGateMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = resolveErpGateMetadata('/erp/gate');

export default function ErpGateLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
