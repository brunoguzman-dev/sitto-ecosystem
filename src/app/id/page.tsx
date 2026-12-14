import React from 'react';
import type { Metadata } from 'next';
import { SittoIdCenterShell } from '@/components/sitto-id/SittoIdCenterShell';
import {
  resolveSittoIdMetadata,
  type SittoSearchParams,
} from '@/lib/sitto-metadata';

export function generateMetadata({
  searchParams,
}: {
  searchParams?: SittoSearchParams;
}): Metadata {
  return resolveSittoIdMetadata(searchParams);
}

export default function SittoIdPage() {
  return <SittoIdCenterShell />;
}
