import React from 'react';
import type { Metadata } from 'next';
import { CrmLeadsView } from '@/components/crm/CrmLeadsView';
import { resolveCrmMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = resolveCrmMetadata('leads');

export default function CrmLeadsPage() {
  return <CrmLeadsView />;
}
