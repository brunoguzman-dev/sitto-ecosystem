// ============================================================================
// SITTO LOGGER ESTRUCTURADO (JSON) CON REDACCIÓN AUTOMÁTICA DE SECRETOS
// ============================================================================

export type SittoLogLevel = 'debug' | 'info' | 'warn' | 'error';

const SENSITIVE_KEY_RE =
  /(password|passphrase|passwd|token|secret|authorization|cookie|set-cookie|apikey|api_key|keypem|privatekey|p12base64|csc|masterkey)/i;

const MAX_DEPTH = 5;

export function redactSensitiveFields(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return '[Truncated]';
  if (value === null || value === undefined) return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactSensitiveFields(item, depth + 1));
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveFields(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export interface SittoLogMeta {
  requestId?: string | null;
  companyId?: number | null;
  userId?: number | null;
  durationMs?: number;
  [key: string]: unknown;
}

export function logSitto(
  level: SittoLogLevel,
  scope: string,
  event: string,
  meta?: SittoLogMeta
): string {
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    scope,
    event,
    ...(meta ? (redactSensitiveFields(meta) as Record<string, unknown>) : {}),
  };
  const serialized = JSON.stringify(payload);
  if (level === 'error') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else if (level === 'debug') {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(serialized);
    }
  } else {
    console.info(serialized);
  }
  return serialized;
}

export function createSittoLogger(scope: string) {
  return {
    debug: (event: string, meta?: SittoLogMeta) =>
      logSitto('debug', scope, event, meta),
    info: (event: string, meta?: SittoLogMeta) =>
      logSitto('info', scope, event, meta),
    warn: (event: string, meta?: SittoLogMeta) =>
      logSitto('warn', scope, event, meta),
    error: (event: string, meta?: SittoLogMeta) =>
      logSitto('error', scope, event, meta),
  };
}
