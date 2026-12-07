import { describe, expect, it } from 'vitest';
import {
  InMemoryErpDriver,
  collectGrantsForRoleCodes,
  type ErpActorContext,
} from '@/erp/kernel';
import { createSittoErpRuntime } from '@/erp/runtime-services';

function makeActor(
  tenantId: string,
  userId: string,
  roleCode: ErpActorContext['roleCodes'][number]
): ErpActorContext {
  return {
    tenantId,
    userId,
    roleCodes: [roleCode],
    grants: collectGrantsForRoleCodes([roleCode]),
    branchIds: [],
    teamIds: [],
  };
}

describe('Sprint 5 (Roadmap SAP B1) — Gates 09 Recursos, 10 Producción WIP, 11 MRP, 12 Servicio SLA y 16 Integraciones/SIFEN', () => {
  it('verifica flujo completo de Recursos (290), BOM cíclica/Backflush/Cierre WIP cero (66/202), MRP LLC/Previsión, Servicio SLA pausable (191) y Webhooks HMAC/DTW/OData/SIFEN PY', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Manufactura Luque S.A.',
      planTier: 'COMERCIAL',
      fullName: 'Enzo Duarte',
      username: 'enzo.mfg',
      email: 'enzo@luque.py',
      password: 'Password#Mfg26',
    });
    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'SITTO_WALLET_INTERNAL',
      enabled: false,
    });
    for (const mod of ['INVENTORY_LOGISTICS', 'ACCOUNTING_INTERNAL'] as const) {
      await erp.kernel.modules.toggleModule({ actor: admin, moduleKey: mod, enabled: true });
    }
    await erp.finance.ensureExtendedChartAccounts(admin);

    // ------------------------------------------------------------------------
    // GATE 09 & 10: RECURSOS (290), BOM (66), EMISIÓN, RECIBO Y CIERRE WIP
    // ------------------------------------------------------------------------
    const branch = await erp.mdm.createBranch({ actor: admin, name: 'Planta Luque', isPrimary: true });
    const wh = await erp.mdm.createWarehouse({ actor: admin, branchId: branch.id, name: 'Almacén Planta' });
    const rawMat = await erp.mdm.createItem({
      actor: admin,
      name: 'Lámina Acero 2mm',
      itemType: 'STOCK_GOOD',
      listPriceMinor: 120_000,
      standardCostMinor: 80_000,
    });
    const finished = await erp.mdm.createItem({
      actor: admin,
      name: 'Gabinete Metálico PRO',
      itemType: 'STOCK_GOOD',
      listPriceMinor: 600_000,
      standardCostMinor: 250_000,
    });
    await erp.inventory.postReceipt({
      actor: admin,
      itemId: rawMat.id,
      warehouseId: wh.id,
      quantity: 30,
      unitCostMinor: 80_000,
      memo: 'Stock materia prima acero',
    });

    await expect(
      erp.manufacturing.createResource({
        actor: admin,
        resourceCode: 'MAQ-ERR',
        name: 'Torno CNC',
        resourceType: 'MACHINE',
        linkedEmployeeId: 'emp_invalid',
        standardCostPerUnitMinor: 40_000,
      })
    ).rejects.toThrow(/RSC_INVALID_LINK_FOR_TYPE/);

    const cnc = await erp.manufacturing.createResource({
      actor: admin,
      resourceCode: 'CNC-01',
      name: 'Corte Láser CNC',
      resourceType: 'MACHINE',
      standardCostPerUnitMinor: 40_000,
    });
    await erp.manufacturing.setDailyInternalCapacity({
      actor: admin,
      resourceId: cnc.id,
      dateIso: '2026-05-01',
      capacityUnits: 8,
    });
    await expect(
      erp.manufacturing.commitResourceCapacity({
        actor: admin,
        resourceId: cnc.id,
        dateIso: '2026-05-01',
        unitsToCommit: 12,
      })
    ).rejects.toThrow(/RSC_CAPACITY_OVERLOAD/);

    // Detección de BOM circular directa A -> A
    await expect(
      erp.manufacturing.createBom({
        actor: admin,
        bomCode: 'BOM-CIRC',
        parentItemId: finished.id,
        warehouseId: wh.id,
        lines: [{ lineType: 'ITEM', refId: finished.id, quantityPerParent: 1, issueMethod: 'BACKFLUSH' }],
      })
    ).rejects.toThrow(/PROD_CIRCULAR_BOM_DETECTED/);

    const bom = await erp.manufacturing.createBom({
      actor: admin,
      bomCode: 'BOM-GAB-01',
      parentItemId: finished.id,
      warehouseId: wh.id,
      lines: [
        { lineType: 'ITEM', refId: rawMat.id, quantityPerParent: 2, issueMethod: 'BACKFLUSH' },
        { lineType: 'RESOURCE', refId: cnc.id, quantityPerParent: 1, issueMethod: 'BACKFLUSH' },
      ],
    });
    // Costo rollup = 2 * 80.000 + 1 * 40.000 = 200.000
    expect(bom.rolledUpUnitCostMinor).toBe(200_000);

    const prodOrder = await erp.manufacturing.createProductionOrder({
      actor: admin,
      bomId: bom.id,
      plannedQty: 5,
      startDateIso: '2026-05-01',
      dueDateIso: '2026-05-05',
      releaseImmediately: true,
    });
    await erp.manufacturing.issueForProduction({
      actor: admin,
      orderId: prodOrder.id,
      postingDateIso: '2026-05-02',
    });
    await expect(
      erp.manufacturing.cancelProductionOrder({ actor: admin, orderId: prodOrder.id })
    ).rejects.toThrow(/PROD_CANNOT_CANCEL_WITH_TRANSACTIONS/);

    // Recibo ligeramente menor para generar varianza WIP y verificar saldo 1.1.06 en 0 al cierre
    await erp.manufacturing.receiptFromProduction({
      actor: admin,
      orderId: prodOrder.id,
      postingDateIso: '2026-05-04',
      completedQty: 4,
    });
    const closedPo = await erp.manufacturing.closeProductionOrder({
      actor: admin,
      orderId: prodOrder.id,
      closingDateIso: '2026-05-05',
    });
    expect(closedPo.status).toBe('CLOSED');
    expect(closedPo.wipVarianceMinor).toBe(200_000); // 1M emitido - 800k recibido

    const tbAfterClose = await erp.accounting.getTrialBalance(tenantId, 'PYG');
    expect(tbAfterClose.balanced).toBe(true);
    const wipRow = tbAfterClose.rows.find((r) => r.accountCode === '1.1.06');
    expect(wipRow?.naturalBalanceMinor ?? 0).toBe(0);

    // ------------------------------------------------------------------------
    // GATE 11: MRP (LLC, PREVISIÓN EXPONENCIAL Y CONVERSIÓN ÚNICA)
    // ------------------------------------------------------------------------
    const forecast = erp.manufacturing.computeIntelligentForecast({
      historicalDemand: [10, 12, 14, 18],
      method: 'EXPONENTIAL_SMOOTHING',
      alpha: 0.5,
    });
    expect(forecast).toBeGreaterThanOrEqual(12);

    const mrpRes = await erp.manufacturing.runMrpWizard({
      actor: admin,
      scenarioName: 'Plan Mayo 2026',
      runDateIso: '2026-05-01',
      horizonEndDateIso: '2026-05-31',
      items: [
        {
          itemId: finished.id,
          sku: finished.sku,
          warehouseId: wh.id,
          grossDemandQty: 10,
          safetyStockQty: 2,
          minOrderQty: 5,
          orderMultipleQty: 5,
          leadTimeDays: 3,
          dueDateIso: '2026-05-20',
        },
        {
          itemId: rawMat.id,
          sku: rawMat.sku,
          warehouseId: wh.id,
          grossDemandQty: 5,
          safetyStockQty: 10,
          minOrderQty: 10,
          orderMultipleQty: 5,
          leadTimeDays: 5,
          dueDateIso: '2026-05-15',
        },
      ],
    });
    expect(mrpRes.recommendations.length).toBeGreaterThanOrEqual(1);
    const converted = await erp.manufacturing.convertMrpRecommendations({
      actor: admin,
      recommendationIds: [mrpRes.recommendations[0].id],
    });
    expect(converted[0].converted).toBe(true);

    await expect(
      erp.manufacturing.convertMrpRecommendations({
        actor: admin,
        recommendationIds: [mrpRes.recommendations[0].id],
      })
    ).rejects.toThrow(/MRP_RECOMMENDATION_ALREADY_CONVERTED/);

    // ------------------------------------------------------------------------
    // GATE 12: SERVICIO POSTVENTA (CONTRATOS, SLA PAUSA EN ON_HOLD, RESOLUCIÓN)
    // ------------------------------------------------------------------------
    const client = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Supermercado Ñeembucú',
      roles: ['CUSTOMER'],
    });
    await erp.service.createEquipmentCard({
      actor: admin,
      serialNumber: 'SN-GAB-7788',
      itemId: finished.id,
      partnerId: client.id,
      partnerName: client.name,
      warrantyStartDateIso: '2026-01-01',
      warrantyEndDateIso: '2026-12-31',
    });
    const contract = await erp.service.createServiceContract({
      actor: admin,
      coverageScope: 'SERIAL_NUMBER',
      partnerId: client.id,
      serialNumber: 'SN-GAB-7788',
      startDateIso: '2026-01-01',
      endDateIso: '2026-12-31',
      responseSlaBusinessHours: 4,
      resolutionSlaBusinessHours: 8,
    });

    const call = await erp.service.createServiceCall({
      actor: admin,
      partnerId: client.id,
      partnerName: client.name,
      serialNumber: 'SN-GAB-7788',
      queueCode: 'SOPORTE-CNC',
      subject: 'Calibración tablero eléctrico',
      openedAtIso: '2026-05-10T09:00:00Z',
    });
    expect(call.resolvedContractId).toBe(contract.id);

    // Pausar en ON_HOLD después de 60 minutos activos; luego reanudar 3 horas después sin contar pausa
    await erp.service.updateServiceCallStatus({
      actor: admin,
      callId: call.id,
      nextStatus: 'ON_HOLD',
      eventTimestampIso: '2026-05-10T10:00:00Z',
    });
    const resumed = await erp.service.updateServiceCallStatus({
      actor: admin,
      callId: call.id,
      nextStatus: 'IN_PROGRESS',
      eventTimestampIso: '2026-05-10T13:00:00Z',
    });
    expect(resumed.elapsedActiveMinutes).toBe(60);

    await expect(
      erp.service.assertQueueCanBeDeleted(tenantId, 'SOPORTE-CNC')
    ).rejects.toThrow(/SVC_QUEUE_HAS_OPEN_CALLS/);

    await expect(
      erp.service.updateServiceCallStatus({
        actor: admin,
        callId: call.id,
        nextStatus: 'CLOSED',
        eventTimestampIso: '2026-05-10T14:00:00Z',
      })
    ).rejects.toThrow(/SVC_RESOLUTION_REQUIRED/);

    await erp.service.postServiceCallExpense({
      actor: admin,
      input: {
        callId: call.id,
        postingDateIso: '2026-05-10',
        amountMinor: 150_000,
        memo: 'Reemplazo relé térmico en garantía',
      },
    });
    await erp.service.updateServiceCallStatus({
      actor: admin,
      callId: call.id,
      nextStatus: 'CLOSED',
      eventTimestampIso: '2026-05-10T14:00:00Z',
      resolutionSummary: 'Calibrado y relé reemplazado con prueba satisfactoria.',
    });

    // ------------------------------------------------------------------------
    // GATE 16: WEBHOOKS ANTI-SSRF/HMAC, DTW ATÓMICO, ODATA $BATCH Y SIFEN PY
    // ------------------------------------------------------------------------
    await expect(
      erp.integrations.registerWebhook({
        actor: admin,
        name: 'Intento SSRF Localhost',
        targetUrl: 'http://127.0.0.1:8080/hook',
        eventTypes: ['*'],
        signingSecret: 'super_secret_key_1234',
      })
    ).rejects.toThrow(/INT_WEBHOOK_FORBIDDEN_HOST/);

    const whOk = await erp.integrations.registerWebhook({
      actor: admin,
      name: 'Webhook Conector Externo',
      targetUrl: 'https://hooks.partner-cloud.com.py/sitto',
      eventTypes: ['erp.ar.invoice_posted'],
      signingSecret: 'super_secret_key_1234',
    });
    const sig = erp.integrations.signWebhookPayload({
      secret: 'super_secret_key_1234',
      timestampUnix: 1770000000,
      payloadJson: '{"ok":true}',
    });
    expect(sig).toMatch(/^[a-f0-9]{64}$/);
    expect(whOk.circuitState).toBe('CLOSED');

    const bpBeforeDtw = (await erp.mdm.listBusinessPartners(tenantId)).length;
    await expect(
      erp.integrations.runDtwImport({
        actor: admin,
        entityType: 'BUSINESS_PARTNER',
        commitMode: 'COMMIT_ALL_OR_NONE',
        rows: [{ name: 'Socio DTW Válido' }, { name: '' }],
      })
    ).rejects.toThrow(/DTW_ALL_OR_NONE_ROLLBACK/);
    expect((await erp.mdm.listBusinessPartners(tenantId)).length).toBe(bpBeforeDtw);

    const batchRes = await erp.integrations.executeODataBatch({
      actor: admin,
      requests: [
        { method: 'POST', collection: 'business_partners', payload: { name: 'Socio OData $batch', roles: ['CUSTOMER'] } },
        { method: 'GET', collection: 'business_partners' },
      ],
    });
    expect(batchRes[0].status).toBe(201);
    expect(batchRes[1].status).toBe(200);

    const sifen = erp.integrations.generateParaguaySifenDe({
      rucEmisorSinDv: '80012345',
      numeroDocumento: '0000001',
      fechaEmisionIso: '2026-05-15',
      totalGuaranies: 550_000,
      razonSocialEmisor: 'Manufactura Luque S.A.',
      razonSocialReceptor: 'Cliente Paraguay S.R.L.',
    });
    expect(sifen.cdc44).toHaveLength(44);
    expect(sifen.xmlDeV150).toContain('<dVerFor>150</dVerFor>');

    const tbFinal = await erp.accounting.getTrialBalance(tenantId, 'PYG');
    expect(tbFinal.balanced).toBe(true);
  });
});
