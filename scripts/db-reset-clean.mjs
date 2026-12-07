#!/usr/bin/env node
/**
 * Limpieza controlada de todas las bases de datos operativas de Sitto.
 * Ejecuta TRUNCATE ... RESTART IDENTITY CASCADE sobre las tablas de aplicación
 * y elimina tablas residuales de prototipos previos en la base `postgres`.
 *
 * Uso:
 *   npm run db:clean -- --confirm
 */
import {
  getDatabaseTargets,
  getDbNameFromUrl,
  listAppTablesAndCounts,
  loadLocalEnvFiles,
  withPgClient,
} from './_db-cli-utils.mjs';

loadLocalEnvFiles();

const args = new Set(process.argv.slice(2));
const confirmed = args.has('--confirm');
const allowProd = args.has('--allow-prod');

if (!confirmed) {
  console.error(
    [
      '',
      'Esta operación vacía TODAS las tablas de las 6 bases operativas de Sitto.',
      'Para confirmar explícitamente, ejecutá:',
      '  npm run db:clean -- --confirm',
      '',
    ].join('\n')
  );
  process.exit(1);
}

if (process.env.NODE_ENV === 'production' && !allowProd) {
  console.error(
    '[ABORTADO] NODE_ENV=production detectado. Agregá --allow-prod si realmente querés ejecutar la limpieza en producción.'
  );
  process.exit(1);
}

async function main() {
  const targets = getDatabaseTargets('prod');
  console.log('\n=== Sitto DB Clean (TRUNCATE RESTART IDENTITY CASCADE) ===\n');

  const summary = [];

  for (const item of targets) {
    const dbName = getDbNameFromUrl(item.url);
    const result = await withPgClient(item.url, async (client) => {
      const before = await listAppTablesAndCounts(client);
      const beforeRows = before.reduce((acc, t) => acc + t.rows, 0);

      if (before.length > 0) {
        const tableList = before.map((t) => t.qualified).join(', ');
        await client.query(`TRUNCATE TABLE ${tableList} RESTART IDENTITY CASCADE`);
      }

      const after = await listAppTablesAndCounts(client);
      const afterRows = after.reduce((acc, t) => acc + t.rows, 0);
      return {
        dbName,
        label: item.label,
        tableCount: after.length,
        beforeRows,
        afterRows,
      };
    });

    summary.push(result);
    console.log(
      `  ✓ ${result.dbName.padEnd(20)} | tablas=${String(result.tableCount).padStart(3)} | antes=${String(result.beforeRows).padStart(7)} | después=${result.afterRows}`
    );
  }

  // Limpiar tabla legacy residual en la base del sistema `postgres`
  const baseUrl = new URL(targets[0].url);
  baseUrl.pathname = '/postgres';
  await withPgClient(baseUrl.toString(), async (pgClient) => {
    await pgClient.query('DROP TABLE IF EXISTS public.cafeterias CASCADE');
  });
  console.log('  ✓ postgres             | DROP TABLE IF EXISTS public.cafeterias');

  const remaining = summary.reduce((acc, r) => acc + r.afterRows, 0);
  if (remaining !== 0) {
    throw new Error(`Quedaron ${remaining} filas sin limpiar después del TRUNCATE.`);
  }

  console.log('\nLimpieza completa verificada: 0 filas en todas las bases operativas.\n');
}

main().catch((err) => {
  console.error('\n[ERROR db:clean]', err?.message ?? err);
  process.exit(1);
});
