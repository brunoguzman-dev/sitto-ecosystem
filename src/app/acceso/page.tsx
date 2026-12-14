import React from 'react';
import type { Metadata } from 'next';
import {
  resolveAccesoMetadata,
  type SittoSearchParams,
} from '@/lib/sitto-metadata';
import AccesoClientPage from './AccesoClientPage';

export function generateMetadata({
  searchParams,
}: {
  searchParams?: SittoSearchParams;
}): Metadata {
  return resolveAccesoMetadata(searchParams);
}

export default function AccesoSittoPage() {
  return <AccesoClientPage />;
}
