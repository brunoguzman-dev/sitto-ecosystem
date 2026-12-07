// ============================================================================
// SITTO ERP CORE GATE 00 — POSTGRESQL 16/17 ENGINE RUNNER (ZERO MOCKS, RLS)
// Conecta al motor real PostgreSQL con aislamiento SET LOCAL app.current_company_id,
// rol no-superusuario `erp_app_user`, SELECT ... FOR UPDATE y NUMERIC exacto.
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { buildPgPoolConfig } from '@/lib/pg-ssl';
import {
  ErpDecimal,
  ISO_CURRENCY_DECIMALS,
  type ExtendedCurrencyCode,
} from '../core-engines/decimal';
import type { TrimonedaJournalEntryRecord } from '../core-engines/engines';

export const DEFAULT_GATE00_DATABASE_URL =
  process.env.GATE00_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_gate00';

export interface PgCompanyContext {
  companyId: string;
  userId: string;
  branchId?: string;
}

export function createGate00PgPool(
  connectionString: string = DEFAULT_GATE00_DATABASE_URL
): Pool {
  return new Pool({
    ...buildPgPoolConfig(connectionString),
    max: Number(process.env.PG_POOL_MAX_GATE00 ?? 60),
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
  });
}

export async function applyGate00MigrationSql(pool: Pool): Promise<void> {
  const sqlPath = path.resolve(process.cwd(), 'prisma/erp_core_gate00.sql');
  const ddl = fs.readFileSync(sqlPath, 'utf8');
  await pool.query(ddl);
}

/**
 * Ejecuta una transacción PostgreSQL real imponiendo rol `erp_app_user` (NOBYPASSRLS)
 * y variables de sesión `app.current_company_id`, `app.current_user_id`, `app.current_branch_id`.
 */
export async function withPgCompanyTx<T>(
  pool: Pool,
  ctx: PgCompanyContext,
  work: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE erp_app_user');
    await client.query("SELECT set_config('app.current_company_id', $1, true)", [
      ctx.companyId,
    ]);
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [
      ctx.userId,
    ]);
    await client.query("SELECT set_config('app.current_branch_id', $1, true)", [
      ctx.branchId ?? 'MAIN',
    ]);

    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure if connection already closed
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function allocatePgDocumentNumber(
  client: PoolClient,
  params: {
    companyId: string;
    objType: number;
    docType: string;
    seriesCode: string;
    fiscalYear: number;
  }
): Promise<{ seriesId: string; allocatedNum: number }> {
  const { rows } = await client.query<{
    series_id: string;
    next_num: string;
    last_num: string;
    is_locked: boolean;
  }>(
    `SELECT series_id, next_num, last_num, is_locked
     FROM adm_document_series
     WHERE company_id = $1
       AND doc_type = $2
       AND series_code = $3
       AND fiscal_year = $4
     FOR UPDATE`,
    [params.companyId, params.docType, params.seriesCode, params.fiscalYear]
  );

  if (rows.length === 0) {
    const inserted = await client.query<{ series_id: string }>(
      `INSERT INTO adm_document_series (
         company_id, obj_type, doc_type, series_code, prefix, fiscal_year, first_num, next_num, last_num
       ) VALUES ($1, $2, $3, $4, $5, $6, 1, 2, 99999999)
       RETURNING series_id`,
      [
        params.companyId,
        params.objType,
        params.docType,
        params.seriesCode,
        `${params.docType}-`,
        params.fiscalYear,
      ]
    );
    return { seriesId: inserted.rows[0].series_id, allocatedNum: 1 };
  }

  const row = rows[0];
  if (row.is_locked) {
    throw new Error('SERIES_LOCKED_ERROR');
  }
  const currentNum = parseInt(row.next_num, 10);
  const lastNum = parseInt(row.last_num, 10);
  if (currentNum > lastNum) {
    throw new Error('SERIES_EXHAUSTED_ERROR');
  }

  await client.query(
    `UPDATE adm_document_series
     SET next_num = next_num + 1, updated_at = NOW(), version = version + 1
     WHERE series_id = $1`,
    [row.series_id]
  );

  return { seriesId: row.series_id, allocatedNum: currentNum };
}

