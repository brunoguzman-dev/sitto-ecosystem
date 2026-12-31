import type { PoolClient } from 'pg';

const SAFE_PG_IDENTIFIER_RE = /^[a-z][a-z0-9_]{0,62}$/;

function assertSafeIdentifier(ident: string, kind: string): string {
  if (!SAFE_PG_IDENTIFIER_RE.test(ident)) {
    throw new Error(`Identificador SQL inválido para ${kind}: ${ident}`);
  }
  return ident;
}

export interface AtomicDocNumParams {
  companyId: number;
  scopeKey: string;
  fallbackTable: string;
  fallbackFilter?: {
    col: string;
    value: number | string;
  };
}

/**
 * Obtiene el siguiente `doc_num` de forma atómica usando `adm_doc_num_sequences`
 * (O(1) con lock de fila por `(company_id, scope_key)`), inicializándolo desde
 * `MAX(doc_num)` en la primera corrida bajo `pg_advisory_xact_lock`.
 *
 * Si la tabla `adm_doc_num_sequences` aún no existe (`42P01`), degrada mediante
 * `SAVEPOINT` a `pg_advisory_xact_lock` + `COALESCE(MAX(doc_num), 0) + 1`
 * sin abortar la transacción del llamador.
 */
export async function nextAtomicDocNumInTx(
  client: PoolClient,
  params: AtomicDocNumParams
): Promise<number> {
  const table = assertSafeIdentifier(params.fallbackTable, 'fallbackTable');
  const filterCol = params.fallbackFilter
    ? assertSafeIdentifier(params.fallbackFilter.col, 'fallbackFilter.col')
    : null;
  const scopeKey = params.scopeKey.trim().slice(0, 80);
  const lockKey = `docseq:${params.companyId}:${scopeKey}`;

  await client.query('SAVEPOINT sp_adm_doc_num_seq');
  try {
    const fastUpd = await client.query<{ last_num: string | number }>(
      `UPDATE adm_doc_num_sequences
          SET last_num = last_num + 1,
              updated_at = NOW()
        WHERE company_id = $1 AND scope_key = $2
        RETURNING last_num`,
      [params.companyId, scopeKey]
    );
    if (fastUpd.rows.length > 0) {
      await client.query('RELEASE SAVEPOINT sp_adm_doc_num_seq');
      return Number(fastUpd.rows[0].last_num);
    }

    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);

    const secondUpd = await client.query<{ last_num: string | number }>(
      `UPDATE adm_doc_num_sequences
          SET last_num = last_num + 1,
              updated_at = NOW()
        WHERE company_id = $1 AND scope_key = $2
        RETURNING last_num`,
      [params.companyId, scopeKey]
    );
    if (secondUpd.rows.length > 0) {
      await client.query('RELEASE SAVEPOINT sp_adm_doc_num_seq');
      return Number(secondUpd.rows[0].last_num);
    }

    const maxSql = filterCol
      ? `SELECT COALESCE(MAX(doc_num), 0)::BIGINT AS max_num FROM ${table} WHERE company_id = $1 AND ${filterCol} = $2`
      : `SELECT COALESCE(MAX(doc_num), 0)::BIGINT AS max_num FROM ${table} WHERE company_id = $1`;
    const maxParams = filterCol
      ? [params.companyId, params.fallbackFilter!.value]
      : [params.companyId];
    const maxRes = await client.query<{ max_num: string | number }>(maxSql, maxParams);
    const seedNum = Number(maxRes.rows[0]?.max_num ?? 0) + 1;

    const ins = await client.query<{ last_num: string | number }>(
      `INSERT INTO adm_doc_num_sequences (company_id, scope_key, last_num, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (company_id, scope_key) DO UPDATE
         SET last_num = GREATEST(adm_doc_num_sequences.last_num + 1, EXCLUDED.last_num),
             updated_at = NOW()
       RETURNING last_num`,
      [params.companyId, scopeKey, seedNum]
    );
    await client.query('RELEASE SAVEPOINT sp_adm_doc_num_seq');
    return Number(ins.rows[0].last_num);
  } catch (err) {
    const pgCode = (err as { code?: string })?.code;
    await client.query('ROLLBACK TO SAVEPOINT sp_adm_doc_num_seq').catch(() => undefined);
    await client.query('RELEASE SAVEPOINT sp_adm_doc_num_seq').catch(() => undefined);
    if (pgCode !== '42P01') {
      throw err;
    }

    // Fallback en BD aún no migrada con adm_doc_num_sequences
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);
    const maxSql = filterCol
      ? `SELECT COALESCE(MAX(doc_num), 0)::BIGINT + 1 AS next_num FROM ${table} WHERE company_id = $1 AND ${filterCol} = $2`
      : `SELECT COALESCE(MAX(doc_num), 0)::BIGINT + 1 AS next_num FROM ${table} WHERE company_id = $1`;
    const maxParams = filterCol
      ? [params.companyId, params.fallbackFilter!.value]
      : [params.companyId];
    const r = await client.query<{ next_num: string | number }>(maxSql, maxParams);
    return Number(r.rows[0]?.next_num ?? 1);
  }
}
