import React from 'react';
import type { Metadata } from 'next';
import { CrmActivitiesView } from '@/components/crm/CrmActivitiesView';
import { resolveCrmMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = resolveCrmMetadata('activities');

export default function CrmActivitiesPage() {
  return <CrmActivitiesView />;
}
