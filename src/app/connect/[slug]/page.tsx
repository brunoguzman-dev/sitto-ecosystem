import React from 'react';
import type { Metadata } from 'next';
import { ConnectListingDetailClient } from '@/components/connect/ConnectListingDetailClient';
import { resolveConnectListingMetadata } from '@/lib/sitto-metadata';
import { getPublicConnectListingBySlug } from '@/modules/connect/connect-catalog-pg.service';
import { formatConnectPrice } from '@/modules/connect/connect-domain';

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const cleanSlug = decodeURIComponent(params.slug ?? '').trim();
  try {
    const listing = await getPublicConnectListingBySlug(cleanSlug);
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
  const cleanSlug = decodeURIComponent(params.slug ?? '').trim();
  return <ConnectListingDetailClient slug={cleanSlug} />;
}
