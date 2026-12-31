import type { MetadataRoute } from 'next';
import { resolveSittoBaseUrl } from '@/lib/sitto-metadata';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolveSittoBaseUrl().origin;

  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/home',
          '/connect',
          '/docs',
          '/docs/guides',
          '/acceso',
          '/favicon.ico',
          '/icon.svg',
          '/icons/',
          '/manifest.json',
          '/api/og',
        ],
        disallow: [
          '/api/v1/',
          '/overview',
          '/workspaces',
          '/id',
          '/erp',
          '/gate',
          '/connect/admin',
          '/connect/actividad',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
