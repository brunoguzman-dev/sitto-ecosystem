import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { Mod01AdministrationPgService, type Mod01Context } from '../mod01-postgres.service';
import { PATCH as companySettingsPatch } from '@/app/api/v1/admin/company-settings/route';
import { POST as integrityAuditPost } from '@/app/api/v1/admin/utilities/integrity-audit/route';
import { POST as privacyAnonymizePost } from '@/app/api/v1/admin/privacy/anonymize/route';
import { POST as alertsPost } from '@/app/api/v1/admin/alerts/route';

const TEST_DB_URL =
  process.env.MOD01_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_db';

let pool: Pool;
let service: Mod01AdministrationPgService;
const runSuffix = Date.now().toString(36).toUpperCase();

beforeAll(() => {
  process.env.MOD01_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 6 });
  service = new Mod01AdministrationPgService(pool);
});

afterAll(async () => {
  await pool.end();
});

async function seedTestCompany(tag: string, overrides?: {
  valuation?: 'MOVING_AVERAGE' | 'FIFO';
  displayMode?: 'DIRECT' | 'INDIRECT';
  multiBranch?: boolean;
}) {
  const created = await service.createCompany({
    companyCode: `G01-${tag}-${runSuffix}`,
    legalName: `Empresa Gate 01 ${tag} S.A.`,
    taxId: '80000111-7',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    defaultValuationMethod: overrides?.valuation ?? 'MOVING_AVERAGE',
    exchangeRateDisplayMode: overrides?.displayMode ?? 'DIRECT',
    isMultiBranchEnabled: overrides?.multiBranch ?? false,
    adminUserCode: `admin_${tag.toLowerCase()}`,
    adminEmail: `admin.${tag.toLowerCase()}.${runSuffix}@sitto.test`,
  });
  const ctx: Mod01Context = {
    companyId: created.company.companyId,
    userId: created.adminUser.userId,
    branchId: created.mainBranch.branchId,
  };
  return { ...created, ctx };
}

