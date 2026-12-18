import type { SittoFaqCategory } from '@/config/sitto-ecosystem';
import type { ConnectListingDetailDto } from '@/modules/connect/connect-domain';
import { SITTO_CONNECT_ONBOARDING_EMAIL } from '@/modules/connect/connect-domain';

export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function buildOrganizationAndWebsiteJsonLd(
  baseUrl: string
): Record<string, unknown> {
  const origin = baseUrl.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: 'Sitto',
        legalName: 'Sitto Ecosystems',
        alternateName: ['Sitto Ecosystems', 'Sitto Paraguay', 'Sitto App'],
        url: `${origin}/`,
        logo: {
          '@type': 'ImageObject',
          url: `${origin}/icons/icon-512x512.png`,
          width: 512,
          height: 512,
        },
        email: SITTO_CONNECT_ONBOARDING_EMAIL,
        sameAs: [
          'https://www.instagram.com/sitto.py',
          'https://www.linkedin.com/in/sittoparaguay',
        ],
        areaServed: {
          '@type': 'Country',
          name: 'Paraguay',
        },
      },
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: `${origin}/`,
        name: 'Sitto',
        alternateName: [
          'Sitto Ecosystems',
          'Sitto Paraguay',
          'Sitto Workspace',
          'Sitto Connect',
        ],
        description:
          'Sitto — Plataforma para MiPymes en Paraguay: organizá proyectos con tu equipo en Workspace y encontrá servicios profesionales y espacios verificados en Connect.',
        inLanguage: 'es-PY',
        publisher: {
          '@id': `${origin}/#organization`,
        },
        potentialAction: {
          '@type': 'SearchAction',
          target: `${origin}/connect?search={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  };
}

export function buildHomeEcosystemJsonLd(
  baseUrl: string,
  faqCategories: readonly SittoFaqCategory[]
): Record<string, unknown> {
  const origin = baseUrl.replace(/\/+$/, '');
  const faqEntries = faqCategories.flatMap((cat) =>
    cat.items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    }))
  );

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        '@id': `${origin}/home#software`,
        name: 'Sitto Ecosystems',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'es-PY',
        url: `${origin}/home`,
        description:
          'Plataforma para MiPymes y equipos en Paraguay que combina tableros Kanban y gestión de proyectos (Workspace), catálogo auditado de servicios y espacios (Connect) y acceso unificado (Centro ID).',
        publisher: {
          '@id': `${origin}/#organization`,
        },
        audience: {
          '@type': 'BusinessAudience',
          audienceType: 'MiPymes, emprendedores, estudios profesionales y equipos en Paraguay',
        },
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'PYG',
          availability: 'https://schema.org/InStock',
        },
      },
      ...(faqEntries.length > 0
        ? [
            {
              '@type': 'FAQPage',
              '@id': `${origin}/home#faq`,
              mainEntity: faqEntries,
            },
          ]
        : []),
    ],
  };
}

export function buildConnectCatalogJsonLd(
  baseUrl: string
): Record<string, unknown> {
  const origin = baseUrl.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${origin}/connect#catalog`,
    name: 'Connect — Servicios Profesionales y Espacios Privados para MiPymes en Paraguay',
    description:
      'Explorá estudios contables, asesoría legal, consultores, oficinas privadas y salas de reuniones verificados en Asunción y todo Paraguay con tarifas claras y contacto directo.',
    url: `${origin}/connect`,
    inLanguage: 'es-PY',
    isPartOf: {
      '@id': `${origin}/#website`,
    },
    about: {
      '@type': 'Thing',
      name: 'Servicios empresariales y espacios de trabajo para MiPymes en Paraguay',
    },
  };
}

export function buildConnectListingJsonLd(
  baseUrl: string,
  listing: ConnectListingDetailDto
): Record<string, unknown> {
  const origin = baseUrl.replace(/\/+$/, '');
  const listingUrl = `${origin}/connect/${encodeURIComponent(listing.slug)}`;
  const isSpace = listing.listingKind === 'SPACE';

  const offer: Record<string, unknown> = {
    '@type': 'Offer',
    priceCurrency: listing.currency,
    availability: 'https://schema.org/InStock',
    url: listingUrl,
    ...(listing.priceAmount > 0 ? { price: String(listing.priceAmount) } : {}),
  };

  const aggregateRating =
    listing.verifiedReviewsCount > 0
      ? {
          '@type': 'AggregateRating',
          ratingValue: Number(listing.avgRating.toFixed(1)),
          reviewCount: listing.verifiedReviewsCount,
          bestRating: 5,
          worstRating: 1,
        }
      : undefined;

  if (isSpace) {
    return {
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      '@id': listingUrl,
      name: listing.title,
      description: listing.summary || listing.description,
      url: listingUrl,
      ...(listing.coverImageUrl ? { image: listing.coverImageUrl } : {}),
      address: {
        '@type': 'PostalAddress',
        streetAddress: listing.address || listing.zone || listing.city,
        addressLocality: listing.city || 'Asunción',
        addressCountry: 'PY',
      },
      ...(listing.lat !== null && listing.lng !== null
        ? {
            geo: {
              '@type': 'GeoCoordinates',
              latitude: listing.lat,
              longitude: listing.lng,
            },
          }
        : {}),
      makesOffer: offer,
      ...(aggregateRating ? { aggregateRating } : {}),
    };
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    '@id': listingUrl,
    name: listing.title,
    serviceType: listing.natureLabel,
    description: listing.summary || listing.description,
    url: listingUrl,
    ...(listing.coverImageUrl ? { image: listing.coverImageUrl } : {}),
    provider: {
      '@type': 'Organization',
      name: listing.ally.displayName,
    },
    areaServed: {
      '@type': 'City',
      name: listing.city || 'Asunción, Paraguay',
    },
    offers: offer,
    ...(aggregateRating ? { aggregateRating } : {}),
  };
}
