import React from 'react';
import type { Metadata } from 'next';
import {
  resolveWorkspacesMetadata,
  type SittoSearchParams,
} from '@/lib/sitto-metadata';
import WorkspacesClientPage from './WorkspacesClientPage';

export function generateMetadata({
  searchParams,
}: {
  searchParams?: SittoSearchParams;
}): Metadata {
  return resolveWorkspacesMetadata(searchParams);
}

export default function WorkspacesPage() {
  return <WorkspacesClientPage />;
}
