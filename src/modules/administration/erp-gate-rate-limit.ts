import { Mod01ApiError } from './mod01-shared';

interface WindowBucket {
  timestamps: number[];
}

const MAX_BUCKETS = 2000;
const GATE_ATTEMPTS = new Map<string, WindowBucket>();

export function assertErpGateRateLimit(
  key: string,
  options?: { maxAttempts?: number; windowMs?: number }
): void {
  const maxAttempts = options?.maxAttempts ?? 10;
  const windowMs = options?.windowMs ?? 15 * 60_000;
  const now = Date.now();
  const cutoff = now - windowMs;

  if (GATE_ATTEMPTS.size > MAX_BUCKETS) {
    GATE_ATTEMPTS.forEach((v, k) => {
      const recent = v.timestamps.filter((ts) => ts > cutoff);
      if (recent.length === 0) {
        GATE_ATTEMPTS.delete(k);
      } else {
        v.timestamps = recent;
      }
    });
  }

  const bucket = GATE_ATTEMPTS.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
  if (bucket.timestamps.length >= maxAttempts) {
    throw new Mod01ApiError(
      429,
      'ERP_GATE_RATE_LIMITED',
      'Demasiados intentos de ingreso al Portal ERP. Esperá unos minutos antes de reintentar.'
    );
  }
  bucket.timestamps.push(now);
  GATE_ATTEMPTS.set(key, bucket);
}

export function resetErpGateRateLimiter(): void {
  GATE_ATTEMPTS.clear();
}
