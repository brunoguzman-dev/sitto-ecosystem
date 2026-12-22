import React from 'react';
import type { Metadata } from 'next';
import { CrmSettingsView } from '@/components/crm/CrmSettingsView';
import { resolveCrmMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = resolveCrmMetadata('settings');

export default function CrmSettingsPage() {
  return <CrmSettingsView />;
}
