import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ErpDecimal,
  ExtensibilityHookEngine,
  InventoryValuationEngine,
  SAP_OBJ_TYPE,
  TrimonedaAccountingEngine,
} from '@/erp/kernel';
import {
  allocatePgDocumentNumber,
  applyGate00MigrationSql,
  consumePgFifoIssue,
  createGate00PgPool,
  insertPgTrimonedaJournalEntry,
  withPgCompanyTx,
} from '@/erp/kernel/postgres/pg-core-gate00';

let pool: Pool;

describe('Gate 00 REAL PostgreSQL 17 — 8 Criterios Obligatorios (MODULES/00.md §14)', () => {
  beforeAll(async () => {
    pool = createGate00PgPool();
    await applyGate00MigrationSql(pool);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('1. Test de Invariante Trimoneda (PostgreSQL): 1,000 asientos aleatorios PYG (0 dec), USD (2 dec), CLF (4 dec) con CHECK DB', async () => {
    const companyId = crypto.randomUUID();
    const acc = new TrimonedaAccountingEngine();
    const currencies = ['PYG', 'USD', 'CLF'] as const;

    let seed = 9876543;
    const nextRand = (max: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed % max) + 1;
    };

    await withPgCompanyTx(pool, { companyId, userId: 'gate00-t1' }, async (client) => {
      for (let i = 0; i < 1000; i += 1) {
        const docCurrency = currencies[i % 3];
        const a = nextRand(800_000) * 10;
        const b = nextRand(400_000) * 10;
        const total = a + b;

        const je = acc.post({
          companyId,
          postingDateIso: '2026-07-10',
          dueDateIso: '2026-07-10',
          taxDateIso: '2026-07-10',
          sysRateLcPerSc: '7420',
          roundingAccountCode: '799000',
          memo: `PG-Trimoneda #${i + 1}`,
          lines: [
            {
              accountCode: '111001',
              debitLc: a,
              creditLc: 0,
              fcCurrency: docCurrency,
              debitFc: a,
              creditFc: 0,
            },
            {
              accountCode: '112001',
              isControlAccount: true,
              bpCode: 'C-001',
              debitLc: b,
              creditLc: 0,
              fcCurrency: docCurrency,
              debitFc: b,
              creditFc: 0,
            },
            {
              accountCode: '411001',
              debitLc: 0,
              creditLc: total,
              fcCurrency: docCurrency,
              debitFc: 0,
              creditFc: total,
            },
          ],
        });

        await insertPgTrimonedaJournalEntry(client, {
          companyId,
          journalNumber: i + 1,
          docCurrency,
          exchangeRateSc: '7420',
          createdBy: 'gate00-t1',
          entry: je,
        });
      }

      const check = await client.query<{ cnt: string; unbalanced: string }>(
        `SELECT
           COUNT(*)::text AS cnt,
           COUNT(*) FILTER (WHERE total_debit_lc <> total_credit_lc OR total_debit_sc <> total_credit_sc)::text AS unbalanced
         FROM fin_journal_entries`
      );
      expect(check.rows[0].cnt).toBe('1000');
      expect(check.rows[0].unbalanced).toBe('0');
    });
  }, 60_000);

  it('2. Test de Inmutabilidad Contable (PostgreSQL Triggers): rechaza UPDATE de montos y DELETE en fin_journal_entries/lines', async () => {
    const companyId = crypto.randomUUID();
    const acc = new TrimonedaAccountingEngine();
    const je = acc.post({
      companyId,
      postingDateIso: '2026-07-11',
      dueDateIso: '2026-07-11',
      taxDateIso: '2026-07-11',
      memo: 'Prueba inmutabilidad DB',
      lines: [
        { accountCode: '111001', debitLc: 500000, creditLc: 0 },
        { accountCode: '411001', debitLc: 0, creditLc: 500000 },
      ],
    });

    const transId = await withPgCompanyTx(pool, { companyId, userId: 'gate00-t2' }, async (client) => {
      return insertPgTrimonedaJournalEntry(client, {
        companyId,
        journalNumber: 1,
        docCurrency: 'PYG',
        createdBy: 'gate00-t2',
        entry: je,
      });
    });

    await expect(
      withPgCompanyTx(pool, { companyId, userId: 'gate00-t2' }, async (client) => {
        await client.query(
          `UPDATE fin_journal_entries SET total_debit_lc = 999999 WHERE trans_id = $1`,
          [transId]
        );
      })
    ).rejects.toThrow(/ACCOUNTING_IMMUTABILITY_VIOLATION/);

    await expect(
      withPgCompanyTx(pool, { companyId, userId: 'gate00-t2' }, async (client) => {
        await client.query(`DELETE FROM fin_journal_entries WHERE trans_id = $1`, [transId]);
      })
    ).rejects.toThrow(/ACCOUNTING_IMMUTABILITY_VIOLATION/);

    await expect(
      withPgCompanyTx(pool, { companyId, userId: 'gate00-t2' }, async (client) => {
        await client.query(
          `UPDATE fin_journal_entry_lines SET debit_lc = 1 WHERE trans_id = $1`,
          [transId]
        );
      })
    ).rejects.toThrow(/IMMUTABILITY_VIOLATION/);

    await expect(
      withPgCompanyTx(pool, { companyId, userId: 'gate00-t2' }, async (client) => {
        await client.query(`DELETE FROM fin_journal_entry_lines WHERE trans_id = $1`, [transId]);
      })
    ).rejects.toThrow(/IMMUTABILITY_VIOLATION/);
  });

  it('3. Test de Concurrencia en Numeración (PostgreSQL FOR UPDATE): 50 paralelas con 10 fallos forzados -> 1..40 sin huecos', async () => {
    const companyId = crypto.randomUUID();

    // Inicializar serie 1..99999999 antes de disparar las 50 peticiones concurrentes
    await withPgCompanyTx(pool, { companyId, userId: 'gate00-t3' }, async (client) => {
      await client.query(
        `INSERT INTO adm_document_series (
           company_id, obj_type, doc_type, series_code, prefix, fiscal_year, first_num, next_num, last_num
         ) VALUES ($1, $2, 'FAC', 'S01', '001-001-', 2026, 1, 1, 99999999)`,
        [companyId, SAP_OBJ_TYPE.AR_INVOICE]
      );
    });

    const allocatedSuccess: number[] = [];
    let failedCount = 0;

    await Promise.all(
      Array.from({ length: 50 }, (_, idx) =>
        withPgCompanyTx(pool, { companyId, userId: `worker-${idx}` }, async (client) => {
          const res = await allocatePgDocumentNumber(client, {
            companyId,
            objType: SAP_OBJ_TYPE.AR_INVOICE,
            docType: 'FAC',
            seriesCode: 'S01',
            fiscalYear: 2026,
          });
          if (idx % 5 === 4) {
            throw new Error(`FORCED_ROLLBACK_${idx}`);
          }
          return res.allocatedNum;
        })
          .then((num) => {
            allocatedSuccess.push(num);
          })
          .catch(() => {
            failedCount += 1;
          })
      )
    );

    expect(failedCount).toBe(10);
    expect(allocatedSuccess.sort((a, b) => a - b)).toEqual(
      Array.from({ length: 40 }, (_, i) => i + 1)
    );

    const inspect = await withPgCompanyTx(pool, { companyId, userId: 'gate00-t3' }, async (client) => {
      const r = await client.query<{ next_num: string }>(
        `SELECT next_num FROM adm_document_series WHERE company_id = $1 AND doc_type = 'FAC'`,
        [companyId]
      );
      return Number(r.rows[0].next_num);
    });
    expect(inspect).toBe(41);
  });

  it('4. Test de Concurrencia en Capas FIFO (PostgreSQL): 20 salidas concurrentes sobre 5 capas FIFO sin deadlocks ni residual negativo', async () => {
    const companyId = crypto.randomUUID();
    const layersSeed = [
      { qty: '4.000000', unitCost: '1000.000000', val: '4000.0000', dt: '2026-01-01' },
      { qty: '4.000000', unitCost: '1200.000000', val: '4800.0000', dt: '2026-01-02' },
      { qty: '5.000000', unitCost: '1500.000000', val: '7500.0000', dt: '2026-01-03' },
      { qty: '6.000000', unitCost: '2000.000000', val: '12000.0000', dt: '2026-01-04' },
      { qty: '6.000000', unitCost: '2500.000000', val: '15000.0000', dt: '2026-01-05' },
    ]; // Total seeded: 25 unidades = 43,300.0000

    await withPgCompanyTx(pool, { companyId, userId: 'gate00-t4' }, async (client) => {
      await client.query(
        `INSERT INTO inv_item_warehouse_stock (
           company_id, item_code, warehouse_code, valuation_method, on_hand, total_value_lc
         ) VALUES ($1, 'FIFO-PG', 'WH-01', 'FIFO', 25.000000, 43300.0000)`,
        [companyId]
      );
      for (let i = 0; i < layersSeed.length; i += 1) {
        const l = layersSeed[i];
        await client.query(
          `INSERT INTO inv_fifo_layers (
             company_id, item_code, warehouse_code, source_obj_type, source_doc_entry, source_line_num,
             posting_date, orig_qty, open_qty, unit_cost_lc, total_remaining_value_lc, is_closed
           ) VALUES ($1, 'FIFO-PG', 'WH-01', 20, $2, 0, $3::date, $4, $4, $5, $6, FALSE)`,
          [companyId, i + 1, l.dt, l.qty, l.unitCost, l.val]
        );
      }
    });

    // 20 salidas concurrentes de 1 unidad cada una:
    // Deben agotar capas 1 (4*1000=4000), 2 (4*1200=4800), 3 (5*1500=7500), 4 (6*2000=12000), y 1 de capa 5 (1*2500=2500)
    // Total consumido = 30,800.0000; Saldo restante = 5 unidades * 2,500 = 12,500.0000
    const outs = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        withPgCompanyTx(pool, { companyId, userId: `fifo-w-${i}` }, async (client) => {
          return consumePgFifoIssue(client, {
            companyId,
            itemCode: 'FIFO-PG',
            warehouseCode: 'WH-01',
            issueObjType: SAP_OBJ_TYPE.DELIVERY_NOTE,
            issueDocEntry: 1000 + i,
            issueLineNum: 0,
            qty: '1.000000',
            postingDateIso: '2026-01-20',
          });
        })
      )
    );

    const totalConsumed = ErpDecimal.sum(outs.map((o) => o.totalCostLc), 4);
    expect(totalConsumed.toFixed(4)).toBe('30800.0000');

    const finalState = await withPgCompanyTx(pool, { companyId, userId: 'gate00-t4' }, async (client) => {
      const s = await client.query<{ on_hand: string; total_value_lc: string }>(
        `SELECT on_hand, total_value_lc FROM inv_item_warehouse_stock WHERE company_id = $1 AND item_code = 'FIFO-PG'`,
        [companyId]
      );
      const negLayers = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM inv_fifo_layers WHERE open_qty < 0 OR total_remaining_value_lc < 0`
      );
      const layerSum = await client.query<{ rem_qty: string; rem_val: string }>(
        `SELECT SUM(open_qty)::text AS rem_qty, SUM(total_remaining_value_lc)::text AS rem_val FROM inv_fifo_layers`
      );
      return {
        stock: s.rows[0],
        negCount: negLayers.rows[0].cnt,
        layerSum: layerSum.rows[0],
      };
    });

    expect(finalState.negCount).toBe('0');
    expect(ErpDecimal.from(finalState.stock.on_hand, 6).toFixed(2)).toBe('5.00');
    expect(ErpDecimal.from(finalState.stock.total_value_lc, 4).toFixed(4)).toBe('12500.0000');
    expect(ErpDecimal.from(finalState.layerSum.rem_val, 4).toFixed(4)).toBe('12500.0000');
  });

  it('5. Test de Cuadre Inventario vs Contabilidad (PostgreSQL): 200 operaciones mixtas con diferencia 0.0000', async () => {
    const companyId = crypto.randomUUID();
    const inv = new InventoryValuationEngine();
    const acc = new TrimonedaAccountingEngine();

    // Secuencia de 200 operaciones mixtas: entradas, salidas, stock negativo temporal + reposición con variación y reversiones FIFO
    await withPgCompanyTx(pool, { companyId, userId: 'gate00-t5' }, async (client) => {
      let jeNum = 1;
      const recordAuditAndGl = async (
        entry: ReturnType<InventoryValuationEngine['postMovement']>,
        direction: 'IN' | 'OUT',
        itemCode: string,
        warehouseCode: string
      ) => {
        const signedVal = ErpDecimal.from(entry.transValueLc, 2);
        const variance = ErpDecimal.from(entry.varianceLc, 2);
        const invAbs = signedVal.abs();
        const varAbs = variance.abs();

        const jeLines: Array<{ accountCode: string; debitLc: string; creditLc: string }> = [];
        if (signedVal.gt(0)) {
          jeLines.push({ accountCode: '114001', debitLc: invAbs.toFixed(2), creditLc: '0.00' });
        } else if (signedVal.lt(0)) {
          jeLines.push({ accountCode: '114001', debitLc: '0.00', creditLc: invAbs.toFixed(2) });
        }
        if (variance.gt(0)) {
          jeLines.push({ accountCode: '519001', debitLc: varAbs.toFixed(2), creditLc: '0.00' });
        } else if (variance.lt(0)) {
          jeLines.push({ accountCode: '519001', debitLc: '0.00', creditLc: varAbs.toFixed(2) });
        }

        // Contrapartida puente clearing (211099 / 511001) para balance exacto
        const netOffset = signedVal.add(variance);
        if (netOffset.gt(0)) {
          jeLines.push({ accountCode: '211099', debitLc: '0.00', creditLc: netOffset.abs().toFixed(2) });
        } else if (netOffset.lt(0)) {
          jeLines.push({ accountCode: '511001', debitLc: netOffset.abs().toFixed(2), creditLc: '0.00' });
        }

        if (jeLines.length >= 2) {
          const je = acc.post({
            companyId,
            postingDateIso: entry.postingDateIso,
            dueDateIso: entry.postingDateIso,
            taxDateIso: entry.postingDateIso,
            localCurrencyDecimals: 2,
            roundingAccountCode: '799000',
            memo: `Inv Sync #${jeNum}`,
            lines: jeLines,
          });
          await insertPgTrimonedaJournalEntry(client, {
            companyId,
            journalNumber: jeNum++,
            docCurrency: 'PYG',
            createdBy: 'gate00-t5',
            entry: je,
          });
        }

        await client.query(
          `INSERT INTO inv_audit_log (
             company_id, item_code, warehouse_code, obj_type, doc_entry, line_num,
             direction, qty, unit_cost_lc, trans_value_lc, variance_lc, cumulative_qty, cumulative_value_lc, posting_date
           ) VALUES ($1, $2, $3, 59, $4, 0, $5, $6, $7, $8, $9, $10, $11, $12::date)`,
          [
            companyId,
            itemCode,
            warehouseCode,
            entry.transSeq,
            direction,
            direction === 'IN' ? entry.inQty : entry.outQty,
            '0',
            entry.transValueLc,
            entry.varianceLc,
            entry.cumulativeQty,
            entry.cumulativeValueLc,
            entry.postingDateIso,
          ]
        );
      };

      const runOp = async (
        p: Parameters<InventoryValuationEngine['postMovement']>[0]
      ) => {
        const entry = inv.postMovement(p);
        await recordAuditAndGl(entry, p.direction, p.itemCode, p.warehouseCode);
        return entry;
      };

      // Provocar stock negativo temporal (permitido) y reposición con variación de costo
      await runOp({
        postingDateIso: '2026-08-01',
        itemCode: 'MIX-1',
        warehouseCode: 'WH-A',
        valuationMethod: 'MOVING_AVERAGE',
        direction: 'IN',
        qty: 5,
        unitCostLc: 1000,
        allowNegativeStock: 'ALLOW',
      });
      await runOp({
        postingDateIso: '2026-08-02',
        itemCode: 'MIX-1',
        warehouseCode: 'WH-A',
        valuationMethod: 'MOVING_AVERAGE',
        direction: 'OUT',
        qty: 8, // Baja a -3
        allowNegativeStock: 'ALLOW',
      });
      await runOp({
        postingDateIso: '2026-08-03',
        itemCode: 'MIX-1',
        warehouseCode: 'WH-A',
        valuationMethod: 'MOVING_AVERAGE',
        direction: 'IN',
        qty: 10,
        unitCostLc: 1200, // Reposición con Price Difference variance
        allowNegativeStock: 'ALLOW',
      });

      // Movimiento FIFO + Cancelación de salida dentro de los 200 movimientos mixtos
      await runOp({
        postingDateIso: '2026-08-06',
        itemCode: 'FIFO-CANC',
        warehouseCode: 'WH-A',
        valuationMethod: 'FIFO',
        direction: 'IN',
        qty: 5,
        unitCostLc: 1500,
      });
      const fifoOut = await runOp({
        postingDateIso: '2026-08-07',
        itemCode: 'FIFO-CANC',
        warehouseCode: 'WH-A',
        valuationMethod: 'FIFO',
        direction: 'OUT',
        qty: 3,
      });
      const cancelRev = inv.reverseFifoConsumption(fifoOut.transSeq, '2026-08-08');
      await recordAuditAndGl(cancelRev, 'IN', 'FIFO-CANC', 'WH-A');

      // Completar hasta 200 movimientos mixtos
      for (let step = 4; step <= 200; step += 1) {
        const isOut = step % 3 === 0;
        await runOp({
          postingDateIso: '2026-08-05',
          itemCode: 'MIX-1',
          warehouseCode: 'WH-A',
          valuationMethod: 'MOVING_AVERAGE',
          direction: isOut ? 'OUT' : 'IN',
          qty: isOut ? 2 : 3,
          unitCostLc: isOut ? undefined : 1100 + (step % 7) * 50,
          allowNegativeStock: 'ALLOW',
        });
      }

      const reconciliation = await client.query<{
        inv_sum: string;
        gl_balance: string;
        diff: string;
      }>(
        `WITH inv AS (
           SELECT COALESCE(SUM(trans_value_lc), 0)::NUMERIC(19,4) AS total FROM inv_audit_log
         ),
         gl AS (
           SELECT COALESCE(SUM(debit_lc - credit_lc), 0)::NUMERIC(19,4) AS total
           FROM fin_journal_entry_lines WHERE account_code = '114001'
         )
         SELECT inv.total::text AS inv_sum, gl.total::text AS gl_balance, (inv.total - gl.total)::text AS diff
         FROM inv, gl`
      );
      expect(reconciliation.rows[0].inv_sum).toBe(reconciliation.rows[0].gl_balance);
      expect(reconciliation.rows[0].diff).toBe('0.0000');
    });
  }, 30_000);

  it('6. Test de Rollback por TransactionNotification errorCode=5001 en PostgreSQL: cero persistencia parcial', async () => {
    const companyId = crypto.randomUUID();
    const hooks = new ExtensibilityHookEngine();
    hooks.registerTransactionNotification(() => ({
      errorCode: 5001,
      errorMessage: 'Bloqueo TransactionNotification #5001',
    }));

    await withPgCompanyTx(pool, { companyId, userId: 'gate00-t6' }, async (client) => {
      await client.query(
        `INSERT INTO adm_document_series (
           company_id, obj_type, doc_type, series_code, prefix, fiscal_year, first_num, next_num, last_num
         ) VALUES ($1, 15, 'DN', 'D01', 'REM-', 2026, 1, 1, 99999)`,
        [companyId]
      );
      await client.query(
        `INSERT INTO inv_item_warehouse_stock (
           company_id, item_code, warehouse_code, valuation_method, on_hand, total_value_lc
         ) VALUES ($1, 'SKU-RB', 'WH-01', 'MOVING_AVERAGE', 10.000000, 100000.0000)`,
        [companyId]
      );
    });

    await expect(
      withPgCompanyTx(pool, { companyId, userId: 'gate00-t6' }, async (client) => {
        const { seriesId, allocatedNum } = await allocatePgDocumentNumber(client, {
          companyId,
          objType: SAP_OBJ_TYPE.DELIVERY_NOTE,
          docType: 'DN',
          seriesCode: 'D01',
          fiscalYear: 2026,
        });
        const docRes = await client.query<{ doc_entry: string }>(
          `INSERT INTO mkt_documents (
             company_id, obj_type, series_id, doc_num, bp_code, bp_name,
             posting_date, due_date, tax_date, doc_total_lc, created_by
           ) VALUES ($1, 15, $2, $3, 'C-1', 'Cli', '2026-09-01', '2026-09-01', '2026-09-01', 50000, 'gate00-t6')
           RETURNING doc_entry`,
          [companyId, seriesId, allocatedNum]
        );
        await client.query(
          `UPDATE inv_item_warehouse_stock SET on_hand = on_hand - 5, total_value_lc = total_value_lc - 50000 WHERE item_code = 'SKU-RB'`
        );
        const acc = new TrimonedaAccountingEngine();
        const je = acc.post({
          companyId,
          postingDateIso: '2026-09-01',
          dueDateIso: '2026-09-01',
          taxDateIso: '2026-09-01',
          memo: 'COGS pendiente',
          lines: [
            { accountCode: '511001', debitLc: 50000, creditLc: 0 },
            { accountCode: '114001', debitLc: 0, creditLc: 50000 },
          ],
        });
        await insertPgTrimonedaJournalEntry(client, {
          companyId,
          journalNumber: 1,
          docCurrency: 'PYG',
          createdBy: 'gate00-t6',
          baseObjType: SAP_OBJ_TYPE.DELIVERY_NOTE,
          baseDocEntry: Number(docRes.rows[0].doc_entry),
          entry: je,
        });

        // Hook síncrono BEFORE COMMIT aborta con errorCode=5001 -> dispara ROLLBACK total
        hooks.runTransactionNotification({
          companyId,
          objType: SAP_OBJ_TYPE.DELIVERY_NOTE,
          transactionType: 'A',
          entityKey: docRes.rows[0].doc_entry,
          entityPayload: {},
          userId: 'gate00-t6',
        });
      })
    ).rejects.toThrow(/errorCode=5001/);

    const afterRollback = await withPgCompanyTx(pool, { companyId, userId: 'gate00-t6' }, async (client) => {
      const series = await client.query<{ next_num: string }>(`SELECT next_num FROM adm_document_series`);
      const docs = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM mkt_documents`);
      const stock = await client.query<{ on_hand: string }>(`SELECT on_hand FROM inv_item_warehouse_stock`);
      const jes = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM fin_journal_entries`);
      return {
        nextNum: series.rows[0].next_num,
        docsCount: docs.rows[0].cnt,
        onHand: stock.rows[0].on_hand,
        jeCount: jes.rows[0].cnt,
      };
    });

    expect(afterRollback.nextNum).toBe('1');
    expect(afterRollback.docsCount).toBe('0');
    expect(ErpDecimal.from(afterRollback.onHand, 6).toFixed(2)).toBe('10.00');
    expect(afterRollback.jeCount).toBe('0');
  });

  it('7. Test de Aislamiento RLS (PostgreSQL FORCE ROW LEVEL SECURITY + erp_app_user): 0 filas cruzadas', async () => {
    const company1 = crypto.randomUUID();
    const company2 = crypto.randomUUID();

    // Insertar datos sensibles en Empresa 2
    await withPgCompanyTx(pool, { companyId: company2, userId: 'usr-co2' }, async (client) => {
      await client.query(
        `INSERT INTO adm_company_settings (company_id, legal_name) VALUES ($1, 'Empresa Dos S.A.')`,
        [company2]
      );
      await client.query(
        `INSERT INTO mkt_documents (
           company_id, obj_type, doc_num, bp_code, bp_name, posting_date, due_date, tax_date, doc_total_lc, created_by
         ) VALUES ($1, 13, 1, 'BP2', 'Cliente Secreto Co2', '2026-09-01', '2026-09-01', '2026-09-01', 990000, 'usr-co2')`,
        [company2]
      );
      await client.query(
        `INSERT INTO sys_outbox_events (company_id, aggregate_type, aggregate_id, event_type, payload)
         VALUES ($1, 'INVOICE', '1', 'CREATED', '{"secret":true}'::jsonb)`,
        [company2]
      );
    });

    // Consultar como Empresa 1 vía rol erp_app_user -> debe ver 0 filas de Empresa 2 incluso sin WHERE company_id
    const visibleToCo1 = await withPgCompanyTx(pool, { companyId: company1, userId: 'usr-co1' }, async (client) => {
      const settings = await client.query(`SELECT * FROM adm_company_settings WHERE company_id = $1`, [company2]);
      const docs = await client.query(`SELECT * FROM mkt_documents WHERE company_id = $1`, [company2]);
      const outbox = await client.query(`SELECT * FROM sys_outbox_events WHERE company_id = $1`, [company2]);
      return {
        settings: settings.rows.length,
        docs: docs.rows.length,
        outbox: outbox.rows.length,
      };
    });

    expect(visibleToCo1.settings).toBe(0);
    expect(visibleToCo1.docs).toBe(0);
    expect(visibleToCo1.outbox).toBe(0);
  });

  it('8. Test de Aprobaciones Multi-Etapa en PostgreSQL: quórum 2/3 -> 1/1 sin stock/GL hasta aprobación total', async () => {
    const companyId = crypto.randomUUID();

    const { draftEntry, requestId } = await withPgCompanyTx(
      pool,
      { companyId, userId: 'originator-1' },
      async (client) => {
        const s1 = await client.query<{ stage_id: string }>(
          `INSERT INTO apr_stages (company_id, stage_order, name, required_approvals, required_rejections)
           VALUES ($1, 1, 'Gerencia Área (2/3)', 2, 1) RETURNING stage_id`,
          [companyId]
        );
        const s2 = await client.query<{ stage_id: string }>(
          `INSERT INTO apr_stages (company_id, stage_order, name, required_approvals, required_rejections)
           VALUES ($1, 2, 'Dirección Financiera (1/1)', 1, 1) RETURNING stage_id`,
          [companyId]
        );
        for (const auth of ['mgr-a', 'mgr-b', 'mgr-c']) {
          await client.query(
            `INSERT INTO apr_stage_authorizers (stage_id, company_id, authorizer_user_id) VALUES ($1, $2, $3)`,
            [s1.rows[0].stage_id, companyId, auth]
          );
        }
        await client.query(
          `INSERT INTO apr_stage_authorizers (stage_id, company_id, authorizer_user_id) VALUES ($1, $2, 'cfo-1')`,
          [s2.rows[0].stage_id, companyId]
        );
        const tpl = await client.query<{ template_id: string }>(
          `INSERT INTO apr_templates (company_id, name, obj_type, condition_expr)
           VALUES ($1, 'OC Alto Valor', 22, 'total > 5000000') RETURNING template_id`,
          [companyId]
        );
        await client.query(
          `INSERT INTO apr_template_stages (template_id, stage_id, company_id, stage_order)
           VALUES ($1, $2, $4, 1), ($1, $3, $4, 2)`,
          [tpl.rows[0].template_id, s1.rows[0].stage_id, s2.rows[0].stage_id, companyId]
        );

        const draft = await client.query<{ draft_entry: string }>(
          `INSERT INTO mkt_drafts (company_id, target_obj_type, doc_status, originator_user_id, payload)
           VALUES ($1, 18, 'PENDING_APPROVAL', 'originator-1', '{"bpCode":"P01","totalLc":"6000000"}'::jsonb)
           RETURNING draft_entry`,
          [companyId]
        );
        const req = await client.query<{ request_id: string }>(
          `INSERT INTO apr_requests (company_id, template_id, obj_type, draft_doc_entry, requester_user_id, current_stage_order, status)
           VALUES ($1, $2, 18, $3, 'originator-1', 1, 'PENDING') RETURNING request_id`,
          [companyId, tpl.rows[0].template_id, draft.rows[0].draft_entry]
        );
        return {
          draftEntry: Number(draft.rows[0].draft_entry),
          requestId: req.rows[0].request_id,
        };
      }
    );

    const processVote = async (userId: string) =>
      withPgCompanyTx(pool, { companyId, userId }, async (client) => {
        const r = await client.query<{
          template_id: string;
          current_stage_order: number;
          status: string;
          decisions: Array<{ stageOrder: number; userId: string; decision: string }>;
        }>(
          `SELECT template_id, current_stage_order, status, decisions
           FROM apr_requests WHERE request_id = $1 FOR UPDATE`,
          [requestId]
        );
        const cur = r.rows[0];
        const stageInfo = await client.query<{ stage_id: string; required_approvals: number }>(
          `SELECT s.stage_id, s.required_approvals
           FROM apr_template_stages ts
           JOIN apr_stages s ON s.stage_id = ts.stage_id
           WHERE ts.template_id = $1 AND ts.stage_order = $2`,
          [cur.template_id, cur.current_stage_order]
        );
        const authCheck = await client.query(
          `SELECT 1 FROM apr_stage_authorizers WHERE stage_id = $1 AND authorizer_user_id = $2`,
          [stageInfo.rows[0].stage_id, userId]
        );
        if (authCheck.rows.length === 0) {
          throw new Error(`Usuario ${userId} no autorizado`);
        }

        const nextDecisions = [
          ...cur.decisions,
          { stageOrder: cur.current_stage_order, userId, decision: 'APPROVE' },
        ];
        const stageApprovals = nextDecisions.filter(
          (d) => d.stageOrder === cur.current_stage_order && d.decision === 'APPROVE'
        ).length;

        let nextStageOrder = cur.current_stage_order;
        let nextStatus = cur.status;
        if (stageApprovals >= stageInfo.rows[0].required_approvals) {
          const nextStage = await client.query<{ stage_order: number }>(
            `SELECT stage_order FROM apr_template_stages WHERE template_id = $1 AND stage_order > $2 ORDER BY stage_order ASC LIMIT 1`,
            [cur.template_id, cur.current_stage_order]
          );
          if (nextStage.rows.length > 0) {
            nextStageOrder = nextStage.rows[0].stage_order;
          } else {
            nextStatus = 'APPROVED';
          }
        }

        await client.query(
          `UPDATE apr_requests
           SET current_stage_order = $2, status = $3, decisions = $4::jsonb, updated_at = NOW()
           WHERE request_id = $1`,
          [requestId, nextStageOrder, nextStatus, JSON.stringify(nextDecisions)]
        );

        if (nextStatus === 'APPROVED') {
          await client.query(
            `UPDATE mkt_drafts SET doc_status = 'APPROVED', updated_at = NOW() WHERE draft_entry = $1`,
            [draftEntry]
          );
          const doc = await client.query<{ doc_entry: string }>(
            `INSERT INTO mkt_documents (
               company_id, obj_type, doc_num, bp_code, bp_name,
               posting_date, due_date, tax_date, doc_total_lc, created_by
             ) VALUES ($1, 18, 1, 'P01', 'Proveedor Aprobado', '2026-09-10', '2026-10-10', '2026-09-10', 6000000, 'originator-1')
             RETURNING doc_entry`,
            [companyId]
          );
          const acc = new TrimonedaAccountingEngine();
          const je = acc.post({
            companyId,
            postingDateIso: '2026-09-10',
            dueDateIso: '2026-10-10',
            taxDateIso: '2026-09-10',
            memo: 'Factura aprobada 2/3 -> 1/1',
            lines: [
              { accountCode: '114001', debitLc: 6000000, creditLc: 0 },
              { accountCode: '211001', isControlAccount: true, bpCode: 'P01', debitLc: 0, creditLc: 6000000 },
            ],
          });
          await insertPgTrimonedaJournalEntry(client, {
            companyId,
            journalNumber: 1,
            docCurrency: 'PYG',
            createdBy: userId,
            baseObjType: 18,
            baseDocEntry: Number(doc.rows[0].doc_entry),
            entry: je,
          });
        }

        return { status: nextStatus, currentStageOrder: nextStageOrder };
      });

    // Voto 1 de Etapa 1 (1/2 aprobaciones requeridas) -> continúa en Etapa 1, cero contabilidad
    const v1 = await processVote('mgr-a');
    expect(v1).toEqual({ status: 'PENDING', currentStageOrder: 1 });

    // Voto 2 de Etapa 1 (quórum 2/3 alcanzado) -> avanza a Etapa 2, sigue cero contabilidad
    const v2 = await processVote('mgr-b');
    expect(v2).toEqual({ status: 'PENDING', currentStageOrder: 2 });

    const beforeFinalApproval = await withPgCompanyTx(pool, { companyId, userId: 'originator-1' }, async (client) => {
      const docs = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM mkt_documents`);
      const jes = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM fin_journal_entries`);
      return { docs: docs.rows[0].cnt, jes: jes.rows[0].cnt };
    });
    expect(beforeFinalApproval).toEqual({ docs: '0', jes: '0' });

    // Voto Etapa 2 (1/1) -> aprobación total y emisión contable/documental atómica
    const v3 = await processVote('cfo-1');
    expect(v3).toEqual({ status: 'APPROVED', currentStageOrder: 2 });

    const afterFinalApproval = await withPgCompanyTx(pool, { companyId, userId: 'originator-1' }, async (client) => {
      const docs = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM mkt_documents`);
      const jes = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM fin_journal_entries`);
      return { docs: docs.rows[0].cnt, jes: jes.rows[0].cnt };
    });
    expect(afterFinalApproval).toEqual({ docs: '1', jes: '1' });
  });
});
