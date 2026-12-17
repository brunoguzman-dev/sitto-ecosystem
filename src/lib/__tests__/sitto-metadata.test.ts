import { describe, expect, it } from 'vitest';
import robots from '@/app/robots';
import { SITTO_PUBLIC_FAQ_CATEGORIES } from '@/config/sitto-ecosystem';
import {
  resolveAccesoMetadata,
  resolveConnectListingMetadata,
  resolveConnectMetadata,
  resolveErpMetadata,
  resolveHomeMetadata,
  resolveSittoIdMetadata,
  resolveWorkspacesMetadata,
  SITTO_MIPYME_KEYWORDS,
} from '@/lib/sitto-metadata';
import {
  buildConnectCatalogJsonLd,
  buildConnectListingJsonLd,
  buildHomeEcosystemJsonLd,
  buildOrganizationAndWebsiteJsonLd,
  serializeJsonLd,
} from '@/lib/sitto-structured-data';

describe('Metadatos dinámicos Open Graph y Twitter Cards por vista', () => {
  it('genera metadatos específicos para cada vista de Sitto Workspaces', () => {
    const kanban = resolveWorkspacesMetadata({ seccion: 'PROYECTOS', vista: 'KANBAN' });
    expect(kanban.title).toContain('Tablero Kanban');
    expect(kanban.openGraph?.title).toContain('Tablero Kanban');
    expect(kanban.twitter && 'card' in kanban.twitter ? kanban.twitter.card : null).toBe(
      'summary_large_image'
    );

    const task = resolveWorkspacesMetadata({ seccion: 'PROYECTOS', tarea: 'uuid-123' });
    expect(task.title).toContain('Detalle de Tarea');
    expect(task.openGraph?.description).toContain('subtareas');

    const dashboards = resolveWorkspacesMetadata({ seccion: 'DASHBOARDS' });
    expect(dashboards.title).toContain('Dashboards');
    expect(dashboards.openGraph?.url).toBe('/workspaces?seccion=DASHBOARDS');
  });

  it('genera metadatos contextuales para Home, Centro Sitto ID, Acceso y ERP', () => {
    const home = resolveHomeMetadata();
    expect(home.title).toContain('Sitto');
    expect(home.description).not.toContain('coworkings');

    const idSecurity = resolveSittoIdMetadata({ seccion: 'SECURITY' });
    expect(idSecurity.title).toContain('Seguridad y 2FA');

    const invite = resolveAccesoMetadata({ invitacion: 'TOKEN123' });
    expect(invite.openGraph?.title).toContain('invitaron');

    const erpFinance = resolveErpMetadata(['finance', 'journal']);
    expect(erpFinance.title).toContain('Finanzas');
  });

  it('genera robots.txt con rutas públicas permitidas, privadas bloqueadas y sitemap.xml', () => {
    const config = robots();
    const firstRule = Array.isArray(config.rules) ? config.rules[0] : config.rules;
    expect(firstRule.allow).toContain('/home');
    expect(firstRule.allow).toContain('/connect');
    expect(firstRule.allow).toContain('/favicon.ico');
    expect(firstRule.allow).toContain('/api/og');
    expect(firstRule.disallow).toContain('/api/v1/');
    expect(firstRule.disallow).toContain('/overview');
    expect(firstRule.disallow).toContain('/connect/admin');
    expect(config.sitemap).toMatch(/\/sitemap\.xml$/);
  });

  it('incluye keywords MiPyme, robots indexables y Schema JSON-LD estructurado para SEO', () => {
    const home = resolveHomeMetadata();
    expect(home.keywords).toEqual(SITTO_MIPYME_KEYWORDS);
    expect(home.robots).toMatchObject({ index: true, follow: true });

    const connectMeta = resolveConnectMetadata({ kind: 'SERVICE', city: 'Asunción' });
    expect(connectMeta.title).toContain('MiPymes');
    expect(connectMeta.title).toContain('Asunción');

    const orgGraph = buildOrganizationAndWebsiteJsonLd('https://sitto-ecosystem.vercel.app') as {
      '@graph': Array<{ '@type': string }>;
    };
    expect(orgGraph['@graph'].map((item) => item['@type'])).toEqual([
      'Organization',
      'WebSite',
    ]);

    const homeGraph = buildHomeEcosystemJsonLd(
      'https://sitto-ecosystem.vercel.app',
      SITTO_PUBLIC_FAQ_CATEGORIES
    ) as {
      '@graph': Array<{ '@type': string; mainEntity?: unknown[] }>;
    };
    expect(homeGraph['@graph'].map((item) => item['@type'])).toEqual([
      'SoftwareApplication',
      'FAQPage',
    ]);
    expect((homeGraph['@graph'][1].mainEntity ?? []).length).toBeGreaterThanOrEqual(15);

    const catalogJsonLd = buildConnectCatalogJsonLd('https://sitto-ecosystem.vercel.app');
    expect(catalogJsonLd['@type']).toBe('CollectionPage');

    const serviceJsonLd = buildConnectListingJsonLd('https://sitto-ecosystem.vercel.app', {
      listingId: '11111111-1111-4111-8111-111111111111',
      slug: 'asesoria-fiscal-py',
      title: 'Asesoría Fiscal para MiPymes',
      summary: 'Liquidación mensual de impuestos ante DNIT.',
      description: 'Servicio integral mensual para empresas en Paraguay.',
      listingKind: 'SERVICE',
      nature: 'FINANZAS',
      natureLabel: 'Finanzas',
      category: 'Contabilidad',
      coverageMode: 'HYBRID',
      city: 'Asunción',
      zone: 'Villa Morra',
      address: 'Av. España 1234',
      lat: -25.29,
      lng: -57.58,
      priceAmount: 450000,
      currency: 'PYG',
      priceUnit: 'MES',
      capacity: null,
      status: 'PUBLISHED',
      requirements: [],
      conditions: [],
      amenities: [],
      serviceSpecs: null,
      spaceSpecs: null,
      coverImageUrl: null,
      avgRating: 4.9,
      verifiedReviewsCount: 12,
      scoreCurrent: 92,
      isPopular: true,
      hasWhatsapp: true,
      hasEmail: true,
      ally: {
        allyId: '22222222-2222-4222-8222-222222222222',
        slug: 'estudio-sur',
        displayName: 'Estudio Sur PY',
        legalName: 'Estudio Sur S.A.',
        bio: 'Consultoría contable.',
        logoUrl: null,
        city: 'Asunción',
        zone: 'Villa Morra',
        websiteUrl: null,
        verifiedBadge: true,
      },
      media: [],
      reviews: [],
    });
    expect(serviceJsonLd['@type']).toBe('Service');
    expect(serviceJsonLd.aggregateRating).toMatchObject({
      '@type': 'AggregateRating',
      ratingValue: 4.9,
      reviewCount: 12,
    });

    const listingMeta = resolveConnectListingMetadata({
      slug: 'asesoria-fiscal-py',
      title: 'Asesoría Fiscal para MiPymes',
      summary: 'Liquidación mensual DNIT.',
      natureLabel: 'Contabilidad',
      city: 'Asunción',
      listingKind: 'SERVICE',
      allyDisplayName: 'Estudio Sur PY',
      priceFormatted: 'Gs. 450.000 / mes',
    });
    expect(listingMeta.title).toContain('Asesoría Fiscal para MiPymes');

    expect(serializeJsonLd({ text: '<script>' })).toContain('\\u003cscript>');
  });
});
