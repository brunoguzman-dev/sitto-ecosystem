import React from 'react';
import type { Metadata } from 'next';
import { resolveErpMetadata } from '@/lib/sitto-metadata';
import ErpSubmoduleClientPage from './ErpSubmoduleClientPage';

interface SittoErpSubmodulePageProps {
  params: {
    slug?: string[];
  };
}

export function generateMetadata({
  params,
}: SittoErpSubmodulePageProps): Metadata {
  return resolveErpMetadata(params?.slug);
}

export default function SittoErpSubmodulePage({
  params,
}: SittoErpSubmodulePageProps) {
  return <ErpSubmoduleClientPage params={params} />;
}
