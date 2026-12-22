import React from 'react';
import type { Metadata } from 'next';
import { CrmContactsView } from '@/components/crm/CrmContactsView';
import { resolveCrmMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = resolveCrmMetadata('contacts');

export default function CrmContactsPage() {
  return <CrmContactsView />;
}
