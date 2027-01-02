#!/usr/bin/env node
/**
 * Bootstrap idempotente de Sitto ID + Sitto Workspaces sobre una sola base
 * PostgreSQL en Supabase (`DATABASE_URL`, `IAM_DATABASE_URL` o `WORKSPACES_DATABASE_URL`).
 *
 * Uso:
 *   DATABASE_URL="postgresql://..." npm run db:bootstrap:supabase
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  loadLocalEnvFiles,
  sanitizeDbUrlForLog,
  withPgClient,
} from './_db-cli-utils.mjs';
import { SUPABASE_SINGLE_DB_SQL_FILES } from './sql-manifest.mjs';

loadLocalEnvFiles();

const SQL_FILES = SUPABASE_SINGLE_DB_SQL_FILES;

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
    const appliedMigrations = [];
    for (const relPath of SQL_FILES) {
      const absPath = path.resolve(process.cwd(), relPath);
      if (!fs.existsSync(absPath)) {
        throw new Error(`No existe el archivo SQL requerido: ${relPath}`);
      }
      const ddl = fs.readFileSync(absPath, 'utf8');
      await client.query(ddl);
      appliedMigrations.push({
        name: relPath,
        checksum: crypto.createHash('sha256').update(ddl).digest('hex'),
      });
      console.log(`  ✓ ${relPath}`);
    }

    for (const m of appliedMigrations) {
      await client.query(
        `INSERT INTO sitto_schema_migrations (migration_name, checksum_sha256, applied_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (migration_name) DO UPDATE
           SET checksum_sha256 = EXCLUDED.checksum_sha256,
               applied_at = NOW()`,
        [m.name, m.checksum]
      );
    }

    // Re-otorgar permisos mínimos a erp_app_user sobre tablas y secuencias ERP creadas por módulos posteriores
    await client.query(`
      DO $$
      DECLARE
        t TEXT;
        s TEXT;
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
          FOR t IN
            SELECT tablename
            FROM pg_tables
            WHERE schemaname = 'public'
              AND (
                tablename LIKE 'adm\\_%' ESCAPE '\\'
                OR tablename LIKE 'fin\\_%' ESCAPE '\\'
                OR tablename LIKE 'bp\\_%' ESCAPE '\\'
                OR tablename LIKE 'crm\\_%' ESCAPE '\\'
                OR tablename LIKE 'sls\\_%' ESCAPE '\\'
                OR tablename LIKE 'pur\\_%' ESCAPE '\\'
                OR tablename LIKE 'inv\\_%' ESCAPE '\\'
                OR tablename LIKE 'rsc\\_%' ESCAPE '\\'
                OR tablename LIKE 'prod\\_%' ESCAPE '\\'
                OR tablename LIKE 'mrp\\_%' ESCAPE '\\'
                OR tablename LIKE 'svc\\_%' ESCAPE '\\'
                OR tablename LIKE 'srv\\_%' ESCAPE '\\'
                OR tablename LIKE 'hr\\_%' ESCAPE '\\'
                OR tablename LIKE 'prj\\_%' ESCAPE '\\'
                OR tablename LIKE 'bi\\_%' ESCAPE '\\'
                OR tablename LIKE 'rpt\\_%' ESCAPE '\\'
                OR tablename LIKE 'sifen\\_%' ESCAPE '\\'
                OR tablename LIKE 'bnk\\_%' ESCAPE '\\'
                OR tablename LIKE 'fa\\_%' ESCAPE '\\'
                OR tablename LIKE 'apr\\_%' ESCAPE '\\'
                OR tablename LIKE 'ext\\_%' ESCAPE '\\'
                OR tablename LIKE 'sec\\_%' ESCAPE '\\'
                OR tablename LIKE 'tax\\_%' ESCAPE '\\'
                OR tablename LIKE 'prc\\_%' ESCAPE '\\'
                OR tablename LIKE 'mkt\\_%' ESCAPE '\\'
                OR tablename LIKE 'sys\\_%' ESCAPE '\\'
                OR tablename LIKE 'demo\\_%' ESCAPE '\\'
              )
          LOOP
            EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_app_user', t);
          END LOOP;

          FOR s IN
            SELECT sequencename
            FROM pg_sequences
            WHERE schemaname = 'public'
              AND sequencename NOT LIKE 'iam\\_%' ESCAPE '\\'
              AND sequencename NOT LIKE 'ws\\_%' ESCAPE '\\'
              AND sequencename NOT LIKE 'wal\\_%' ESCAPE '\\'
              AND sequencename NOT LIKE 'sc\\_%' ESCAPE '\\'
          LOOP
            EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO erp_app_user', s);
          END LOOP;
        END IF;
      END $$;
    `);
    console.log('  ✓ Permisos erp_app_user (tablas ERP y secuencias) verificados');

    const check = await client.query(`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public'
        AND (
          tablename LIKE 'iam_%'
          OR tablename LIKE 'ws_%'
          OR tablename LIKE 'wal_%'
          OR tablename LIKE 'sc_%'
          OR tablename LIKE 'adm_%'
          OR tablename LIKE 'fin_%'
          OR tablename LIKE 'bp_%'
          OR tablename LIKE 'crm_%'
          OR tablename LIKE 'sls_%'
          OR tablename LIKE 'inv_%'
        )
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
