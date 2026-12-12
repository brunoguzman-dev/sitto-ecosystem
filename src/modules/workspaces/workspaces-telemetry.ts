// ============================================================================
// SITTO WORKSPACES — TELEMETRÍA DE LATENCIA, ERRORES Y CONSULTAS LENTAS
// Ring-buffer acotado + AsyncLocalStorage + logs de consola para local/test.
// ============================================================================

import { AsyncLocalStorage } from 'node:async_hooks';

export interface SlowQueryRecord {
  timestamp: string;
  requestId: string;
  route: string;
  queryName: string;
  durationMs: number;
  rowCount: number;
  sqlPreview: string;
}

export interface RouteTimingRecord {
  timestamp: string;
  requestId: string;
  method: string;
  route: string;
  statusCode: number;
  totalMs: number;
  dbMs: number;
  dbQueryCount: number;
  errorCode?: string;
}

export interface RouteErrorRecord {
  timestamp: string;
  requestId: string;
  method: string;
  route: string;
  statusCode: number;
  errorCode: string;
  message: string;
  totalMs: number;
}

interface RequestTelemetryContext {
  requestId: string;
  route: string;
  method: string;
  startedAtMs: number;
  dbQueryCount: number;
  dbTotalMs: number;
  slowQueries: SlowQueryRecord[];
}

const MAX_RING = 200;

const telemetryStorage = new AsyncLocalStorage<RequestTelemetryContext>();

const globalForTelemetry = globalThis as unknown as {
  __sittoWsTelemetryStore?: {
    recentRequests: RouteTimingRecord[];
    slowQueries: SlowQueryRecord[];
    recentErrors: RouteErrorRecord[];
    totalRequests: number;
  };
};

function getTelemetryStore() {
  if (!globalForTelemetry.__sittoWsTelemetryStore) {
    globalForTelemetry.__sittoWsTelemetryStore = {
      recentRequests: [],
      slowQueries: [],
      recentErrors: [],
      totalRequests: 0,
    };
  }
  return globalForTelemetry.__sittoWsTelemetryStore;
}

function pushBounded<T>(arr: T[], item: T) {
  arr.push(item);
  if (arr.length > MAX_RING) {
    arr.splice(0, arr.length - MAX_RING);
  }
}

export function getSlowQueryThresholdMs(): number {
  const raw = Number(process.env.SITTO_SLOW_QUERY_MS);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return process.env.NODE_ENV === 'production' ? 250 : 100;
}

export function isConsoleTelemetryEnabled(): boolean {
  const flag = (process.env.SITTO_OBS_CONSOLE ?? '').trim().toLowerCase();
  if (flag === 'false' || flag === '0' || flag === 'off') return false;
  if (flag === 'true' || flag === '1' || flag === 'verbose') return true;
  return process.env.NODE_ENV !== 'production';
}

function isVerboseConsole(): boolean {
  const flag = (process.env.SITTO_OBS_CONSOLE ?? '').trim().toLowerCase();
  if (flag === 'verbose') return true;
  if (process.env.VITEST === 'true') return false;
  return process.env.NODE_ENV === 'development';
}

export function sanitizeSqlPreview(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim().slice(0, 180);
}

export function roundMs(val: number): number {
  return Math.round(val * 100) / 100;
}

export function buildServerTimingHeader(
  totalMs: number,
  dbMs: number,
  dbQueryCount: number
): string {
  const safeTotal = roundMs(Math.max(0, totalMs));
  const safeDb = roundMs(Math.max(0, dbMs));
  return `app;dur=${safeTotal}, db;dur=${safeDb};desc="${dbQueryCount} queries"`;
}

export function getCurrentTelemetryContext(): RequestTelemetryContext | undefined {
  return telemetryStorage.getStore();
}

export async function runInRequestTelemetryContext<T>(
  meta: { requestId: string; route: string; method: string },
  fn: () => Promise<T>
): Promise<T> {
  const ctx: RequestTelemetryContext = {
    requestId: meta.requestId,
    route: meta.route,
    method: meta.method,
    startedAtMs: performance.now(),
    dbQueryCount: 0,
    dbTotalMs: 0,
    slowQueries: [],
  };
  return telemetryStorage.run(ctx, fn);
}

