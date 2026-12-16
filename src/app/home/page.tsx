import React from 'react';
import type { Metadata } from 'next';
import { SittoPublicHomePage } from '@/components/home/SittoPublicHomePage';
import { getSittoServerSession } from '@/iam/server-session';
import { resolveHomeMetadata } from '@/lib/sitto-metadata';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return resolveHomeMetadata();
}

export default async function SittoPublicHomeRoute() {
  const session = await getSittoServerSession();
  return <SittoPublicHomePage initialAuthenticated={Boolean(session)} />;
}
