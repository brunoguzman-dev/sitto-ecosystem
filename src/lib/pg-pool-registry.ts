import { Pool } from 'pg';
import { buildPgPoolConfig } from './pg-ssl';

interface RegistryEntry {
  pool: Pool;
  labels: string[];
}

declare global {
  var __sittoPgPoolRegistry: Map<string, RegistryEntry> | undefined;
}

function getRegistryMap(): Map<string, RegistryEntry> {
  if (!globalThis.__sittoPgPoolRegistry) {
    globalThis.__sittoPgPoolRegistry = new Map<string, RegistryEntry>();
  }
  return globalThis.__sittoPgPoolRegistry;
}

/**
 * Construye una clave canónica por DSN + modo SSL efectivo para deduplicar pools
 * cuando varios módulos apuntan a la misma base Supabase.
 */
export function normalizePoolCacheKey(connectionString: string): string {
  const cfg = buildPgPoolConfig(connectionString.trim());
  const dsn = String(cfg.connectionString ?? '').trim();
  const sslKey =
    cfg.ssl === false
      ? 'ssl=off'
      : typeof cfg.ssl === 'object' && cfg.ssl?.rejectUnauthorized
        ? 'ssl=verify'
        : 'ssl=require';
  return `${dsn}|${sslKey}`;
}

export interface SharedPoolOptions {
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
  label?: string;
}

function resolveDefaultPoolMax(): number {
  const raw = Number(process.env.PG_POOL_MAX ?? '');
  if (Number.isInteger(raw) && raw >= 1 && raw <= 50) return raw;
  return process.env.VERCEL ? 5 : 10;
}

/**
 * Devuelve un `pg.Pool` compartido (deduplicado por DSN normalizada) y seguro
 * para Supabase PgBouncer Transaction Mode (sin parámetros `statement_timeout` en startup).
 */
export function getSharedPgPool(
  connectionString: string,
  opts?: SharedPoolOptions
): Pool {
  const registry = getRegistryMap();
  const cacheKey = normalizePoolCacheKey(connectionString);
  const label = opts?.label?.trim() || 'default';

  const existing = registry.get(cacheKey);
  if (existing) {
    if (!existing.labels.includes(label)) {
      existing.labels.push(label);
    }
    return existing.pool;
  }

  const baseConfig = buildPgPoolConfig(connectionString.trim());
  const pool = new Pool({
    ...baseConfig,
    max: opts?.max ?? resolveDefaultPoolMax(),
    idleTimeoutMillis: opts?.idleTimeoutMillis ?? 15_000,
    connectionTimeoutMillis: opts?.connectionTimeoutMillis ?? 10_000,
    allowExitOnIdle: true,
  });

  pool.on('error', (err) => {
    console.error('[sitto-pg-pool]', label, err instanceof Error ? err.message : String(err));
  });

  registry.set(cacheKey, { pool, labels: [label] });
  return pool;
}

export function getSharedPgPoolRegistryStats(): Array<{
  cacheKey: string;
  labels: string[];
}> {
  const out: Array<{ cacheKey: string; labels: string[] }> = [];
  getRegistryMap().forEach((entry, cacheKey) => {
    out.push({ cacheKey, labels: [...entry.labels] });
  });
  return out;
}

export function clearSharedPgPoolRegistryForTests(): void {
  const registry = getRegistryMap();
  registry.forEach((entry) => {
    void entry.pool.end().catch(() => undefined);
  });
  registry.clear();
}
