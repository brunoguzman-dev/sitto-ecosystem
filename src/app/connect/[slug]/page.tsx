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

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const cleanSlug = decodeURIComponent(params.slug ?? '').trim();
  try {
    const listing = isLocalScreenshotDemoServer()
      ? getDemoConnectListingBySlug(cleanSlug)
      : await getPublicConnectListingBySlug(cleanSlug);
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
        },
        cleanSlug
      );
    }
  } catch {
    // Fallback metadata when database is unavailable during build/prerender
  }
  return resolveConnectListingMetadata(null, cleanSlug);
}

export default function ConnectListingDetailPage({
  params,
}: {
  params: { slug: string };
}) {
  const cleanSlug = decodeURIComponent(params?.slug ?? '').trim();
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
        name: cleanSlug || 'Oferta',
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
      <ConnectListingDetailClient slug={cleanSlug} />
    </>
  );
}
