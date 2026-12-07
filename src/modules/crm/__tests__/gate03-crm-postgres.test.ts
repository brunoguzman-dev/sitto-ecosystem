import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod03CrmPgService } from '../mod03-postgres.service';
import { POST as advanceStagePost } from '@/app/api/v1/crm/opportunities/[oppId]/stages/route';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let crm: Mod03CrmPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  crm = new Mod03CrmPgService(pool);
  await crm.ensureMod03SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedCrmCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `G03-${label}-${runTag}`,
    legalName: `CRM Gate 03 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 2,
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
  await crm.ensureCompanyCrmBootstrapped(ctx);
  return { ...c, ctx };
}

async function createLeadBp(
  ctx: Mod02Context,
  bpCode: string,
  bpName: string,
  currencyCode = 'PYG'
): Promise<{ bpId: number; bpCode: string }> {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const r = await client.query(
      `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code)
       VALUES ($1, $2, $3, 'LEAD', $4)
       RETURNING bp_id, bp_code`,
      [ctx.companyId, bpCode, bpName, currencyCode]
    );
    return { bpId: Number(r.rows[0].bp_id), bpCode: String(r.rows[0].bp_code) };
  });
}

describe('Gate 03 — Módulo 03 Oportunidades y CRM (PostgreSQL 17 + RLS + Optimistic Locking)', () => {
  it('Test 1: Ciclo completo de Oportunidad SALES, avance de etapas, cierre WON, bloqueo BP post-doc y conversión Lead->Cliente', async () => {
    const { ctx } = await seedCrmCompany('T1');
    const catalogs = await crm.listSetupCatalogs(ctx);
    const salesStages = catalogs.stages.filter((s) => s.isSalesStage);

    const leadBp = await createLeadBp(ctx, 'L-G03-01', 'Lead Industrial Norte S.A.', 'USD');

    const created = await crm.createOpportunity(ctx, {
      oppType: 'SALES',
      name: 'Proyecto ERP 100k USD',
      bpId: leadBp.bpId,
      currencyCode: 'USD',
      exchangeRate: '7550',
      potentialAmtDoc: '100000',
      initialStage: { stageDefId: salesStages[0].stageDefId, closingPct: '10' },
    });
    expect(created.status).toBe('OPEN');
    expect(created.closingPct).toBe('10.000000');
    expect(created.weightedAmtDoc).toBe('10000.0000');

    const advanced = await crm.advanceOpportunityStage(ctx, created.oppId, {
      stageDefId: salesStages[2].stageDefId, // 50%
      expectedVersion: created.version,
    });
    expect(advanced.closingPct).toBe('50.000000');
    expect(advanced.weightedAmtDoc).toBe('50000.0000');
    expect(advanced.stages).toHaveLength(2);
    expect(advanced.stages[0].stageStatus).toBe('CLOSED');
    expect(advanced.stages[1].stageStatus).toBe('OPEN');

    // Vincular Oferta (23) -> impide cambiar bp_id luego (Edge Case #9)
    const linked = await crm.linkDocumentToStage(ctx, created.oppId, {
      objType: 23,
      docEntry: 7001,
    });
    const otherBp = await finance.createBusinessPartner(ctx, {
      bpCode: 'C-OTRO-T1',
      bpName: 'Otro Cliente',
      bpType: 'CUSTOMER',
    });
    await expect(
      crm.updateOpportunity(ctx, linked.oppId, { bpId: otherBp.bpId })
    ).rejects.toMatchObject({ statusCode: 409, code: 'CRM_BP_LOCKED_WITH_LINKED_DOCS' });

    // Conversión Lead -> Customer con RUC
    const converted = await crm.convertLeadToCustomer(ctx, linked.oppId, {
      taxId: '80077788-3',
    });
    expect(converted.previousType).toBe('LEAD');
    expect(converted.currentType).toBe('CUSTOMER');
    expect(converted.opp.bpType).toBe('CUSTOMER');

    // Cierre como WON
    const won = await crm.closeOpportunity(ctx, linked.oppId, {
      status: 'WON',
      closingDate: '2026-11-25',
    });
    expect(won.status).toBe('WON');
    expect(won.closingPct).toBe('100.000000');
    expect(won.weightedAmtDoc).toBe('100000.0000');
    expect(won.actualClosingDate).toBe('2026-11-25');
  });

  it('Test 2: Oportunidad Perdida exige motivo (require_lost_opp_reason = TRUE) y registra competidor ganador', async () => {
    const { ctx } = await seedCrmCompany('T2');
    const catalogs = await crm.listSetupCatalogs(ctx);
    const bp = await finance.createBusinessPartner(ctx, {
      bpCode: 'C-G03-T2',
      bpName: 'Cliente Evaluador T2',
      bpType: 'CUSTOMER',
    });

    const opp = await crm.createOpportunity(ctx, {
      oppType: 'SALES',
      name: 'Licitación Equipamiento T2',
      bpId: bp.bpId,
      currencyCode: 'PYG',
      potentialAmtDoc: '80000000',
    });

    await expect(
      crm.closeOpportunity(ctx, opp.oppId, {
        status: 'LOST',
        winnerCompetitorId: catalogs.competitors[0].competitorId,
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'CRM_LOST_REASON_REQUIRED' });

    const lost = await crm.closeOpportunity(ctx, opp.oppId, {
      status: 'LOST',
      closingDate: '2026-11-22',
      reasonIds: [catalogs.reasons[0].reasonId],
      winnerCompetitorId: catalogs.competitors[0].competitorId,
    });
    expect(lost.status).toBe('LOST');
    expect(lost.closingPct).toBe('0.000000');
    expect(lost.weightedAmtDoc).toBe('0.0000');
    expect(lost.competitors.some((c) => c.isWinner)).toBe(true);
    expect(lost.reasons).toHaveLength(1);
  });

  it('Test 3: Segregación SALES vs PURCHASING valida tipo de socio y tipo de etapa', async () => {
    const { ctx } = await seedCrmCompany('T3');
    const catalogs = await crm.listSetupCatalogs(ctx);
    const salesStage = catalogs.stages.find((s) => s.isSalesStage)!;
    const purchStage = catalogs.stages.find((s) => s.isPurchasingStage)!;

    const cust = await finance.createBusinessPartner(ctx, {
      bpCode: 'C-G03-T3',
      bpName: 'Solo Cliente',
      bpType: 'CUSTOMER',
    });
    const vendor = await finance.createBusinessPartner(ctx, {
      bpCode: 'P-G03-T3',
      bpName: 'Proveedor Industrial S.A.',
      bpType: 'VENDOR',
    });

    await expect(
      crm.createOpportunity(ctx, {
        oppType: 'PURCHASING',
        name: 'Inválida Cliente en Compra',
        bpId: cust.bpId,
        potentialAmtDoc: '1000000',
        initialStage: { stageDefId: purchStage.stageDefId },
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'CRM_INVALID_BP_TYPE' });

    await expect(
      crm.createOpportunity(ctx, {
        oppType: 'PURCHASING',
        name: 'Inválida Etapa Venta en Compra',
        bpId: vendor.bpId,
        potentialAmtDoc: '1000000',
        initialStage: { stageDefId: salesStage.stageDefId },
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'CRM_INVALID_STAGE_FOR_TYPE' });

    const validPurch = await crm.createOpportunity(ctx, {
      oppType: 'PURCHASING',
      name: 'Renovación Contrato Insumos',
      bpId: vendor.bpId,
      potentialAmtDoc: '25000000',
      initialStage: { stageDefId: purchStage.stageDefId },
    });
    expect(validPurch.oppType).toBe('PURCHASING');
    expect(validPurch.closingPct).toBe(purchStage.defaultClosingPct);
  });

  it('Test 4: Motor de Recurrencia materializa serie semanal, protege ocurrencias cerradas y preserva excepciones THIS_ONLY', async () => {
    const { ctx } = await seedCrmCompany('T4');

    const created = await crm.createActivity(ctx, {
      actionType: 'MEETING',
      startDatetime: '2026-12-01T14:00:00Z',
      endDatetime: '2026-12-01T15:00:00Z',
      notes: 'Comité semanal original',
      recurrence: {
        patternType: 'WEEKLY',
        intervalValue: 1,
        endType: 'AFTER_OCCURRENCES',
        maxOccurrences: 5,
      },
    });
    expect(created.activities).toHaveLength(5);

    const occ1 = created.activities[0];
    const occ3 = created.activities[2];

    await crm.closeActivity(ctx, occ1.activityId);

    await crm.updateActivity(
      ctx,
      occ3.activityId,
      {
        startDatetime: '2026-12-15T16:30:00Z',
        endDatetime: '2026-12-15T17:30:00Z',
        notes: 'Excepción puntual horario #3',
      },
      'THIS_ONLY'
    );

    const updatedSeries = await crm.updateActivity(
      ctx,
      occ1.activityId,
      {
        notes: 'Ubicación actualizada Sala Ejecutiva',
      },
      'ENTIRE_SERIES'
    );

    expect(updatedSeries).toHaveLength(5);
    expect(updatedSeries[0].isClosed).toBe(true);
    expect(updatedSeries[0].notes).toBe('Comité semanal original');
    expect(updatedSeries[1].notes).toBe('Ubicación actualizada Sala Ejecutiva');
    expect(updatedSeries[2].isRecurrenceException).toBe(true);
    expect(updatedSeries[2].notes).toBe('Excepción puntual horario #3');
    expect(updatedSeries[3].notes).toBe('Ubicación actualizada Sala Ejecutiva');
    expect(updatedSeries[4].notes).toBe('Ubicación actualizada Sala Ejecutiva');
  });

  it('Test 5: Privacidad estricta de Actividades Personales (is_personal = TRUE) ante otros usuarios', async () => {
    const { ctx } = await seedCrmCompany('T5');
    const sellerA = await finance.createUser(ctx, {
      userCode: 'vendedor_a',
      fullName: 'Vendedor A',
      isSuperuser: false,
    });
    const managerB = await finance.createUser(ctx, {
      userCode: 'gerente_b',
      fullName: 'Gerente B',
      isSuperuser: true,
    });
    const bp = await finance.createBusinessPartner(ctx, {
      bpCode: 'C-PRIV-T5',
      bpName: 'Socio Confidencial T5',
      bpType: 'CUSTOMER',
    });

    await crm.createActivity(
      { ...ctx, userId: sellerA },
      {
        actionType: 'MEETING',
        assignedUserId: sellerA,
        bpId: bp.bpId,
        isPersonal: true,
        startDatetime: '2026-11-28T13:00:00Z',
        endDatetime: '2026-11-28T14:00:00Z',
        notes: 'Detalle médico confidencial de Vendedor A',
      }
    );

    // Dueño sí ve sus propios detalles
    const ownActs = await crm.listActivities(ctx, { viewerUserId: sellerA });
    expect(ownActs[0].isMaskedPersonal).toBe(false);
    expect(ownActs[0].notes).toBe('Detalle médico confidencial de Vendedor A');

    // Gerente B incluso superuser NO ve notas ni socio; calendario muestra "Ocupado"
    const mgrActs = await crm.listActivities(ctx, { viewerUserId: managerB });
    expect(mgrActs[0].isMaskedPersonal).toBe(true);
    expect(mgrActs[0].notes).not.toContain('médico');
    expect(mgrActs[0].bpName).toBe('Reservado');

    const calB = await crm.getCalendarFeed(ctx, { viewerUserId: managerB });
    expect(calB.events[0].isMaskedPersonal).toBe(true);
    expect(calB.events[0].title).toBe('Ocupado');
    expect(calB.events[0].bpName).toBeNull();
  });

  it('Test 6: Motor de Recordatorios vencidos emite Outbox y Snooze reprograma trigger', async () => {
    const { ctx } = await seedCrmCompany('T6');
    const startFuture = new Date(Date.now() + 5 * 60000).toISOString();
    const endFuture = new Date(Date.now() + 35 * 60000).toISOString();

    const actRes = await crm.createActivity(ctx, {
      actionType: 'PHONE_CALL',
      startDatetime: startFuture,
      endDatetime: endFuture,
      reminderEnabled: true,
      reminderQty: 15, // trigger = hace 10 minutos (vencido!)
      reminderUnit: 'MINUTES',
      notes: 'Llamar para confirmar orden',
    });
    const actId = actRes.activities[0].activityId;

    const workerRes = await crm.processDueReminders(ctx);
    expect(workerRes.dispatchedCount).toBe(1);
    expect(workerRes.activityIds).toContain(actId);

    const outboxCount = await withMod02CompanyTx(pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM demo_outbox_events WHERE company_id = $1 AND topic = 'crm.activity.reminder'`,
        [ctx.companyId]
      );
      return Number(r.rows[0].cnt);
    });
    expect(outboxCount).toBe(1);

    const snoozed = await crm.snoozeActivityReminder(ctx, actId, 15, '2026-11-21T15:00:00Z');
    expect(snoozed.reminderSent).toBe(false);
    expect(snoozed.reminderSnoozedUntil).toBe('2026-11-21T15:15:00.000Z');
  });

  it('Test 7: Grupo Objetivo dinámico, exclusión GDPR Opt-Out y cálculo exacto de ROI sin doble conteo', async () => {
    const { ctx } = await seedCrmCompany('T7');

    const bpIds: number[] = [];
    for (let i = 1; i <= 10; i += 1) {
      const code = `TG7-${String(i).padStart(2, '0')}`;
      const name = `Socio Campaña ${i} S.A.`;
      const bp =
        i <= 5
          ? await finance.createBusinessPartner(ctx, {
              bpCode: code,
              bpName: name,
              bpType: 'CUSTOMER',
            })
          : await createLeadBp(ctx, code, name);
      bpIds.push(bp.bpId);
      if (i > 8) {
        await withMod02CompanyTx(pool, ctx, async (client) => {
          await client.query(
            `UPDATE bp_master SET consent_marketing = FALSE WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, bp.bpId]
          );
        });
      }
    }

    const tg = await crm.createTargetGroup(ctx, {
      code: 'TG-CAM-T7',
      name: 'Lista 10 Socios T7',
      groupType: 'MIXED',
      isDynamic: true,
      filterCriteria: { codePrefix: 'TG7-' },
    });
    expect(tg.membersCount).toBe(10);
    expect(tg.optedOutCount).toBe(2);

    const camp = await crm.createCampaign(ctx, {
      name: 'Campaña Black Industrial T7',
      campaignType: 'EMAIL',
      targetGroupId: tg.targetGroupId,
      actualCostLc: '2000',
    });

    const exec = await crm.executeCampaignWizard(ctx, camp.campaignId);
    expect(exec.sentCount).toBe(8);
    expect(exec.optedOutCount).toBe(2);

    // Registrar 2 respuestas convirtiendo a oportunidades ganadas por 6000 + 4000 = 10000
    await crm.recordCampaignResponse(ctx, camp.campaignId, {
      bpId: bpIds[0],
      responseType: 'INTERESTED',
      createOpportunity: {
        name: 'Oportunidad Ganada #1',
        potentialAmtDoc: '6000',
        wonImmediately: true,
      },
    });
    await crm.recordCampaignResponse(ctx, camp.campaignId, {
      bpId: bpIds[1],
      responseType: 'REQUESTED_QUOTE',
      createOpportunity: {
        name: 'Oportunidad Ganada #2',
        potentialAmtDoc: '4000',
        wonImmediately: true,
      },
    });

    const roiReport = (await crm.runCrmReport(ctx, {
      reportType: 'campaign-roi',
      campaignId: camp.campaignId,
    })) as { campaigns: Array<{ responseRatePct: string; roiPct: string; attributedWonRevenueLc: string }> };

    expect(roiReport.campaigns).toHaveLength(1);
    expect(roiReport.campaigns[0].responseRatePct).toBe('25.00');
    expect(roiReport.campaigns[0].attributedWonRevenueLc).toBe('10000.00');
    expect(roiReport.campaigns[0].roiPct).toBe('400.00');
  });

  it('Test 8: Concurrencia en avance de etapa (Optimistic Locking If-Match) rechaza la 2da petición con 409', async () => {
    const { ctx } = await seedCrmCompany('T8');
    const catalogs = await crm.listSetupCatalogs(ctx);
    const salesStages = catalogs.stages.filter((s) => s.isSalesStage);
    const bp = await finance.createBusinessPartner(ctx, {
      bpCode: 'C-G03-T8',
      bpName: 'Cliente Concurrencia T8',
      bpType: 'CUSTOMER',
    });

    const opp = await crm.createOpportunity(ctx, {
      oppType: 'SALES',
      name: 'Oportunidad Concurrencia T8',
      bpId: bp.bpId,
      potentialAmtDoc: '50000000',
      initialStage: { stageDefId: salesStages[0].stageDefId },
    });

    const makeReq = (stageDefId: number) =>
      new NextRequest(`http://localhost/api/v1/crm/opportunities/${opp.oppId}/stages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'if-match': String(opp.version),
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
        },
        body: JSON.stringify({ stageDefId }),
      });

    const [resA, resB] = await Promise.all([
      advanceStagePost(makeReq(salesStages[1].stageDefId), {
        params: Promise.resolve({ oppId: String(opp.oppId) }),
      }),
      advanceStagePost(makeReq(salesStages[2].stageDefId), {
        params: Promise.resolve({ oppId: String(opp.oppId) }),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const finalOpp = await crm.getOpportunity(ctx, opp.oppId);
    const openStages = finalOpp.stages.filter((s) => s.stageStatus === 'OPEN');
    expect(openStages).toHaveLength(1);
  });

  it('Test 9: Módulo 04 Oportunidades (7 pestañas: Socios, Competidores, Intereses, Pedido con Auto-Cierre WON y 4 Informes con Tasa Histórica vs Vigente)', async () => {
    const { ctx } = await seedCrmCompany('T9');
    const catalogs = await crm.listSetupCatalogs(ctx);
    const salesStages = catalogs.stages.filter((s) => s.isSalesStage);

    const cust = await finance.createBusinessPartner(ctx, {
      bpCode: 'C-M04-T9',
      bpName: 'Industrial Mod04 S.A.',
      bpType: 'CUSTOMER',
      currencyCode: 'USD',
    });

    // Fijar tasa vigente actual USD = 7800 para probar HISTORICAL (7550) vs CURRENT (7800)
    await withMod02CompanyTx(pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO adm_exchange_rates (company_id, rate_date, currency_code, rate)
         VALUES ($1, CURRENT_DATE, 'USD', 7800.00000000)
         ON CONFLICT (company_id, rate_date, currency_code) DO UPDATE SET rate = EXCLUDED.rate`,
        [ctx.companyId]
      );
    });

    const oppOpen = await crm.createOpportunity(ctx, {
      oppType: 'SALES',
      name: 'Oportunidad Abierta Multimoneda USD',
      bpId: cust.bpId,
      currencyCode: 'USD',
      exchangeRate: '7550',
      potentialAmtDoc: '10000',
      predictedClosingDate: '2026-12-20',
      initialStage: { stageDefId: salesStages[2].stageDefId }, // 50%
    });

    const updated = await crm.updateOpportunity(ctx, oppOpen.oppId, {
      interestLevelId: catalogs.interestLevels[0].interestLevelId,
      infoSourceId: catalogs.infoSources[0].sourceId,
      interestRangeIds: [catalogs.interestRanges[0].interestRangeId],
      projectCode: 'PRJ-M04',
    });
    expect(updated.interestLevelId).toBe(catalogs.interestLevels[0].interestLevelId);
    expect(updated.interestRangeIds).toEqual([catalogs.interestRanges[0].interestRangeId]);
    expect(updated.projectCode).toBe('PRJ-M04');

    const withPartner = await crm.addOpportunityPartner(ctx, oppOpen.oppId, {
      partnerName: 'Consultora Integradora M04',
      relationshipId: catalogs.relationships[0].relationshipId,
    });
    expect(withPartner.partners).toHaveLength(1);

    const withComp = await crm.addOpportunityCompetitor(ctx, oppOpen.oppId, {
      competitorId: catalogs.competitors[0].competitorId,
      threatLevel: 'HIGH',
    });
    expect(withComp.competitors).toHaveLength(1);

    // Segunda oportunidad vinculada a Pedido (17) con autoCloseWon = true
    const oppOrder = await crm.createOpportunity(ctx, {
      oppType: 'SALES',
      name: 'Oportunidad Cierre Automático Pedido',
      bpId: cust.bpId,
      currencyCode: 'PYG',
      potentialAmtDoc: '20000000',
    });
    const autoWon = await crm.linkDocumentToStage(ctx, oppOrder.oppId, {
      objType: 17,
      docEntry: 4501,
      docSubtotalDoc: '22000000',
      autoCloseWon: true,
    });
    expect(autoWon.status).toBe('WON');
    expect(autoWon.potentialAmtDoc).toBe('22000000.0000');

    const repHist = (await crm.runCrmReport(ctx, {
      reportType: 'forecast-over-time',
      rateMode: 'HISTORICAL',
    })) as {
      summary: { totalOpenWeightedLc: string; wonCount: number; openCount: number; winRatePct: string };
      monthlyForecast: Array<{ month: string; weightedLc: string }>;
    };
    const repCur = (await crm.runCrmReport(ctx, {
      reportType: 'stage-analysis',
      rateMode: 'CURRENT',
    })) as {
      summary: { totalOpenWeightedLc: string };
      stages: Array<{ stageName: string; count: number }>;
    };

    // Abierta = 10,000 USD al 50% = 5,000 USD -> 37,750,000.00 PYG (7550) vs 39,000,000.00 PYG (7800)
    expect(repHist.summary.openCount).toBe(1);
    expect(repHist.summary.wonCount).toBe(1);
    expect(repHist.summary.winRatePct).toBe('100.00');
    expect(repHist.summary.totalOpenWeightedLc).toBe('37750000.00');
    expect(repHist.monthlyForecast).toHaveLength(1);
    expect(repHist.monthlyForecast[0].month).toBe('2026-12');
    expect(repCur.summary.totalOpenWeightedLc).toBe('39000000.00');

    const statsRep = await crm.runCrmReport(ctx, { reportType: 'statistics' });
    const wlRep = await crm.runCrmReport(ctx, { reportType: 'won-lost' });
    expect((statsRep.byInfoSource as Array<unknown>).length).toBeGreaterThanOrEqual(1);
    expect(wlRep.wonLostAnalysis).toBeDefined();
  });
});
