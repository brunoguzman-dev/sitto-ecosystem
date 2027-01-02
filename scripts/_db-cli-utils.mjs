import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import {
  ERP_GATE00_SQL_FILES,
  ERP_GATE_SQL_FILES,
  ERP_MOD01_SQL_FILES,
  ERP_MOD02_SQL_FILES,
  IAM_SQL_FILES,
  WORKSPACES_CONNECT_SQL_FILES,
} from './sql-manifest.mjs';

const { Client } = pg;

export const SYSTEM_SCHEMAS = new Set([
  'pg_catalog',
  'information_schema',
  'pg_toast',
  'auth',
  'storage',
  'realtime',
  '_realtime',
  'supabase_migrations',
  'supabase_functions',
  'vault',
  'extensions',
  'graphql',
  'graphql_public',
  'pgbouncer',
  '_analytics',
  '_supabase',
  'net',
]);

/**
 * Carga variables desde `.env.local` y `.env` sin sobrescribir variables ya presentes en `process.env`.
 */
export function loadLocalEnvFiles(cwd = process.cwd()) {
  const candidates = ['.env.local', '.env'];
  for (const filename of candidates) {
    const filePath = path.resolve(cwd, filename);
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (process.env[key] !== undefined) continue;
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  }
}

export function buildPgClientConfig(connectionString) {
  let cleaned = connectionString;
  let urlWantsSsl = false;
  let host = '';
  try {
    const u = new URL(connectionString);
    host = u.hostname;
    const sslmode = u.searchParams.get('sslmode');
    urlWantsSsl = !!sslmode && sslmode !== 'disable';
    u.searchParams.delete('sslmode');
    u.searchParams.delete('ssl');
    cleaned = u.toString();
  } catch {
    // URL no parseable: delegar directo a pg
  }

  const isLocal = ['localhost', '127.0.0.1', '::1', ''].includes(host);
  const mode = (process.env.PGSSL_MODE ?? '').toLowerCase();

  let ssl = false;
  if (mode === 'disable') {
    ssl = false;
  } else if (mode === 'verify-full' || mode === 'verify') {
    ssl = {
      rejectUnauthorized: true,
      ...(process.env.PGSSL_CA ? { ca: process.env.PGSSL_CA } : {}),
    };
  } else if (mode === 'require' || urlWantsSsl || (!isLocal && mode === '')) {
    ssl = { rejectUnauthorized: false };
  }

  return { connectionString: cleaned, ssl, connectionTimeoutMillis: 15_000 };
}

export function sanitizeDbUrlForLog(connectionString) {
  try {
    const u = new URL(connectionString);
    if (u.password) u.password = '***';
    if (u.username) u.username = '***';
    return u.toString();
  } catch {
    return '<invalid-db-url>';
  }
}

export function getDbNameFromUrl(connectionString) {
  try {
    const u = new URL(connectionString);
    return u.pathname.replace(/^\/+/, '').trim() || 'postgres';
  } catch {
    return '';
  }
}

export function getAdminPostgresUrl(connectionString) {
  const u = new URL(connectionString);
  u.pathname = '/postgres';
  return u.toString();
}

export function getDatabaseTargets(target = 'prod') {
  const isTest = target === 'test';
  const mod02SqlFiles = ERP_MOD02_SQL_FILES;

  if (isTest) {
    return [
      {
        key: 'iam',
        label: 'Sitto ID (IAM Test)',
        url:
          process.env.TEST_IAM_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_test',
        sqlFiles: IAM_SQL_FILES,
      },
      {
        key: 'workspaces',
        label: 'Sitto Workspaces & Wallet (Test)',
        url:
          process.env.TEST_WORKSPACES_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_test',
        sqlFiles: WORKSPACES_CONNECT_SQL_FILES,
      },
      {
        key: 'erpGate',
        label: 'Sitto ERP Auth Gate (Test)',
        url:
          process.env.TEST_ERP_GATE_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_gate_test',
        sqlFiles: ERP_GATE_SQL_FILES,
      },
      {
        key: 'gate00',
        label: 'Sitto ERP Core Gate 00 (Test)',
        url:
          process.env.TEST_GATE00_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_gate00_test',
        sqlFiles: ERP_GATE00_SQL_FILES,
      },
      {
        key: 'mod01',
        label: 'Sitto ERP Gestión Mod 01 (Test)',
        url:
          process.env.TEST_MOD01_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_test',
        sqlFiles: ERP_MOD01_SQL_FILES,
      },
      {
        key: 'mod02',
        label: 'Sitto ERP Operativo Mod 02–16 (Test)',
        url:
          process.env.TEST_MOD02_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test',
        sqlFiles: mod02SqlFiles,
      },
    ];
  }

  return [
    {
      key: 'iam',
      label: 'Sitto ID (IAM)',
      url:
        process.env.IAM_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db',
      sqlFiles: IAM_SQL_FILES,
    },
    {
      key: 'workspaces',
      label: 'Sitto Workspaces & Wallet',
      url:
        process.env.WORKSPACES_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_db',
      sqlFiles: WORKSPACES_CONNECT_SQL_FILES,
    },
    {
      key: 'erpGate',
      label: 'Sitto ERP Auth Gate',
      url:
        process.env.ERP_GATE_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_db',
      sqlFiles: ERP_GATE_SQL_FILES,
    },
    {
      key: 'gate00',
      label: 'Sitto ERP Core Gate 00',
      url:
        process.env.GATE00_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_gate00',
      sqlFiles: ERP_GATE00_SQL_FILES,
    },
    {
      key: 'mod01',
      label: 'Sitto ERP Gestión (Mod 01)',
      url:
        process.env.MOD01_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_db',
      sqlFiles: ERP_MOD01_SQL_FILES,
    },
    {
      key: 'mod02',
      label: 'Sitto ERP Operativo (Mod 02–16)',
      url:
        process.env.MOD02_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db',
      sqlFiles: mod02SqlFiles,
    },
  ];
}

export async function listAppTablesAndCounts(client) {
  const res = await client.query(`
    SELECT table_schema, table_name
    FROM information_schema.tables
    WHERE table_type = 'BASE TABLE'
    ORDER BY table_schema ASC, table_name ASC
  `);
  const tables = res.rows.filter((r) => !SYSTEM_SCHEMAS.has(r.table_schema));
  const counts = [];
  for (const t of tables) {
    const quoted = `"${t.table_schema.replace(/"/g, '""')}"."${t.table_name.replace(/"/g, '""')}"`;
    const c = await client.query(`SELECT COUNT(*)::int AS cnt FROM ${quoted}`);
    counts.push({
      schema: t.table_schema,
      table: t.table_name,
      qualified: quoted,
      rows: c.rows[0].cnt,
    });
  }
  return counts;
}

export async function withPgClient(connectionString, fn) {
  const client = new Client(buildPgClientConfig(connectionString));
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}
