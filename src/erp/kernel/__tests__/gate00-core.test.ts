import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DataOwnershipAndApprovalEngine,
  DocumentSequenceService,
  ErpDecimal,
  ErpHttpProblemError,
  ExtensibilityHookEngine,
  IdempotencyService,
  InMemoryErpDriver,
  InventoryValuationEngine,
  MarketingDocumentEngine,
  PostingSubperiodValidator,
  SAP_OBJ_TYPE,
  TrimonedaAccountingEngine,
  compileODataAstToParameterizedSql,
  evaluateODataAst,
  parseODataQuery,
  createSittoErpKernel,
} from '@/erp/kernel';
import {
  ERP_16_MODULES_TREE,
  findErpRouteNode,
  flattenErpSearchIndex,
} from '@/erp/navigation/erp-sidebar-tree';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';

describe('Gate 00 — Core Architecture, 7 Motores, DB Domains/RLS & Paridad Sidebar 16 Módulos', () => {
  it('verifica esquema SQL PostgreSQL 16+ (7 dominios NUMERIC, triggers contables y RLS)', () => {
    const sqlPath = path.resolve(process.cwd(), 'prisma/erp_core_gate00.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    for (const domain of [
      'CREATE DOMAIN erp_amount AS NUMERIC(19, 4)',
      'CREATE DOMAIN erp_price AS NUMERIC(19, 6)',
      'CREATE DOMAIN erp_qty AS NUMERIC(19, 6)',
      'CREATE DOMAIN erp_rate AS NUMERIC(19, 8)',
      'CREATE DOMAIN erp_percent AS NUMERIC(9, 6)',
      'CREATE DOMAIN erp_currency AS CHAR(3)',
      'CREATE DOMAIN erp_code AS VARCHAR(50)',
    ]) {
      expect(sql).toContain(domain);
    }

    expect(sql).toContain('trg_fin_journal_entries_immutable');
    expect(sql).toContain('trg_fin_journal_lines_immutable');
    expect(sql).toContain('trg_sys_audit_no_update_delete');
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('FORCE ROW LEVEL SECURITY');
    expect(sql).toContain("current_setting('app.current_company_id', true)");
  });

  it('Gate 00 #1 y #2: 1,000 asientos trimoneda aleatorios cuadrados + inmutabilidad contable y contra-asiento', () => {
    const acc = new TrimonedaAccountingEngine();
    let seed = 42019;
    const nextRand = (max: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed % max) + 1;
    };

    for (let i = 0; i < 1000; i += 1) {
      const a = nextRand(950_000) * 100;
      const b = nextRand(450_000) * 100;
      const total = a + b;
      const je = acc.post({
        companyId: TENANT_A,
        postingDateIso: '2026-04-15',
        dueDateIso: '2026-04-15',
        taxDateIso: '2026-04-15',
        sysRateLcPerSc: '7350',
        roundingAccountCode: '799000',
        memo: `Asiento aleatorio #${i + 1}`,
        lines: [
          { accountCode: '111001', debitLc: a, creditLc: 0 },
          { accountCode: '112001', isControlAccount: true, bpCode: 'C001', debitLc: b, creditLc: 0 },
          { accountCode: '411001', debitLc: 0, creditLc: total },
        ],
      });
      expect(je.totalDebitLc).toBe(je.totalCreditLc);
      expect(je.totalDebitSc).toBe(je.totalCreditSc);
    }

    expect(acc.listEntries(TENANT_A)).toHaveLength(1000);
    expect(() => acc.attemptUnsafeMutation()).toThrow(/Inmutabilidad contable/);

    const reversal = acc.reverse(1, '2026-04-16', 'Reversión auditada');
    expect(reversal.stornoToTransId).toBe(1);
    expect(acc.getEntry(1)?.isReversed).toBe(true);
    expect(() => acc.reverse(1, '2026-04-17')).toThrow(/ya fue revertido/);
  });

  it('Gate 00 #3: 50 asignaciones concurrentes de numeración sin duplicados ni huecos + rollback atómico', async () => {
    const driver = new InMemoryErpDriver();
    await driver.initialize();
    const sequences = new DocumentSequenceService(driver);

    const results = await Promise.all(
      Array.from({ length: 50 }, () => sequences.nextDocumentNumber(TENANT_A, 'SO', 2026))
    );
    const nums = results.map((r) => r.sequenceNumber).sort((a, b) => a - b);
    expect(nums).toEqual(Array.from({ length: 50 }, (_, idx) => idx + 1));

    // Rollback forzado al asignar el #51 -> no debe consumir secuencia ni dejar hueco
    await expect(
      sequences.nextDocumentNumber(TENANT_A, 'SO', 2026, () => {
        throw new Error('ForcedRollback5001');
      })
    ).rejects.toThrow('ForcedRollback5001');

    expect(await sequences.inspectLastNumber(TENANT_A, 'SO', 2026)).toBe(50);

    const nextAfterRollback = await sequences.nextDocumentNumber(TENANT_A, 'SO', 2026);
    expect(nextAfterRollback.sequenceNumber).toBe(51);
  });

  it('Gate 00 #4: 20 salidas concurrentes FIFO sin doble consumo + reversión exacta restaurando capas', async () => {
    const inv = new InventoryValuationEngine();
    inv.postMovement({
      postingDateIso: '2026-03-01',
      itemCode: 'SKU-01',
      warehouseCode: 'ALM-01',
      valuationMethod: 'FIFO',
      direction: 'IN',
      qty: 10,
      unitCostLc: 1000,
    });
    inv.postMovement({
      postingDateIso: '2026-03-02',
      itemCode: 'SKU-01',
      warehouseCode: 'ALM-01',
      valuationMethod: 'FIFO',
      direction: 'IN',
      qty: 20,
      unitCostLc: 1500,
    });

    const outMoves = await Promise.all(
      Array.from({ length: 20 }, () =>
        inv.postMovementWithLock({
          companyId: TENANT_A,
          postingDateIso: '2026-03-10',
          itemCode: 'SKU-01',
          warehouseCode: 'ALM-01',
          valuationMethod: 'FIFO',
          direction: 'OUT',
          qty: 1,
        })
      )
    );

    const totalOutCost = ErpDecimal.sum(
      outMoves.map((m) => ErpDecimal.from(m.transValueLc, 2).abs()),
      2
    );
    // 10 * 1,000 + 10 * 1,500 = 25,000.00
    expect(totalOutCost.toFixed(2)).toBe('25000.00');
    expect(inv.getStockSnapshot('SKU-01', 'ALM-01')?.inStockQty).toBe('10.000000');

    // Revertir primera salida que consumió de capa #1 (valor 1,000) -> capa #1 debe reabrirse
    const revEntry = inv.reverseFifoConsumption(outMoves[0].transSeq, '2026-03-11');
    expect(revEntry.transValueLc).toBe('1000.00');
    const layers = inv.getFifoLayers('SKU-01', 'ALM-01');
    expect(layers[0].isClosed).toBe(false);
    expect(layers[0].openQty).toBe('1.000000');
    expect(inv.verifyInventoryGlReconciliation('SKU-01', 'ALM-01').reconciled).toBe(true);
  });

  it('Gate 00 #5: 200 movimientos mixtos (CPP, FIFO, Standard) con cuadre exacto Kardex = Mayor (0.00)', () => {
    const inv = new InventoryValuationEngine();
    inv.configureStandardCost('STD-1', 'WH-MAIN', 5000);

    for (let i = 0; i < 67; i += 1) {
      inv.postMovement({
        postingDateIso: '2026-05-01',
        itemCode: 'CPP-1',
        warehouseCode: 'WH-MAIN',
        valuationMethod: 'MOVING_AVERAGE',
        direction: i % 3 === 2 ? 'OUT' : 'IN',
        qty: i % 3 === 2 ? 2 : 5,
        unitCostLc: 2000 + i * 17,
      });
      inv.postMovement({
        postingDateIso: '2026-05-01',
        itemCode: 'FIFO-1',
        warehouseCode: 'WH-MAIN',
        valuationMethod: 'FIFO',
        direction: i % 3 === 2 ? 'OUT' : 'IN',
        qty: i % 3 === 2 ? 2 : 5,
        unitCostLc: 3000 + i * 19,
      });
      inv.postMovement({
        postingDateIso: '2026-05-01',
        itemCode: 'STD-1',
        warehouseCode: 'WH-MAIN',
        valuationMethod: 'STANDARD',
        direction: i % 3 === 2 ? 'OUT' : 'IN',
        qty: i % 3 === 2 ? 2 : 5,
        unitCostLc: 4800 + i * 23,
      });
    }

    for (const item of ['CPP-1', 'FIFO-1', 'STD-1']) {
      const rec = inv.verifyInventoryGlReconciliation(item, 'WH-MAIN');
      expect(rec.reconciled).toBe(true);
      expect(rec.differenceLc).toBe('0.00');
    }
  });

  it('Gate 00 #6: rollback atómico total cuando TransactionNotification retorna errorCode=5001', async () => {
    const driver = new InMemoryErpDriver();
    await driver.initialize();
    const seq = new DocumentSequenceService(driver);
    const hooks = new ExtensibilityHookEngine();
    const inv = new InventoryValuationEngine();
    const acc = new TrimonedaAccountingEngine();
    const mkt = new MarketingDocumentEngine(hooks);

    inv.postMovement({
      postingDateIso: '2026-06-01',
      itemCode: 'SKU-A',
      warehouseCode: 'WH-01',
      valuationMethod: 'MOVING_AVERAGE',
      direction: 'IN',
      qty: 10,
      unitCostLc: 100_000,
    });

    const pedido = mkt.createDocument({
      companyId: TENANT_A,
      objType: SAP_OBJ_TYPE.SALES_ORDER,
      docNum: 1,
      userId: 'usr-sales',
      postingDateIso: '2026-06-01',
      dueDateIso: '2026-06-15',
      taxDateIso: '2026-06-01',
      currency: 'PYG',
      exchangeRateLc: 1,
      sysExchangeRateSc: '0.000135',
      bpSnapshot: {
        bpCode: 'C-100',
        bpName: 'Cliente Prueba S.A.',
        bpTaxIdOpt: '80012345-6',
        billToAddress: 'Asunción',
        shipToAddress: 'Central',
      },
      lines: [
        {
          itemCode: 'SKU-A',
          description: 'Producto A',
          quantity: 4,
          unitPrice: 250_000,
          warehouseCode: 'WH-01',
        },
      ],
    });

    hooks.registerTransactionNotification((ctx) => {
      if (ctx.objType === SAP_OBJ_TYPE.DELIVERY_NOTE) {
        return { errorCode: 5001, errorMessage: 'Bloqueo de negocio #5001 en entrega.' };
      }
      return { errorCode: 0, errorMessage: '' };
    });

    await expect(
      mkt.executeAtomicPipeline({
        accountingEngine: acc,
        inventoryEngine: inv,
        work: async () => {
          await seq.nextDocumentNumber(TENANT_A, 'DN', 2026, async ({ sequenceNumber }) => {
            inv.postMovement({
              postingDateIso: '2026-06-02',
              itemCode: 'SKU-A',
              warehouseCode: 'WH-01',
              valuationMethod: 'MOVING_AVERAGE',
              direction: 'OUT',
              qty: 2,
            });
            acc.post({
              companyId: TENANT_A,
              postingDateIso: '2026-06-02',
              dueDateIso: '2026-06-02',
              taxDateIso: '2026-06-02',
              memo: 'COGS Entrega',
              lines: [
                { accountCode: '511001', debitLc: 200_000, creditLc: 0 },
                { accountCode: '114001', debitLc: 0, creditLc: 200_000 },
              ],
            });
            // Falla en TransactionNotification (errorCode=5001)
            mkt.createDocument({
              companyId: TENANT_A,
              objType: SAP_OBJ_TYPE.DELIVERY_NOTE,
              docNum: sequenceNumber,
              userId: 'usr-wh',
              postingDateIso: '2026-06-02',
              dueDateIso: '2026-06-02',
              taxDateIso: '2026-06-02',
              currency: 'PYG',
              exchangeRateLc: 1,
              sysExchangeRateSc: '0.000135',
              bpSnapshot: pedido.bpSnapshot,
              lines: [
                {
                  itemCode: 'SKU-A',
                  description: 'Producto A',
                  quantity: 2,
                  unitPrice: 250_000,
                  warehouseCode: 'WH-01',
                  baseObjType: SAP_OBJ_TYPE.SALES_ORDER,
                  baseDocEntry: pedido.docEntry,
                  baseLineNum: 0,
                },
              ],
            });
          });
        },
      })
    ).rejects.toThrow(/errorCode=5001/);

    // Verificación de rollback atómico 100% en los 4 subsistemas
    expect(await seq.inspectLastNumber(TENANT_A, 'DN', 2026)).toBe(0);
    expect(inv.getStockSnapshot('SKU-A', 'WH-01')?.inStockQty).toBe('10.000000');
    expect(acc.listEntries(TENANT_A)).toHaveLength(0);
    expect(mkt.getDocument(pedido.docEntry)?.lines[0].openQuantity).toBe('4.000000');
    expect(mkt.listDocuments(TENANT_A)).toHaveLength(1);
  });

  it('Gate 00 #7: aislamiento estricto Multi-Empresa (RLS en Outbox, Audit Ledger, Series e Idempotencia)', async () => {
    const driver = new InMemoryErpDriver();
    const kernel = createSittoErpKernel(driver);

    await kernel.outbox.enqueue({
      tenantId: TENANT_A,
      aggregateType: 'JE',
      aggregateId: 'je-1',
      eventType: 'JOURNAL_POSTED',
      payload: { amount: 1000 },
    });
    await kernel.sequences.nextDocumentNumber(TENANT_A, 'PO', 2026);
    await kernel.audit.record({
      tenantId: TENANT_A,
      actorUserId: 'usr-a',
      module: 'ACCOUNTING_INTERNAL',
      entityType: 'JE',
      entityId: 'je-1',
      action: 'POST',
    });

    expect(await kernel.outbox.listPending(TENANT_B)).toHaveLength(0);
    expect(await kernel.sequences.inspectLastNumber(TENANT_B, 'PO', 2026)).toBe(0);
    expect(
      await driver.collection('audit_ledger').listByTenant(TENANT_B)
    ).toHaveLength(0);
  });

  it('Gate 00 #8: quórum 2/3->1/1, Idempotencia 24h, OData AST sin SQLi, UDT/UDO, FMS y Subperíodos puros', async () => {
    // 1. Aprobación Multi-Etapa 2/3 -> 1/1
    const approvals = new DataOwnershipAndApprovalEngine();
    let req = approvals.createApprovalRequest({
      requestId: 'apr-77',
      targetObjType: SAP_OBJ_TYPE.PURCHASE_ORDER,
      originatorUserId: 'usr-req',
      stages: [
        {
          stageOrder: 1,
          stageName: 'Gerencia Compras',
          requiredApprovals: 2,
          requiredRejections: 1,
          authorizerUserIds: ['mgr-1', 'mgr-2', 'mgr-3'],
        },
        {
          stageOrder: 2,
          stageName: 'Dirección Financiera',
          requiredApprovals: 1,
          requiredRejections: 1,
          authorizerUserIds: ['cfo-1'],
        },
      ],
    });
    req = approvals.recordApprovalDecision(req, { userId: 'mgr-1', decision: 'APPROVE' });
    expect(req.status).toBe('PENDING');
    req = approvals.recordApprovalDecision(req, { userId: 'mgr-2', decision: 'APPROVE' });
    expect(req.currentStageOrder).toBe(2);
    req = approvals.recordApprovalDecision(req, { userId: 'cfo-1', decision: 'APPROVE' });
    expect(req.status).toBe('APPROVED');

    // 2. Idempotencia + RFC 7807 Conflicto 409
    const driver = new InMemoryErpDriver();
    const idem = new IdempotencyService(driver);
    let sideEffects = 0;
    const first = await idem.execute({
      tenantId: TENANT_A,
      idempotencyKey: 'key-abc-001',
      method: 'POST',
      path: '/api/v1/odata',
      payload: { amount: 50000 },
      work: async () => {
        sideEffects += 1;
        return { status: 201, body: { created: sideEffects } };
      },
    });
    const replay = await idem.execute({
      tenantId: TENANT_A,
      idempotencyKey: 'key-abc-001',
      method: 'POST',
      path: '/api/v1/odata',
      payload: { amount: 50000 },
      work: async () => {
        sideEffects += 1;
        return { status: 201, body: { created: sideEffects } };
      },
    });
    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);
    expect(sideEffects).toBe(1);

    await expect(
      idem.execute({
        tenantId: TENANT_A,
        idempotencyKey: 'key-abc-001',
        method: 'POST',
        path: '/api/v1/odata',
        payload: { amount: 99999 },
        work: async () => ({ status: 201, body: {} }),
      })
    ).rejects.toBeInstanceOf(ErpHttpProblemError);

    // 3. OData v4 AST seguro & rechazo SQLi
    const parsed = parseODataQuery(
      {
        $select: 'docNum,docStatus,totalAmountLc',
        $filter: "(docStatus eq 'OPEN' and totalAmountLc gt 1000) or contains(name, 'Sitto')",
        $orderby: 'docNum desc',
        $top: '25',
      },
      { allowedFields: ['docNum', 'docStatus', 'totalAmountLc', 'name'] }
    );
    expect(parsed.filter).not.toBeNull();
    expect(
      evaluateODataAst(parsed.filter!, { docStatus: 'OPEN', totalAmountLc: 5000, name: 'Otro' })
    ).toBe(true);
    const compiled = compileODataAstToParameterizedSql(parsed.filter!, {
      docStatus: 'doc_status',
      totalAmountLc: 'total_amount_lc',
      name: 'legal_name',
    });
    expect(compiled.sql).toBe('((doc_status = $1 AND total_amount_lc > $2) OR legal_name ILIKE $3)');
    expect(compiled.params).toEqual(['OPEN', 1000, '%Sitto%']);

    expect(() =>
      parseODataQuery(
        { $filter: "docStatus eq 'OPEN'; DROP TABLE fin_journal_entries;--" },
        { allowedFields: ['docStatus'] }
      )
    ).toThrow(ErpHttpProblemError);

    expect(() =>
      parseODataQuery(
        { $expand: 'a/b/c' },
        { allowedFields: ['docNum'], maxExpandDepth: 2 }
      )
    ).toThrow(ErpHttpProblemError);

    // 4. UDT / UDO / Formatted Search + Subperíodos puros
    const ext = new ExtensibilityHookEngine();
    ext.registerUdt({
      tableName: '@S_RUTA',
      description: 'Hoja de Ruta',
      tableType: 'DOCUMENT',
      fields: [{ fieldName: 'U_Chofer', description: 'Chofer', dataType: 'ALPHANUMERIC', isMandatory: true }],
    });
    ext.registerUdt({
      tableName: '@S_RUTA_DET',
      description: 'Detalle Hoja Ruta',
      tableType: 'DOCUMENT_LINES',
      fields: [],
    });
    ext.registerUdo({
      udoCode: 'S_HOJA_RUTA',
      name: 'Hoja de Ruta',
      udoType: 'DOCUMENT',
      headerTable: '@S_RUTA',
      childTables: ['@S_RUTA_DET'],
      enableCancel: true,
    });
    ext.registerFormattedSearch({
      targetObjType: SAP_OBJ_TYPE.SALES_ORDER,
      targetField: 'U_Recargo',
      triggerMode: 'ON_CHANGE',
      evaluator: ({ currentValues }) => Number(currentValues.qty ?? 0) * 500,
    });
    expect(
      ext.evaluateFormattedSearch({
        companyId: TENANT_A,
        targetObjType: SAP_OBJ_TYPE.SALES_ORDER,
        targetField: 'U_Recargo',
        currentValues: { qty: 4 },
      })
    ).toBe(2000);

    const subperiods = new PostingSubperiodValidator();
    subperiods.registerSubperiod({
      companyId: TENANT_A,
      periodCode: '2026-01',
      dateFromIso: '2026-01-01',
      dateToIso: '2026-01-31',
      status: 'UNLOCKED_EXCEPT_SALES',
    });
    subperiods.registerSubperiod({
      companyId: TENANT_A,
      periodCode: '2026-02',
      dateFromIso: '2026-02-01',
      dateToIso: '2026-02-28',
      status: 'CLOSING_PERIOD',
    });
    const mktWithPeriod = new MarketingDocumentEngine(ext, subperiods);
    expect(() =>
      mktWithPeriod.createDocument({
        companyId: TENANT_A,
        objType: SAP_OBJ_TYPE.AR_INVOICE,
        docNum: 10,
        userId: 'u1',
        postingDateIso: '2026-01-15',
        dueDateIso: '2026-01-30',
        taxDateIso: '2026-01-15',
        currency: 'PYG',
        exchangeRateLc: 1,
        sysExchangeRateSc: '0.000135',
        bpSnapshot: {
          bpCode: 'C1',
          bpName: 'Cli',
          bpTaxIdOpt: '800',
          billToAddress: 'Asunción',
          shipToAddress: 'Asunción',
        },
        lines: [{ itemCode: 'I1', description: 'D', quantity: 1, unitPrice: 1000 }],
      })
    ).toThrow(/UNLOCKED_EXCEPT_SALES/);

    const closingAcc = new TrimonedaAccountingEngine(subperiods);
    const closingJe = closingAcc.post({
      companyId: TENANT_A,
      postingDateIso: '2026-02-28',
      dueDateIso: '2026-02-28',
      taxDateIso: '2026-02-28',
      isClosingAdjustment: true,
      memo: 'Cierre Febrero',
      lines: [
        { accountCode: '6110', debitLc: 10000, creditLc: 0 },
        { accountCode: '3110', debitLc: 0, creditLc: 10000 },
      ],
    });
    expect(closingJe.transId).toBe(1);
  });

  it('Paridad Exacta Sidebar: 16 módulos raíz y rutas individuales sin compresión ni Workspaces', () => {
    expect(ERP_16_MODULES_TREE).toHaveLength(16);
    const flat = flattenErpSearchIndex();
    const leafRoutes = flat.filter((f) => f.path.split('/').length >= 4);
    expect(leafRoutes.length).toBeGreaterThanOrEqual(105);

    const uniquePaths = new Set(leafRoutes.map((r) => r.path));
    expect(uniquePaths.size).toBe(leafRoutes.length);

    for (const mod of ERP_16_MODULES_TREE) {
      expect(mod.label).not.toMatch(/01·07|03–06|08–12|13–16|Workspaces|Wallet|OKR|Monitor 360/i);
      expect(findErpRouteNode(mod.path)?.isModuleIndex).toBe(true);
    }

    const jeNode = findErpRouteNode('/erp/finance/journal-entries');
    expect(jeNode?.isModuleIndex).toBe(false);
    expect(jeNode?.module.label).toBe('02. Finanzas');
    expect(jeNode?.submodule.label).toBe('Asiento contable');

    const aiNode = findErpRouteNode('/erp/reports/ai-copilot');
    expect(aiNode?.module.label).toBe('16. Informes, BI & IA');
    expect(aiNode?.submodule.targetSprint).toBe('S16');
  });
});
