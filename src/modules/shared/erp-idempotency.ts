import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import {
  getMod02Pool,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';

const IDEMPOTENCY_KEY_RE = /^[\x21-\x7E]{4,120}$/;

/**
 * Extrae y valida la cabecera `Idempotency-Key` (ASCII imprimible, 4..120 chars).
 */
export function extractIdempotencyKey(req: NextRequest): string | null {
  const raw = req.headers.get('idempotency-key')?.trim() ?? '';
  if (!raw || !IDEMPOTENCY_KEY_RE.test(raw)) return null;
  return raw;
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const v = record[key];
      if (v !== undefined) {
        out[key] = canonicalizeValue(v);
      }
    }
    return out;
  }
  return value;
}

/**
 * Calcula un hash SHA-256 determinístico del payload ignorando el orden de llaves.
 */
export function computeRequestPayloadHash(payload: unknown): string {
  const canonical = JSON.stringify(canonicalizeValue(payload ?? {})) ?? 'null';
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

type ClaimResult =
  | { kind: 'ACQUIRED'; hasExtendedCols: boolean }
  | { kind: 'TABLE_MISSING' }
  | { kind: 'IN_PROGRESS' }
  | { kind: 'HASH_MISMATCH' }
  | { kind: 'REPLAY'; status: number; body: unknown };

async function tryClaimKeyInTx(
  client: PoolClient,
  params: {
    companyId: number;
    key: string;
    endpoint: string;
    requestHash: string;
  }
): Promise<ClaimResult> {
  await client.query('SAVEPOINT sp_idemp_claim');
  try {
    const ins = await client.query(
      `INSERT INTO adm_idempotency_keys (
         company_id, idempotency_key, endpoint, response_status, response_body, request_hash, expires_at
       ) VALUES ($1, $2, $3, 102, '{"inProgress":true}'::jsonb, $4, NOW() + INTERVAL '24 hours')
       ON CONFLICT (company_id, idempotency_key, endpoint) DO NOTHING
       RETURNING response_status`,
      [params.companyId, params.key, params.endpoint, params.requestHash]
    );
    await client.query('RELEASE SAVEPOINT sp_idemp_claim');
    if (ins.rows.length > 0) {
      return { kind: 'ACQUIRED', hasExtendedCols: true };
    }
  } catch (err) {
    const code = (err as { code?: string })?.code;
    await client.query('ROLLBACK TO SAVEPOINT sp_idemp_claim').catch(() => undefined);
    await client.query('RELEASE SAVEPOINT sp_idemp_claim').catch(() => undefined);

    if (code === '42P01') {
      return { kind: 'TABLE_MISSING' };
    }
    if (code !== '42703') {
      throw err;
    }

    // Fallback si aún no se agregaron request_hash/expires_at
    const insLegacy = await client.query(
      `INSERT INTO adm_idempotency_keys (
         company_id, idempotency_key, endpoint, response_status, response_body
       ) VALUES ($1, $2, $3, 102, '{"inProgress":true}'::jsonb)
       ON CONFLICT (company_id, idempotency_key, endpoint) DO NOTHING
       RETURNING response_status`,
      [params.companyId, params.key, params.endpoint]
    );
    if (insLegacy.rows.length > 0) {
      return { kind: 'ACQUIRED', hasExtendedCols: false };
    }
  }

  // Ya existe una fila: verificar si está en progreso, expirada o ya finalizada
  const sel = await client.query<{
    response_status: number;
    response_body: unknown;
    request_hash?: string | null;
    is_stale_in_progress: boolean;
    is_expired: boolean;
  }>(
    `SELECT response_status,
            response_body,
            to_jsonb(adm_idempotency_keys)->>'request_hash' AS request_hash,
            (response_status = 102 AND created_at <= NOW() - INTERVAL '60 seconds') AS is_stale_in_progress,
            (
              (to_jsonb(adm_idempotency_keys)->>'expires_at') IS NOT NULL
              AND (to_jsonb(adm_idempotency_keys)->>'expires_at')::timestamptz <= NOW()
            ) AS is_expired
       FROM adm_idempotency_keys
      WHERE company_id = $1 AND idempotency_key = $2 AND endpoint = $3
      FOR UPDATE`,
    [params.companyId, params.key, params.endpoint]
  );

  if (!sel.rows.length) {
    return { kind: 'IN_PROGRESS' };
  }
  const existing = sel.rows[0];
  const hasExtCols = existing.request_hash !== undefined;

  if (existing.is_expired) {
    if (hasExtCols) {
      await client.query(
        `UPDATE adm_idempotency_keys
            SET response_status = 102,
                response_body = '{"inProgress":true}'::jsonb,
                created_at = NOW(),
                request_hash = $4,
                expires_at = NOW() + INTERVAL '24 hours'
          WHERE company_id = $1 AND idempotency_key = $2 AND endpoint = $3`,
        [params.companyId, params.key, params.endpoint, params.requestHash]
      );
    } else {
      await client.query(
        `UPDATE adm_idempotency_keys
            SET response_status = 102,
                response_body = '{"inProgress":true}'::jsonb,
                created_at = NOW()
          WHERE company_id = $1 AND idempotency_key = $2 AND endpoint = $3`,
        [params.companyId, params.key, params.endpoint]
      );
    }
    return { kind: 'ACQUIRED', hasExtendedCols: hasExtCols };
  }

  if (Number(existing.response_status) === 102) {
    if (!existing.is_stale_in_progress) {
      return { kind: 'IN_PROGRESS' };
    }
    if (hasExtCols) {
      await client.query(
        `UPDATE adm_idempotency_keys
            SET created_at = NOW(),
                response_body = '{"inProgress":true}'::jsonb,
                request_hash = $4,
                expires_at = NOW() + INTERVAL '24 hours'
          WHERE company_id = $1 AND idempotency_key = $2 AND endpoint = $3`,
        [params.companyId, params.key, params.endpoint, params.requestHash]
      );
    } else {
      await client.query(
        `UPDATE adm_idempotency_keys
            SET created_at = NOW(), response_body = '{"inProgress":true}'::jsonb
          WHERE company_id = $1 AND idempotency_key = $2 AND endpoint = $3`,
        [params.companyId, params.key, params.endpoint]
      );
    }
    return { kind: 'ACQUIRED', hasExtendedCols: hasExtCols };
  }

  if (existing.request_hash && existing.request_hash !== params.requestHash) {
    return { kind: 'HASH_MISMATCH' };
  }

  return {
    kind: 'REPLAY',
    status: Number(existing.response_status),
    body: existing.response_body,
  };
}

/**
 * Ejecuta una mutación ERP con soporte transaccional de `Idempotency-Key` en
 * `adm_idempotency_keys`, liberando la conexión de claim antes de ejecutar el
 * caso de uso para evitar deadlocks en pools serverless (`max: 5`).
 */
export async function withErpIdempotency<T>(params: {
  req: NextRequest;
  ctx: Pick<Mod02Context, 'companyId' | 'userId' | 'branchId'>;
  endpoint: string;
  payload: unknown;
  execute: () => Promise<{ status: number; body: T }>;
}): Promise<NextResponse> {
  const rawHeader = params.req.headers.get('idempotency-key')?.trim() ?? '';
  if (rawHeader && !IDEMPOTENCY_KEY_RE.test(rawHeader)) {
    return NextResponse.json(
      {
        error: 'Idempotency-Key inválida (use 4..120 caracteres ASCII imprimibles sin espacios).',
        code: 'INVALID_IDEMPOTENCY_KEY',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const key = rawHeader || null;
  if (!key) {
    const out = await params.execute();
    return NextResponse.json(out.body, {
      status: out.status,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const endpoint = params.endpoint.trim().slice(0, 120);
  const requestHash = computeRequestPayloadHash(params.payload);
  const pool = getMod02Pool();

  const claim = await withMod02CompanyTx(pool, params.ctx, async (client) =>
    tryClaimKeyInTx(client, {
      companyId: params.ctx.companyId,
      key,
      endpoint,
      requestHash,
    })
  );

  if (claim.kind === 'IN_PROGRESS') {
    return NextResponse.json(
      {
        type: 'https://erp.sitto.local/errors/IDEMPOTENCY_REQUEST_IN_PROGRESS',
        title: 'Conflict',
        status: 409,
        code: 'IDEMPOTENCY_REQUEST_IN_PROGRESS',
        detail:
          'Ya hay una solicitud idéntica en procesamiento. Aguardá unos segundos y reintentá.',
      },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (claim.kind === 'HASH_MISMATCH') {
    return NextResponse.json(
      {
        type: 'https://erp.sitto.local/errors/IDEMPOTENCY_KEY_PAYLOAD_MISMATCH',
        title: 'Conflict',
        status: 409,
        code: 'IDEMPOTENCY_KEY_PAYLOAD_MISMATCH',
        detail:
          'La cabecera Idempotency-Key ya fue utilizada con un cuerpo de solicitud distinto.',
      },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (claim.kind === 'REPLAY') {
    return NextResponse.json(claim.body, {
      status: claim.status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Idempotency-Replayed': 'true',
      },
    });
  }

  if (claim.kind === 'TABLE_MISSING') {
    const mustFailClosed =
      process.env.VERCEL === '1' ||
      (process.env.NODE_ENV === 'production' && process.env.VITEST !== 'true');
    if (mustFailClosed) {
      return NextResponse.json(
        {
          error: 'Servicio de idempotencia no disponible.',
          code: 'IDEMPOTENCY_STORE_UNAVAILABLE',
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const out = await params.execute();
    return NextResponse.json(out.body, {
      status: out.status,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  try {
    const out = await params.execute();
    if (out.status >= 500) {
      await withMod02CompanyTx(pool, params.ctx, async (client) => {
        await client.query(
          `DELETE FROM adm_idempotency_keys WHERE company_id = $1 AND idempotency_key = $2 AND endpoint = $3`,
          [params.ctx.companyId, key, endpoint]
        );
      }).catch(() => undefined);
    } else {
      await withMod02CompanyTx(pool, params.ctx, async (client) => {
        await client.query(
          `UPDATE adm_idempotency_keys
              SET response_status = $4,
                  response_body = $5::jsonb
            WHERE company_id = $1 AND idempotency_key = $2 AND endpoint = $3`,
          [
            params.ctx.companyId,
            key,
            endpoint,
            out.status,
            JSON.stringify(out.body ?? {}),
          ]
        );
      }).catch(() => undefined);
    }

    return NextResponse.json(out.body, {
      status: out.status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Idempotency-Key': key,
      },
    });
  } catch (err) {
    await withMod02CompanyTx(pool, params.ctx, async (client) => {
      await client.query(
        `DELETE FROM adm_idempotency_keys WHERE company_id = $1 AND idempotency_key = $2 AND endpoint = $3`,
        [params.ctx.companyId, key, endpoint]
      );
    }).catch(() => undefined);
    throw err;
  }
}
