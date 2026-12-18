import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import ConnectActivityPage from '@/app/connect/actividad/page';
import ConnectPage from '@/app/connect/page';
import ConnectListingDetailPage from '@/app/connect/[slug]/page';
import {
  buildExternalMapsUrl,
  clusterGeoItemsByPixel,
  computeClientListingUsageCounts,
  filterAllyActivities,
  filterAndSortClientActivities,
  resolveAmenityIconKey,
  resolveWhatsAppExternalUrl,
  splitHighlightedSegments,
} from '@/components/connect/connect-ui-helpers';
import {
  buildConnectAuditAnalytics,
  computeCommissionPerClient,
  resolveEffectiveCommission,
  toPygAmount,
} from '@/modules/connect/connect-commission-domain';
import {
  resolveConnectActivityMetadata,
  resolveConnectListingMetadata,
  resolveConnectMetadata,
} from '@/lib/sitto-metadata';
import { isConnectLocalAdminRuntimeAllowed } from '@/modules/connect/connect-admin-auth';
import {
  buildAllyApplicationDetailLines,
  buildAllyOnboardingMailtoUrl,
  buildAllyOnboardingWhatsAppUrl,
  buildConnectListingShareUrl,
  buildConnectPaginationDto,
  buildOptimizedMailtoUrl,
  buildOptimizedWhatsAppUrl,
  formatConnectPrice,
  getNatureLabel,
  isValidConnectReportReason,
  isValidNatureForKind,
  normalizeListingSpecs,
  normalizeParaguayWhatsAppDigits,
  RESERVED_CONNECT_SLUGS,
  slugifyConnectValue,
} from '@/modules/connect/connect-domain';
import {
  normalizeAccountSegment,
  sanitizeAccountProfiling,
} from '@/iam/sitto-id-domain';
import {
  uploadConnectListingMediaBinary,
  validateConnectImageBuffer,
} from '@/modules/connect/connect-media-storage.service';
import {
  computePhase1Score,
  DEFAULT_CONNECT_SCORING_CONFIG,
  evaluateConnectListingBatch,
} from '@/modules/connect/connect-scoring-domain';

