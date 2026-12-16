import { createHash, randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { POST as activityConfirmAllyPost } from '@/app/api/v1/connect/activity/confirm-ally/route';
import { POST as activityConfirmClientPost } from '@/app/api/v1/connect/activity/confirm-client/route';
import { POST as activityReviewsPost } from '@/app/api/v1/connect/activity/reviews/route';
import { GET as activityGet } from '@/app/api/v1/connect/activity/route';
import { POST as adminAlliesPost } from '@/app/api/v1/connect/admin/allies/route';
import { POST as adminListingsPost } from '@/app/api/v1/connect/admin/listings/route';
import { POST as adminScoringRecalcPost } from '@/app/api/v1/connect/admin/scoring/recalculate/route';
import {
  GET as adminScoringGet,
  PATCH as adminScoringPatch,
} from '@/app/api/v1/connect/admin/scoring/route';
import { POST as magicConfirmPost } from '@/app/api/v1/connect/confirmations/magic/route';
import { POST as listingContactPost } from '@/app/api/v1/connect/listings/[slug]/contact/route';
import { GET as listingDetailGet } from '@/app/api/v1/connect/listings/[slug]/route';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { generateUuidV7 } from '@/iam/crypto';
import {
  resetIamPgRateLimiterForTest,
  SITTO_SESSION_COOKIE_NAME,
} from '@/iam/iam-postgres.service';
import type {
  ConnectActivityOverviewDto,
  ConnectAdminAllyDto,
  ConnectAdminListingDto,
  ConnectListingDetailDto,
  ConnectScoringConfigDto,
  ConnectScoringRecalcSummaryDto,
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
  const headers: Record<string, string> = { host: 'localhost:3000' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Sitto Connect — Sprint 3 Doble Confirmación Híbrida, Actividad, Reseñas y Scoring PostgreSQL', () => {
  it('ejecuta flujo completo de Actividad, confirmación doble, Magic Link, reseñas verificadas y scoring SC-07/SC-08', async () => {
    resetIamPgRateLimiterForTest();
    await ensureConnectPgSchema();

    const suffix = Date.now().toString().slice(-6);
    const iamPool = new Pool({ connectionString: IAM_URL });
    const wsPool = new Pool({ connectionString: WS_URL });

    const accountIds: string[] = [];
    const orgIds: string[] = [];
    const createdAllyIds: string[] = [];
    const createdListingIds: string[] = [];

    const registerUser = async (tag: string, fullName: string) => {
      const res = await dbRegisterPost(
        jsonReq('http://localhost/api/v1/iam/db-register', 'POST', {
          fullName,
          email: `s3-${tag}-${suffix}@sitto.local`,
          handle: `s3.${tag}.${suffix}`,
          password: 'SittoConnect!2026',
          createPersonalWorkspace: false,
        })
      );
      expect(res.status).toBe(201);
      const json = (await res.json()) as {
        account: { sittoAccountId: string; handle: string };
        organization?: { orgId: string } | null;
      };
      accountIds.push(json.account.sittoAccountId);
      if (json.organization?.orgId) orgIds.push(json.organization.orgId);
      return {
        id: json.account.sittoAccountId,
        handle: json.account.handle,
        cookie: extractSessionCookie(res),
      };
    };

    try {
      const admin = await registerUser('adm', 'Admin S3');
      const allyOwner = await registerUser('ally', 'Aliado S3');
      const client = await registerUser('cli', 'Cliente S3');
      const intruder = await registerUser('int', 'Intruso S3');

      await iamPool.query(
        `UPDATE iam_accounts SET platform_role = 'PLATFORM_ADMIN' WHERE sitto_account_id = $1`,
        [admin.id]
      );

      // 1. Crear aliado + 2 ofertas publicadas en categoría única de prueba
      const testCategory = `CatSprint3_${suffix}`;
      const allyRes = await adminAlliesPost(
        jsonReq(
          'http://localhost/api/v1/connect/admin/allies',
          'POST',
          {
            ownerIdentifier: `@${allyOwner.handle}`,
            displayName: `Estudio S3 ${suffix}`,
            whatsappE164: '+595981776655',
            contactEmail: `aliado-s3-${suffix}@sitto.local`,
          },
          admin.cookie
        )
      );
      expect(allyRes.status).toBe(201);
      const allyJson = (await allyRes.json()) as { ally: ConnectAdminAllyDto };
      const allyId = allyJson.ally.allyId;
      createdAllyIds.push(allyId);

      const primarySlug = `s3-main-${suffix}`;
      const penalizedSlug = `s3-penalized-${suffix}`;

      const createListing = async (slug: string, title: string) => {
        const res = await adminListingsPost(
          jsonReq(
            'http://localhost/api/v1/connect/admin/listings',
            'POST',
            {
              allyId,
              listingKind: 'SERVICE',
              nature: 'CONSULTORIA',
              category: testCategory,
              title,
              slug,
              summary: 'Servicio verificado S3',
              coverageMode: 'REMOTE',
              currency: 'PYG',
              priceAmount: 350000,
              priceUnit: 'PROYECTO',
              status: 'PUBLISHED',
            },
            admin.cookie
          )
        );
        expect(res.status).toBe(201);
        const j = (await res.json()) as { listing: ConnectAdminListingDto };
        createdListingIds.push(j.listing.listingId);
        return j.listing.listingId;
      };

      const primaryListingId = await createListing(
        primarySlug,
        `Consultoría S3 Principal ${suffix}`
      );
      const penalizedListingId = await createListing(
        penalizedSlug,
        `Consultoría S3 Omitida ${suffix}`
      );

      // 2. Cliente realiza contacto directo -> evento en sc_contact_events
      const contactRes = await listingContactPost(
        jsonReq(
          `http://localhost/api/v1/connect/listings/${primarySlug}/contact`,
          'POST',
          { channel: 'WHATSAPP' },
          client.cookie
        ),
        { params: { slug: primarySlug } }
      );
      expect(contactRes.status).toBe(201);

      // 3. Cliente consulta Actividad sin filtración de datos privados del aliado
      const cliAct1Res = await activityGet(
        jsonReq('http://localhost/api/v1/connect/activity', 'GET', undefined, client.cookie)
      );
      expect(cliAct1Res.status).toBe(200);
      const cliAct1Raw = await cliAct1Res.text();
      expect(cliAct1Raw).not.toContain('981776655');
      expect(cliAct1Raw).not.toContain(`aliado-s3-${suffix}@sitto.local`);

      const cliAct1Json = JSON.parse(cliAct1Raw) as {
        ok: boolean;
        overview: ConnectActivityOverviewDto;
      };
      expect(cliAct1Json.overview.clientItems).toHaveLength(1);
      expect(cliAct1Json.overview.clientItems[0].canRequestAgain).toBe(true);
      const contactEventId = cliAct1Json.overview.clientItems[0].contactEventId;

      // 4. Cliente confirma uso -> PENDING_ALLY, sin filtrar magicToken, idempotente
      const confCliRes = await activityConfirmClientPost(
        jsonReq(
          'http://localhost/api/v1/connect/activity/confirm-client',
          'POST',
          { contactEventId },
          client.cookie
        )
      );
      expect(confCliRes.status).toBe(201);
      const confCliRaw = await confCliRes.text();
      expect(confCliRaw).not.toContain('magicToken');
      const confCliJson = JSON.parse(confCliRaw) as {
        ok: boolean;
        confirmation: {
          confirmationId: string;
          status: string;
          alreadyConfirmed: boolean;
        };
      };
      expect(confCliJson.confirmation.status).toBe('PENDING_ALLY');
      const confirmationId = confCliJson.confirmation.confirmationId;

      const confCliRepeatRes = await activityConfirmClientPost(
        jsonReq(
          'http://localhost/api/v1/connect/activity/confirm-client',
          'POST',
          { contactEventId },
          client.cookie
        )
      );
      expect(confCliRepeatRes.status).toBe(200);
      const confCliRepeatJson = (await confCliRepeatRes.json()) as {
        confirmation: { alreadyConfirmed: boolean };
      };
      expect(confCliRepeatJson.confirmation.alreadyConfirmed).toBe(true);

      // 5. Cliente califica 5 estrellas antes de confirmación del aliado -> queda isPublic=false
      const revRes = await activityReviewsPost(
        jsonReq(
          'http://localhost/api/v1/connect/activity/reviews',
          'POST',
          {
            confirmationId,
            rating: 5,
            comment: 'Excelente atención tributaria',
          },
          client.cookie
        )
      );
      expect(revRes.status).toBe(201);
      const revJson = (await revRes.json()) as {
        review: { isPublic: boolean };
      };
      expect(revJson.review.isPublic).toBe(false);

      const detailBeforeAlly = await listingDetailGet(
        jsonReq(`http://localhost/api/v1/connect/listings/${primarySlug}`, 'GET'),
        { params: { slug: primarySlug } }
      );
      const detailBeforeJson = (await detailBeforeAlly.json()) as {
        listing: ConnectListingDetailDto;
      };
      expect(detailBeforeJson.listing.reviews).toHaveLength(0);
      expect(detailBeforeJson.listing.verifiedReviewsCount).toBe(0);

      // 6. Intruso no puede confirmar atención como aliado (403)
      const intruderRes = await activityConfirmAllyPost(
        jsonReq(
          'http://localhost/api/v1/connect/activity/confirm-ally',
          'POST',
          { confirmationId },
          intruder.cookie
        )
      );
      expect(intruderRes.status).toBe(403);

      // 7. Aliado ve confirmación en su bandeja de Actividad y confirma (idempotente)
      const allyActRes = await activityGet(
        jsonReq(
          'http://localhost/api/v1/connect/activity',
          'GET',
          undefined,
          allyOwner.cookie
        )
      );
      expect(allyActRes.status).toBe(200);
      const allyActJson = (await allyActRes.json()) as {
        overview: ConnectActivityOverviewDto;
      };
      expect(
        allyActJson.overview.allyItems.some(
          (i) => i.confirmationId === confirmationId && i.status === 'PENDING_ALLY'
        )
      ).toBe(true);

      const allyConfirmRes = await activityConfirmAllyPost(
        jsonReq(
          'http://localhost/api/v1/connect/activity/confirm-ally',
          'POST',
          { confirmationId },
          allyOwner.cookie
        )
      );
      expect(allyConfirmRes.status).toBe(200);
      const allyConfirmJson = (await allyConfirmRes.json()) as {
        confirmation: { status: string; publishedReview: boolean };
      };
      expect(allyConfirmJson.confirmation.status).toBe('VERIFIED');
      expect(allyConfirmJson.confirmation.publishedReview).toBe(true);

      const allyRepeatRes = await activityConfirmAllyPost(
        jsonReq(
          'http://localhost/api/v1/connect/activity/confirm-ally',
          'POST',
          { confirmationId },
          allyOwner.cookie
        )
      );
      expect(allyRepeatRes.status).toBe(200);

      // 8. Reseña, avgRating y scoreCurrent/isPopular ya reflejados en la ficha pública
      const detailAfterAlly = await listingDetailGet(
        jsonReq(`http://localhost/api/v1/connect/listings/${primarySlug}`, 'GET'),
        { params: { slug: primarySlug } }
      );
      const detailAfterJson = (await detailAfterAlly.json()) as {
        listing: ConnectListingDetailDto;
      };
      expect(detailAfterJson.listing.verifiedReviewsCount).toBe(1);
      expect(detailAfterJson.listing.avgRating).toBe(5);
      expect(detailAfterJson.listing.reviews[0].comment).toBe(
        'Excelente atención tributaria'
      );
      expect(detailAfterJson.listing.scoreCurrent).toBe(4);
      expect(detailAfterJson.listing.isPopular).toBe(true);

      // 9. Verificar Magic Link de un solo uso sobre un segundo contacto y reuso rechazado (404)
      const secondContactRes = await listingContactPost(
        jsonReq(
          `http://localhost/api/v1/connect/listings/${primarySlug}/contact`,
          'POST',
          { channel: 'EMAIL' },
          client.cookie
        ),
        { params: { slug: primarySlug } }
      );
      const secondContactJson = (await secondContactRes.json()) as {
        contact: { contactEventId: string };
      };
      const secondConfRes = await activityConfirmClientPost(
        jsonReq(
          'http://localhost/api/v1/connect/activity/confirm-client',
          'POST',
          { contactEventId: secondContactJson.contact.contactEventId },
          client.cookie
        )
      );
      const secondConfJson = (await secondConfRes.json()) as {
        confirmation: { confirmationId: string };
      };

      const rawMagic = randomBytes(32).toString('hex');
      const magicHash = createHash('sha256').update(rawMagic).digest('hex');
      await wsPool.query(
        `UPDATE sc_confirmations SET magic_token_hash = $2 WHERE confirmation_id = $1`,
        [secondConfJson.confirmation.confirmationId, magicHash]
      );

      const magicOkRes = await magicConfirmPost(
        jsonReq('http://localhost/api/v1/connect/confirmations/magic', 'POST', {
          token: rawMagic,
        })
      );
      expect(magicOkRes.status).toBe(200);

      const magicReplayRes = await magicConfirmPost(
        jsonReq('http://localhost/api/v1/connect/confirmations/magic', 'POST', {
          token: rawMagic,
        })
      );
      expect(magicReplayRes.status).toBe(404);

      // 10. Sembrar 3 confirmaciones expiradas consecutivas en segunda oferta -> LOW_VISIBILITY
      for (let i = 0; i < 3; i++) {
        const ceId = generateUuidV7();
        const cId = generateUuidV7();
        await wsPool.query(
          `INSERT INTO sc_contact_events (
             contact_event_id, listing_id, ally_id, client_account_id, channel, attribution_code
           ) VALUES ($1, $2, $3, $4, 'WHATSAPP', $5)`,
          [ceId, penalizedListingId, allyId, client.id, `SC-EX${suffix.slice(0, 3)}${i}`]
        );
        await wsPool.query(
          `INSERT INTO sc_confirmations (
             confirmation_id, contact_event_id, listing_id, ally_id,
             client_account_id, ally_account_id, status, expires_at
           ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING_ALLY', NOW() - INTERVAL '2 days')`,
          [cId, ceId, penalizedListingId, allyId, client.id, allyOwner.id]
        );
      }

      const recalcRes = await adminScoringRecalcPost(
        jsonReq(
          'http://localhost/api/v1/connect/admin/scoring/recalculate',
          'POST',
          undefined,
          admin.cookie
        )
      );
      expect(recalcRes.status).toBe(200);
      const recalcJson = (await recalcRes.json()) as {
        summary: ConnectScoringRecalcSummaryDto;
      };
      expect(recalcJson.summary.expiredConfirmations).toBeGreaterThanOrEqual(3);

      const penRowRes = await wsPool.query<{
        status: string;
        consecutive_expired_count: number;
      }>(
        `SELECT status, consecutive_expired_count FROM sc_listings WHERE listing_id = $1`,
        [penalizedListingId]
      );
      expect(penRowRes.rows[0].status).toBe('LOW_VISIBILITY');
      expect(penRowRes.rows[0].consecutive_expired_count).toBe(3);

      // 11. Configuración de Scoring: cambiar a PHASE_2_SCALE y restaurar PHASE_1_MVP
      const scGetRes = await adminScoringGet(
        jsonReq(
          'http://localhost/api/v1/connect/admin/scoring',
          'GET',
          undefined,
          admin.cookie
        )
      );
      expect(scGetRes.status).toBe(200);

      const scPatchP2 = await adminScoringPatch(
        jsonReq(
          'http://localhost/api/v1/connect/admin/scoring',
          'PATCH',
          { activePhase: 'PHASE_2_SCALE' },
          admin.cookie
        )
      );
      expect(scPatchP2.status).toBe(200);
      const scP2Json = (await scPatchP2.json()) as {
        config: ConnectScoringConfigDto;
      };
      expect(scP2Json.config.activePhase).toBe('PHASE_2_SCALE');

      const recalcP2Res = await adminScoringRecalcPost(
        jsonReq(
          'http://localhost/api/v1/connect/admin/scoring/recalculate',
          'POST',
          undefined,
          admin.cookie
        )
      );
      expect(recalcP2Res.status).toBe(200);

      // Primary tiene 2 verificados (< phase2MinVerified=3), así que en Fase 2 deja de ser popular
      const p2Check = await wsPool.query<{ is_popular: boolean; score_current: string }>(
        `SELECT is_popular, score_current FROM sc_listings WHERE listing_id = $1`,
        [primaryListingId]
      );
      expect(p2Check.rows[0].is_popular).toBe(false);
      expect(Number(p2Check.rows[0].score_current)).toBe(100);
    } finally {
      await wsPool
        .query(
          `UPDATE sc_scoring_config
              SET active_phase = 'PHASE_1_MVP',
                  w_verified_30d = 3.00,
                  w_verified_60d = 1.00,
                  w_expired_60d = 2.00,
                  popular_top_pct = 20.00,
                  inactivity_days_p1 = 60,
                  consecutive_expired_limit = 3,
                  phase2_min_verified = 3,
                  phase2_min_confirm_rate = 80.00,
                  phase2_low_vis_rate = 50.00,
                  phase2_inactivity_days = 45,
                  confirm_window_days = 7
            WHERE id = 1`
        )
        .catch(() => {});
      await wsPool
        .query(`DELETE FROM sc_admin_audit_log WHERE payload_json::text LIKE $1`, [
          `%${suffix}%`,
        ])
        .catch(() => {});
      await wsPool
        .query(
          `DELETE FROM sc_admin_audit_log WHERE entity_type IN ('SCORING', 'SCORING_CONFIG') AND actor_label LIKE $1`,
          [`%${suffix}%`]
        )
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
