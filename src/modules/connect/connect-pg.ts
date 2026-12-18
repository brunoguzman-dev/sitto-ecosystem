import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { Pool } from 'pg';
import { buildPgPoolConfig } from '@/lib/pg-ssl';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';

export class ConnectPgError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ConnectPgError';
    this.status = status;
    this.code = code;
  }
}

export function connectPgErrorResponse(err: unknown): NextResponse {
  if (err instanceof ConnectPgError) {
    return NextResponse.json(
      { ok: false, error: err.message, code: err.code },
      { status: err.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const pgCode = (err as { code?: string })?.code;
  if (pgCode === '23505') {
    return NextResponse.json(
      { ok: false, error: 'Ya existe un registro con ese identificador único.', code: 'DUPLICATE_RECORD' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  console.error('[connect-pg] Error inesperado:', err);
  return NextResponse.json(
    {
      ok: false,
      error: 'Error interno al consultar el catálogo de Sitto Connect.',
      code: 'CONNECT_PG_INTERNAL_ERROR',
    },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  );
}

let customConnectPool: Pool | null = null;
let connectSchemaPromise: Promise<void> | null = null;

export function getConnectPgPool(): Pool {
  const customUrl = process.env.CONNECT_DATABASE_URL?.trim();
  if (customUrl) {
    if (!customConnectPool) {
      customConnectPool = new Pool({
        ...buildPgPoolConfig(customUrl),
        max: Number(process.env.PG_POOL_MAX ?? 5),
        idleTimeoutMillis: 15_000,
        statement_timeout: Number(process.env.PG_STATEMENT_TIMEOUT_MS ?? 5000),
      });
    }
    return customConnectPool;
  }
  return getWorkspacesPgPool();
}

export async function ensureConnectPgSchema(): Promise<void> {
  if (!connectSchemaPromise) {
    connectSchemaPromise = (async () => {
      const pool = getConnectPgPool();
      const check = await pool.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1
             FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name = 'sc_listings'
         ) AS exists`
      );
      if (!check.rows[0]?.exists) {
        const schemaPath = path.resolve(
          process.cwd(),
          'prisma/sitto_connect_schema.sql'
        );
        const ddl = fs.readFileSync(schemaPath, 'utf8');
        await pool.query(ddl);
      } else {
        await pool.query(
          `ALTER TABLE sc_listings ADD COLUMN IF NOT EXISTS specs_json JSONB NOT NULL DEFAULT '{}'::jsonb;
           ALTER TABLE sc_allies ADD COLUMN IF NOT EXISTS commission_model VARCHAR(24) NOT NULL DEFAULT 'PERCENTAGE_PER_CLIENT';
           ALTER TABLE sc_allies ADD COLUMN IF NOT EXISTS commission_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00;
           ALTER TABLE sc_allies ADD COLUMN IF NOT EXISTS commission_fixed_amount BIGINT NOT NULL DEFAULT 0;
           ALTER TABLE sc_allies ADD COLUMN IF NOT EXISTS commission_currency VARCHAR(8) NOT NULL DEFAULT 'PYG';
           ALTER TABLE sc_listings ADD COLUMN IF NOT EXISTS commission_model VARCHAR(24);
           ALTER TABLE sc_listings ADD COLUMN IF NOT EXISTS commission_pct NUMERIC(5,2);
           ALTER TABLE sc_listings ADD COLUMN IF NOT EXISTS commission_fixed_amount BIGINT;
           ALTER TABLE sc_scoring_config ADD COLUMN IF NOT EXISTS usd_to_pyg_rate INT NOT NULL DEFAULT 7800;
           CREATE TABLE IF NOT EXISTS sc_listing_reports (
             report_id           UUID PRIMARY KEY,
             listing_id          UUID NOT NULL REFERENCES sc_listings(listing_id) ON DELETE CASCADE,
             reporter_account_id UUID,
             reporter_handle     VARCHAR(60),
             reason_code         VARCHAR(40) NOT NULL,
             details             TEXT NOT NULL DEFAULT '',
             status              VARCHAR(20) NOT NULL DEFAULT 'OPEN',
             client_ip           VARCHAR(64),
             created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
           );
           CREATE INDEX IF NOT EXISTS idx_sc_listing_reports_listing ON sc_listing_reports (listing_id, created_at DESC);
           ALTER TABLE sc_listing_reports ENABLE ROW LEVEL SECURITY;`
        );
      }
    })().catch((err) => {
      connectSchemaPromise = null;
      throw err;
    });
  }
  await connectSchemaPromise;
}
