import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { GET as adminAccountsLookupGet } from '@/app/api/v1/connect/admin/accounts/lookup/route';
import {
  GET as adminAlliesGet,
  POST as adminAlliesPost,
} from '@/app/api/v1/connect/admin/allies/route';
import { PATCH as adminAllyPatch } from '@/app/api/v1/connect/admin/allies/[allyId]/route';
import { GET as adminAuditGet } from '@/app/api/v1/connect/admin/audit/route';
import {
  GET as adminListingsGet,
  POST as adminListingsPost,
} from '@/app/api/v1/connect/admin/listings/route';
import {
  DELETE as adminListingDelete,
  PATCH as adminListingPatch,
} from '@/app/api/v1/connect/admin/listings/[listingId]/route';
import { POST as adminListingMediaPost } from '@/app/api/v1/connect/admin/listings/[listingId]/media/route';
import {
  DELETE as adminListingMediaDelete,
  PATCH as adminListingMediaPatch,
} from '@/app/api/v1/connect/admin/listings/[listingId]/media/[mediaId]/route';
import { GET as publicListingsGet } from '@/app/api/v1/connect/listings/route';
import { GET as publicListingDetailGet } from '@/app/api/v1/connect/listings/[slug]/route';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import {
  resetIamPgRateLimiterForTest,
  SITTO_SESSION_COOKIE_NAME,
} from '@/iam/iam-postgres.service';
import type {
  ConnectAdminAccountLookupDto,
  ConnectAdminAllyDto,
  ConnectAdminAuditEntryDto,
  ConnectAdminListingDto,
  ConnectCatalogResponseDto,
  ConnectMediaDto,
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
  cookie?: string,
  extraHeaders?: Record<string, string>
): NextRequest {
  const headers: Record<string, string> = {
    host: 'localhost:3000',
    ...(extraHeaders ?? {}),
  };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Sitto Connect — Sprint 2 Portal Local Admin, Media y Auditoría PostgreSQL', () => {
  it('protege rutas admin, vincula aliados a Centro Sitto ID, publica/modera ofertas y gestiona medios + auditoría', async () => {
    resetIamPgRateLimiterForTest();
    await ensureConnectPgSchema();

    const suffix = Date.now().toString().slice(-6);
    const iamPool = new Pool({ connectionString: IAM_URL });
    const wsPool = new Pool({ connectionString: WS_URL });

    const accountIds: string[] = [];
    const orgIds: string[] = [];
    const createdAllyIds: string[] = [];
    const createdListingIds: string[] = [];

    const env = process.env as Record<string, string | undefined>;
    const prevAdminKey = env.SITTO_CONNECT_ADMIN_KEY;
    const prevSupaUrl = env.SUPABASE_URL;
    const prevSupaKey = env.SUPABASE_SERVICE_ROLE_KEY;

    try {
      // 1. Registrar cuenta estándar USER y cuenta responsable de aliado
      const regAdmin = await dbRegisterPost(
        jsonReq('http://localhost/api/v1/iam/db-register', 'POST', {
          fullName: 'Admin Local Sitto',
          email: `connect-admin-${suffix}@sitto.local`,
          handle: `adm.connect.${suffix}`,
          password: 'SittoAdmin!2026',
          createPersonalWorkspace: false,
        })
      );
      expect(regAdmin.status).toBe(201);
      const adminRegJson = (await regAdmin.json()) as {
        account: { sittoAccountId: string; handle: string };
        organization?: { orgId: string } | null;
      };
      accountIds.push(adminRegJson.account.sittoAccountId);
      if (adminRegJson.organization?.orgId) {
        orgIds.push(adminRegJson.organization.orgId);
      }
      const adminCookie = extractSessionCookie(regAdmin);

      const regAllyOwner = await dbRegisterPost(
        jsonReq('http://localhost/api/v1/iam/db-register', 'POST', {
          fullName: 'Estudio Morra Aliado',
          email: `ally-owner-${suffix}@sitto.local`,
          handle: `ally.owner.${suffix}`,
          password: 'SittoAlly!2026',
          createPersonalWorkspace: false,
        })
      );
      expect(regAllyOwner.status).toBe(201);
      const allyOwnerJson = (await regAllyOwner.json()) as {
        account: { sittoAccountId: string; handle: string };
        organization?: { orgId: string } | null;
      };
      accountIds.push(allyOwnerJson.account.sittoAccountId);
      if (allyOwnerJson.organization?.orgId) {
        orgIds.push(allyOwnerJson.organization.orgId);
      }

      // 2. Usuario USER estándar recibe 403 en admin
      const forbiddenRes = await adminAlliesGet(
        jsonReq(
          'http://localhost/api/v1/connect/admin/allies',
          'GET',
          undefined,
          adminCookie
        )
      );
      expect(forbiddenRes.status).toBe(403);

      // 3. Validar clave local x-sitto-connect-admin-key y promoción a PLATFORM_ADMIN
      env.SITTO_CONNECT_ADMIN_KEY = `local-key-secret-${suffix}`;
      const keyRes = await adminAlliesGet(
        jsonReq(
          'http://localhost/api/v1/connect/admin/allies',
          'GET',
          undefined,
          undefined,
          { 'x-sitto-connect-admin-key': env.SITTO_CONNECT_ADMIN_KEY }
        )
      );
      expect(keyRes.status).toBe(200);
      delete env.SITTO_CONNECT_ADMIN_KEY;

      await iamPool.query(
        `UPDATE iam_accounts SET platform_role = 'PLATFORM_ADMIN' WHERE sitto_account_id = $1`,
        [adminRegJson.account.sittoAccountId]
      );

      // 4. Lookup de cuentas Centro ID
      const lookupRes = await adminAccountsLookupGet(
        jsonReq(
          `http://localhost/api/v1/connect/admin/accounts/lookup?q=${encodeURIComponent(
            allyOwnerJson.account.handle
          )}`,
          'GET',
          undefined,
          adminCookie
        )
      );
      expect(lookupRes.status).toBe(200);
      const lookupJson = (await lookupRes.json()) as {
        ok: boolean;
        accounts: ConnectAdminAccountLookupDto[];
      };
      expect(
        lookupJson.accounts.some(
          (a) => a.sittoAccountId === allyOwnerJson.account.sittoAccountId
        )
      ).toBe(true);

      // 5. Crear aliado exige cuenta Centro ID existente (404 si no existe) y crea 201 con cuenta válida
      const badAllyRes = await adminAlliesPost(
        jsonReq(
          'http://localhost/api/v1/connect/admin/allies',
          'POST',
          {
            ownerIdentifier: `inexistente-${suffix}`,
            displayName: `Aliado Invalido ${suffix}`,
            whatsappE164: '+595981111222',
          },
          adminCookie
        )
      );
      expect(badAllyRes.status).toBe(404);

      const createAllyRes = await adminAlliesPost(
        jsonReq(
          'http://localhost/api/v1/connect/admin/allies',
          'POST',
          {
            ownerIdentifier: `@${allyOwnerJson.account.handle}`,
            displayName: `Hub Corporativo ${suffix}`,
            legalName: `Hub Corporativo S.A. ${suffix}`,
            city: 'Asunción',
            zone: 'Villa Morra',
            whatsappE164: '0981 333 222',
            contactEmail: `hub-${suffix}@sitto.local`,
          },
          adminCookie
        )
      );
      expect(createAllyRes.status).toBe(201);
      const createAllyJson = (await createAllyRes.json()) as {
        ok: boolean;
        ally: ConnectAdminAllyDto;
      };
      createdAllyIds.push(createAllyJson.ally.allyId);
      expect(createAllyJson.ally.ownerAccountId).toBe(
        allyOwnerJson.account.sittoAccountId
      );

      // Actualizar aliado (PATCH)
      const patchAllyRes = await adminAllyPatch(
        jsonReq(
          `http://localhost/api/v1/connect/admin/allies/${createAllyJson.ally.allyId}`,
          'PATCH',
          { zone: 'Santa Teresa', verifiedBadge: true },
          adminCookie
        ),
        { params: { allyId: createAllyJson.ally.allyId } }
      );
      expect(patchAllyRes.status).toBe(200);

      // 6. Rechazar slug reservado 'admin' (422) y crear oferta DRAFT (oculta en catálogo público)
      const reservedRes = await adminListingsPost(
        jsonReq(
          'http://localhost/api/v1/connect/admin/listings',
          'POST',
          {
            allyId: createAllyJson.ally.allyId,
            listingKind: 'SPACE',
            nature: 'COWORKING',
            title: `Espacio Reservado ${suffix}`,
            slug: 'admin',
            priceAmount: 80000,
            priceUnit: 'DIA',
          },
          adminCookie
        )
      );
      expect(reservedRes.status).toBe(422);

      const spaceSlug = `sprint2-space-${suffix}`;
      const createListingRes = await adminListingsPost(
        jsonReq(
          'http://localhost/api/v1/connect/admin/listings',
          'POST',
          {
            allyId: createAllyJson.ally.allyId,
            listingKind: 'SPACE',
            nature: 'COWORKING',
            category: 'Espacios Compartidos',
            title: `Coworking Sprint 2 ${suffix}`,
            slug: spaceSlug,
            summary: 'Puestos flexibles auditados en Villa Morra.',
            description: 'Puestos con fibra simétrica y sala privada.',
            requirements: ['Cédula de identidad'],
            conditions: ['Reserva con Sitto ID'],
            amenities: ['Fibra 600 Mbps', 'Café'],
            specs: {
              space_mode: 'Coworking Villa Morra',
              capacity_max: 20,
              wifi_mbps: 600,
              schedule: 'Lun-Vie 08:00-20:00',
              iva_included: true,
            },
            coverageMode: 'IN_PERSON',
            city: 'Asunción',
            zone: 'Villa Morra',
            address: 'Av. Santa Teresa 2020',
            lat: -25.2804,
            lng: -57.5612,
            currency: 'PYG',
            priceAmount: 110000,
            priceUnit: 'DIA',
            capacity: 20,
            status: 'DRAFT',
          },
          adminCookie
        )
      );
      expect(createListingRes.status).toBe(201);
      const createListingJson = (await createListingRes.json()) as {
        ok: boolean;
        listing: ConnectAdminListingDto;
      };
      const listingId = createListingJson.listing.listingId;
      createdListingIds.push(listingId);
      expect(createListingJson.listing.spaceSpecs?.wifi_mbps).toBe(600);
      expect(createListingJson.listing.spaceSpecs?.schedule).toBe('Lun-Vie 08:00-20:00');

      // DRAFT no aparece en público, pero sí en Admin
      const pubDraftRes = await publicListingsGet(
        jsonReq(
          `http://localhost/api/v1/connect/listings?search=${encodeURIComponent(
            suffix
          )}`,
          'GET'
        )
      );
      const pubDraftJson = (await pubDraftRes.json()) as ConnectCatalogResponseDto;
      expect(pubDraftJson.items.some((i) => i.slug === spaceSlug)).toBe(false);

      const adminListRes = await adminListingsGet(
        jsonReq(
          `http://localhost/api/v1/connect/admin/listings?search=${encodeURIComponent(
            suffix
          )}`,
          'GET',
          undefined,
          adminCookie
        )
      );
      expect(adminListRes.status).toBe(200);
      const adminListJson = (await adminListRes.json()) as {
        listings: ConnectAdminListingDto[];
      };
      expect(adminListJson.listings.some((i) => i.listingId === listingId)).toBe(
        true
      );

      // 7. Publicar -> aparece en público; Pausar -> desaparece de público
      const pubPatchRes = await adminListingPatch(
        jsonReq(
          `http://localhost/api/v1/connect/admin/listings/${listingId}`,
          'PATCH',
          { status: 'PUBLISHED' },
          adminCookie
        ),
        { params: { listingId } }
      );
      expect(pubPatchRes.status).toBe(200);

      const pubLiveRes = await publicListingsGet(
        jsonReq(
          `http://localhost/api/v1/connect/listings?search=${encodeURIComponent(
            suffix
          )}`,
          'GET'
        )
      );
      const pubLiveJson = (await pubLiveRes.json()) as ConnectCatalogResponseDto;
      expect(pubLiveJson.items.some((i) => i.slug === spaceSlug)).toBe(true);

      const pubDetailRes = await publicListingDetailGet(
        jsonReq(`http://localhost/api/v1/connect/listings/${spaceSlug}`, 'GET'),
        { params: { slug: spaceSlug } }
      );
      expect(pubDetailRes.status).toBe(200);
      const pubDetailJson = (await pubDetailRes.json()) as {
        listing: { spaceSpecs?: { wifi_mbps?: number; capacity_max: number } };
      };
      expect(pubDetailJson.listing.spaceSpecs?.wifi_mbps).toBe(600);
      expect(pubDetailJson.listing.spaceSpecs?.capacity_max).toBe(20);

      // 8. Subir medios (rechaza binario falso 422, acepta WebP válido 201, PATCH altText/isCover, DELETE)
      delete env.SUPABASE_URL;
      delete env.SUPABASE_SERVICE_ROLE_KEY;

      const badFd = new FormData();
      badFd.append(
        'file',
        new File([Buffer.from('plain-text-not-image')], 'fake.webp', {
          type: 'image/webp',
        })
      );
      const badMediaRes = await adminListingMediaPost(
        new NextRequest(
          `http://localhost/api/v1/connect/admin/listings/${listingId}/media`,
          {
            method: 'POST',
            headers: { host: 'localhost:3000', cookie: adminCookie },
            body: badFd,
          }
        ),
        { params: { listingId } }
      );
      expect(badMediaRes.status).toBe(422);

      const validWebpBytes = Buffer.from(
        'UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
        'base64'
      );
      const goodFd = new FormData();
      goodFd.append(
        'file',
        new File([validWebpBytes], 'coworking.webp', { type: 'image/webp' })
      );
      goodFd.append('altText', 'Sala principal Villa Morra');
      goodFd.append('isCover', 'true');

      const goodMediaRes = await adminListingMediaPost(
        new NextRequest(
          `http://localhost/api/v1/connect/admin/listings/${listingId}/media`,
          {
            method: 'POST',
            headers: { host: 'localhost:3000', cookie: adminCookie },
            body: goodFd,
          }
        ),
        { params: { listingId } }
      );
      expect(goodMediaRes.status).toBe(201);
      const goodMediaJson = (await goodMediaRes.json()) as {
        ok: boolean;
        media: ConnectMediaDto;
        storageBackend: string;
      };
      expect(goodMediaJson.media.isCover).toBe(true);
      expect(goodMediaJson.storageBackend).toBe('LOCAL_INLINE');

      const patchMediaRes = await adminListingMediaPatch(
        jsonReq(
          `http://localhost/api/v1/connect/admin/listings/${listingId}/media/${goodMediaJson.media.mediaId}`,
          'PATCH',
          { altText: 'Vista actualizada', isCover: true },
          adminCookie
        ),
        { params: { listingId, mediaId: goodMediaJson.media.mediaId } }
      );
      expect(patchMediaRes.status).toBe(200);

      const delMediaRes = await adminListingMediaDelete(
        jsonReq(
          `http://localhost/api/v1/connect/admin/listings/${listingId}/media/${goodMediaJson.media.mediaId}`,
          'DELETE',
          undefined,
          adminCookie
        ),
        { params: { listingId, mediaId: goodMediaJson.media.mediaId } }
      );
      expect(delMediaRes.status).toBe(200);

      // 9. Pausar y volver a DRAFT para probar DELETE limpio de borrador
      await adminListingPatch(
        jsonReq(
          `http://localhost/api/v1/connect/admin/listings/${listingId}`,
          'PATCH',
          { status: 'PAUSED' },
          adminCookie
        ),
        { params: { listingId } }
      );
      const pausedPubRes = await publicListingsGet(
        jsonReq(
          `http://localhost/api/v1/connect/listings?search=${encodeURIComponent(
            suffix
          )}`,
          'GET'
        )
      );
      const pausedPubJson = (await pausedPubRes.json()) as ConnectCatalogResponseDto;
      expect(pausedPubJson.items.some((i) => i.slug === spaceSlug)).toBe(false);

      await adminListingPatch(
        jsonReq(
          `http://localhost/api/v1/connect/admin/listings/${listingId}`,
          'PATCH',
          { status: 'DRAFT' },
          adminCookie
        ),
        { params: { listingId } }
      );
      const delDraftRes = await adminListingDelete(
        jsonReq(
          `http://localhost/api/v1/connect/admin/listings/${listingId}`,
          'DELETE',
          undefined,
          adminCookie
        ),
        { params: { listingId } }
      );
      expect(delDraftRes.status).toBe(200);

      // 10. Auditoría local registró toda la secuencia
      const auditRes = await adminAuditGet(
        jsonReq(
          'http://localhost/api/v1/connect/admin/audit?limit=25',
          'GET',
          undefined,
          adminCookie
        )
      );
      expect(auditRes.status).toBe(200);
      const auditJson = (await auditRes.json()) as {
        ok: boolean;
        entries: ConnectAdminAuditEntryDto[];
      };
      const actions = auditJson.entries.map((e) => e.action);
      expect(actions).toContain('CREATE_ALLY');
      expect(actions).toContain('CREATE_LISTING');
      expect(actions).toContain('SET_LISTING_STATUS');
      expect(actions).toContain('UPLOAD_MEDIA');
      expect(actions).toContain('DELETE_MEDIA');
      expect(actions).toContain('DELETE_LISTING');
    } finally {
      env.SITTO_CONNECT_ADMIN_KEY = prevAdminKey;
      env.SUPABASE_URL = prevSupaUrl;
      env.SUPABASE_SERVICE_ROLE_KEY = prevSupaKey;

      await wsPool
        .query(
          `DELETE FROM sc_admin_audit_log WHERE entity_id = ANY($1::uuid[])`,
          [[...createdAllyIds, ...createdListingIds]]
        )
        .catch(() => {});
      await wsPool
        .query(`DELETE FROM sc_admin_audit_log WHERE payload_json::text LIKE $1`, [
          `%${suffix}%`,
        ])
        .catch(() => {});
      if (createdListingIds.length > 0) {
        await wsPool
          .query(`DELETE FROM sc_listings WHERE listing_id = ANY($1::uuid[])`, [
            createdListingIds,
          ])
          .catch(() => {});
      }
      if (createdAllyIds.length > 0) {
        await wsPool
          .query(`DELETE FROM sc_allies WHERE ally_id = ANY($1::uuid[])`, [
            createdAllyIds,
          ])
          .catch(() => {});
      }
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
