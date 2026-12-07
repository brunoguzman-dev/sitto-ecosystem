#!/usr/bin/env node
/**
 * Auditoría de solo lectura de bases de datos, tablas y conteo de filas de Sitto.
 *
 * Uso:
 *   npm run db:status
 *   npm run db:status -- --include-test
 */
import {
  getDatabaseTargets,
  getDbNameFromUrl,
  listAppTablesAndCounts,
  loadLocalEnvFiles,
  withPgClient,
} from './_db-cli-utils.mjs';

loadLocalEnvFiles();

const includeTest = process.argv.includes('--include-test');

async function inspectGroup(groupName, targetName) {
  const targets = getDatabaseTargets(targetName);
  console.log(`\n=== ${groupName} ===`);
  let groupRows = 0;

  for (const item of targets) {
    const dbName = getDbNameFromUrl(item.url);
    try {
      const counts = await withPgClient(item.url, (client) => listAppTablesAndCounts(client));
      const totalRows = counts.reduce((acc, t) => acc + t.rows, 0);
      const nonEmpty = counts.filter((t) => t.rows > 0);
      groupRows += totalRows;

      console.log(
        `  ${dbName.padEnd(22)} | tablas=${String(counts.length).padStart(3)} | filas=${String(totalRows).padStart(7)} | con_datos=${nonEmpty.length}`
      );
      if (nonEmpty.length > 0) {
        const preview = nonEmpty
          .slice(0, 10)
          .map((t) => `${t.table}:${t.rows}`)
          .join(', ');
        console.log(`    -> ${preview}${nonEmpty.length > 10 ? ` ... (+${nonEmpty.length - 10})` : ''}`);
      }
    } catch (err) {
      console.log(`  ${dbName.padEnd(22)} | [NO DISPONIBLE: ${err?.message ?? err}]`);
    }
  }

  console.log(`  TOTAL ${groupName}: ${groupRows} filas`);
}

async function main() {
  await inspectGroup('Bases Operativas (prod)', 'prod');
  if (includeTest) {
    await inspectGroup('Bases Aisladas de Tests (test)', 'test');
  }
  console.log('');
}

main().catch((err) => {
  console.error('\n[ERROR db:status]', err?.message ?? err);
  process.exit(1);
});
