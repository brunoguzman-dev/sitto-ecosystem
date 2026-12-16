#!/usr/bin/env node
/**
 * Bootstrap idempotente de Sitto ID + Sitto Workspaces sobre una sola base
 * PostgreSQL en Supabase (`DATABASE_URL`, `IAM_DATABASE_URL` o `WORKSPACES_DATABASE_URL`).
 *
 * Uso:
 *   DATABASE_URL="postgresql://..." npm run db:bootstrap:supabase
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  loadLocalEnvFiles,
  sanitizeDbUrlForLog,
  withPgClient,
} from './_db-cli-utils.mjs';

loadLocalEnvFiles();

const SQL_FILES = [
  'prisma/sitto_iam_schema.sql',
  'prisma/sitto_workspaces_schema.sql',
  'prisma/sitto_connect_schema.sql',
];

async function main() {
  const connectionString =
    process.env.DATABASE_URL?.trim() ||
    process.env.IAM_DATABASE_URL?.trim() ||
    process.env.WORKSPACES_DATABASE_URL?.trim();

  if (!connectionString) {
    console.error(
      'Falta DATABASE_URL (o IAM_DATABASE_URL / WORKSPACES_DATABASE_URL) en el entorno.'
    );
    process.exit(1);
  }

  console.log('\n=== Sitto Workspaces + Sitto ID — Supabase Bootstrap ===');
  console.log(`Destino: ${sanitizeDbUrlForLog(connectionString)}`);

  await withPgClient(connectionString, async (client) => {
    for (const relPath of SQL_FILES) {
      const absPath = path.resolve(process.cwd(), relPath);
      if (!fs.existsSync(absPath)) {
        throw new Error(`No existe el archivo SQL requerido: ${relPath}`);
      }
      const ddl = fs.readFileSync(absPath, 'utf8');
      await client.query(ddl);
      console.log(`  ✓ ${relPath}`);
    }

    const check = await client.query(`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public'
        AND (tablename LIKE 'iam_%' OR tablename LIKE 'ws_%' OR tablename LIKE 'wal_%' OR tablename LIKE 'sc_%')
      ORDER BY tablename
    `);
    console.log(`\nTablas activas en Supabase (${check.rowCount}):`);
    for (const row of check.rows) {
      console.log(`  - ${row.tablename}`);
    }
  });

  console.log('\nBootstrap Supabase completado correctamente.\n');
}

main().catch((err) => {
  console.error('\n[ERROR db:bootstrap:supabase]', err?.message ?? err);
  process.exit(1);
});
