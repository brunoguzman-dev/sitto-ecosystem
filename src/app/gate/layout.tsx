import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { resolveErpGateMetadata } from '@/lib/sitto-metadata';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';

export const metadata: Metadata = resolveErpGateMetadata('/gate');

export default function GateLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!isSittoErpRouteAccessible()) {
    notFound();
  }
  return <>{children}</>;
}
