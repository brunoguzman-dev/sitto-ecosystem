import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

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
  const mod02SqlFiles = [
    'prisma/erp_mod02_finance.sql',
    'prisma/erp_mod03_crm.sql',
    'prisma/erp_mod05_sales.sql',
    'prisma/erp_mod06_purchasing.sql',
    'prisma/erp_mod07_bp.sql',
    'prisma/erp_mod08_banking.sql',
    'prisma/erp_mod09_inventory.sql',
    'prisma/erp_mod10_resources.sql',
    'prisma/erp_mod11_production.sql',
    'prisma/erp_mod12_mrp.sql',
    'prisma/erp_mod13_service.sql',
    'prisma/erp_mod14_hr.sql',
    'prisma/erp_mod15_projects.sql',
    'prisma/erp_mod16_reporting_bi_ai.sql',
    'prisma/erp_mod17_sifen.sql',
    'prisma/erp_mod18_sprint6_py_hr_bi.sql',
    'prisma/erp_mod19_py_fiscal_phase1.sql',
    'prisma/erp_mod20_py_accounting_phase2.sql',
    'prisma/erp_mod21_pos_commercial_v2.sql',
    'prisma/erp_mod01_rbac_governance.sql',
    'prisma/erp_sprint2_commercial_integrity_2026.sql',
    'prisma/erp_sprint3_crm_commercial_2026.sql',
    'prisma/erp_sprint4_sifen_online_2026.sql',
    'prisma/erp_security_hardening_2026.sql',
    'prisma/erp_sprint_b_fiscal_infra_2026.sql',
  ];

  if (isTest) {
    return [
      {
        key: 'iam',
        label: 'Sitto ID (IAM Test)',
        url:
          process.env.TEST_IAM_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_test',
        sqlFiles: ['prisma/sitto_iam_schema.sql', 'prisma/sitto_iam_erp_access.sql'],
      },
      {
        key: 'workspaces',
        label: 'Sitto Workspaces & Wallet (Test)',
        url:
          process.env.TEST_WORKSPACES_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_test',
        sqlFiles: [
          'prisma/sitto_workspaces_schema.sql',
          'prisma/sitto_connect_schema.sql',
        ],
      },
      {
        key: 'erpGate',
        label: 'Sitto ERP Auth Gate (Test)',
        url:
          process.env.TEST_ERP_GATE_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_gate_test',
        sqlFiles: ['prisma/sitto_erp_auth_gate.sql'],
      },
      {
        key: 'gate00',
        label: 'Sitto ERP Core Gate 00 (Test)',
        url:
          process.env.TEST_GATE00_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_gate00_test',
        sqlFiles: ['prisma/erp_core_gate00.sql'],
      },
      {
        key: 'mod01',
        label: 'Sitto ERP Gestión Mod 01 (Test)',
        url:
          process.env.TEST_MOD01_DATABASE_URL ??
          'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_test',
        sqlFiles: [
          'prisma/erp_mod01_administration.sql',
          'prisma/erp_mod01_rbac_governance.sql',
          'prisma/erp_sprint_b_fiscal_infra_2026.sql',
        ],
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
      sqlFiles: ['prisma/sitto_iam_schema.sql', 'prisma/sitto_iam_erp_access.sql'],
    },
    {
      key: 'workspaces',
      label: 'Sitto Workspaces & Wallet',
      url:
        process.env.WORKSPACES_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_db',
      sqlFiles: [
        'prisma/sitto_workspaces_schema.sql',
        'prisma/sitto_connect_schema.sql',
      ],
    },
    {
      key: 'erpGate',
      label: 'Sitto ERP Auth Gate',
      url:
        process.env.ERP_GATE_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_db',
      sqlFiles: ['prisma/sitto_erp_auth_gate.sql'],
    },
    {
      key: 'gate00',
      label: 'Sitto ERP Core Gate 00',
      url:
        process.env.GATE00_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_gate00',
      sqlFiles: ['prisma/erp_core_gate00.sql'],
    },
    {
      key: 'mod01',
      label: 'Sitto ERP Gestión (Mod 01)',
      url:
        process.env.MOD01_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_db',
      sqlFiles: [
        'prisma/erp_mod01_administration.sql',
        'prisma/erp_mod01_rbac_governance.sql',
        'prisma/erp_sprint_b_fiscal_infra_2026.sql',
      ],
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
