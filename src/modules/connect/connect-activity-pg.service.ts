import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { getIamPgPool } from '@/iam/iam-postgres.service';
import {
  getNatureLabel,
  type ConnectActivityAllyItemDto,
  type ConnectActivityClientItemDto,
  type ConnectActivityOverviewDto,
  type ConnectActivityReviewDto,
  type ConnectConfirmationStatus,
  type ConnectContactChannel,
  type ConnectCurrency,
  type ConnectListingKind,
  type ConnectListingStatus,
  type ConnectPriceUnit,
} from '@/modules/connect/connect-domain';
import {
  ConnectPgError,
  ensureConnectPgSchema,
  getConnectPgPool,
} from '@/modules/connect/connect-pg';
import {
  expireOverdueConfirmations,
  getConnectScoringConfig,
  recalculateConnectScoring,
  refreshListingRatingAggregates,
} from '@/modules/connect/connect-scoring-pg.service';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(val: string | null | undefined): boolean {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

function toIso(v: Date | string | null | undefined): string {
  if (!v) return '';
  return v instanceof Date ? v.toISOString() : String(v);
}

function hashMagicToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export async function getConnectActivityOverview(
  accountId: string
): Promise<ConnectActivityOverviewDto> {
  if (!isValidUuid(accountId)) {
    throw new ConnectPgError(400, 'INVALID_ACCOUNT_ID', 'Cuenta inválida.');
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  await expireOverdueConfirmations(pool);

  const [clientRes, ownedAlliesRes, allyConfRes] = await Promise.all([
    pool.query<{
      contact_event_id: string;
      attribution_code: string;
      channel: ConnectContactChannel;
      contacted_at: Date | string;
      listing_id: string;
      listing_slug: string;
      listing_title: string;
      listing_kind: ConnectListingKind;
      nature: string;
      city: string;
      price_amount: string | number;
      currency: ConnectCurrency;
      price_unit: ConnectPriceUnit;
      listing_status: ConnectListingStatus;
      ally_display_name: string;
      ally_verified_badge: boolean;
      ally_status: 'ACTIVE' | 'SUSPENDED';
      confirmation_id: string | null;
      confirmation_status: ConnectConfirmationStatus | null;
      client_confirmed_at: Date | string | null;
      ally_confirmed_at: Date | string | null;
      expires_at: Date | string | null;
      review_id: string | null;
      rating: number | null;
      comment: string | null;
      is_public: boolean | null;
      review_created_at: Date | string | null;
    }>(
      `SELECT ce.contact_event_id,
              ce.attribution_code,
              ce.channel,
              ce.created_at AS contacted_at,
              l.listing_id,
              l.slug AS listing_slug,
              l.title AS listing_title,
              l.listing_kind,
              l.nature,
              l.city,
              l.price_amount,
              l.currency,
              l.price_unit,
              l.status AS listing_status,
              a.display_name AS ally_display_name,
              a.verified_badge AS ally_verified_badge,
              a.status AS ally_status,
              c.confirmation_id,
              c.status AS confirmation_status,
              c.client_confirmed_at,
              c.ally_confirmed_at,
              c.expires_at,
              r.review_id,
              r.rating,
              r.comment,
              r.is_public,
              r.created_at AS review_created_at
         FROM sc_contact_events ce
         JOIN sc_listings l ON l.listing_id = ce.listing_id
         JOIN sc_allies a ON a.ally_id = ce.ally_id
         LEFT JOIN sc_confirmations c ON c.contact_event_id = ce.contact_event_id
         LEFT JOIN sc_reviews r ON r.confirmation_id = c.confirmation_id
        WHERE ce.client_account_id = $1
        ORDER BY ce.created_at DESC
        LIMIT 100`,
      [accountId]
    ),
    pool.query<{
      ally_id: string;
      display_name: string;
      status: 'ACTIVE' | 'SUSPENDED';
      verified_badge: boolean;
    }>(
      `SELECT ally_id, display_name, status, verified_badge
         FROM sc_allies
        WHERE owner_account_id = $1
        ORDER BY created_at DESC`,
      [accountId]
    ),
    pool.query<{
      confirmation_id: string;
      contact_event_id: string;
      attribution_code: string;
      listing_id: string;
      listing_slug: string;
      listing_title: string;
      listing_kind: ConnectListingKind;
      ally_id: string;
      ally_display_name: string;
      client_account_id: string;
      status: ConnectConfirmationStatus;
      client_confirmed_at: Date | string;
      ally_confirmed_at: Date | string | null;
      expires_at: Date | string;
    }>(
      `SELECT c.confirmation_id,
              c.contact_event_id,
              ce.attribution_code,
              c.listing_id,
              l.slug AS listing_slug,
              l.title AS listing_title,
              l.listing_kind,
              c.ally_id,
              a.display_name AS ally_display_name,
              c.client_account_id,
              c.status,
              c.client_confirmed_at,
              c.ally_confirmed_at,
              c.expires_at
         FROM sc_confirmations c
         JOIN sc_contact_events ce ON ce.contact_event_id = c.contact_event_id
         JOIN sc_listings l ON l.listing_id = c.listing_id
         JOIN sc_allies a ON a.ally_id = c.ally_id
        WHERE c.ally_account_id = $1
        ORDER BY CASE WHEN c.status = 'PENDING_ALLY' THEN 0 ELSE 1 END,
                 c.expires_at ASC,
                 c.created_at DESC
        LIMIT 100`,
      [accountId]
    ),
  ]);

  const clientIds = Array.from(
    new Set(allyConfRes.rows.map((r) => r.client_account_id))
  );
  const clientAccounts = new Map<string, { fullName: string; handle: string }>();
  if (clientIds.length > 0) {
    try {
      const iamRes = await getIamPgPool().query<{
        sitto_account_id: string;
        full_name: string;
        handle: string;
      }>(
        `SELECT sitto_account_id, full_name, handle
           FROM iam_accounts
          WHERE sitto_account_id = ANY($1::uuid[])`,
        [clientIds]
      );
      for (const acc of iamRes.rows) {
        clientAccounts.set(acc.sitto_account_id, {
          fullName: acc.full_name,
          handle: acc.handle,
        });
      }
    } catch {
      // Fallback limpio
    }
  }

  const clientItems: ConnectActivityClientItemDto[] = clientRes.rows.map((r) => ({
    contactEventId: r.contact_event_id,
    attributionCode: r.attribution_code,
    channel: r.channel,
    contactedAt: toIso(r.contacted_at),
    listingId: r.listing_id,
    listingSlug: r.listing_slug,
    listingTitle: r.listing_title,
    listingKind: r.listing_kind,
    natureLabel: getNatureLabel(r.nature),
    city: r.city,
    priceAmount: Number(r.price_amount ?? 0),
    currency: r.currency,
    priceUnit: r.price_unit,
    listingStatus: r.listing_status,
    canRequestAgain:
      r.ally_status === 'ACTIVE' &&
      (r.listing_status === 'PUBLISHED' || r.listing_status === 'LOW_VISIBILITY'),
    allyDisplayName: r.ally_display_name,
    allyVerifiedBadge: Boolean(r.ally_verified_badge),
    confirmation: r.confirmation_id
      ? {
          confirmationId: r.confirmation_id,
          status: r.confirmation_status!,
          clientConfirmedAt: toIso(r.client_confirmed_at),
          allyConfirmedAt: r.ally_confirmed_at ? toIso(r.ally_confirmed_at) : null,
          expiresAt: toIso(r.expires_at),
        }
      : null,
    review: r.review_id
      ? {
          reviewId: r.review_id,
          rating: Number(r.rating ?? 0),
          comment: r.comment ?? '',
          isPublic: Boolean(r.is_public),
          createdAt: toIso(r.review_created_at),
        }
      : null,
  }));

  const allyItems: ConnectActivityAllyItemDto[] = allyConfRes.rows.map((r) => {
    const clientInfo = clientAccounts.get(r.client_account_id);
    return {
      confirmationId: r.confirmation_id,
      contactEventId: r.contact_event_id,
      attributionCode: r.attribution_code,
      listingId: r.listing_id,
      listingSlug: r.listing_slug,
      listingTitle: r.listing_title,
      listingKind: r.listing_kind,
      allyId: r.ally_id,
      allyDisplayName: r.ally_display_name,
      clientAccountId: r.client_account_id,
      clientName: clientInfo?.fullName ?? 'Usuario Sitto',
      clientHandle: clientInfo?.handle ?? 'usuario',
      status: r.status,
      clientConfirmedAt: toIso(r.client_confirmed_at),
      allyConfirmedAt: r.ally_confirmed_at ? toIso(r.ally_confirmed_at) : null,
      expiresAt: toIso(r.expires_at),
    };
  });

  return {
    clientItems,
    allyItems,
    ownedAllies: ownedAlliesRes.rows.map((a) => ({
      allyId: a.ally_id,
      displayName: a.display_name,
      status: a.status,
      verifiedBadge: Boolean(a.verified_badge),
    })),
    counts: {
      totalContacts: clientItems.length,
      pendingAllyConfirmations: clientItems.filter(
        (i) => i.confirmation?.status === 'PENDING_ALLY'
      ).length,
      verifiedClientUses: clientItems.filter(
        (i) => i.confirmation?.status === 'VERIFIED'
      ).length,
      allyPendingInbox: allyItems.filter((i) => i.status === 'PENDING_ALLY')
        .length,
    },
  };
}

export async function confirmClientUsage(params: {
  contactEventId: string;
  clientAccountId: string;
}): Promise<{
  confirmationId: string;
  status: ConnectConfirmationStatus;
  expiresAt: string;
  alreadyConfirmed: boolean;
  magicToken?: string;
}> {
  if (!isValidUuid(params.contactEventId)) {
    throw new ConnectPgError(
      400,
      'INVALID_CONTACT_EVENT_ID',
      'Identificador de contacto inválido.'
    );
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();

  const evRes = await pool.query<{
    contact_event_id: string;
    listing_id: string;
    ally_id: string;
    client_account_id: string;
    owner_account_id: string;
  }>(
    `SELECT ce.contact_event_id, ce.listing_id, ce.ally_id,
            ce.client_account_id, a.owner_account_id
       FROM sc_contact_events ce
       JOIN sc_allies a ON a.ally_id = ce.ally_id
      WHERE ce.contact_event_id = $1
      LIMIT 1`,
    [params.contactEventId]
  );

  if (evRes.rows.length === 0) {
    throw new ConnectPgError(
      404,
      'CONTACT_EVENT_NOT_FOUND',
      'No encontramos ese registro de contacto en Sitto Connect.'
    );
  }
  const ev = evRes.rows[0];
  if (ev.client_account_id !== params.clientAccountId) {
    throw new ConnectPgError(
      403,
      'CONTACT_EVENT_FORBIDDEN',
      'Solo el usuario que realizó el contacto puede confirmar su uso.'
    );
  }

  const existingRes = await pool.query<{
    confirmation_id: string;
    status: ConnectConfirmationStatus;
    expires_at: Date | string;
  }>(
    `SELECT confirmation_id, status, expires_at
       FROM sc_confirmations
      WHERE contact_event_id = $1
      LIMIT 1`,
    [params.contactEventId]
  );

  if (existingRes.rows.length > 0) {
    const existing = existingRes.rows[0];
    return {
      confirmationId: existing.confirmation_id,
      status: existing.status,
      expiresAt: toIso(existing.expires_at),
      alreadyConfirmed: true,
    };
  }

  const config = await getConnectScoringConfig();
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + config.confirmWindowDays * 86_400_000
  );
  const confirmationId = generateUuidV7();
  const magicToken = randomBytes(32).toString('hex');
  const magicHash = hashMagicToken(magicToken);

  await pool.query(
    `INSERT INTO sc_confirmations (
       confirmation_id, contact_event_id, listing_id, ally_id,
       client_account_id, ally_account_id, status,
       client_confirmed_at, expires_at, magic_token_hash, magic_expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING_ALLY', $7, $8, $9, $8)`,
    [
      confirmationId,
      ev.contact_event_id,
      ev.listing_id,
      ev.ally_id,
      ev.client_account_id,
      ev.owner_account_id,
      now,
      expiresAt,
      magicHash,
    ]
  );

  return {
    confirmationId,
    status: 'PENDING_ALLY',
    expiresAt: expiresAt.toISOString(),
    alreadyConfirmed: false,
    magicToken,
  };
}

interface RawConfirmationRow {
  confirmation_id: string;
  listing_id: string;
  ally_account_id: string;
  status: ConnectConfirmationStatus;
  ally_confirmed_at: Date | string | null;
  expires_at: Date | string;
}

async function finalizeAllyConfirmation(
  client: PoolClient,
  row: RawConfirmationRow
): Promise<{
  confirmationId: string;
  listingId: string;
  status: 'VERIFIED';
  allyConfirmedAt: string;
  alreadyVerified: boolean;
  publishedReview: boolean;
}> {
  if (row.status === 'VERIFIED') {
    return {
      confirmationId: row.confirmation_id,
      listingId: row.listing_id,
      status: 'VERIFIED',
      allyConfirmedAt: row.ally_confirmed_at
        ? toIso(row.ally_confirmed_at)
        : new Date().toISOString(),
      alreadyVerified: true,
      publishedReview: false,
    };
  }

  const expiresDate =
    row.expires_at instanceof Date ? row.expires_at : new Date(row.expires_at);
  if (row.status === 'EXPIRED' || expiresDate.getTime() < Date.now()) {
    await client.query(
      `UPDATE sc_confirmations
          SET status = 'EXPIRED', magic_token_hash = NULL, updated_at = NOW()
        WHERE confirmation_id = $1`,
      [row.confirmation_id]
    );
    throw new ConnectPgError(
      409,
      'CONFIRMATION_EXPIRED',
      'La ventana de confirmación de 7 días expiró.'
    );
  }

  const verifiedAt = new Date();
  await client.query(
    `UPDATE sc_confirmations
        SET status = 'VERIFIED',
            ally_confirmed_at = $2,
            magic_token_hash = NULL,
            updated_at = NOW()
      WHERE confirmation_id = $1`,
    [row.confirmation_id, verifiedAt]
  );

  const pubReviewRes = await client.query(
    `UPDATE sc_reviews
        SET is_public = TRUE
      WHERE confirmation_id = $1
        AND is_public = FALSE`,
    [row.confirmation_id]
  );
  const publishedReview = (pubReviewRes.rowCount ?? 0) > 0;

  await refreshListingRatingAggregates(client, row.listing_id);

  return {
    confirmationId: row.confirmation_id,
    listingId: row.listing_id,
    status: 'VERIFIED',
    allyConfirmedAt: verifiedAt.toISOString(),
    alreadyVerified: false,
    publishedReview,
  };
}

export async function confirmAllyAttendance(params: {
  confirmationId: string;
  allyAccountId: string;
}) {
  if (!isValidUuid(params.confirmationId)) {
    throw new ConnectPgError(
      400,
      'INVALID_CONFIRMATION_ID',
      'ID de confirmación inválido.'
    );
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const client = await pool.connect();
  let result: Awaited<ReturnType<typeof finalizeAllyConfirmation>>;

  try {
    await client.query('BEGIN');
    const res = await client.query<RawConfirmationRow>(
      `SELECT confirmation_id, listing_id, ally_account_id, status,
              ally_confirmed_at, expires_at
         FROM sc_confirmations
        WHERE confirmation_id = $1
        FOR UPDATE`,
      [params.confirmationId]
    );
    if (res.rows.length === 0) {
      throw new ConnectPgError(
        404,
        'CONFIRMATION_NOT_FOUND',
        'No encontramos esa solicitud de confirmación.'
      );
    }
    const row = res.rows[0];
    if (row.ally_account_id !== params.allyAccountId) {
      throw new ConnectPgError(
        403,
        'ALLY_CONFIRMATION_FORBIDDEN',
        'Solo el aliado titular vinculado en Centro Sitto ID puede confirmar esta atención.'
      );
    }

    result = await finalizeAllyConfirmation(client, row);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  if (!result.alreadyVerified) {
    await recalculateConnectScoring();
  }
  return result;
}

export async function confirmAttendanceByMagicToken(rawToken: string) {
  const cleanToken = String(rawToken ?? '').trim();
  if (cleanToken.length < 32) {
    throw new ConnectPgError(
      404,
      'INVALID_OR_USED_MAGIC_TOKEN',
      'Enlace de confirmación inválido o ya utilizado.'
    );
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const client = await pool.connect();
  const tokenHash = hashMagicToken(cleanToken);
  let result: Awaited<ReturnType<typeof finalizeAllyConfirmation>>;

  try {
    await client.query('BEGIN');
    const res = await client.query<RawConfirmationRow>(
      `SELECT confirmation_id, listing_id, ally_account_id, status,
              ally_confirmed_at, expires_at
         FROM sc_confirmations
        WHERE magic_token_hash = $1
        FOR UPDATE`,
      [tokenHash]
    );
    if (res.rows.length === 0) {
      throw new ConnectPgError(
        404,
        'INVALID_OR_USED_MAGIC_TOKEN',
        'El enlace único ya fue usado o es inválido.'
      );
    }

    result = await finalizeAllyConfirmation(client, res.rows[0]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  if (!result.alreadyVerified) {
    await recalculateConnectScoring();
  }
  return result;
}

export async function submitConnectReview(params: {
  confirmationId: string;
  clientAccountId: string;
  rating: number;
  comment?: string;
}): Promise<ConnectActivityReviewDto> {
  if (!isValidUuid(params.confirmationId)) {
    throw new ConnectPgError(
      400,
      'INVALID_CONFIRMATION_ID',
      'ID de confirmación inválido.'
    );
  }
  const rating = Math.trunc(Number(params.rating));
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    throw new ConnectPgError(
      422,
      'INVALID_RATING',
      'Elegí una calificación entera entre 1 y 5 estrellas.'
    );
  }
  const comment = String(params.comment ?? '').trim().slice(0, 600);

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();

  const confRes = await pool.query<{
    confirmation_id: string;
    listing_id: string;
    client_account_id: string;
    status: ConnectConfirmationStatus;
    expires_at: Date | string;
  }>(
    `SELECT confirmation_id, listing_id, client_account_id, status, expires_at
       FROM sc_confirmations
      WHERE confirmation_id = $1
      LIMIT 1`,
    [params.confirmationId]
  );

  if (confRes.rows.length === 0) {
    throw new ConnectPgError(
      404,
      'CONFIRMATION_NOT_FOUND',
      'Confirmá primero el uso desde Actividad antes de calificar.'
    );
  }

  const conf = confRes.rows[0];
  if (conf.client_account_id !== params.clientAccountId) {
    throw new ConnectPgError(
      403,
      'REVIEW_FORBIDDEN',
      'Solo el cliente que realizó la solicitud puede enviar una reseña.'
    );
  }

  const expDate =
    conf.expires_at instanceof Date ? conf.expires_at : new Date(conf.expires_at);
  if (
    conf.status === 'EXPIRED' ||
    (conf.status === 'PENDING_ALLY' && expDate.getTime() < Date.now())
  ) {
    throw new ConnectPgError(
      409,
      'CONFIRMATION_EXPIRED',
      'Esta confirmación expiró sin validación del aliado y ya no admite reseñas.'
    );
  }

  const isPublic = conf.status === 'VERIFIED';
  const reviewId = generateUuidV7();

  const saved = await pool.query<{
    review_id: string;
    rating: number;
    comment: string;
    is_public: boolean;
    created_at: Date | string;
  }>(
    `INSERT INTO sc_reviews (
       review_id, confirmation_id, listing_id, client_account_id,
       rating, comment, is_public
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (confirmation_id) DO UPDATE
       SET rating = EXCLUDED.rating,
           comment = EXCLUDED.comment,
           is_public = EXCLUDED.is_public
     RETURNING review_id, rating, comment, is_public, created_at`,
    [
      reviewId,
      conf.confirmation_id,
      conf.listing_id,
      conf.client_account_id,
      rating,
      comment,
      isPublic,
    ]
  );

  if (isPublic) {
    await refreshListingRatingAggregates(pool, conf.listing_id);
  }

  const row = saved.rows[0];
  return {
    reviewId: row.review_id,
    rating: Number(row.rating),
    comment: row.comment,
    isPublic: Boolean(row.is_public),
    createdAt: toIso(row.created_at),
  };
}