export async function insertPgTrimonedaJournalEntry(
  client: PoolClient,
  params: {
    companyId: string;
    journalNumber: number;
    docCurrency: ExtendedCurrencyCode;
    localCurrency?: 'PYG';
    systemCurrency?: 'USD';
    exchangeRateSc?: string;
    exchangeRateFc?: string;
    createdBy: string;
    baseObjType?: number;
    baseDocEntry?: number;
    entry: TrimonedaJournalEntryRecord;
  }
): Promise<string> {
  const { rows } = await client.query<{ trans_id: string }>(
    `INSERT INTO fin_journal_entries (
       company_id, journal_number, posting_date, doc_date, tax_date,
       base_obj_type, base_doc_entry, local_currency, system_currency, doc_currency,
       exchange_rate_sc, exchange_rate_fc,
       total_debit_lc, total_credit_lc, total_debit_sc, total_credit_sc,
       memo, created_by
     ) VALUES ($1, $2, $3::date, $4::date, $5::date, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     RETURNING trans_id`,
    [
      params.companyId,
      params.journalNumber,
      params.entry.postingDateIso,
      params.entry.postingDateIso,
      params.entry.taxDateIso,
      params.baseObjType ?? null,
      params.baseDocEntry ?? null,
      params.localCurrency ?? 'PYG',
      params.systemCurrency ?? 'USD',
      params.docCurrency,
      params.exchangeRateSc ?? '1',
      params.exchangeRateFc ?? '1',
      params.entry.totalDebitLc,
      params.entry.totalCreditLc,
      params.entry.totalDebitSc,
      params.entry.totalCreditSc,
      params.entry.memo,
      params.createdBy,
    ]
  );

  const transId = rows[0].trans_id;
  for (const line of params.entry.lines) {
    const fcDec = line.fcCurrency ? ISO_CURRENCY_DECIMALS[line.fcCurrency] : 2;
    const dFc = line.debitFc ? ErpDecimal.from(line.debitFc, fcDec).toFixed(fcDec) : '0';
    const cFc = line.creditFc ? ErpDecimal.from(line.creditFc, fcDec).toFixed(fcDec) : '0';

    await client.query(
      `INSERT INTO fin_journal_entry_lines (
         company_id, trans_id, line_num, account_code, short_name,
         debit_lc, credit_lc, debit_sc, credit_sc, fc_currency, debit_fc, credit_fc
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        params.companyId,
        transId,
        line.lineId,
        line.accountCode,
        line.bpCode ?? line.accountCode,
        line.debitLc,
        line.creditLc,
        line.debitSc,
        line.creditSc,
        line.fcCurrency ?? null,
        dFc,
        cFc,
      ]
    );
  }

  return transId;
}

export async function consumePgFifoIssue(
  client: PoolClient,
  params: {
    companyId: string;
    itemCode: string;
    warehouseCode: string;
    issueObjType: number;
    issueDocEntry: number;
    issueLineNum: number;
    qty: string;
    postingDateIso: string;
  }
): Promise<{ totalCostLc: string; consumedLayersCount: number }> {
  const reqQty = ErpDecimal.from(params.qty, 6);
  const stockRes = await client.query<{
    on_hand: string;
    total_value_lc: string;
  }>(
    `SELECT on_hand, total_value_lc
     FROM inv_item_warehouse_stock
     WHERE company_id = $1 AND item_code = $2 AND warehouse_code = $3
     FOR UPDATE`,
    [params.companyId, params.itemCode, params.warehouseCode]
  );

  if (stockRes.rows.length === 0) {
    throw new Error(`Stock no encontrado para ${params.itemCode}/${params.warehouseCode}`);
  }
  const onHandBefore = ErpDecimal.from(stockRes.rows[0].on_hand, 6);
  const valueBefore = ErpDecimal.from(stockRes.rows[0].total_value_lc, 4);
  if (onHandBefore.lt(reqQty)) {
    throw new Error('INSUFFICIENT_STOCK');
  }

  const layersRes = await client.query<{
    layer_id: string;
    open_qty: string;
    unit_cost_lc: string;
    total_remaining_value_lc: string;
  }>(
    `SELECT layer_id, open_qty, unit_cost_lc, total_remaining_value_lc
     FROM inv_fifo_layers
     WHERE company_id = $1
       AND item_code = $2
       AND warehouse_code = $3
       AND is_closed = FALSE
       AND open_qty > 0
     ORDER BY posting_date ASC, received_at ASC, layer_id ASC
     FOR UPDATE`,
    [params.companyId, params.itemCode, params.warehouseCode]
  );

  let remaining = reqQty;
  let totalOutCost = ErpDecimal.zero(4);
  let consumedLayersCount = 0;

  for (const layer of layersRes.rows) {
    if (remaining.isZero()) break;
    const layerOpenQty = ErpDecimal.from(layer.open_qty, 6);
    const layerOpenVal = ErpDecimal.from(layer.total_remaining_value_lc, 4);
    const unitCost = ErpDecimal.from(layer.unit_cost_lc, 6);

    consumedLayersCount += 1;

    if (remaining.gte(layerOpenQty)) {
      totalOutCost = totalOutCost.add(layerOpenVal);
      remaining = remaining.sub(layerOpenQty);

      await client.query(
        `UPDATE inv_fifo_layers
         SET open_qty = 0, total_remaining_value_lc = 0, is_closed = TRUE
         WHERE layer_id = $1`,
        [layer.layer_id]
      );
      await client.query(
        `INSERT INTO inv_fifo_consumptions (
           company_id, layer_id, issue_obj_type, issue_doc_entry, issue_line_num, qty_consumed, cost_absorbed_lc
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          params.companyId,
          layer.layer_id,
          params.issueObjType,
          params.issueDocEntry,
          params.issueLineNum,
          layerOpenQty.toFixed(6),
          layerOpenVal.toFixed(4),
        ]
      );
    } else {
      const absorbed = remaining.mul(unitCost, 4);
      totalOutCost = totalOutCost.add(absorbed);
      const nextOpenQty = layerOpenQty.sub(remaining);
      const nextOpenVal = layerOpenVal.sub(absorbed);

      await client.query(
        `UPDATE inv_fifo_layers
         SET open_qty = $2, total_remaining_value_lc = $3
         WHERE layer_id = $1`,
        [layer.layer_id, nextOpenQty.toFixed(6), nextOpenVal.toFixed(4)]
      );
      await client.query(
        `INSERT INTO inv_fifo_consumptions (
           company_id, layer_id, issue_obj_type, issue_doc_entry, issue_line_num, qty_consumed, cost_absorbed_lc
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          params.companyId,
          layer.layer_id,
          params.issueObjType,
          params.issueDocEntry,
          params.issueLineNum,
          remaining.toFixed(6),
          absorbed.toFixed(4),
        ]
      );
      remaining = ErpDecimal.zero(6);
    }
  }

  if (!remaining.isZero()) {
    throw new Error('FIFO_LAYER_SHORTFALL');
  }

  const nextOnHand = onHandBefore.sub(reqQty);
  const nextStockValue = valueBefore.sub(totalOutCost);
  const avgUnitOut = totalOutCost.div(reqQty, 6);

  await client.query(
    `UPDATE inv_item_warehouse_stock
     SET on_hand = $4, total_value_lc = $5, updated_at = NOW()
     WHERE company_id = $1 AND item_code = $2 AND warehouse_code = $3`,
    [
      params.companyId,
      params.itemCode,
      params.warehouseCode,
      nextOnHand.toFixed(6),
      nextStockValue.toFixed(4),
    ]
  );

  await client.query(
    `INSERT INTO inv_audit_log (
       company_id, item_code, warehouse_code, obj_type, doc_entry, line_num,
       direction, qty, unit_cost_lc, trans_value_lc, cumulative_qty, cumulative_value_lc, posting_date
     ) VALUES ($1, $2, $3, $4, $5, $6, 'OUT', $7, $8, $9, $10, $11, $12::date)`,
    [
      params.companyId,
      params.itemCode,
      params.warehouseCode,
      params.issueObjType,
      params.issueDocEntry,
      params.issueLineNum,
      reqQty.toFixed(6),
      avgUnitOut.toFixed(6),
      totalOutCost.negate().toFixed(4),
      nextOnHand.toFixed(6),
      nextStockValue.toFixed(4),
      params.postingDateIso,
    ]
  );

  return {
    totalCostLc: totalOutCost.toFixed(4),
    consumedLayersCount,
  };
}
