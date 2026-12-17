import React from 'react';
import type { Metadata } from 'next';
import { ConnectCatalogClient } from '@/components/connect/ConnectCatalogClient';
import {
  resolveConnectMetadata,
  resolveSittoBaseUrl,
  type SittoSearchParams,
} from '@/lib/sitto-metadata';
import {
  buildConnectCatalogJsonLd,
  serializeJsonLd,
} from '@/lib/sitto-structured-data';

export function generateMetadata({
  searchParams,
}: {
  searchParams?: SittoSearchParams;
}): Metadata {
  return resolveConnectMetadata(searchParams);
}

export default function ConnectPage({
  searchParams,
}: {
  searchParams?: SittoSearchParams;
}) {
  const rawKind = Array.isArray(searchParams?.kind)
    ? searchParams?.kind[0]
    : searchParams?.kind;
  const upperKind = rawKind?.trim().toUpperCase();
  const initialKind =
    upperKind === 'SERVICE' || upperKind === 'SPACE' ? upperKind : null;

  const rawSearch = Array.isArray(searchParams?.search)
    ? searchParams?.search[0]
    : searchParams?.search;
  const rawCity = Array.isArray(searchParams?.city)
    ? searchParams?.city[0]
    : searchParams?.city;

  const baseUrl = resolveSittoBaseUrl().origin;
  const catalogJsonLd = serializeJsonLd(buildConnectCatalogJsonLd(baseUrl));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: catalogJsonLd }}
      />
      <ConnectCatalogClient
        initialKind={initialKind}
        initialSearch={rawSearch?.trim() ?? ''}
        initialCity={rawCity?.trim() ?? ''}
      />
    </>
  );
}
