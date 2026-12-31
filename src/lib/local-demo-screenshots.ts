// ============================================================================
// SITTO — MODO DEMO LOCAL EXCLUSIVO PARA CAPTURAS Y DEMOS
// Nunca se activa en Vercel ni en producción real (`VERCEL === '1'`).
// ============================================================================

const LOCAL_DEMO_STORAGE_KEY = 'sitto_local_demo';

function isLoopbackOrLanHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.startsWith('192.168.') ||
    h.startsWith('10.')
  );
}

/**
 * Verificación server-side para endpoints locales (ej. `/api/v1/connect/listings`).
 * Bloqueado estrictamente cuando `VERCEL === '1'` o en Vitest.
 */
export function isLocalScreenshotDemoServer(reqDemoParam?: string | null): boolean {
  if (
    process.env.VERCEL === '1' ||
    process.env.VITEST === 'true' ||
    process.env.NODE_ENV === 'production'
  ) {
    return false;
  }
  if (process.env.SITTO_LOCAL_DEMO_ENABLED !== 'true') {
    return false;
  }
  const cleanParam = (reqDemoParam ?? '').trim().toLowerCase();
  if (cleanParam === '0' || cleanParam === 'false') return false;
  if (cleanParam === '1' || cleanParam === 'true') return true;
  return true;
}

/**
 * Verificación client-side para interceptar datos demo en local sin tocar Supabase.
 */
export function isLocalScreenshotDemoClient(): boolean {
  if (typeof window === 'undefined') return false;
  if (process.env.NEXT_PUBLIC_VERCEL === '1' || process.env.NODE_ENV === 'production') {
    return false;
  }
  if (!isLoopbackOrLanHost(window.location.hostname)) return false;

  try {
    const sp = new URLSearchParams(window.location.search);
    const qp = sp.get('demo')?.trim().toLowerCase();
    if (qp === '0' || qp === 'false') {
      window.localStorage.setItem(LOCAL_DEMO_STORAGE_KEY, '0');
      return false;
    }
    if (qp === '1' || qp === 'true') {
      window.localStorage.setItem(LOCAL_DEMO_STORAGE_KEY, '1');
      return true;
    }
    const stored = window.localStorage.getItem(LOCAL_DEMO_STORAGE_KEY);
    if (stored === '0') return false;
    if (stored === '1') return true;
  } catch {
    // ignore storage errors
  }

  return process.env.NEXT_PUBLIC_SITTO_LOCAL_DEMO === 'true';
}
