import type { MetadataRoute } from 'next';
import { listSittoGuides } from '@/lib/sitto-guides';
import { resolveSittoBaseUrl } from '@/lib/sitto-metadata';
import { ensureConnectPgSchema, getConnectPgPool } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolveSittoBaseUrl().origin;
  const now = new Date();
  const guideEntries: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/docs/guides`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    ...listSittoGuides().map((guide) => ({
      url: `${baseUrl}/docs/guides/${encodeURIComponent(guide.slug)}`,
      lastModified: now,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
  ];

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/home`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${baseUrl}/connect`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/docs`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.85,
    },
    ...guideEntries,
    {
      url: `${baseUrl}/acceso`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
  ];

  try {
    await ensureConnectPgSchema();
    const pool = getConnectPgPool();
    const res = await pool.query<{ slug: string; updated_at: Date | string }>(
      `SELECT l.slug, l.updated_at
       FROM sc_listings l
       INNER JOIN sc_allies a ON a.ally_id = l.ally_id
       WHERE l.status = 'PUBLISHED'
         AND a.status = 'ACTIVE'
       ORDER BY l.updated_at DESC
       LIMIT 1000`
    );

    const listingEntries: MetadataRoute.Sitemap = res.rows
      .filter((row) => Boolean(row.slug))
      .map((row) => ({
        url: `${baseUrl}/connect/${encodeURIComponent(row.slug)}`,
        lastModified: row.updated_at ? new Date(row.updated_at) : now,
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      }));

    return [...staticEntries, ...listingEntries];
  } catch {
    return staticEntries;
  }
}