describe('Sitto Connect — Dominio puro, metadata y SSR', () => {
  it('normaliza números de WhatsApp de Paraguay al formato E.164 internacional', () => {
    expect(normalizeParaguayWhatsAppDigits('0981 123 456')).toBe('595981123456');
    expect(normalizeParaguayWhatsAppDigits('981123456')).toBe('595981123456');
    expect(normalizeParaguayWhatsAppDigits('+595 971-555-000')).toBe('595971555000');
    expect(normalizeParaguayWhatsAppDigits('')).toBe('');
  });

  it('construye enlaces optimizados wa.me y mailto con código de atribución', () => {
    const waUrl = buildOptimizedWhatsAppUrl({
      whatsappE164: '0981 555 444',
      listingTitle: 'Asesoría Tributaria SET',
      allyName: 'Estudio Guaraní',
      clientName: 'Clara Benítez',
      clientHandle: '@clara.py',
      attributionCode: 'SC-AB12CD',
    });
    expect(waUrl).not.toBeNull();
    expect(waUrl!.startsWith('https://wa.me/595981555444?text=')).toBe(true);
    const decodedWa = decodeURIComponent(waUrl!.split('?text=')[1] ?? '');
    expect(decodedWa).toContain('Asesoría Tributaria SET');
    expect(decodedWa).toContain('Estudio Guaraní');
    expect(decodedWa).toContain('@clara.py');
    expect(decodedWa).toContain('SC-AB12CD');
    expect(
      buildOptimizedWhatsAppUrl({
        whatsappE164: '123',
        listingTitle: 'Test',
        allyName: 'Aliado',
        clientName: 'User',
        clientHandle: 'u',
        attributionCode: 'SC-000001',
      })
    ).toBeNull();

    const mailUrl = buildOptimizedMailtoUrl({
      contactEmail: 'contacto@estudiopy.com',
      listingTitle: 'Coworking Villa Morra',
      allyName: 'Espacio Central',
      clientName: 'Marcos Silva',
      clientHandle: 'marcos',
      attributionCode: 'SC-99FF00',
    });
    expect(mailUrl).not.toBeNull();
    expect(mailUrl!.startsWith('mailto:contacto%40estudiopy.com?subject=')).toBe(true);
    expect(decodeURIComponent(mailUrl!)).toContain('SC-99FF00');
    expect(decodeURIComponent(mailUrl!)).toContain('@marcos');
    expect(
      buildOptimizedMailtoUrl({
        contactEmail: 'no-es-correo',
        listingTitle: 'X',
        allyName: 'Y',
        clientName: 'Z',
        clientHandle: 'z',
        attributionCode: 'SC-000002',
      })
    ).toBeNull();
  });

  it('formatea precios en PYG, USD y modo A consultar', () => {
    const pygHour = formatConnectPrice(150000, 'PYG', 'HORA');
    expect(pygHour).toContain('Gs.');
    expect(pygHour).toContain('/ hora');

    expect(formatConnectPrice(85, 'USD', 'DIA')).toBe('USD 85 / día');
    expect(formatConnectPrice(0, 'PYG', 'MES')).toBe('A consultar');
    expect(formatConnectPrice(500000, 'PYG', 'CONSULTAR')).toBe('A consultar');
    expect(getNatureLabel('coworking')).toBe('Coworking');
  });

  it('genera metadata Open Graph y Twitter Cards contextual para /connect y /connect/[slug]', () => {
    const spaceMeta = resolveConnectMetadata({ kind: 'SPACE', city: 'Asunción' });
    expect(String(spaceMeta.title)).toContain('Espacios Privados en Asunción');
    expect(spaceMeta.openGraph?.title).toBeDefined();
    expect(spaceMeta.twitter).toBeDefined();

    const detailMeta = resolveConnectListingMetadata({
      slug: 'sala-directorio-centro',
      title: 'Sala de Directorio Centro',
      summary: 'Sala equipada para 12 personas en el microcentro.',
      natureLabel: 'Sala de Reuniones',
      city: 'Asunción',
      listingKind: 'SPACE',
      allyDisplayName: 'Hub Asunción',
      priceFormatted: 'Gs. 120.000 / hora',
    });
    expect(String(detailMeta.title)).toBe('Sala de Directorio Centro | Sitto Connect');
    expect(String(detailMeta.openGraph?.title)).toContain('Gs. 120.000 / hora');

    const fallbackMeta = resolveConnectListingMetadata(null, 'oferta-inexistente');
    expect(String(fallbackMeta.title)).toContain('Sitto Connect');
  });

  it('renderiza SSR sin errores para /connect y /connect/[slug]', () => {
    const catalogHtml = renderToString(React.createElement(ConnectPage, {}));
    expect(catalogHtml).toContain('Servicios y espacios verificados en Paraguay');
    expect(catalogHtml).toContain('OpenFreeMap');
    expect(catalogHtml).toContain('Explorar todo');

    const detailHtml = renderToString(
      React.createElement(ConnectListingDetailPage, {
        params: { slug: 'demo-oferta' },
      })
    );
    expect(detailHtml).toContain('Volver al catálogo de Sitto Connect');
  });

  it('valida slugs reservados, naturalezas por tipo y enlaces de postulación SC-09', () => {
    expect(slugifyConnectValue('Asesoría Jurídica Ñandutí!')).toBe(
      'asesoria-juridica-nanduti'
    );
    expect(RESERVED_CONNECT_SLUGS.has('admin')).toBe(true);
    expect(RESERVED_CONNECT_SLUGS.has('actividad')).toBe(true);
    expect(isValidNatureForKind('SERVICE', 'CONSULTORIA')).toBe(true);
    expect(isValidNatureForKind('SERVICE', 'COWORKING')).toBe(false);
    expect(isValidNatureForKind('SPACE', 'COWORKING')).toBe(true);
    expect(isValidNatureForKind('SPACE', 'INGENIERIA')).toBe(false);

    const waUrl = buildAllyOnboardingWhatsAppUrl({
      sittoWhatsapp: '0981 555 100',
      businessName: 'Estudio Alpha PY',
      kind: 'SERVICE',
      category: 'Finanzas',
      city: 'Asunción',
      sittoHandle: '@alpha.py',
      contactEmail: 'hola@alpha.com.py',
      notes: 'Auditoría fiscal mensual desde Gs. 650.000',
    });
    expect(waUrl.startsWith('https://wa.me/595981555100?text=')).toBe(true);
    expect(decodeURIComponent(waUrl)).toContain('@alpha.py');
    expect(decodeURIComponent(waUrl)).toContain('hola@alpha.com.py');
    expect(decodeURIComponent(waUrl)).toContain('Auditoría fiscal mensual');

    const desktopWaUrl = resolveWhatsAppExternalUrl(waUrl);
    expect(desktopWaUrl).toContain('https://api.whatsapp.com/send/');
    expect(desktopWaUrl).toContain('phone=595981555100');
    expect(desktopWaUrl).toContain('app_absent=0');
    expect(resolveWhatsAppExternalUrl('mailto:hola@sitto.py')).toBe(
      'mailto:hola@sitto.py'
    );

    const mailUrl = buildAllyOnboardingMailtoUrl({
      businessName: 'Hub Morra',
      kind: 'SPACE',
      category: 'Coworking',
      city: 'Asunción',
      sittoHandle: 'hubmorra',
      notes: '12 puestos disponibles',
    });
    expect(mailUrl.startsWith('mailto:sittoadministracion@gmail.com?subject=')).toBe(
      true
    );
    expect(decodeURIComponent(mailUrl)).toContain('@hubmorra');
    expect(decodeURIComponent(mailUrl)).toContain('12 puestos disponibles');
  });

  it('valida magic bytes de imágenes, subida a Supabase Storage y bloqueo Vercel/prod de Admin Local', async () => {
    const validWebp = Buffer.from(
      'UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
      'base64'
    );
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

    expect(validateConnectImageBuffer(validWebp).mime).toBe('image/webp');
    expect(validateConnectImageBuffer(validPng).mime).toBe('image/png');
    expect(validateConnectImageBuffer(validJpeg).mime).toBe('image/jpeg');
    expect(() =>
      validateConnectImageBuffer(Buffer.from('no-soy-imagen'))
    ).toThrow(/WebP, PNG o JPEG/i);

    const env = process.env as Record<string, string | undefined>;
    const prevSupaUrl = env.SUPABASE_URL;
    const prevSupaKey = env.SUPABASE_SERVICE_ROLE_KEY;
    const prevVercel = env.VERCEL;
    const prevNodeEnv = env.NODE_ENV;
    const prevAdminFlag = env.SITTO_CONNECT_ADMIN_ENABLED;
    const origFetch = globalThis.fetch;

    try {
      // 1. Bloqueo SC-11 en Vercel y en producción por defecto
      env.VERCEL = '1';
      expect(isConnectLocalAdminRuntimeAllowed()).toBe(false);
      delete env.VERCEL;
      env.NODE_ENV = 'production';
      env.SITTO_CONNECT_ADMIN_ENABLED = 'false';
      expect(isConnectLocalAdminRuntimeAllowed()).toBe(false);
      env.SITTO_CONNECT_ADMIN_ENABLED = 'true';
      expect(isConnectLocalAdminRuntimeAllowed()).toBe(true);

      // 2. Fallback LOCAL_INLINE sin Supabase configurado
      delete env.SUPABASE_URL;
      delete env.SUPABASE_SERVICE_ROLE_KEY;
      const inlineRes = await uploadConnectListingMediaBinary({
        listingId: '01900000-0000-7000-8000-000000000001',
        mediaId: '01900000-0000-7000-8000-000000000002',
        buffer: validWebp,
      });
      expect(inlineRes.storageBackend).toBe('LOCAL_INLINE');
      expect(inlineRes.publicUrl.startsWith('data:image/webp;base64,')).toBe(true);

      // 3. Subida a Supabase Storage con creación automática de bucket en 404
      env.SUPABASE_URL = 'https://demo.supabase.co';
      env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-secret';
      const calls: Array<{ url: string; method: string }> = [];
      let uploadTry = 0;
      globalThis.fetch = vi.fn(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push({ url, method });
        if (url.includes('/storage/v1/object/')) {
          uploadTry += 1;
          if (uploadTry === 1) {
            return new Response('Bucket not found', { status: 404 });
          }
          return new Response(JSON.stringify({ Key: 'ok' }), { status: 200 });
        }
        if (url.includes('/storage/v1/bucket')) {
          return new Response(JSON.stringify({ name: 'sitto-connect-media' }), {
            status: 200,
          });
        }
        return new Response('Unexpected', { status: 500 });
      }) as typeof fetch;

      const supaRes = await uploadConnectListingMediaBinary({
        listingId: '01900000-0000-7000-8000-000000000001',
        mediaId: '01900000-0000-7000-8000-000000000002',
        buffer: validWebp,
      });
      expect(supaRes.storageBackend).toBe('SUPABASE_STORAGE');
      expect(supaRes.publicUrl).toBe(
        'https://demo.supabase.co/storage/v1/object/public/sitto-connect-media/listings/01900000-0000-7000-8000-000000000001/01900000-0000-7000-8000-000000000002.webp'
      );
      expect(calls.some((c) => c.url.endsWith('/storage/v1/bucket'))).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
      env.SUPABASE_URL = prevSupaUrl;
      env.SUPABASE_SERVICE_ROLE_KEY = prevSupaKey;
      env.VERCEL = prevVercel;
      env.NODE_ENV = prevNodeEnv;
      env.SITTO_CONNECT_ADMIN_ENABLED = prevAdminFlag;
    }
  });

  it('evalúa reglas evolutivas SC-07 y SC-08 en Fase 1 MVP y Fase 2 Escala + SSR /connect/actividad', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

    expect(
      computePhase1Score(
        { verified30d: 3, verified60d: 4, expired60d: 1 },
        DEFAULT_CONNECT_SCORING_CONFIG
      )
    ).toBe(11);

    const p1Results = evaluateConnectListingBatch(
      [
        {
          listingId: 'l-top',
          listingKind: 'SERVICE',
          category: 'Finanzas',
          status: 'PUBLISHED',
          verified30d: 4,
          verified60d: 4,
          expired60d: 0,
          verifiedTotal: 4,
          expiredTotal: 0,
          consecutiveExpiredCount: 0,
          last5Statuses: ['VERIFIED', 'VERIFIED', 'VERIFIED', 'VERIFIED'],
          lastVerifiedAt: daysAgo(2),
          publishedAt: daysAgo(20),
          createdAt: daysAgo(20),
        },
        {
          listingId: 'l-new',
          listingKind: 'SERVICE',
          category: 'Finanzas',
          status: 'PUBLISHED',
          verified30d: 0,
          verified60d: 0,
          expired60d: 0,
          verifiedTotal: 0,
          expiredTotal: 0,
          consecutiveExpiredCount: 0,
          last5Statuses: [],
          lastVerifiedAt: null,
          publishedAt: daysAgo(10),
          createdAt: daysAgo(10),
        },
        {
          listingId: 'l-expired-streak',
          listingKind: 'SERVICE',
          category: 'Finanzas',
          status: 'PUBLISHED',
          verified30d: 2,
          verified60d: 2,
          expired60d: 3,
          verifiedTotal: 2,
          expiredTotal: 3,
          consecutiveExpiredCount: 3,
          last5Statuses: ['EXPIRED', 'EXPIRED', 'EXPIRED', 'VERIFIED', 'VERIFIED'],
          lastVerifiedAt: daysAgo(25),
          publishedAt: daysAgo(40),
          createdAt: daysAgo(40),
        },
        {
          listingId: 'l-inactive-60',
          listingKind: 'SERVICE',
          category: 'Finanzas',
          status: 'PUBLISHED',
          verified30d: 0,
          verified60d: 0,
          expired60d: 0,
          verifiedTotal: 0,
          expiredTotal: 0,
          consecutiveExpiredCount: 0,
          last5Statuses: [],
          lastVerifiedAt: null,
          publishedAt: daysAgo(65),
          createdAt: daysAgo(65),
        },
        {
          listingId: 'l-restored',
          listingKind: 'SERVICE',
          category: 'Finanzas',
          status: 'LOW_VISIBILITY',
          verified30d: 1,
          verified60d: 1,
          expired60d: 0,
          verifiedTotal: 1,
          expiredTotal: 0,
          consecutiveExpiredCount: 0,
          last5Statuses: ['VERIFIED'],
          lastVerifiedAt: daysAgo(1),
          publishedAt: daysAgo(90),
          createdAt: daysAgo(90),
        },
      ],
      DEFAULT_CONNECT_SCORING_CONFIG,
      now
    );

    const byId = new Map(p1Results.map((r) => [r.listingId, r]));
    expect(byId.get('l-top')?.isPopular).toBe(true);
    expect(byId.get('l-top')?.scoreCurrent).toBe(16);
    expect(byId.get('l-new')?.nextStatus).toBe('PUBLISHED');
    expect(byId.get('l-new')?.isPopular).toBe(false);
    expect(byId.get('l-expired-streak')?.nextStatus).toBe('LOW_VISIBILITY');
    expect(byId.get('l-inactive-60')?.nextStatus).toBe('LOW_VISIBILITY');
    expect(byId.get('l-restored')?.nextStatus).toBe('PUBLISHED');

    const p2Results = evaluateConnectListingBatch(
      [
        {
          listingId: 'p2-popular',
          listingKind: 'SPACE',
          category: 'Coworking',
          status: 'PUBLISHED',
          verified30d: 4,
          verified60d: 4,
          expired60d: 1,
          verifiedTotal: 4,
          expiredTotal: 1,
          consecutiveExpiredCount: 0,
          last5Statuses: ['VERIFIED', 'VERIFIED', 'EXPIRED', 'VERIFIED', 'VERIFIED'],
          lastVerifiedAt: daysAgo(3),
          publishedAt: daysAgo(30),
          createdAt: daysAgo(30),
        },
        {
          listingId: 'p2-penalized',
          listingKind: 'SPACE',
          category: 'Coworking',
          status: 'PUBLISHED',
          verified30d: 2,
          verified60d: 2,
          expired60d: 3,
          verifiedTotal: 2,
          expiredTotal: 3,
          consecutiveExpiredCount: 2,
          last5Statuses: ['EXPIRED', 'EXPIRED', 'VERIFIED', 'EXPIRED', 'VERIFIED'],
          lastVerifiedAt: daysAgo(10),
          publishedAt: daysAgo(30),
          createdAt: daysAgo(30),
        },
        {
          listingId: 'p2-inactive',
          listingKind: 'SPACE',
          category: 'Coworking',
          status: 'PUBLISHED',
          verified30d: 3,
          verified60d: 3,
          expired60d: 0,
          verifiedTotal: 3,
          expiredTotal: 0,
          consecutiveExpiredCount: 0,
          last5Statuses: ['VERIFIED', 'VERIFIED', 'VERIFIED'],
          lastVerifiedAt: daysAgo(46),
          publishedAt: daysAgo(60),
          createdAt: daysAgo(60),
        },
      ],
      { ...DEFAULT_CONNECT_SCORING_CONFIG, activePhase: 'PHASE_2_SCALE' },
      now
    );
    const p2Map = new Map(p2Results.map((r) => [r.listingId, r]));
    expect(p2Map.get('p2-popular')?.isPopular).toBe(true);
    expect(p2Map.get('p2-popular')?.scoreCurrent).toBe(80);
    expect(p2Map.get('p2-penalized')?.nextStatus).toBe('LOW_VISIBILITY');
    expect(p2Map.get('p2-inactive')?.nextStatus).toBe('LOW_VISIBILITY');

    const actMeta = resolveConnectActivityMetadata();
    expect(String(actMeta.title)).toContain('Mi Actividad');
    const actHtml = renderToString(React.createElement(ConnectActivityPage));
    expect(actHtml).toContain('Actividad y confirmaciones de Sitto Connect');
  });

  it('normaliza ServiceSpecs y SpaceSpecs con valores explícitos y fallbacks seguros (SC-04)', () => {
    const srv = normalizeListingSpecs({
      listingKind: 'SERVICE',
      rawSpecs: {
        modality: 'hybrid',
        coverage: 'Asunción y Gran Asunción',
        response_time: '< 6 horas',
        estimated_duration: '7 días',
        deliverables: ['Contrato social', 'Alta RUC'],
        exclusions: ['Tasas municipales'],
        iva_included: false,
      },
      coverageMode: 'HYBRID',
      city: 'Asunción',
      zone: 'Villa Morra',
      natureLabel: 'Asesoría Legal',
      capacity: null,
      requirements: ['CI vigente'],
      conditions: ['Seña 50%'],
      amenities: ['Soporte WhatsApp'],
    });
    expect(srv.spaceSpecs).toBeNull();
    expect(srv.serviceSpecs?.modality).toBe('hybrid');
    expect(srv.serviceSpecs?.response_time).toBe('< 6 horas');
    expect(srv.serviceSpecs?.deliverables).toEqual(['Contrato social', 'Alta RUC']);
    expect(srv.serviceSpecs?.exclusions).toEqual(['Tasas municipales']);
    expect(srv.serviceSpecs?.client_requirements).toEqual(['CI vigente']);
    expect(srv.serviceSpecs?.iva_included).toBe(false);

    const spc = normalizeListingSpecs({
      listingKind: 'SPACE',
      rawSpecs: {
        space_mode: 'Cafetería Cowork',
        capacity_max: 8,
        wifi_mbps: 300,
        schedule: 'Lun-Sáb 08:00-21:00',
        minimum_consumption: 45000,
      },
      coverageMode: 'IN_PERSON',
      city: 'Asunción',
      zone: 'Carmelitas',
      natureLabel: 'Cafetería',
      capacity: 10,
      requirements: [],
      conditions: ['Sin bebidas externas'],
      amenities: ['Enchufes en cada mesa', 'A/A'],
    });
    expect(spc.serviceSpecs).toBeNull();
    expect(spc.spaceSpecs?.space_mode).toBe('Cafetería Cowork');
    expect(spc.spaceSpecs?.capacity_max).toBe(8);
    expect(spc.spaceSpecs?.wifi_mbps).toBe(300);
    expect(spc.spaceSpecs?.minimum_consumption).toBe(45000);
    expect(spc.spaceSpecs?.amenities).toEqual(['Enchufes en cada mesa', 'A/A']);
    expect(spc.spaceSpecs?.rules).toEqual(['Sin bebidas externas']);
  });

  it('agrupa pines cercanos, mapea iconos semánticos de amenidades, resalta hitos y arma URLs de Maps', () => {
    const clusters = clusterGeoItemsByPixel(
      [
        { item: 'a', x: 100, y: 100, lng: -57.58, lat: -25.29 },
        { item: 'b', x: 118, y: 110, lng: -57.579, lat: -25.291 },
        { item: 'c', x: 320, y: 240, lng: -57.52, lat: -25.33 },
      ],
      44
    );
    expect(clusters).toHaveLength(2);
    expect(clusters[0].items).toEqual(['a', 'b']);
    expect(clusters[1].items).toEqual(['c']);

    expect(resolveAmenityIconKey('Wi-Fi fibra 300 Mbps')).toBe('wifi');
    expect(resolveAmenityIconKey('Aire acondicionado A/A')).toBe('snowflake');
    expect(resolveAmenityIconKey('Café de especialidad ilimitado')).toBe('coffee');
    expect(resolveAmenityIconKey('Cabina call acústica')).toBe('headphones');
    expect(resolveAmenityIconKey('Smart TV 65" HDMI')).toBe('tv');
    expect(resolveAmenityIconKey('Estacionamiento propio')).toBe('car');
    expect(resolveAmenityIconKey('Mobiliario ergonómico')).toBe('check');

    const segments = splitHighlightedSegments(
      'Seña del 50% al iniciar y saldo en 7 días (Gs. 1.500.000).'
    );
    expect(segments.filter((s) => s.highlight).map((s) => s.text)).toEqual([
      '50%',
      '7 días',
      'Gs. 1.500.000',
    ]);

    expect(
      buildExternalMapsUrl({
        lat: -25.295,
        lng: -57.58,
        title: 'Demo',
      })
    ).toBe('https://www.google.com/maps/search/?api=1&query=-25.295,-57.58');
  });

  it('calcula comisiones por cliente atendido (herencia, override y analítica estratégica)', () => {
    const allyA = {
      allyId: 'ally-a',
      displayName: 'Estudio Legal Morra',
      city: 'Asunción',
      status: 'ACTIVE' as const,
      commissionModel: 'PERCENTAGE_PER_CLIENT' as const,
      commissionPct: 12,
      commissionFixedAmount: 0,
      commissionCurrency: 'PYG' as const,
    };
    const allyB = {
      allyId: 'ally-b',
      displayName: 'Hub Cowork Central',
      city: 'Asunción',
      status: 'ACTIVE' as const,
      commissionModel: 'FIXED_PER_CLIENT' as const,
      commissionPct: 0,
      commissionFixedAmount: 35000,
      commissionCurrency: 'PYG' as const,
    };

    const effInherited = resolveEffectiveCommission(allyA, {
      commissionModel: null,
      commissionPct: null,
      commissionFixedAmount: null,
    });
    expect(effInherited.isInherited).toBe(true);
    expect(effInherited.pct).toBe(12);

    const effOverride = resolveEffectiveCommission(allyA, {
      commissionModel: 'HYBRID_PER_CLIENT',
      commissionPct: 10,
      commissionFixedAmount: 50000,
    });
    expect(effOverride.isInherited).toBe(false);
    expect(effOverride.model).toBe('HYBRID_PER_CLIENT');

    expect(
      computeCommissionPerClient({
        listingPriceAmount: 1500000,
        listingCurrency: 'PYG',
        effective: effInherited,
      }).unitAmountPyg
    ).toBe(180000);

    expect(
      computeCommissionPerClient({
        listingPriceAmount: 100,
        listingCurrency: 'USD',
        effective: effOverride,
        usdToPygRate: 7800,
      }).unitAmountPyg
    ).toBe(128000);

    const analytics = buildConnectAuditAnalytics({
      allies: [allyA, allyB],
      listings: [
        {
          listingId: 'lst-1',
          allyId: 'ally-a',
          slug: 'eas-morra',
          title: 'Constitución EAS',
          listingKind: 'SERVICE',
          nature: 'LEGAL',
          currency: 'PYG',
          priceAmount: 1500000,
          priceUnit: 'PROYECTO',
          status: 'PUBLISHED',
          commissionModel: null,
          commissionPct: null,
          commissionFixedAmount: null,
        },
        {
          listingId: 'lst-2',
          allyId: 'ally-b',
          slug: 'cowork-central',
          title: 'Hot Desk Día',
          listingKind: 'SPACE',
          nature: 'COWORKING',
          currency: 'PYG',
          priceAmount: 120000,
          priceUnit: 'DIA',
          status: 'PUBLISHED',
          commissionModel: null,
          commissionPct: null,
          commissionFixedAmount: null,
        },
      ],
      contacts: [
        { listingId: 'lst-1', allyId: 'ally-a', createdAt: '2026-12-01T10:00:00Z' },
        { listingId: 'lst-1', allyId: 'ally-a', createdAt: '2026-12-02T10:00:00Z' },
        { listingId: 'lst-2', allyId: 'ally-b', createdAt: '2026-12-03T10:00:00Z' },
      ],
      confirmations: [
        {
          listingId: 'lst-1',
          allyId: 'ally-a',
          status: 'VERIFIED',
          eventDate: '2026-12-02T12:00:00Z',
        },
        {
          listingId: 'lst-1',
          allyId: 'ally-a',
          status: 'VERIFIED',
          eventDate: '2026-12-03T12:00:00Z',
        },
        {
          listingId: 'lst-2',
          allyId: 'ally-b',
          status: 'PENDING_ALLY',
          eventDate: '2026-12-04T12:00:00Z',
        },
      ],
      daysWindow: 30,
      usdToPygRate: 7800,
    });

    expect(analytics.summary.totalVerifiedClients).toBe(2);
    expect(analytics.summary.totalConfirmedRevenuePyg).toBe(360000);
    expect(analytics.summary.totalPendingRevenuePyg).toBe(35000);
    expect(analytics.summary.topAllyName).toBe('Estudio Legal Morra');
    expect(analytics.summary.topAllySharePct).toBe(100);
    expect(analytics.allies[0].allyId).toBe('ally-a');
    expect(analytics.byKind.SERVICE.revenuePyg).toBe(360000);
    expect(analytics.topAlliesChart[0].allyId).toBe('ally-a');
    expect(analytics.alliesPagination.totalCount).toBe(2);
    expect(analytics.listingsPagination.totalCount).toBe(2);

    const pagedAnalytics = buildConnectAuditAnalytics({
      allies: [allyA, allyB],
      listings: [
        {
          listingId: 'lst-1',
          allyId: 'ally-a',
          slug: 'eas-morra',
          title: 'Constitución EAS',
          listingKind: 'SERVICE',
          nature: 'LEGAL',
          currency: 'PYG',
          priceAmount: 1500000,
          priceUnit: 'PROYECTO',
          status: 'PUBLISHED',
          commissionModel: null,
          commissionPct: null,
          commissionFixedAmount: null,
        },
        {
          listingId: 'lst-2',
          allyId: 'ally-b',
          slug: 'cowork-central',
          title: 'Hot Desk Día',
          listingKind: 'SPACE',
          nature: 'COWORKING',
          currency: 'PYG',
          priceAmount: 120000,
          priceUnit: 'DIA',
          status: 'PUBLISHED',
          commissionModel: null,
          commissionPct: null,
          commissionFixedAmount: null,
        },
      ],
      contacts: [],
      confirmations: [
        {
          listingId: 'lst-1',
          allyId: 'ally-a',
          status: 'VERIFIED',
          eventDate: '2026-12-02T12:00:00Z',
        },
      ],
      daysWindow: 30,
      alliesLimit: 1,
      alliesOffset: 1,
      listingsLimit: 1,
      listingsOffset: 0,
    });

    expect(pagedAnalytics.allies).toHaveLength(1);
    expect(pagedAnalytics.allies[0].allyId).toBe('ally-b');
    expect(pagedAnalytics.alliesPagination).toMatchObject({
      limit: 1,
      offset: 1,
      totalCount: 2,
      page: 2,
      totalPages: 2,
      hasMore: false,
    });
    expect(pagedAnalytics.topAlliesChart[0].allyId).toBe('ally-a');
    expect(pagedAnalytics.listings).toHaveLength(1);
    expect(pagedAnalytics.listingsPagination.hasMore).toBe(true);

    expect(buildConnectPaginationDto(80, 15, 30)).toEqual({
      limit: 15,
      offset: 30,
      totalCount: 80,
      page: 3,
      totalPages: 6,
      hasMore: true,
    });
  });

  it('normaliza USD vs PYG en tarifa máxima, agrupa 5 pines con tope visual de 3 + excedente y filtra Mi Actividad', () => {
    // Conversión multidivisa (300 USD > 100.000 Gs.)
    const rate = 7800;
    const maxBudgetPyg = 100_000;
    expect(toPygAmount(300, 'USD', rate)).toBe(2_340_000);
    expect(toPygAmount(300, 'USD', rate) <= maxBudgetPyg).toBe(false);
    expect(toPygAmount(90_000, 'PYG', rate) <= maxBudgetPyg).toBe(true);

    // Clustering de 5 aliados cercanos en misma zona (tope 3 + indicador +2)
    const denseClusters = clusterGeoItemsByPixel(
      [1, 2, 3, 4, 5].map((n) => ({
        item: { id: `ally-${n}` },
        x: 200 + n * 4,
        y: 300 + n * 3,
        lng: -57.58 - n * 0.0001,
        lat: -25.29 - n * 0.0001,
      })),
      76
    );
    expect(denseClusters).toHaveLength(1);
    expect(denseClusters[0].items.slice(0, 3)).toHaveLength(3);
    expect(denseClusters[0].items.length - 3).toBe(2);

    // Segmentación y filtros de Mi Actividad
    const clientItems = [
      {
        contactEventId: 'ev-1',
        attributionCode: 'SC-101',
        channel: 'WHATSAPP' as const,
        contactedAt: '2026-12-10T10:00:00Z',
        listingId: 'lst-legal',
        listingSlug: 'eas-morra',
        listingTitle: 'Constitución EAS',
        listingKind: 'SERVICE' as const,
        natureLabel: 'Asesoría Legal',
        city: 'Asunción',
        priceAmount: 1500000,
        currency: 'PYG' as const,
        priceUnit: 'PROYECTO' as const,
        listingStatus: 'PUBLISHED' as const,
        canRequestAgain: true,
        allyDisplayName: 'Estudio Morra',
        allyVerifiedBadge: true,
        confirmation: {
          confirmationId: 'conf-1',
          status: 'VERIFIED' as const,
          clientConfirmedAt: '2026-12-10T12:00:00Z',
          allyConfirmedAt: '2026-12-10T14:00:00Z',
          expiresAt: '2026-12-17T12:00:00Z',
        },
        review: null,
      },
      {
        contactEventId: 'ev-2',
        attributionCode: 'SC-102',
        channel: 'EMAIL' as const,
        contactedAt: '2026-12-12T10:00:00Z',
        listingId: 'lst-legal',
        listingSlug: 'eas-morra',
        listingTitle: 'Constitución EAS',
        listingKind: 'SERVICE' as const,
        natureLabel: 'Asesoría Legal',
        city: 'Asunción',
        priceAmount: 1500000,
        currency: 'PYG' as const,
        priceUnit: 'PROYECTO' as const,
        listingStatus: 'PUBLISHED' as const,
        canRequestAgain: true,
        allyDisplayName: 'Estudio Morra',
        allyVerifiedBadge: true,
        confirmation: {
          confirmationId: 'conf-2',
          status: 'PENDING_ALLY' as const,
          clientConfirmedAt: '2026-12-12T12:00:00Z',
          allyConfirmedAt: null,
          expiresAt: '2026-12-19T12:00:00Z',
        },
        review: null,
      },
      {
        contactEventId: 'ev-3',
        attributionCode: 'SC-103',
        channel: 'WHATSAPP' as const,
        contactedAt: '2026-12-14T10:00:00Z',
        listingId: 'lst-cowork',
        listingSlug: 'cowork-carmelitas',
        listingTitle: 'Sala Ejecutiva',
        listingKind: 'SPACE' as const,
        natureLabel: 'Coworking',
        city: 'Asunción',
        priceAmount: 120000,
        currency: 'PYG' as const,
        priceUnit: 'HORA' as const,
        listingStatus: 'PUBLISHED' as const,
        canRequestAgain: true,
        allyDisplayName: 'WorkHub PY',
        allyVerifiedBadge: true,
        confirmation: null,
        review: null,
      },
    ];

    const usageMap = computeClientListingUsageCounts(clientItems);
    expect(usageMap.get('lst-legal')).toEqual({
      contactsCount: 2,
      verifiedCount: 1,
    });
    expect(usageMap.get('lst-cowork')).toEqual({
      contactsCount: 1,
      verifiedCount: 0,
    });

    expect(
      filterAndSortClientActivities(clientItems, { statusFilter: 'CONFIRMED' }).map(
        (i) => i.contactEventId
      )
    ).toEqual(['ev-1']);
    expect(
      filterAndSortClientActivities(clientItems, { statusFilter: 'PENDING' }).map(
        (i) => i.contactEventId
      )
    ).toEqual(['ev-3', 'ev-2']);
    expect(
      filterAndSortClientActivities(clientItems, {
        statusFilter: 'CONSULTED_ONLY',
      }).map((i) => i.contactEventId)
    ).toEqual(['ev-3']);
    expect(
      filterAndSortClientActivities(clientItems, { statusFilter: 'MOST_USED' }).map(
        (i) => i.listingId
      )
    ).toEqual(['lst-legal', 'lst-legal']);
    expect(
      filterAndSortClientActivities(clientItems, {
        kindFilter: 'SPACE',
        search: 'workhub',
      }).map((i) => i.contactEventId)
    ).toEqual(['ev-3']);

    const allyItems = [
      {
        confirmationId: 'conf-a1',
        contactEventId: 'ev-2',
        attributionCode: 'SC-102',
        listingId: 'lst-legal',
        listingSlug: 'eas-morra',
        listingTitle: 'Constitución EAS',
        listingKind: 'SERVICE' as const,
        allyId: 'ally-1',
        allyDisplayName: 'Estudio Morra',
        clientAccountId: 'acc-1',
        clientName: 'Roberto',
        clientHandle: 'roberto2',
        status: 'PENDING_ALLY' as const,
        clientConfirmedAt: '2026-12-12T12:00:00Z',
        allyConfirmedAt: null,
        expiresAt: '2026-12-19T12:00:00Z',
      },
      {
        confirmationId: 'conf-a2',
        contactEventId: 'ev-1',
        attributionCode: 'SC-101',
        listingId: 'lst-legal',
        listingSlug: 'eas-morra',
        listingTitle: 'Constitución EAS',
        listingKind: 'SERVICE' as const,
        allyId: 'ally-1',
        allyDisplayName: 'Estudio Morra',
        clientAccountId: 'acc-2',
        clientName: 'Fernando',
        clientHandle: 'fernando',
        status: 'VERIFIED' as const,
        clientConfirmedAt: '2026-12-10T12:00:00Z',
        allyConfirmedAt: '2026-12-10T14:00:00Z',
        expiresAt: '2026-12-17T12:00:00Z',
      },
    ];
    expect(
      filterAllyActivities(allyItems, {
        statusFilter: 'PENDING_ALLY',
        search: 'roberto2',
      }).map((i) => i.confirmationId)
    ).toEqual(['conf-a1']);
  });

  it('valida reporte, share URL, wizard de aliado sin imágenes y segmentación de cuenta', () => {
    expect(isValidConnectReportReason('info_incorrecta')).toBe(true);
    expect(isValidConnectReportReason('INVALIDO')).toBe(false);
    expect(
      buildConnectListingShareUrl('https://sitto-ecosystem.vercel.app/', 'estudio-morra')
    ).toBe('https://sitto-ecosystem.vercel.app/connect/estudio-morra');

    const lines = buildAllyApplicationDetailLines({
      kind: 'SPACE',
      offerTitle: 'Sala Villa Morra',
      natureLabel: 'Sala de Reuniones',
      coverageMode: 'IN_PERSON',
      address: 'Av. España 123',
      currency: 'PYG',
      priceAmount: '120000',
      priceUnit: 'por hora',
      ivaIncluded: true,
      capacityMax: '8',
      schedule: 'Lun-Vie 08:00-18:00',
      amenities: ['Wi-Fi', 'Café'],
    });
    expect(lines.some((l) => l.includes('Capacidad máxima: 8'))).toBe(true);
    expect(lines.some((l) => l.includes('Equipamiento: Wi-Fi, Café'))).toBe(true);

    const waUrl = buildAllyOnboardingWhatsAppUrl({
      businessName: 'Cowork Guaraní',
      kind: 'SPACE',
      category: 'Sala de Reuniones',
      city: 'Asunción',
      sittoHandle: '@cowork.py',
      detailLines: lines,
    });
    expect(decodeURIComponent(waUrl)).toContain('Sala Villa Morra');

    expect(normalizeAccountSegment('company')).toBe('COMPANY');
    expect(normalizeAccountSegment('individual')).toBe('INDIVIDUAL');
    expect(normalizeAccountSegment('otro')).toBe('UNSPECIFIED');
    expect(
      sanitizeAccountProfiling({
        companyName: '  Mi Empresa  ',
        teamSize: '6-15',
        extraMalicious: 123,
      })
    ).toEqual({
      companyName: 'Mi Empresa',
      industry: undefined,
      teamSize: '6-15',
      city: undefined,
      roleInCompany: undefined,
      occupation: undefined,
      primaryGoal: undefined,
    });
  });
});
