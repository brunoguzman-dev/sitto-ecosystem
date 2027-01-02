import fs from 'node:fs';
import path from 'node:path';

/**
 * En Vercel / producción (o cuando SITTO_DISABLE_RUNTIME_DDL='true'),
 * se prohíbe ejecutar archivos `prisma/*.sql` en runtime desde API routes.
 * Las migraciones deben aplicarse previamente en CI/deploy con `npm run db:bootstrap:supabase`.
 */
export function isRuntimeSqlBootstrapDisabled(): boolean {
  return (
    process.env.VERCEL === '1' ||
    process.env.SITTO_DISABLE_RUNTIME_DDL === 'true'
  );
}

export function assertRuntimeDdlAllowed(missingTarget: string): void {
  if (isRuntimeSqlBootstrapDisabled()) {
    throw new Error(
      `SCHEMA_MIGRATION_REQUIRED: Falta ${missingTarget}. Ejecutá las migraciones SQL (npm run db:bootstrap:supabase) antes de desplegar.`
    );
  }
}

export function readBootstrapSqlOrThrow(
  relSqlPath: string,
  missingTarget: string
): string {
  assertRuntimeDdlAllowed(missingTarget);
  const absPath = path.resolve(process.cwd(), relSqlPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`SCHEMA_SQL_NOT_FOUND: No se encontró ${relSqlPath}.`);
  }
  return fs.readFileSync(absPath, 'utf8');
}
