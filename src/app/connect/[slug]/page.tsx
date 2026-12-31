import React from 'react';
import type { Metadata } from 'next';
import { ConnectListingDetailClient } from '@/components/connect/ConnectListingDetailClient';
import {
  resolveConnectListingMetadata,
  resolveSittoBaseUrl,
} from '@/lib/sitto-metadata';
import { serializeJsonLd } from '@/lib/sitto-structured-data';
import { isLocalScreenshotDemoServer } from '@/lib/local-demo-screenshots';
import { getPublicConnectListingBySlug } from '@/modules/connect/connect-catalog-pg.service';
import { getDemoConnectListingBySlug } from '@/modules/connect/connect-demo-fixtures';
import { formatConnectPrice } from '@/modules/connect/connect-domain';

const withRequestCache =
  typeof React.cache === 'function'
    ? React.cache
    : <T extends (...args: never[]) => unknown>(fn: T): T => fn;

const loadConnectListingCached = withRequestCache(async (cleanSlug: string) => {
  if (!cleanSlug) return null;
  try {
    return isLocalScreenshotDemoServer()
      ? getDemoConnectListingBySlug(cleanSlug)
      : await getPublicConnectListingBySlug(cleanSlug);
  } catch {
    return null;
  }
});

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const cleanSlug = decodeURIComponent(params.slug ?? '').trim();
  const listing = await loadConnectListingCached(cleanSlug);
  if (listing) {
    return resolveConnectListingMetadata(
      {
        slug: listing.slug,
        title: listing.title,
        summary: listing.summary,
        natureLabel: listing.natureLabel,
        city: listing.city,
        listingKind: listing.listingKind,
        allyDisplayName: listing.ally.displayName,
        priceFormatted: formatConnectPrice(
          listing.priceAmount,
          listing.currency,
          listing.priceUnit
        ),
        coverImageUrl: listing.coverImageUrl,
      },
      cleanSlug
    );
  }
  return resolveConnectListingMetadata(null, cleanSlug);
}

export default async function ConnectListingDetailPage({
  params,
}: {
  params: { slug: string };
}) {
  const cleanSlug = decodeURIComponent(params?.slug ?? '').trim();
  const listing = await loadConnectListingCached(cleanSlug);
  const baseUrl = resolveSittoBaseUrl().origin;
  const breadcrumbJsonLd = serializeJsonLd({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Sitto Ecosystems',
        item: `${baseUrl}/home`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Connect',
        item: `${baseUrl}/connect`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: listing?.title || cleanSlug || 'Oferta',
        item: `${baseUrl}/connect/${encodeURIComponent(cleanSlug)}`,
      },
    ],
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }}
      />
      <ConnectListingDetailClient slug={cleanSlug} initialListing={listing} />
    </>
  );
}