describe('Gate 01 — Módulo 01 Gestión (PostgreSQL 17 + RLS Real)', () => {
  it('Test 1: Períodos contables (generador 12 meses, anti-solapamiento y estados UNLOCKED_EXCEPT_SALES / CLOSING_PERIOD / LOCKED)', async () => {
    const { ctx, defaultPeriodIndId } = await seedTestCompany('T1');

    const periods = await service.generateFiscalYear(ctx, {
      fiscalYear: 2026,
      subperiodType: 'MONTH',
      periodIndId: defaultPeriodIndId,
    });
    expect(periods).toHaveLength(12);
    expect(periods[0].periodCode).toBe('2026-01');
    expect(periods[11].periodCode).toBe('2026-12');

    // Intento de solapamiento -> 409 ADM_PERIOD_OVERLAP
    await expect(
      service.createPostingPeriod(ctx, {
        periodCode: '2026-SOLAP',
        periodName: 'Solapado',
        fiscalYear: 2026,
        subperiodType: 'MONTH',
        subperiodNum: 13,
        postingDateFrom: '2026-06-15',
        postingDateTo: '2026-07-15',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'ADM_PERIOD_OVERLAP' });

    // UNLOCKED_EXCEPT_SALES bloquea ventas (ObjType 13) pero permite compras (ObjType 18)
    const mar = periods[2];
    await service.updatePeriodStatus(ctx, mar.periodId, 'UNLOCKED_EXCEPT_SALES');
    await expect(
      service.validatePostingPeriod(ctx, { postingDate: '2026-03-10', objType: 13 })
    ).rejects.toMatchObject({ statusCode: 403, code: 'ADM_PERIOD_SALES_BLOCKED' });
    const allowedPurch = await service.validatePostingPeriod(ctx, {
      postingDate: '2026-03-10',
      objType: 18,
    });
    expect(allowedPurch.periodCode).toBe('2026-03');

    // CLOSING_PERIOD requiere permiso ADM.PERIOD.POST_CLOSING_PERIOD para usuarios normales
    const opUser = await service.createUser(ctx, {
      userCode: 'contable1',
      fullName: 'Analista Contable',
      email: `contable.${runSuffix}@sitto.test`,
      isSuperuser: false,
    });
    const feb = periods[1];
    await service.updatePeriodStatus(ctx, feb.periodId, 'CLOSING_PERIOD');

    await expect(
      service.validatePostingPeriod(ctx, {
        postingDate: '2026-02-15',
        objType: 30,
        actorUserId: opUser.userId,
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'ADM_PERIOD_CLOSING_NO_PERM' });

    await service.assignUserPermission(ctx, {
      subjectType: 'USER',
      subjectId: opUser.userId,
      permObjId: 'ADM.PERIOD.POST_CLOSING_PERIOD',
      accessLevel: 'FULL',
    });
    const closingAllowed = await service.validatePostingPeriod(ctx, {
      postingDate: '2026-02-15',
      objType: 30,
      actorUserId: opUser.userId,
    });
    expect(closingAllowed.periodStatus).toBe('CLOSING_PERIOD');

    // LOCKED bloquea incluso al Superusuario
    const jan = periods[0];
    await service.updatePeriodStatus(ctx, jan.periodId, 'LOCKED');
    await expect(
      service.validatePostingPeriod(ctx, {
        postingDate: '2026-01-20',
        objType: 30,
        actorUserId: ctx.userId,
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'ADM_PERIOD_STATUS_LOCKED' });
  });

  it('Test 2: Saldos Iniciales G/L bloquean cuentas de control, contabilizan TransType -2 y bloquean parámetros estructurales vía API', async () => {
    const { ctx } = await seedTestCompany('T2');

    const ctrlAcct = await service.upsertChartAccount(ctx, {
      accountCode: '110200001',
      accountName: 'Clientes Nacionales Control',
      isControlAccount: true,
    });
    const cashAcct = await service.upsertChartAccount(ctx, {
      accountCode: '110100001',
      accountName: 'Caja Central PYG',
      isControlAccount: false,
    });
    const bridgeAcct = await service.upsertChartAccount(ctx, {
      accountCode: '310000001',
      accountName: 'Saldos Iniciales Puente',
    });

    // Editable antes de contabilizar
    const preUpdated = await service.updateCompanySettings(ctx, { decimalsAmounts: 2 });
    expect(preUpdated.decimalsAmounts).toBe(2);

    // Rechazar carga directa sobre cuenta control
    await expect(
      service.postOpeningBalances(ctx, {
        obType: 'GL_ACCOUNT',
        postingDate: '2026-01-01',
        offsetAccountId: bridgeAcct.accountId,
        lines: [{ accountId: ctrlAcct.accountId, debitLc: '5000000', creditLc: '0' }],
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'ADM_OB_CONTROL_ACCOUNT_FORBIDDEN' });

    // Carga válida sobre cuenta G/L
    const posted = await service.postOpeningBalances(ctx, {
      obType: 'GL_ACCOUNT',
      postingDate: '2026-01-01',
      offsetAccountId: bridgeAcct.accountId,
      lines: [{ accountId: cashAcct.accountId, debitLc: '25000000', creditLc: '0' }],
    });
    expect(posted.journalEntryId).toBeTruthy();
    expect(posted.postedTotalLc).toBe('25000000.0000');

    // Bloqueo irreversible post-transacción en PATCH /api/v1/admin/company-settings
    const lockRes = await companySettingsPatch(
      new NextRequest('http://localhost:3000/api/v1/admin/company-settings', {
        method: 'PATCH',
        headers: {
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
          'content-type': 'application/json',
        },
        body: JSON.stringify({ defaultValuationMethod: 'FIFO', localCurrency: 'USD' }),
      })
    );
    expect(lockRes.status).toBe(409);
    const lockJson = (await lockRes.json()) as { code: string };
    expect(lockJson.code).toBe('ADM_SETTING_LOCKED_AFTER_POSTING');
  });

  it('Test 3: Monedas, Tipos de Cambio DIRECT/INDIRECT, Triangulación exacta ErpDecimal y Condiciones de Pago 100%', async () => {
    const directCo = await seedTestCompany('T3D', { displayMode: 'DIRECT' });
    await service.upsertExchangeRatesBulk(directCo.ctx, [
      { currencyCode: 'USD', rateDate: '2026-05-10', rate: '7550', source: 'CENTRAL_BANK_API' },
    ]);
    const convDirect = await service.convertToLocalCurrency(directCo.ctx, {
      currencyCode: 'USD',
      rateDate: '2026-05-10',
      amount: '100',
    });
    expect(convDirect.localAmount).toBe('755000');
    expect(convDirect.mode).toBe('DIRECT');

    // Falta tasa en otra fecha -> 409 ADM_MISSING_EXCHANGE_RATE
    await expect(
      service.convertToLocalCurrency(directCo.ctx, {
        currencyCode: 'EUR',
        rateDate: '2026-05-11',
        amount: '100',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'ADM_MISSING_EXCHANGE_RATE' });

    // Modo INDIRECT (división decimal exacta)
    const indirectCo = await seedTestCompany('T3I', { displayMode: 'INDIRECT' });
    await service.upsertExchangeRatesBulk(indirectCo.ctx, [
      { currencyCode: 'USD', rateDate: '2026-05-10', rate: '0.00012500', source: 'MANUAL' },
    ]);
    const convIndirect = await service.convertToLocalCurrency(indirectCo.ctx, {
      currencyCode: 'USD',
      rateDate: '2026-05-10',
      amount: '100',
    });
    expect(convIndirect.localAmount).toBe('800000');

    // Triangulación exacta EUR -> USD -> PYG sin redondeo prematuro
    const tri = service.convertWithTriangulation({
      amount: '100',
      foreignToSystemRate: '1.125',
      systemToLocalRate: '7550',
      foreignToSystemMode: 'DIRECT',
      systemToLocalMode: 'DIRECT',
      decimals: 0,
    });
    expect(tri.systemAmount).toBe('113');
    expect(tri.localAmount).toBe('849375');

    // Cuotas de condición de pago: rechazo si suma != 100%, éxito al sumar 100%
    await expect(
      service.createPaymentTerms(directCo.ctx, {
        name: 'Inválida 99%',
        installments: [
          { daysOffset: 30, percentage: '50' },
          { daysOffset: 60, percentage: '49' },
        ],
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'ADM_PAYMENT_TERMS_INVALID_SUM' });

    const validPt = await service.createPaymentTerms(directCo.ctx, {
      name: 'Crédito 50/50',
      installments: [
        { daysOffset: 30, percentage: '50' },
        { daysOffset: 60, percentage: '50' },
      ],
    });
    expect(validPt.paymentTermsId).toBeGreaterThan(0);
  });

  it('Test 4: Saldos Iniciales Inventario FIFO + Socio de Negocio + Verificador de Integridad Contable (4/4 OK)', async () => {
    const { ctx, mainBranch } = await seedTestCompany('T4', { valuation: 'FIFO' });
    const bridge = await service.upsertChartAccount(ctx, {
      accountCode: '310000001',
      accountName: 'Puente Saldos Iniciales',
    });
    const invAcct = await service.upsertChartAccount(ctx, {
      accountCode: '110400001',
      accountName: 'Inventario Mercaderías FIFO',
      isInventoryAccount: true,
    });
    const arCtrl = await service.upsertChartAccount(ctx, {
      accountCode: '110200001',
      accountName: 'Deudores Control',
      isControlAccount: true,
    });
    const wh = await service.createWarehouse(ctx, {
      warehouseCode: 'WH-01',
      name: 'Almacén Principal',
      branchId: mainBranch.branchId,
      inventoryAccountId: invAcct.accountId,
    });
    const bp = await service.createBusinessPartner(ctx, {
      bpCode: 'C-OPEN-01',
      bpName: 'Cliente Apertura S.A.',
      bpType: 'CUSTOMER',
      controlAccountId: arCtrl.accountId,
      creditLimitLc: '20000000',
    });

    const invOb = await service.postOpeningBalances(ctx, {
      obType: 'INVENTORY',
      postingDate: '2026-01-01',
      offsetAccountId: bridge.accountId,
      lines: [
        {
          itemId: 5001,
          itemCode: 'SKU-5001',
          warehouseId: wh.warehouseId,
          valuationMethod: 'FIFO',
          quantity: '10',
          unitCostLc: '150000',
        },
        {
          itemId: 5002,
          itemCode: 'SKU-5002',
          warehouseId: wh.warehouseId,
          valuationMethod: 'FIFO',
          quantity: '5',
          unitCostLc: '200000',
        },
      ],
    });
    expect(invOb.postedTotalLc).toBe('2500000.0000');

    await service.postOpeningBalances(ctx, {
      obType: 'BUSINESS_PARTNER',
      postingDate: '2026-01-01',
      offsetAccountId: bridge.accountId,
      lines: [{ bpId: bp.bpId, debitLc: '3500000', creditLc: '0' }],
    });

    // Ejecutar endpoint real POST /api/v1/admin/utilities/integrity-audit
    const auditRes = await integrityAuditPost(
      new NextRequest('http://localhost:3000/api/v1/admin/utilities/integrity-audit', {
        method: 'POST',
        headers: {
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
        },
        body: JSON.stringify({}),
      })
    );
    expect(auditRes.status).toBe(200);
    const report = (await auditRes.json()) as {
      healthy: boolean;
      checks: Array<{ code: string; passed: boolean; discrepancyCount: number }>;
    };
    expect(report.healthy).toBe(true);
    expect(report.checks).toHaveLength(4);
    for (const c of report.checks) {
      expect(c.passed).toBe(true);
      expect(c.discrepancyCount).toBe(0);
    }
  });

  it('Test 5: Sandbox SQL Alertas (erp_readonly_role + AST bloquea DELETE/DROP/stacked, ejecuta SELECT válido y crea mensaje)', async () => {
    const { ctx } = await seedTestCompany('T5');
    const arCtrl = await service.upsertChartAccount(ctx, {
      accountCode: '110200001',
      accountName: 'Clientes Control',
      isControlAccount: true,
    });
    await service.createBusinessPartner(ctx, {
      bpCode: 'C-ALERT-1',
      bpName: 'Cliente Alerta S.A.',
      bpType: 'CUSTOMER',
      controlAccountId: arCtrl.accountId,
    });

    // Intentos peligrosos rechazados en API y Servicio
    const badRes = await alertsPost(
      new NextRequest('http://localhost:3000/api/v1/admin/alerts', {
        method: 'POST',
        headers: {
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Ataque SQL',
          alertType: 'USER_QUERY',
          querySql: 'SELECT 1; DELETE FROM bp_master',
        }),
      })
    );
    expect(badRes.status).toBe(400);
    const badJson = (await badRes.json()) as { code: string };
    expect(badJson.code).toBe('ADM_ALERT_SQL_UNSAFE');

    await expect(
      service.executeAlertQueryReadOnly(ctx, 'DROP TABLE adm_users')
    ).rejects.toMatchObject({ statusCode: 400, code: 'ADM_ALERT_SQL_UNSAFE' });

    // Confirmar en PostgreSQL kernel que erp_readonly_role bloquea mutación directa
    await expect(
      service.withReadOnlySandbox(ctx, async (client) => {
        await client.query(`DELETE FROM bp_master WHERE company_id = $1`, [ctx.companyId]);
      })
    ).rejects.toThrow();

    // SELECT válido genera mensaje en inbox interno
    const goodAlert = await service.createAndEvaluateAlert(ctx, {
      name: 'Listado Socios Activos',
      alertType: 'USER_QUERY',
      priority: 'HIGH',
      querySql: "SELECT bp_code, bp_name FROM bp_master WHERE bp_code = 'C-ALERT-1'",
    });
    expect(goodAlert.matchedRows).toBe(1);
    expect(goodAlert.messageId).toBeTruthy();

    const feed = await service.listAlertsAndMessages(ctx);
    expect(feed.messages.length).toBeGreaterThanOrEqual(1);
  });

  it('Test 6: Flujo de Aprobación + Sustituto Temporal (on_behalf_of_user_id) + Protección Último Superusuario', async () => {
    const { ctx } = await seedTestCompany('T6');

    const gerente = await service.createUser(ctx, {
      userCode: 'gerente_aprob',
      fullName: 'Gerente Titular',
      email: `gerente.${runSuffix}@sitto.test`,
      isSuperuser: false,
    });
    const sustituto = await service.createUser(ctx, {
      userCode: 'subgerente',
      fullName: 'Subgerente Sustituto',
      email: `sustituto.${runSuffix}@sitto.test`,
      isSuperuser: false,
    });

    const wf = await service.createApprovalWorkflowSetup(ctx, {
      stageName: 'Etapa Dirección',
      requiredApprovals: 1,
      authorizerUserIds: [gerente.userId],
      templateName: 'Pedidos Excepcionales',
      objType: 17,
    });

    const today = new Date().toISOString().slice(0, 10);
    await service.registerApprovalSubstitute(ctx, {
      originalUserId: gerente.userId,
      substituteUserId: sustituto.userId,
      templateId: wf.templateId,
      validFrom: today,
      validTo: '2030-12-31',
    });

    const req = await service.createApprovalRequest(ctx, {
      templateId: wf.templateId,
      draftEntry: 9001,
      objType: 17,
      originatorUserId: ctx.userId,
    });

    const decision = await service.decideApprovalRequest(ctx, {
      requestId: req.requestId,
      decidedByUserId: sustituto.userId,
      decision: 'APPROVE',
      comment: 'Aprobado por suplencia autorizada',
      decisionDate: today,
    });
    expect(decision.status).toBe('APPROVED');
    expect(decision.decidedByUserId).toBe(sustituto.userId);
    expect(decision.onBehalfOfUserId).toBe(gerente.userId);

    // Protección último superusuario activo
    await expect(
      service.updateUserPrivileges(ctx, ctx.userId, { isSuperuser: false })
    ).rejects.toMatchObject({ statusCode: 409, code: 'ADM_LAST_SUPERUSER_PROTECTED' });
  });

  it('Test 7: Propiedad de Datos (SELF/SUBORDINATE vs PEER) y Aislamiento Estricto Multi-Sucursal', async () => {
    const { ctx, mainBranch } = await seedTestCompany('T7');
    const suc2 = await service.createBranch(ctx, {
      branchCode: 'SUC-02',
      name: 'Sucursal Norte',
    });
    await service.activateMultiBranchLate(ctx);

    const gerente = await service.createUser(ctx, {
      userCode: 'gerente_com',
      fullName: 'Gerente Comercial',
      email: `gc.${runSuffix}@sitto.test`,
      defaultBranchId: mainBranch.branchId,
      branchIds: [mainBranch.branchId, suc2.branchId],
    });
    const vendedorA = await service.createUser(ctx, {
      userCode: 'vend_a',
      fullName: 'Vendedor A',
      email: `va.${runSuffix}@sitto.test`,
      managerUserId: gerente.userId,
      defaultBranchId: mainBranch.branchId,
      branchIds: [mainBranch.branchId],
    });
    const vendedorB = await service.createUser(ctx, {
      userCode: 'vend_b',
      fullName: 'Vendedor B',
      email: `vb.${runSuffix}@sitto.test`,
      managerUserId: gerente.userId,
      defaultBranchId: suc2.branchId,
      branchIds: [suc2.branchId],
    });

    await service.updateCompanySettings(ctx, { enableDataOwnership: true });
    await service.setDataOwnershipMatrix(ctx, [
      { objType: 17, relationship: 'SELF', accessLevel: 'FULL' },
      { objType: 17, relationship: 'SUBORDINATE', accessLevel: 'FULL' },
      { objType: 17, relationship: 'PEER', accessLevel: 'NONE' },
    ]);

    const arCtrl = await service.upsertChartAccount(ctx, {
      accountCode: '110200001',
      accountName: 'Clientes Control',
      isControlAccount: true,
    });
    const bp = await service.createBusinessPartner(ctx, {
      bpCode: 'C-OWN-01',
      bpName: 'Cliente Jerarquía S.A.',
      bpType: 'CUSTOMER',
      controlAccountId: arCtrl.accountId,
    });

    await service.createDocSnapshot(ctx, {
      objType: 17,
      bpId: bp.bpId,
      bpCode: bp.bpCode,
      bpNameSnapshot: 'Cliente Jerarquía S.A.',
      ownerUserId: vendedorA.userId,
      branchId: mainBranch.branchId,
      docTotalLc: '1000000',
      postingDate: '2026-04-01',
    });
    await service.createDocSnapshot(ctx, {
      objType: 17,
      bpId: bp.bpId,
      bpCode: bp.bpCode,
      bpNameSnapshot: 'Cliente Jerarquía S.A.',
      ownerUserId: vendedorB.userId,
      branchId: suc2.branchId,
      docTotalLc: '2000000',
      postingDate: '2026-04-01',
    });

    // Vendedor A ve solo su propio documento
    const visibleToA = await service.getAccessibleDocuments(ctx, {
      actorUserId: vendedorA.userId,
      objType: 17,
    });
    expect(visibleToA).toHaveLength(1);
    expect(visibleToA[0].ownerUserId).toBe(vendedorA.userId);
    expect(visibleToA[0].relationship).toBe('SELF');

    // Vendedor A no puede consultar sucursal SUC-02 no asignada
    await expect(
      service.getAccessibleDocuments(ctx, {
        actorUserId: vendedorA.userId,
        objType: 17,
        requestedBranchId: suc2.branchId,
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'ADM_BRANCH_UNAUTHORIZED' });

    // Gerente C autorizado en ambas sucursales ve documentos de ambos subordinados
    const visibleToMgr = await service.getAccessibleDocuments(ctx, {
      actorUserId: gerente.userId,
      objType: 17,
    });
    expect(visibleToMgr).toHaveLength(2);
    expect(visibleToMgr.every((d) => d.relationship === 'SUBORDINATE' && d.accessLevel === 'FULL')).toBe(true);
  });

  it('Test 8: Privacidad GDPR/LGPD bloquea saldo/docs abiertos/retención y anonimiza PII preservando montos y asientos', async () => {
    const { ctx } = await seedTestCompany('T8');
    const bridge = await service.upsertChartAccount(ctx, {
      accountCode: '310000001',
      accountName: 'Puente Saldos',
    });
    const arCtrl = await service.upsertChartAccount(ctx, {
      accountCode: '110200001',
      accountName: 'Deudores Control',
      isControlAccount: true,
    });

    await service.registerPiiPolicy(ctx, {
      entityTable: 'bp_master',
      columnName: 'bp_name',
      classification: 'PERSONAL',
      anonymizationRule: 'PSEUDONYM',
      retentionDays: 1825,
    });

    // Caso 1: Socio con saldo pendiente -> 409 ADM_GDPR_OPEN_BALANCE
    const bpWithBal = await service.createBusinessPartner(ctx, {
      bpCode: 'C-BAL-1',
      bpName: 'Juan Pérez Deudor',
      bpType: 'CUSTOMER',
      taxId: '4512980-0',
      controlAccountId: arCtrl.accountId,
    });
    await service.postOpeningBalances(ctx, {
      obType: 'BUSINESS_PARTNER',
      postingDate: '2026-01-01',
      offsetAccountId: bridge.accountId,
      lines: [{ bpId: bpWithBal.bpId, debitLc: '500000', creditLc: '0' }],
    });
    await expect(
      service.anonymizeBusinessPartnerPii(ctx, { bpId: bpWithBal.bpId })
    ).rejects.toMatchObject({ statusCode: 409, code: 'ADM_GDPR_OPEN_BALANCE' });

    // Caso 2: Socio con documento OPEN -> 409 ADM_GDPR_OPEN_DOCS
    const bpOpenDoc = await service.createBusinessPartner(ctx, {
      bpCode: 'C-OPEN-2',
      bpName: 'María Gómez Abierta',
      bpType: 'CUSTOMER',
      taxId: '3321980-0',
      controlAccountId: arCtrl.accountId,
      lastTxDate: '2018-01-01',
    });
    await service.createDocSnapshot(ctx, {
      objType: 13,
      bpId: bpOpenDoc.bpId,
      bpCode: bpOpenDoc.bpCode,
      bpNameSnapshot: 'María Gómez Abierta',
      bpTaxIdSnapshot: '3321980-0',
      docStatus: 'OPEN',
      ownerUserId: ctx.userId,
      docTotalLc: '1250000',
      taxTotalLc: '113636',
      postingDate: '2018-01-01',
    });
    await expect(
      service.anonymizeBusinessPartnerPii(ctx, { bpId: bpOpenDoc.bpId })
    ).rejects.toMatchObject({ statusCode: 409, code: 'ADM_GDPR_OPEN_DOCS' });

    // Caso 3: Socio dentro de ventana legal de retención -> 409 ADM_GDPR_RETENTION_ACTIVE
    const bpRecent = await service.createBusinessPartner(ctx, {
      bpCode: 'C-RET-3',
      bpName: 'Carlos Retención Reciente',
      bpType: 'CUSTOMER',
      taxId: '2211445-9',
      controlAccountId: arCtrl.accountId,
      lastTxDate: '2025-06-01',
    });
    await expect(
      service.anonymizeBusinessPartnerPii(ctx, { bpId: bpRecent.bpId })
    ).rejects.toMatchObject({ statusCode: 409, code: 'ADM_GDPR_RETENTION_ACTIVE' });

    // Caso 4: Elegible (saldo 0, docs CLOSED, > 1825 días) -> Anonimiza PII vía API preservando totales contables
    const bpEligible = await service.createBusinessPartner(ctx, {
      bpCode: 'C-GDPR-OK',
      bpName: 'Lucía Histórico 2018',
      bpType: 'CUSTOMER',
      taxId: '1888999-9',
      email: 'lucia.2018@correo.py',
      addressStreet: 'Av. España 1234',
      controlAccountId: arCtrl.accountId,
      lastTxDate: '2018-03-15',
    });
    await service.createDocSnapshot(ctx, {
      objType: 13,
      bpId: bpEligible.bpId,
      bpCode: bpEligible.bpCode,
      bpNameSnapshot: 'Lucía Histórico 2018',
      bpTaxIdSnapshot: '1888999-9',
      bpAddressSnapshot: 'Av. España 1234',
      docStatus: 'CLOSED',
      ownerUserId: ctx.userId,
      docTotalLc: '4850000.0000',
      taxTotalLc: '440909.0000',
      postingDate: '2018-03-15',
    });

    const apiRes = await privacyAnonymizePost(
      new NextRequest('http://localhost:3000/api/v1/admin/privacy/anonymize', {
        method: 'POST',
        headers: {
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
          'content-type': 'application/json',
        },
        body: JSON.stringify({ bpId: bpEligible.bpId }),
      })
    );
    expect(apiRes.status).toBe(200);
    const anon = (await apiRes.json()) as {
      pseudonymName: string;
      anonymizedSnapshotsCount: number;
      financialTotalsPreserved: boolean;
    };
    expect(anon.pseudonymName).toMatch(/^ANON-/);
    expect(anon.anonymizedSnapshotsCount).toBe(1);
    expect(anon.financialTotalsPreserved).toBe(true);

    // Verificar en DB con RLS que snapshot conservó totales y borró PII
    const verify = await service.withCompanyTx(ctx, async (client) => {
      const sn = await client.query(
        `SELECT bp_name_snapshot, bp_tax_id_snapshot, doc_total_lc, tax_total_lc
         FROM mkt_doc_snapshots WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bpEligible.bpId]
      );
      return sn.rows[0];
    });
    expect(verify.bp_name_snapshot).toBe(anon.pseudonymName);
    expect(verify.doc_total_lc).toBe('4850000.0000');
    expect(verify.tax_total_lc).toBe('440909.0000');

    // Auditoría de integridad sigue 100% saludable tras anonimizar
    const postAudit = await service.runIntegrityAudit(ctx);
    expect(postAudit.healthy).toBe(true);
  });
});