export function recordDbQueryTiming(params: {
  queryName: string;
  sql: string;
  durationMs: number;
  rowCount: number;
}): { isSlow: boolean; durationMs: number } {
  const durationMs = roundMs(Math.max(0, params.durationMs));
  const threshold = getSlowQueryThresholdMs();
  const isSlow = durationMs >= threshold;
  const ctx = telemetryStorage.getStore();

  if (ctx) {
    ctx.dbQueryCount += 1;
    ctx.dbTotalMs = roundMs(ctx.dbTotalMs + durationMs);
  }

  if (isSlow) {
    const rec: SlowQueryRecord = {
      timestamp: new Date().toISOString(),
      requestId: ctx?.requestId ?? 'bg-task',
      route: ctx?.route ?? 'internal',
      queryName: params.queryName,
      durationMs,
      rowCount: params.rowCount,
      sqlPreview: sanitizeSqlPreview(params.sql),
    };
    if (ctx) ctx.slowQueries.push(rec);
    pushBounded(getTelemetryStore().slowQueries, rec);

    if (isConsoleTelemetryEnabled()) {
      console.warn(
        `[SITTO:WS:SLOW_SQL] req=${rec.requestId} route=${rec.route} query=${rec.queryName} dur=${rec.durationMs}ms rows=${rec.rowCount} sql="${rec.sqlPreview}"`
      );
    }
  }

  return { isSlow, durationMs };
}

export function recordRouteCompletion(params: {
  statusCode: number;
  errorCode?: string;
  errorMessage?: string;
}): {
  requestId: string;
  totalMs: number;
  dbMs: number;
  dbQueryCount: number;
  serverTiming: string;
} {
  const ctx = telemetryStorage.getStore();
  const requestId = ctx?.requestId ?? 'untracked';
  const route = ctx?.route ?? 'unknown';
  const method = ctx?.method ?? 'GET';
  const totalMs = ctx
    ? roundMs(Math.max(0, performance.now() - ctx.startedAtMs))
    : 0;
  const dbMs = ctx?.dbTotalMs ?? 0;
  const dbQueryCount = ctx?.dbQueryCount ?? 0;
  const serverTiming = buildServerTimingHeader(totalMs, dbMs, dbQueryCount);

  const store = getTelemetryStore();
  store.totalRequests += 1;
  pushBounded(store.recentRequests, {
    timestamp: new Date().toISOString(),
    requestId,
    method,
    route,
    statusCode: params.statusCode,
    totalMs,
    dbMs,
    dbQueryCount,
    errorCode: params.errorCode,
  });

  if (params.statusCode >= 400) {
    const errRec: RouteErrorRecord = {
      timestamp: new Date().toISOString(),
      requestId,
      method,
      route,
      statusCode: params.statusCode,
      errorCode: params.errorCode ?? `HTTP_${params.statusCode}`,
      message: String(params.errorMessage ?? 'Error en solicitud').slice(0, 240),
      totalMs,
    };
    pushBounded(store.recentErrors, errRec);
    if (isConsoleTelemetryEnabled()) {
      const logFn = params.statusCode >= 500 ? console.error : console.warn;
      logFn(
        `[SITTO:WS:ERR] req=${requestId} ${method} ${route} status=${params.statusCode} code=${errRec.errorCode} dur=${totalMs}ms db=${dbMs}ms(${dbQueryCount}) msg="${errRec.message}"`
      );
    }
  } else if (isConsoleTelemetryEnabled() && isVerboseConsole()) {
    console.info(
      `[SITTO:WS:REQ] req=${requestId} ${method} ${route} status=${params.statusCode} dur=${totalMs}ms db=${dbMs}ms(${dbQueryCount})`
    );
  }

  return { requestId, totalMs, dbMs, dbQueryCount, serverTiming };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return sorted[idx];
}

export function getWorkspacesDiagnosticsSnapshot() {
  const store = getTelemetryStore();
  const durations = store.recentRequests
    .map((r) => r.totalMs)
    .sort((a, b) => a - b);

  return {
    generatedAt: new Date().toISOString(),
    slowQueryThresholdMs: getSlowQueryThresholdMs(),
    totalRequests: store.totalRequests,
    p50Ms: percentile(durations, 50),
    p95Ms: percentile(durations, 95),
    slowQueriesCount: store.slowQueries.length,
    recentErrorsCount: store.recentErrors.length,
    slowQueries: store.slowQueries.slice(-50).reverse(),
    recentErrors: store.recentErrors.slice(-50).reverse(),
    recentRequests: store.recentRequests.slice(-50).reverse(),
  };
}

export function resetWorkspacesDiagnosticsForTest(): void {
  globalForTelemetry.__sittoWsTelemetryStore = {
    recentRequests: [],
    slowQueries: [],
    recentErrors: [],
    totalRequests: 0,
  };
}
