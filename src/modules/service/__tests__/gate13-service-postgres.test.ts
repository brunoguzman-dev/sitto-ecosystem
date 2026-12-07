import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod13ServicePgService } from '../mod13-postgres.service';
import { Mod13ApiError } from '../mod13-shared';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let svc: Mod13ServicePgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  svc = new Mod13ServicePgService(pool);
  await svc.ensureMod13SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedServiceCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `G13-${label}-${runTag}`,
    legalName: `Service Gate 13 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    enableBudget: false,
    budgetDeviationAction: 'WARN',
    isMultiBranchEnabled: false,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: c.companyId,
    userId: c.adminUserId,
    branchId: c.mainBranchId,
  };
  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-11-19', '7550');
  await svc.ensureCompanyServiceBootstrapped(ctx);
  return { ...c, ctx };
}

async function seedBpAndItems(
  ctx: Mod02Context,
  partners: Array<{ bpCode: string; bpName: string; bpType?: 'CUSTOMER' | 'VENDOR' }>,
  items: Array<{
    itemCode: string;
    name: string;
    trackingMethod?: string;
    itemGroupId?: number;
    warrantyTemplateCode?: string | null;
    unitPricePyg?: string;
    avgCostPyg?: string;
  }>
) {
  await withMod02CompanyTx(pool, ctx, async (client) => {
    const arRes = await client.query(
      `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.02.001' LIMIT 1`,
      [ctx.companyId]
    );
    const apRes = await client.query(
      `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '2.1.01.001' LIMIT 1`,
      [ctx.companyId]
    );
    const arId = arRes.rows[0]?.account_id ? Number(arRes.rows[0].account_id) : null;
    const apId = apRes.rows[0]?.account_id ? Number(apRes.rows[0].account_id) : null;

    for (const p of partners) {
      const bType = p.bpType ?? 'CUSTOMER';
      await client.query(
        `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id)
         VALUES ($1, $2, $3, $4, 'PYG', $5)
         ON CONFLICT (company_id, bp_code) DO UPDATE SET bp_name = EXCLUDED.bp_name`,
        [ctx.companyId, p.bpCode, p.bpName, bType, bType === 'VENDOR' ? apId : arId]
      );
    }

    for (const it of items) {
      await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
           qty_on_hand, avg_cost_pyg, tracking_method, item_group_id, item_group_code, warranty_template_code
         ) VALUES ($1, $2, $3, 'UN', $4, 0, 50, $5, $6, $7, $8, $9)
         ON CONFLICT (company_id, item_code) DO UPDATE SET
           tracking_method = EXCLUDED.tracking_method,
           item_group_id = EXCLUDED.item_group_id,
           warranty_template_code = EXCLUDED.warranty_template_code`,
        [
          ctx.companyId,
          it.itemCode,
          it.name,
          it.unitPricePyg ?? '1000',
          it.avgCostPyg ?? '500',
          it.trackingMethod ?? 'NONE',
          it.itemGroupId ?? 1,
          `GRP-${it.itemGroupId ?? 1}`,
          it.warrantyTemplateCode ?? null,
        ]
      );
    }
  });
}

describe('Gate 12/13 — Módulo 13 Servicio Postventa, Contratos SLA y Soporte de Campo (PostgreSQL 17 + FORCE RLS)', () => {
  it('Test 1: Tarjeta de Equipo (176) + Garantía automática (190) desde Entrega (15), Devolución (16) y Swap', async () => {
    const { ctx } = await seedServiceCompany('T1');
    await seedBpAndItems(
      ctx,
      [{ bpCode: 'C-IND-01', bpName: 'Cliente Industrial Norte S.A.' }],
      [
        {
          itemCode: 'EQ-COMP-100',
          name: 'Compresor Industrial Rotary 50HP',
          trackingMethod: 'SERIAL',
          warrantyTemplateCode: 'GARANTIA-12M',
        },
      ]
    );

    const delivered = await svc.processSerializedDeliveryOrReturn(ctx, {
      docObjType: 15,
      docEntry: 15001,
      postingDate: '2026-05-15',
      bpCode: 'C-IND-01',
      itemCode: 'EQ-COMP-100',
      serialNumbers: ['SN-9901', 'SN-9902'],
      warrantyTemplateCode: 'GARANTIA-12M',
    });

    expect(delivered.equipmentCards).toHaveLength(2);
    expect(delivered.contractsAffected).toHaveLength(2);

    const eq1 = delivered.equipmentCards[0];
    expect(eq1.status).toBe('ACTIVE');
    expect(eq1.internal_serial_num).toBe('SN-9901');
    expect(eq1.warranty_start_date).toBe('2026-05-15');
    expect(eq1.warranty_end_date).toBe('2027-05-15');

    const warrantyContractId = Number(eq1.warranty_contract_id);
    const contracts = await svc.listContracts(ctx, { bpCode: 'C-IND-01' });
    const c1 = contracts.find((c) => Number(c.contract_id) === warrantyContractId)!;
    expect(c1.status).toBe('APPROVED');
    expect(c1.contract_type).toBe('SERIAL_NUMBER');
    expect(c1.end_date).toBe('2027-05-15');

    // Swap garantía SN-9902 -> SN-NEW-9902 preservando end_date = 2027-05-15
    const eqNew = await svc.createOrUpdateEquipmentCard(ctx, {
      cardType: 'SALES',
      itemCode: 'EQ-COMP-100',
      internalSerialNum: 'SN-NEW-9902',
      bpCode: 'C-IND-01',
    });
    const eq2 = delivered.equipmentCards[1];
    const swapped = await svc.transferWarrantyCoverage(ctx, {
      contractId: Number(eq2.warranty_contract_id),
      oldEquipmentId: Number(eq2.equipment_id),
      newEquipmentId: Number(eqNew.equipment_id),
      swapDate: '2026-06-01',
    });
    expect(swapped.oldEquipment.status).toBe('RETURNED');
    expect(swapped.newEquipment.warranty_end_date).toBe('2027-05-15');

    // Devolución (16) sobre SN-9901 -> RETURNED + Termina contrato de garantía
    const returned = await svc.processSerializedDeliveryOrReturn(ctx, {
      docObjType: 16,
      docEntry: 16001,
      postingDate: '2026-06-10',
      bpCode: 'C-IND-01',
      itemCode: 'EQ-COMP-100',
      serialNumbers: ['SN-9901'],
    });
    expect(returned.equipmentCards[0].status).toBe('RETURNED');
    expect(returned.contractsAffected[0].status).toBe('TERMINATED');
  });

  it('Test 2: Precedencia de Resolución de Contratos (SERIAL_NUMBER > ITEM_GROUP > CUSTOMER) + Alerta ON_HOLD', async () => {
    const { ctx } = await seedServiceCompany('T2');
    await seedBpAndItems(
      ctx,
      [
        { bpCode: 'C-PREC-01', bpName: 'Grupo Industrial Precedencia S.A.' },
        { bpCode: 'C-HOLD-01', bpName: 'Cliente Moroso Retenido S.R.L.' },
      ],
      [
        { itemCode: 'BOMBA-G77', name: 'Bomba Grupo 77', itemGroupId: 77 },
        { itemCode: 'TAB-G99', name: 'Tablero Grupo 99', itemGroupId: 99 },
      ]
    );

    const eq100 = await svc.createOrUpdateEquipmentCard(ctx, {
      cardType: 'SALES',
      itemCode: 'BOMBA-G77',
      internalSerialNum: 'SN-100',
      bpCode: 'C-PREC-01',
    });

    const cCustomer = await svc.createOrUpdateContract(ctx, {
      contractType: 'CUSTOMER',
      status: 'APPROVED',
      bpCode: 'C-PREC-01',
      description: 'Marco Cliente',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
    const cGroup = await svc.createOrUpdateContract(ctx, {
      contractType: 'ITEM_GROUP',
      status: 'APPROVED',
      bpCode: 'C-PREC-01',
      description: 'Grupo 77',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      lines: [{ itemGroupId: 77, itemGroupCode: 'GRP-77' }],
    });
    const cSerial = await svc.createOrUpdateContract(ctx, {
      contractType: 'SERIAL_NUMBER',
      status: 'APPROVED',
      bpCode: 'C-PREC-01',
      description: 'Serie SN-100',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      lines: [{ equipmentId: Number(eq100.equipment_id) }],
    });

    const resSerial = await svc.resolveServiceContract(ctx, {
      bpCode: 'C-PREC-01',
      equipmentId: Number(eq100.equipment_id),
      targetDate: '2026-11-20',
    });
    expect(resSerial.matchedScope).toBe('SERIAL_NUMBER');
    expect(Number(resSerial.contract!.contract_id)).toBe(Number(cSerial.contract_id));

    const resGroup = await svc.resolveServiceContract(ctx, {
      bpCode: 'C-PREC-01',
      itemCode: 'BOMBA-G77',
      targetDate: '2026-11-20',
    });
    expect(resGroup.matchedScope).toBe('ITEM_GROUP');
    expect(Number(resGroup.contract!.contract_id)).toBe(Number(cGroup.contract_id));

    const resCust = await svc.resolveServiceContract(ctx, {
      bpCode: 'C-PREC-01',
      itemCode: 'TAB-G99',
      targetDate: '2026-11-20',
    });
    expect(resCust.matchedScope).toBe('CUSTOMER');
    expect(Number(resCust.contract!.contract_id)).toBe(Number(cCustomer.contract_id));

    // Edge Case #4: Contrato ON_HOLD -> no se aplica automáticamente y emite advertencia
    await svc.createOrUpdateContract(ctx, {
      contractType: 'CUSTOMER',
      status: 'ON_HOLD',
      bpCode: 'C-HOLD-01',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
    const resHold = await svc.resolveServiceContract(ctx, {
      bpCode: 'C-HOLD-01',
      targetDate: '2026-11-20',
    });
    expect(resHold.contract).toBeNull();
    expect(resHold.contractHoldOrExpiredWarning).toContain('ON_HOLD');
  });

  it('Test 3: Motor de Reloj SLA en Horas Hábiles (8x5), Feriado Lunes y Extensión Exacta por Pausa', async () => {
    const { ctx } = await seedServiceCompany('T3');
    await seedBpAndItems(ctx, [{ bpCode: 'C-SLA-01', bpName: 'Cliente SLA Exacto S.A.' }], []);

    // Feriado el Lunes 2026-11-23
    await withMod02CompanyTx(pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO rsc_plant_holidays (company_id, warehouse_code, holiday_date, description, capacity_multiplier)
         VALUES ($1, 'ALL', '2026-11-23', 'Feriado Planta Lunes T3', 0)
         ON CONFLICT (company_id, warehouse_code, holiday_date) DO UPDATE SET capacity_multiplier = 0`,
        [ctx.companyId]
      );
    });

    const contract = await svc.createOrUpdateContract(ctx, {
      contractType: 'CUSTOMER',
      status: 'APPROVED',
      bpCode: 'C-SLA-01',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      responseTimeVal: 4,
      responseTimeUnit: 'HOURS',
      resolutionTimeVal: 12,
      resolutionTimeUnit: 'HOURS',
      includeHolidays: false,
      timezoneIana: 'America/Asuncion',
    });

    // Abrir llamada el Viernes 2026-11-20 a las 16:00 (-03:00)
    const created = await svc.createOrUpdateCall(ctx, {
      bpCode: 'C-SLA-01',
      subject: 'Parada crítica línea automatizada',
      contractId: Number(contract.contract_id),
      openedAt: '2026-11-20T16:00:00-03:00',
    });

    const callId = Number(created.call.call_id);
    // 2h Vie (16..18) + salta Sáb/Dom + salta Lun feriado (2026-11-23) + 2h Mar -> Martes 2026-11-24 10:00-03:00 (13:00Z)
    expect(created.call.response_due_at).toBe('2026-11-24T13:00:00.000Z');
    // 2h Vie + 10h Mar (08..18) -> Martes 2026-11-24 18:00-03:00 (21:00Z)
    expect(created.call.resolution_due_at).toBe('2026-11-24T21:00:00.000Z');

    // Pausar el Martes 10:00 -> reanudar Martes 13:00 (3h hábiles = 10,800s)
    await svc.transitionCallStatus(ctx, callId, {
      statusCode: 'PENDING_CUSTOMER',
      transitionAt: '2026-11-24T10:00:00-03:00',
    });
    const resumed = await svc.transitionCallStatus(ctx, callId, {
      statusCode: 'IN_PROGRESS',
      transitionAt: '2026-11-24T13:00:00-03:00',
    });

    expect(Number(resumed.total_paused_seconds)).toBe(10800);
    // Martes 18:00 + 3h hábiles -> Miércoles 2026-11-25 11:00-03:00 (14:00Z)
    expect(resumed.resolution_due_at).toBe('2026-11-25T14:00:00.000Z');
  });

  it('Test 4: Cobertura Contractual en Gastos (Repuestos 100%, Mano Obra 50%, Viaje 0%) y Asiento GL Balanceado', async () => {
    const { ctx } = await seedServiceCompany('T4');
    await seedBpAndItems(
      ctx,
      [{ bpCode: 'C-COV-01', bpName: 'Cliente Cobertura Mixta S.A.' }],
      [
        { itemCode: 'REP-100', name: 'Repuesto Sello Mecánico', unitPricePyg: '100' },
        { itemCode: 'MO-HR', name: 'Hora Técnico Especializado', unitPricePyg: '200' },
        { itemCode: 'VIAJE-KM', name: 'Desplazamiento Campo', unitPricePyg: '50' },
      ]
    );

    const contract = await svc.createOrUpdateContract(ctx, {
      contractType: 'CUSTOMER',
      status: 'APPROVED',
      bpCode: 'C-COV-01',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      includeParts: true,
      includeLabor: true,
      includeTravel: false,
      partsDiscountPct: 100,
      laborDiscountPct: 50,
      travelDiscountPct: 0,
    });

    const created = await svc.createOrUpdateCall(ctx, {
      bpCode: 'C-COV-01',
      subject: 'Servicio con cobertura mixta',
      contractId: Number(contract.contract_id),
    });

    const gen = await svc.generateCallExpenseDocument(ctx, Number(created.call.call_id), {
      targetObjType: 15,
      postingDate: '2026-11-19',
      applyContractCoverage: true,
      lines: [
        { itemCode: 'REP-100', quantity: '1', unitPriceLc: '100', expenseCategory: 'PARTS' },
        { itemCode: 'MO-HR', quantity: '1', unitPriceLc: '200', expenseCategory: 'LABOR' },
        { itemCode: 'VIAJE-KM', quantity: '1', unitPriceLc: '50', expenseCategory: 'TRAVEL' },
      ],
    });

    expect(Number(gen.totalGrossLc)).toBe(350);
    expect(Number(gen.totalCoveredLc)).toBe(200);
    expect(Number(gen.totalNetBillableLc)).toBe(150);
    expect(gen.expenses).toHaveLength(3);
    expect(Number(gen.expenses[0].net_billable_lc)).toBe(0);
    expect(Number(gen.expenses[1].net_billable_lc)).toBe(100);
    expect(Number(gen.expenses[2].net_billable_lc)).toBe(50);
    expect(gen.journalTransId).toBeGreaterThan(0);

    const jes = await finance.listJournalEntries(ctx);
    const svcJe = jes.find((j) => Number(j.trans_id) === Number(gen.journalTransId))!;
    expect(Number(svcJe.total_debit_lc)).toBe(150);
    expect(Number(svcJe.total_credit_lc)).toBe(150);
  });

  it('Test 5: Flujo Van Stock (ALM-CENTRAL -> ALM-VAN-TEC18 -> Entrega Cliente -> Retorno) sin residuos', async () => {
    const { ctx } = await seedServiceCompany('T5');
    await seedBpAndItems(
      ctx,
      [{ bpCode: 'C-VAN-01', bpName: 'Cliente Campo Móvil S.A.' }],
      [{ itemCode: 'REP-VALVULA-402', name: 'Válvula Alta Presión E-402', unitPricePyg: '500' }]
    );

    // Sembrar 5 unidades en ALM-CENTRAL
    await withMod02CompanyTx(pool, ctx, async (client) => {
      const itRes = await client.query(
        `SELECT item_id FROM demo_items WHERE company_id = $1 AND item_code = 'REP-VALVULA-402'`,
        [ctx.companyId]
      );
      await client.query(
        `INSERT INTO mrp_item_warehouse_stock (company_id, item_id, item_code, warehouse_code, in_stock_qty)
         VALUES ($1, $2, 'REP-VALVULA-402', 'ALM-CENTRAL', 5.000000)`,
        [ctx.companyId, Number(itRes.rows[0].item_id)]
      );
    });

    const created = await svc.createOrUpdateCall(ctx, {
      bpCode: 'C-VAN-01',
      subject: 'Cambio de válvula en campo con Van Stock',
      autoResolveContract: false,
    });
    const callId = Number(created.call.call_id);

    // 1. Transferencia 67: 3 unidades Central -> Furgoneta
    await svc.generateCallExpenseDocument(ctx, callId, {
      targetObjType: 67,
      postingDate: '2026-11-19',
      transferDirection: 'TO_TECHNICIAN',
      warehouseFrom: 'ALM-CENTRAL',
      warehouseTo: 'ALM-VAN-TEC18',
      lines: [{ itemCode: 'REP-VALVULA-402', quantity: '3', expenseCategory: 'PARTS' }],
    });

    // 2. Entrega 15: 2 unidades consumidas desde ALM-VAN-TEC18
    await svc.generateCallExpenseDocument(ctx, callId, {
      targetObjType: 15,
      postingDate: '2026-11-19',
      applyContractCoverage: false,
      lines: [
        {
          itemCode: 'REP-VALVULA-402',
          warehouseCode: 'ALM-VAN-TEC18',
          quantity: '2',
          unitPriceLc: '500',
          expenseCategory: 'PARTS',
        },
      ],
    });

    // 3. Retorno 67: 1 unidad sobrante ALM-VAN-TEC18 -> ALM-CENTRAL
    await svc.generateCallExpenseDocument(ctx, callId, {
      targetObjType: 67,
      postingDate: '2026-11-19',
      transferDirection: 'FROM_TECHNICIAN',
      warehouseFrom: 'ALM-VAN-TEC18',
      warehouseTo: 'ALM-CENTRAL',
      lines: [{ itemCode: 'REP-VALVULA-402', quantity: '1', expenseCategory: 'PARTS' }],
    });

    const stockCheck = await withMod02CompanyTx(pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT warehouse_code, in_stock_qty::NUMERIC FROM mrp_item_warehouse_stock
         WHERE company_id = $1 AND item_code = 'REP-VALVULA-402'`,
        [ctx.companyId]
      );
      return new Map(r.rows.map((x) => [String(x.warehouse_code), Number(x.in_stock_qty)]));
    });
    expect(stockCheck.get('ALM-VAN-TEC18')).toBe(0);
    expect(stockCheck.get('ALM-CENTRAL')).toBe(3);

    const listed = await svc.listCalls(ctx);
    const cRow = listed.find((x) => Number(x.call_id) === callId)!;
    expect((cRow.expenses as Array<unknown>).length).toBe(3);
  });

  it('Test 6: Búsqueda Full-Text (tsvector) en Base de Soluciones, Aislamiento INTERNAL y usage_count', async () => {
    const { ctx } = await seedServiceCompany('T6');
    await seedBpAndItems(ctx, [{ bpCode: 'C-KB-01', bpName: 'Cliente Base Conocimiento' }], []);

    for (let i = 1; i <= 14; i++) {
      await svc.createOrUpdateSolution(ctx, {
        solutionCode: `SOL-PUB-${i}`,
        status: 'PUBLISH',
        subject: `Mantenimiento preventivo general tablero #${i}`,
        symptom: 'Limpieza periódica y ajuste de borneras',
        description: 'Revisar torque de bornes.',
      });
    }
    await svc.createOrUpdateSolution(ctx, {
      solutionCode: 'SOL-PUB-E402',
      status: 'PUBLISH',
      subject: 'Falla en compresor principal - Código de error E-402',
      symptom: 'Sobrecalentamiento severo en válvula de descarga',
      cause: 'Obstrucción de enfriador por aceite',
      description: 'Purgar circuito e instalar válvula E-402 calibrada.',
    });
    for (let i = 1; i <= 5; i++) {
      await svc.createOrUpdateSolution(ctx, {
        solutionCode: `SOL-INT-${i}`,
        status: 'INTERNAL',
        subject: `Nota interna confidencial compresor E-402 #${i}`,
        symptom: 'Sobrecalentamiento interno de ingeniería',
        description: 'Uso exclusivo de laboratorio interno.',
      });
    }

    const hits = await svc.searchSolutionsFullText(ctx, {
      q: 'compresor sobrecalentamiento E-402',
      status: 'PUBLISH',
    });
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits.every((h) => h.status === 'PUBLISH')).toBe(true);
    expect(hits[0].solution_code).toBe('SOL-PUB-E402');
    expect(Number(hits[0].usage_count)).toBe(0);

    const call = await svc.createOrUpdateCall(ctx, {
      bpCode: 'C-KB-01',
      subject: 'Ticket con solución vinculada',
      autoResolveContract: false,
    });
    const linked = await svc.linkOrCreateCallSolution(ctx, Number(call.call.call_id), {
      solutionId: Number(hits[0].solution_id),
    });
    expect(Number(linked.solution.usage_count)).toBe(1);
  });

  it('Test 7: Cierre Obligatorio (422), Bloqueo Desactivar Cola (409) y Escalación Outbox HIGH', async () => {
    const { ctx } = await seedServiceCompany('T7');
    await seedBpAndItems(ctx, [{ bpCode: 'C-ESC-01', bpName: 'Cliente Escalación SLA S.A.' }], []);

    const qCreated = (await svc.manageSetupCatalog(ctx, 'queues', 'CREATE', {
      queueCode: 'COLA-VIP-ESC',
      description: 'Cola VIP Crítica',
      managerUserId: ctx.userId,
    })) as Record<string, unknown>;
    const queueId = Number(qCreated.queue_id);

    const call1 = await svc.createOrUpdateCall(ctx, {
      bpCode: 'C-ESC-01',
      subject: 'Incidencia para cierre y guardia de cola',
      queueId,
      openedAt: '2026-11-20T09:00:00-03:00',
    });
    const call1Id = Number(call1.call.call_id);

    // Cerrar sin resolution_text -> 422 SVC_RESOLUTION_REQUIRED
    let err422: unknown;
    try {
      await svc.transitionCallStatus(ctx, call1Id, { statusCode: 'CLOSED', resolutionText: '' });
    } catch (e) {
      err422 = e;
    }
    expect(err422).toBeInstanceOf(Mod13ApiError);
    expect((err422 as Mod13ApiError).code).toBe('SVC_RESOLUTION_REQUIRED');

    // Desactivar cola con llamadas abiertas -> 409 SVC_QUEUE_HAS_OPEN_CALLS
    let err409: unknown;
    try {
      await svc.manageSetupCatalog(ctx, 'queues', 'UPDATE', { queueId, isActive: false });
    } catch (e) {
      err409 = e;
    }
    expect(err409).toBeInstanceOf(Mod13ApiError);
    expect((err409 as Mod13ApiError).code).toBe('SVC_QUEUE_HAS_OPEN_CALLS');

    // Cerrar llamada 1 con texto de resolución válido
    const closed1 = await svc.transitionCallStatus(ctx, call1Id, {
      statusCode: 'CLOSED',
      resolutionText: 'Se sustituyó fusible NH-160A y se restableció operación nominal.',
    });
    expect(closed1.closed_at).toBeTruthy();

    // Abrir llamada 2 vencida hace 10 minutos y ejecutar Escalación SLA
    const call2 = await svc.createOrUpdateCall(ctx, {
      bpCode: 'C-ESC-01',
      subject: 'Falla SLA vencido hace 10 min',
      queueId,
      openedAt: '2026-11-20T09:00:00-03:00',
    });
    const dueMs = Date.parse(String(call2.call.resolution_due_at));
    const afterBreachIso = new Date(dueMs + 10 * 60_000).toISOString();

    const esc = await svc.runSlaEscalationCheck(ctx, afterBreachIso);
    expect(esc.escalatedCount).toBe(1);
    expect(esc.alertsCreated[0].priority).toBe('HIGH');
    expect(esc.alertsCreated[0].alert_type).toBe('BREACH');
    expect(Number(esc.alertsCreated[0].target_user_id)).toBe(ctx.userId);
  });

  it('Test 8: Llamada de Servicio de Compras (Reclamo a Proveedor) desde GRPO (20), Devolución (21) y NC (19)', async () => {
    const { ctx } = await seedServiceCompany('T8');
    await seedBpAndItems(
      ctx,
      [{ bpCode: 'V-FAB-01', bpName: 'Fabricante Global Pumps GmbH', bpType: 'VENDOR' }],
      [{ itemCode: 'BOMBA-IMP-50', name: 'Bomba Importada 50HP', trackingMethod: 'SERIAL' }]
    );

    const grpoCardRes = await svc.processSerializedDeliveryOrReturn(ctx, {
      docObjType: 20,
      docEntry: 20055,
      postingDate: '2026-11-05',
      bpCode: 'V-FAB-01',
      itemCode: 'BOMBA-IMP-50',
      serialNumbers: ['MNF-GP-8801'],
    });
    expect(grpoCardRes.equipmentCards).toHaveLength(1);
    const eq = grpoCardRes.equipmentCards[0];
    expect(eq.card_type).toBe('PURCHASING');

    const callRes = await svc.createOrUpdateCall(ctx, {
      callCategory: 'PURCHASING',
      bpCode: 'V-FAB-01',
      subject: 'Reclamo RMA de fábrica por vibración en eje',
      equipmentId: Number(eq.equipment_id),
      autoResolveContract: false,
    });
    const callId = Number(callRes.call.call_id);
    expect(callRes.call.call_category).toBe('PURCHASING');

    await svc.linkExistingCallExpense(ctx, callId, {
      docObjType: 21,
      docEntry: 21009,
      docNum: 21009,
      postingDate: '2026-11-12',
      expenseCategory: 'PARTS',
      docTotalLc: '12000000',
      itemCode: 'BOMBA-IMP-50',
      quantity: '1',
    });
    await svc.linkExistingCallExpense(ctx, callId, {
      docObjType: 19,
      docEntry: 19009,
      docNum: 19009,
      postingDate: '2026-11-15',
      expenseCategory: 'OTHER',
      docTotalLc: '12000000',
    });

    const hist = await svc.getEquipmentHistory(ctx, Number(eq.equipment_id));
    expect(hist.equipment.card_type).toBe('PURCHASING');
    expect(hist.calls).toHaveLength(1);
    expect(hist.expenses.map((e) => Number(e.doc_obj_type))).toEqual([21, 19]);
  });
});
