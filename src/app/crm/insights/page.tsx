import React from 'react';
import type { Metadata } from 'next';
import { CrmInsightsView } from '@/components/crm/CrmInsightsView';
import { resolveCrmMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = resolveCrmMetadata('insights');

export default function CrmInsightsPage() {
  return <CrmInsightsView />;
}
