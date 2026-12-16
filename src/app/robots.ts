import type { MetadataRoute } from 'next';
import { resolveSittoBaseUrl } from '@/lib/sitto-metadata';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolveSittoBaseUrl().origin;

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/home', '/connect', '/acceso'],
        disallow: [
          '/api/',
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