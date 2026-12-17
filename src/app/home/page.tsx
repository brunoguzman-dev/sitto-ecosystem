import React from 'react';
import type { Metadata } from 'next';
import { SittoPublicHomePage } from '@/components/home/SittoPublicHomePage';
import { SITTO_PUBLIC_FAQ_CATEGORIES } from '@/config/sitto-ecosystem';
import { getSittoServerSession } from '@/iam/server-session';
import { resolveHomeMetadata, resolveSittoBaseUrl } from '@/lib/sitto-metadata';
import {
  buildHomeEcosystemJsonLd,
  serializeJsonLd,
} from '@/lib/sitto-structured-data';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return resolveHomeMetadata();
}

export default async function SittoPublicHomeRoute() {
  const session = await getSittoServerSession();
  const baseUrl = resolveSittoBaseUrl().origin;
  const homeJsonLd = serializeJsonLd(
    buildHomeEcosystemJsonLd(baseUrl, SITTO_PUBLIC_FAQ_CATEGORIES)
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: homeJsonLd }}
      />
      <SittoPublicHomePage initialAuthenticated={Boolean(session)} />
    </>
  );
}
