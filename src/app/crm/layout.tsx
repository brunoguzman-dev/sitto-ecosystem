import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CrmContextProvider } from '@/components/crm/CrmContextProvider';
import { CrmShellLayout } from '@/components/crm/CrmShellLayout';
import { resolveCrmMetadata } from '@/lib/sitto-metadata';
import { isSittoCrmRouteAccessible } from '@/lib/sitto-public-flags';

export const metadata: Metadata = resolveCrmMetadata('pipeline');

export default function CrmLayout({ children }: { children: React.ReactNode }) {
  if (!isSittoCrmRouteAccessible()) {
    notFound();
  }

  return (
    <CrmContextProvider>
      <CrmShellLayout>{children}</CrmShellLayout>
    </CrmContextProvider>
  );
}
