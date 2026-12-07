#!/usr/bin/env node
/**
 * Bootstrap idempotente de esquemas PostgreSQL 17+ para Sitto.
 * Crea cada base de datos si no existe y ejecuta sus archivos SQL en orden.
 *
 * Uso:
 *   npm run db:bootstrap
 *   npm run db:bootstrap:test
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  getAdminPostgresUrl,
  getDatabaseTargets,
  getDbNameFromUrl,
  loadLocalEnvFiles,
  sanitizeDbUrlForLog,
  withPgClient,
} from './_db-cli-utils.mjs';

loadLocalEnvFiles();

const targetArg = process.argv.find((a) => a.startsWith('--target='));
const target = targetArg ? targetArg.slice('--target='.length) : 'prod';
if (target !== 'prod' && target !== 'test') {
  console.error(`Target inválido: "${target}". Usa --target=prod o --target=test.`);
  process.exit(1);
}

async function ensureDatabaseExists(connectionString) {
  const dbName = getDbNameFromUrl(connectionString);
  if (!dbName || !/^[a-zA-Z0-9_-]+$/.test(dbName)) {
    throw new Error(`Nombre de base de datos inválido: "${dbName}"`);
  }
  if (dbName === 'postgres') return false;

  const adminUrl = getAdminPostgresUrl(connectionString);
  return withPgClient(adminUrl, async (adminClient) => {
    const existsRes = await adminClient.query(
      'SELECT 1 FROM pg_database WHERE datname = $1 LIMIT 1',
      [dbName]
    );
    if (existsRes.rowCount > 0) return false;
    await adminClient.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
    return true;
  });
}

async function main() {
  const targets = getDatabaseTargets(target);
  console.log(`\n=== Sitto DB Bootstrap (target=${target}) ===`);

  for (const item of targets) {
    const dbName = getDbNameFromUrl(item.url);
    const created = await ensureDatabaseExists(item.url);
    const statusTag = created ? 'CREATED' : 'EXISTS';
    console.log(`\n[${statusTag}] ${item.label} (${dbName}) -> ${sanitizeDbUrlForLog(item.url)}`);

    await withPgClient(item.url, async (client) => {
      for (const relSqlPath of item.sqlFiles) {
        const absSqlPath = path.resolve(process.cwd(), relSqlPath);
        if (!fs.existsSync(absSqlPath)) {
          throw new Error(`No existe el archivo SQL requerido: ${relSqlPath}`);
        }
        const ddl = fs.readFileSync(absSqlPath, 'utf8');
        await client.query(ddl);
        console.log(`  ✓ ${relSqlPath}`);
      }
    });
  }

  console.log(`\nBootstrap (${target}) completado sin errores.\n`);
}

main().catch((err) => {
  console.error('\n[ERROR db:bootstrap]', err?.message ?? err);
  process.exit(1);
});
