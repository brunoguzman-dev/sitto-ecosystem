// ============================================================================
// SITTO WORKSPACES — CAPA 4: ACCESO A DATOS INSTRUMENTADO Y TRANSACCIONES
// ============================================================================

import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';
import { recordDbQueryTiming } from '@/modules/workspaces/workspaces-telemetry';

export interface WorkspacesTenantContext {
  sittoAccountId: string;
  activeOrgIds?: string[];
}

export async function runWorkspacesQuery<T extends QueryResultRow = QueryResultRow>(
  runner: Pool | PoolClient,
  queryName: string,
  sql: string,
  values?: unknown[]
): Promise<QueryResult<T>> {
  const start = performance.now();
  try {
    const res = await runner.query<T>(sql, values);
    recordDbQueryTiming({
      queryName,
      sql,
      durationMs: performance.now() - start,
      rowCount: res.rowCount ?? res.rows.length,
    });
    return res;
  } catch (err) {
    recordDbQueryTiming({
      queryName: `${queryName}:error`,
      sql,
      durationMs: performance.now() - start,
      rowCount: 0,
    });
    throw err;
  }
}

export async function withWorkspacesTx<T>(
  ctx: WorkspacesTenantContext,
  txName: string,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const pool = getWorkspacesPgPool();
  const client = await pool.connect();
  const timeoutMs = Math.min(
    Math.max(1000, Math.trunc(Number(process.env.PG_STATEMENT_TIMEOUT_MS ?? 5000))),
    30_000
  );

  try {
    await runWorkspacesQuery(client, `${txName}:begin`, 'BEGIN');
    await client.query(`SET LOCAL statement_timeout = '${timeoutMs}ms'`);
    await client.query(
      `SELECT set_config('app.current_account_id', $1, true),
              set_config('app.current_org_ids', $2, true)`,
      [ctx.sittoAccountId, (ctx.activeOrgIds ?? []).join(',')]
    );

    const result = await fn(client);
    await runWorkspacesQuery(client, `${txName}:commit`, 'COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
