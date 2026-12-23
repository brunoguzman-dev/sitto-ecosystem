import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CrmGateGuard } from '@/components/crm/CrmGateGuard';
import { resolveCrmMetadata } from '@/lib/sitto-metadata';
import { isSittoCrmRouteAccessible } from '@/lib/sitto-public-flags';

export const metadata: Metadata = resolveCrmMetadata('pipeline');

export default function CrmLayout({ children }: { children: React.ReactNode }) {
  if (!isSittoCrmRouteAccessible()) {
    notFound();
  }

  return <CrmGateGuard>{children}</CrmGateGuard>;
}
