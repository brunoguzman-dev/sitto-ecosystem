import type { PoolConfig } from 'pg';

/**
 * Configuración de conexión PostgreSQL apta para bases gestionadas en la nube.
 *
 * - PGSSL_MODE=disable      -> sin SSL (local/desarrollo).
 * - PGSSL_MODE=require      -> SSL cifrado sin validar CA (Supabase pooler, Neon, Render, Railway, etc.).
 * - PGSSL_MODE=verify-full  -> SSL validando certificado (provee PGSSL_CA con el CA en PEM).
 * - Sin PGSSL_MODE: SSL "require" automático si el host no es local o si la URL trae sslmode=require.
 *
 * Se elimina `sslmode` de la URL para que `pg` no lo reinterprete y se use esta configuración explícita.
 */
export function buildPgPoolConfig(connectionString: string): PoolConfig {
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
    // URL no parseable: se deja tal cual y se delega a pg.
  }

  const isLocal = ['localhost', '127.0.0.1', '::1', ''].includes(host);
  const mode = (process.env.PGSSL_MODE ?? '').toLowerCase();

  let ssl: PoolConfig['ssl'] = false;
  if (mode === 'disable') {
    ssl = false;
  } else if (mode === 'verify-full' || mode === 'verify') {
    ssl = { rejectUnauthorized: true, ...(process.env.PGSSL_CA ? { ca: process.env.PGSSL_CA } : {}) };
  } else if (mode === 'require' || urlWantsSsl || (!isLocal && mode === '')) {
    ssl = { rejectUnauthorized: false };
  }

  return { connectionString: cleaned, ssl };
}
