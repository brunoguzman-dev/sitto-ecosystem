import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { GET as connectListingsGet } from '@/app/api/v1/connect/listings/route';
import { GET as connectListingDetailGet } from '@/app/api/v1/connect/listings/[slug]/route';
import { POST as connectListingContactPost } from '@/app/api/v1/connect/listings/[slug]/contact/route';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { generateUuidV7 } from '@/iam/crypto';
import {
  resetIamPgRateLimiterForTest,
  SITTO_SESSION_COOKIE_NAME,
} from '@/iam/iam-postgres.service';
import type {
  ConnectCatalogResponseDto,
  ConnectContactChannelResultDto,
  ConnectListingDetailDto,
} from '@/modules/connect/connect-domain';
import { ensureConnectPgSchema } from '@/modules/connect/connect-pg';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_test';
const WS_URL =
  process.env.WORKSPACES_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_test';

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? '';
  const match = raw.match(new RegExp(`${SITTO_SESSION_COOKIE_NAME}=([^;]+)`));
  return match ? `${SITTO_SESSION_COOKIE_NAME}=${match[1]}` : '';
}

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  cookie?: string
): NextRequest {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Sitto Connect — Sprint 1 Catálogo, Detalle, Privacidad de Contacto y Trazabilidad PG', () => {
  it('sirve catálogo/detalle público sin exponer contactos privados y exige Sitto ID para registrar contacto', async () => {
    resetIamPgRateLimiterForTest();
    await ensureConnectPgSchema();

    const suffix = Date.now().toString().slice(-6);
    const iamPool = new Pool({ connectionString: IAM_URL });
    const wsPool = new Pool({ connectionString: WS_URL });

    const allyId = generateUuidV7();
    const ownerAccountId = generateUuidV7();
    const serviceListingId = generateUuidV7();
    const spaceListingId = generateUuidV7();
    const draftListingId = generateUuidV7();

    const serviceSlug = `sprint1-servicio-${suffix}`;
    const spaceSlug = `sprint1-espacio-${suffix}`;
    const draftSlug = `sprint1-borrador-${suffix}`;
    const secretPhone = '+595981998877';
    const secretEmail = `aliado-secreto-${suffix}@sitto.local`;

    const accountIds: string[] = [];
    const orgIds: string[] = [];

    try {
      await wsPool.query(
        `INSERT INTO sc_allies (
           ally_id, owner_account_id, slug, display_name, legal_name, whatsapp_e164, contact_email,
           bio, city, zone, status, verified_badge
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'ACTIVE', TRUE)`,
        [
          allyId,
          ownerAccountId,
          `aliado-test-${suffix}`,
          `Aliado Sprint1 ${suffix}`,
          `Aliado Test S.R.L. ${suffix}`,
          secretPhone,
          secretEmail,
          'Aliado de prueba para Sprint 1 de Sitto Connect.',
          'Asunción',
          'Villa Morra',
        ]
      );

      await wsPool.query(
        `INSERT INTO sc_listings (
           listing_id, ally_id, slug, listing_kind, nature, category,
           title, summary, description, requirements_json, conditions_json, amenities_json,
           coverage_mode, city, zone, address, lat, lng,
           currency, price_amount, price_unit, capacity,
           status, is_popular, score_current, published_at
         ) VALUES
         (
           $1, $4, $5, 'SERVICE', 'TECNOLOGIA', 'Automatización',
           $6, 'Implementación remota de flujos para MiPyMEs.', 'Descripción completa servicio.',
           '["Acceso a cuenta Sitto"]'::jsonb, '["Pago contra entrega"]'::jsonb, '["Soporte 15 días"]'::jsonb,
           'REMOTE', 'Asunción', 'Remoto', '', NULL, NULL,
           'PYG', 450000, 'PROYECTO', NULL,
           'PUBLISHED', TRUE, 88.5, NOW()
         ),
         (
           $2, $4, $7, 'SPACE', 'COWORKING', 'Espacios Compartidos',
           $8, 'Puestos de coworking con fibra simétrica en Villa Morra.', 'Descripción completa espacio.',
           '["Cédula vigente"]'::jsonb, '["Uso de 08:00 a 18:00"]'::jsonb, '["Wi-Fi 500 Mbps", "Café"]'::jsonb,
           'IN_PERSON', 'Asunción', 'Villa Morra', 'Av. España 1234', -25.2867, -57.5759,
           'PYG', 95000, 'DIA', 16,
           'PUBLISHED', FALSE, 79.0, NOW()
         ),
         (
           $3, $4, $9, 'SERVICE', 'CONSULTORIA', 'Estrategia',
           $10, 'Oferta en borrador.', 'No debe verse.',
           '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
           'IN_PERSON', 'Luque', 'Centro', 'Calle X', -25.26, -57.48,
           'PYG', 200000, 'HORA', NULL,
           'DRAFT', FALSE, 0, NULL
         )`,
        [
          serviceListingId,
          spaceListingId,
          draftListingId,
          allyId,
          serviceSlug,
          `Servicio Cloud Test ${suffix}`,
          spaceSlug,
          `Coworking Morra Test ${suffix}`,
          draftSlug,
          `Borrador Oculto Test ${suffix}`,
        ]
      );

      // 1. Catálogo público general (excluye DRAFT y jamás filtra secretos)
      const listRes = await connectListingsGet(
        jsonReq(
          `http://localhost/api/v1/connect/listings?search=${encodeURIComponent(suffix)}`,
          'GET'
        )
      );
      expect(listRes.status).toBe(200);
      const listRaw = await listRes.text();
      expect(listRaw).not.toContain('981998877');
      expect(listRaw).not.toContain(secretEmail);

      const listJson = JSON.parse(listRaw) as { ok: boolean } & ConnectCatalogResponseDto;
      expect(listJson.ok).toBe(true);
      const slugs = listJson.items.map((item) => item.slug);
      expect(slugs).toContain(serviceSlug);
      expect(slugs).toContain(spaceSlug);
      expect(slugs).not.toContain(draftSlug);
      expect(listJson.facets.byKind.SERVICE).toBeGreaterThanOrEqual(1);
      expect(listJson.facets.byKind.SPACE).toBeGreaterThanOrEqual(1);
      expect(listJson.facets.geoCount).toBeGreaterThanOrEqual(1);
      expect(listJson.facets.remoteCount).toBeGreaterThanOrEqual(1);

      // 2. Filtros case-insensitive (kind=space, city, maxPrice)
      const filteredRes = await connectListingsGet(
        jsonReq(
          `http://localhost/api/v1/connect/listings?kind=space&city=asunci%C3%B3n&maxPrice=100000&search=${encodeURIComponent(
            suffix
          )}`,
          'GET'
        )
      );
      expect(filteredRes.status).toBe(200);
      const filteredJson = (await filteredRes.json()) as {
        ok: boolean;
      } & ConnectCatalogResponseDto;
      expect(filteredJson.items.map((i) => i.slug)).toEqual([spaceSlug]);

      // 3. Detalle público sin exponer teléfono/email y 404 para borrador
      const detailRes = await connectListingDetailGet(
        jsonReq(`http://localhost/api/v1/connect/listings/${spaceSlug}`, 'GET'),
        { params: { slug: spaceSlug } }
      );
      expect(detailRes.status).toBe(200);
      const detailRaw = await detailRes.text();
      expect(detailRaw).not.toContain('981998877');
      expect(detailRaw).not.toContain(secretEmail);

      const detailJson = JSON.parse(detailRaw) as {
        ok: boolean;
        listing: ConnectListingDetailDto;
      };
      expect(detailJson.listing.hasWhatsapp).toBe(true);
      expect(detailJson.listing.hasEmail).toBe(true);
      expect(detailJson.listing.requirements).toEqual(['Cédula vigente']);
      expect(detailJson.listing.amenities).toContain('Wi-Fi 500 Mbps');

      const draftRes = await connectListingDetailGet(
        jsonReq(`http://localhost/api/v1/connect/listings/${draftSlug}`, 'GET'),
        { params: { slug: draftSlug } }
      );
      expect(draftRes.status).toBe(404);

      // 4. Contacto anónimo debe ser rechazado con 401
      const unauthContactRes = await connectListingContactPost(
        jsonReq(
          `http://localhost/api/v1/connect/listings/${spaceSlug}/contact`,
          'POST',
          { channel: 'WHATSAPP' }
        ),
        { params: { slug: spaceSlug } }
      );
      expect(unauthContactRes.status).toBe(401);

      // 5. Registrar cuenta Sitto ID y autenticar para revelar contacto + guardar sc_contact_events
      const regRes = await dbRegisterPost(
        jsonReq('http://localhost/api/v1/iam/db-register', 'POST', {
          fullName: 'Matías Benítez',
          email: `connect-client-${suffix}@sitto.local`,
          handle: `connect.user.${suffix}`,
          password: 'SittoConnect!2026',
          createPersonalWorkspace: false,
        })
      );
      expect(regRes.status).toBe(201);
      const regJson = (await regRes.json()) as {
        account: { sittoAccountId: string };
        organization?: { orgId: string } | null;
      };
      accountIds.push(regJson.account.sittoAccountId);
      if (regJson.organization?.orgId) {
        orgIds.push(regJson.organization.orgId);
      }
      const cookie = extractSessionCookie(regRes);
      expect(cookie).toContain(SITTO_SESSION_COOKIE_NAME);

      const waRes = await connectListingContactPost(
        jsonReq(
          `http://localhost/api/v1/connect/listings/${spaceSlug}/contact`,
          'POST',
          { channel: 'WHATSAPP' },
          cookie
        ),
        { params: { slug: spaceSlug } }
      );
      expect(waRes.status).toBe(201);
      const waJson = (await waRes.json()) as {
        ok: boolean;
        contact: ConnectContactChannelResultDto;
      };
      expect(waJson.ok).toBe(true);
      expect(waJson.contact.attributionCode).toMatch(/^SC-[A-F0-9]{6}$/);
      expect(waJson.contact.launchUrl.startsWith('https://wa.me/595981998877')).toBe(
        true
      );

      const emailRes = await connectListingContactPost(
        jsonReq(
          `http://localhost/api/v1/connect/listings/${spaceSlug}/contact`,
          'POST',
          { channel: 'EMAIL' },
          cookie
        ),
        { params: { slug: spaceSlug } }
      );
      expect(emailRes.status).toBe(201);
      const emailJson = (await emailRes.json()) as {
        ok: boolean;
        contact: ConnectContactChannelResultDto;
      };
      expect(
        emailJson.contact.launchUrl.startsWith(
          `mailto:${encodeURIComponent(secretEmail)}`
        )
      ).toBe(true);

      const eventsRes = await wsPool.query<{
        channel: string;
        attribution_code: string;
        client_account_id: string;
      }>(
        `SELECT channel, attribution_code, client_account_id
           FROM sc_contact_events
          WHERE listing_id = $1
          ORDER BY created_at ASC`,
        [spaceListingId]
      );
      expect(eventsRes.rows).toHaveLength(2);
      expect(eventsRes.rows.map((r) => r.channel)).toEqual(['WHATSAPP', 'EMAIL']);
      expect(eventsRes.rows[0].client_account_id).toBe(
        regJson.account.sittoAccountId
      );
    } finally {
      await wsPool
        .query(`DELETE FROM sc_contact_events WHERE ally_id = $1`, [allyId])
        .catch(() => {});
      await wsPool
        .query(`DELETE FROM sc_listings WHERE ally_id = $1`, [allyId])
        .catch(() => {});
      await wsPool
        .query(`DELETE FROM sc_allies WHERE ally_id = $1`, [allyId])
        .catch(() => {});
      if (orgIds.length > 0) {
        await iamPool
          .query(`DELETE FROM iam_organizations WHERE org_id = ANY($1::uuid[])`, [
            orgIds,
          ])
          .catch(() => {});
      }
      if (accountIds.length > 0) {
        await iamPool
          .query(
            `DELETE FROM iam_accounts WHERE sitto_account_id = ANY($1::uuid[])`,
            [accountIds]
          )
          .catch(() => {});
      }
      await iamPool.end();
      await wsPool.end();
    }
  });
});
