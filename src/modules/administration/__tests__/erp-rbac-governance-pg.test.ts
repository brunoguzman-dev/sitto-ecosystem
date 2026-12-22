import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';

const TEST_IAM_URL =
  process.env.TEST_IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_test';
const TEST_MOD01_URL =
  process.env.TEST_MOD01_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_test';
const TEST_MOD02_URL =
  process.env.TEST_MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

// Aislar estrictamente las URLs a las bases *_test antes de cargar los singletons PG.
process.env.IAM_DATABASE_URL = TEST_IAM_URL;
process.env.MOD01_DATABASE_URL = TEST_MOD01_URL;
process.env.MOD02_DATABASE_URL = TEST_MOD02_URL;

describe('ERP RBAC, Privacidad, Creación Atómica y Revocación Inmediata (QA-01..06)', () => {
  const runId = crypto.randomBytes(4).toString('hex');
  const iamPool = new Pool({ connectionString: TEST_IAM_URL });
  const mod01Pool = new Pool({ connectionString: TEST_MOD01_URL });
  const mod02Pool = new Pool({ connectionString: TEST_MOD02_URL });

  let ownerAccountId = '';
  let freeAccountId = '';
  let companyAId = 0;
  let companyBId = 0;
  let companyACode = '';
  let companyBCode = '';
  let ownerAUserId = 0;
  let branchA1Id = 0;
  let freeUserAId = 0;
  let freeErpToken = '';
  let ownerSessionToken = '';

  let createCompanyInvite: typeof import('../erp-governance-pg.service').createCompanyInvite;
  let createErpSession: typeof import('../erp-governance-pg.service').createErpSession;
  let getMemberActorContext: typeof import('../erp-governance-pg.service').getMemberActorContext;
  let listCompanyInvites: typeof import('../erp-governance-pg.service').listCompanyInvites;
  let previewInviteByToken: typeof import('../erp-governance-pg.service').previewInviteByToken;
  let processIamSyncOutboxBatch: typeof import('../erp-governance-pg.service').processIamSyncOutboxBatch;
  let redeemCompanyInvite: typeof import('../erp-governance-pg.service').redeemCompanyInvite;
  let updateMemberGovernance: typeof import('../erp-governance-pg.service').updateMemberGovernance;
  let validateErpSessionByToken: typeof import('../erp-governance-pg.service').validateErpSessionByToken;
  let provisionCompanyMemberWithCredentials: typeof import('../erp-governance-pg.service').provisionCompanyMemberWithCredentials;
  let revokeAllActiveErpSessionsForAccount: typeof import('../erp-governance-pg.service').revokeAllActiveErpSessionsForAccount;
  let getActiveErpSessionForAccount: typeof import('../erp-governance-pg.service').getActiveErpSessionForAccount;
  let Mod01AdministrationPgService: typeof import('../mod01-postgres.service').Mod01AdministrationPgService;
  let Mod03CrmPgService: typeof import('@/modules/crm/mod03-postgres.service').Mod03CrmPgService;
  let Mod05SalesPgService: typeof import('@/modules/sales/mod05-postgres.service').Mod05SalesPgService;
  let resolveProductEntitlements: typeof import('@/iam/sitto-id-domain').resolveProductEntitlements;
  let resolveMaxErpCompaniesForPlan: typeof import('@/iam/sitto-id-domain').resolveMaxErpCompaniesForPlan;
  let resolveEffectivePermissions: typeof import('../erp-rbac-domain').resolveEffectivePermissions;
  let resolveErpLandingRoute: typeof import('../erp-rbac-domain').resolveErpLandingRoute;
  let resolveReportingRightsFromRequest: typeof import('@/modules/reporting/reporting-http').resolveReportingRightsFromRequest;
  let assertCanAssignRole: typeof import('../erp-rbac-domain').assertCanAssignRole;

  let mod01Svc: InstanceType<typeof Mod01AdministrationPgService>;
  let mod03Svc: InstanceType<typeof Mod03CrmPgService>;
  let mod05Svc: InstanceType<typeof Mod05SalesPgService>;

  beforeAll(async () => {
    const gov = await import('../erp-governance-pg.service');
    createCompanyInvite = gov.createCompanyInvite;
    createErpSession = gov.createErpSession;
    getMemberActorContext = gov.getMemberActorContext;
    listCompanyInvites = gov.listCompanyInvites;
    previewInviteByToken = gov.previewInviteByToken;
    processIamSyncOutboxBatch = gov.processIamSyncOutboxBatch;
    redeemCompanyInvite = gov.redeemCompanyInvite;
    updateMemberGovernance = gov.updateMemberGovernance;
    validateErpSessionByToken = gov.validateErpSessionByToken;
    provisionCompanyMemberWithCredentials = gov.provisionCompanyMemberWithCredentials;
    revokeAllActiveErpSessionsForAccount = gov.revokeAllActiveErpSessionsForAccount;
    getActiveErpSessionForAccount = gov.getActiveErpSessionForAccount;

    const mod01Mod = await import('../mod01-postgres.service');
    Mod01AdministrationPgService = mod01Mod.Mod01AdministrationPgService;
    mod01Svc = new Mod01AdministrationPgService(mod01Pool);

    const mod03Mod = await import('@/modules/crm/mod03-postgres.service');
    Mod03CrmPgService = mod03Mod.Mod03CrmPgService;
    mod03Svc = new Mod03CrmPgService(mod02Pool);

    const mod05Mod = await import('@/modules/sales/mod05-postgres.service');
    Mod05SalesPgService = mod05Mod.Mod05SalesPgService;
    mod05Svc = new Mod05SalesPgService(mod02Pool);

    const idDomain = await import('@/iam/sitto-id-domain');
    resolveProductEntitlements = idDomain.resolveProductEntitlements;
    resolveMaxErpCompaniesForPlan = idDomain.resolveMaxErpCompaniesForPlan;

    const rbac = await import('../erp-rbac-domain');
    resolveEffectivePermissions = rbac.resolveEffectivePermissions;
    resolveErpLandingRoute = rbac.resolveErpLandingRoute;
    assertCanAssignRole = rbac.assertCanAssignRole;

    const rpt = await import('@/modules/reporting/reporting-http');
    resolveReportingRightsFromRequest = rpt.resolveReportingRightsFromRequest;

    const { generateUuidV7 } = await import('@/iam/crypto');
    ownerAccountId = generateUuidV7();
    freeAccountId = generateUuidV7();

    await iamPool.query(
      `INSERT INTO iam_accounts (sitto_account_id, handle, full_name, primary_email, password_hash, status)
       VALUES
         ($1, $3, 'Propietario Alpha', $4, 'scrypt:dummy', 'ACTIVE'),
         ($2, $5, 'Invitado Free', $6, 'scrypt:dummy', 'ACTIVE')`,
      [
        ownerAccountId,
        freeAccountId,
        `owner.${runId}`,
        `owner.${runId}@sitto.test`,
        `free.${runId}`,
        `free.${runId}@sitto.test`,
      ]
    );
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await iamPool.query(`DELETE FROM iam_accounts WHERE sitto_account_id = ANY($1::UUID[])`, [
      [ownerAccountId, freeAccountId].filter(Boolean),
    ]).catch(() => undefined);
    await iamPool.end().catch(() => undefined);
    await mod01Pool.end().catch(() => undefined);
    await mod02Pool.end().catch(() => undefined);
  });

  it('QA-03: crea empresa atómica en borrador (sin RUC), sucursal 001, CF-0001, OWNER_ADMIN y bloquea timbrado sin RUC', async () => {
    companyACode = `QA-A-${runId.toUpperCase()}`;
    companyBCode = `QA-B-${runId.toUpperCase()}`;

    const createdA = await mod01Svc.createCompany({
      companyCode: companyACode,
      legalName: `Empresa Alpha ${runId} S.A.`,
      taxId: null, // Borrador sin RUC
      countryCode: 'PY',
      founderSittoAccountId: ownerAccountId,
      founderHandle: `owner.${runId}`,
      adminEmail: `owner.${runId}@sitto.test`,
      idempotencyKey: `idem-${runId}-a`,
      syncToMod02: true,
    });

    companyAId = createdA.company.companyId;
    ownerAUserId = createdA.adminUser.userId;
    branchA1Id = createdA.mainBranch.branchId;

    expect(createdA.company.taxId).toBeNull();
    expect(createdA.company.isTaxReady).toBe(false);
    expect(createdA.mainBranch.branchCode).toBe('001');
    expect(createdA.adminUser.roleCode).toBe('OWNER_ADMIN');
    expect(createdA.adminUser.isPrimaryOwner).toBe(true);

    // Verificar cliente real CF-0001 (Consumidor Final / Innominado) en bp_master bajo FORCE RLS
    const bpRes = await mod01Svc.withCompanyTx(
      { companyId: companyAId, userId: ownerAUserId },
      async (client) => {
        return client.query<{ bp_code: string; bp_name: string }>(
          `SELECT bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_code = 'CF-0001'`,
          [companyAId]
        );
      }
    );
    expect(bpRes.rows[0]?.bp_code).toBe('CF-0001');
    expect(bpRes.rows[0]?.bp_name).toContain('Consumidor Final');

    // Timbrado DNIT debe fallar con 422 ADM_RUC_REQUIRED_FOR_TIMBRADO en empresa borrador sin RUC
    await expect(
      mod01Svc.createPyTimbrado(
        { companyId: companyAId, userId: ownerAUserId },
        {
          timbradoNumber: '16842519',
          docTypeCode: 'FE',
          establishmentCode: '001',
          emissionPointCode: '001',
          validFrom: '2026-01-01',
          validTo: '2026-12-31',
        }
      )
    ).rejects.toMatchObject({ statusCode: 422, code: 'ADM_RUC_REQUIRED_FOR_TIMBRADO' });

    // Crear segunda empresa B con RUC válido para pruebas de aislamiento cross-tenant
    const createdB = await mod01Svc.createCompany({
      companyCode: companyBCode,
      legalName: `Empresa Beta ${runId} S.A.`,
      taxId: '80012345-0',
      countryCode: 'PY',
      adminUserCode: `boss.${runId}`,
      adminEmail: `boss.${runId}@sitto.test`,
      syncToMod02: true,
    });
    companyBId = createdB.company.companyId;
    expect(createdB.company.isTaxReady).toBe(true);

    // Drenar outbox hacia sitto_iam_test.iam_erp_memberships_projection
    const drained = await processIamSyncOutboxBatch(20);
    expect(drained.processed).toBeGreaterThanOrEqual(1);
    const projRes = await iamPool.query(
      `SELECT erp_company_id, role_code, membership_status
         FROM iam_erp_memberships_projection
        WHERE sitto_account_id = $1 AND erp_company_id = $2`,
      [ownerAccountId, companyAId]
    );
    expect(projRes.rows).toHaveLength(1);
    expect(projRes.rows[0].role_code).toBe('OWNER_ADMIN');
    expect(projRes.rows[0].membership_status).toBe('ACTIVE');
  });

  it('QA-01: enforces FORCE ROW LEVEL SECURITY cross-tenant e ignora spoofing x-sitto-rpt-* fuera de Vitest', async () => {
    // RLS físico bajo erp_app_user: Empresa B no ve datos de Empresa A
    const crossRows = await mod01Svc.withCompanyTx(
      { companyId: companyBId, userId: 1 },
      async (client) => {
        return client.query(`SELECT * FROM adm_users WHERE company_id = $1`, [companyAId]);
      }
    );
    expect(crossRows.rows).toHaveLength(0);

    // Fuera de VITEST, headers x-sitto-rpt-* nunca elevan privilegios
    vi.stubEnv('VITEST', '');
    try {
      const req = new NextRequest('https://erp.sitto.app/api/v1/reporting/catalog', {
        headers: {
          'x-sitto-rpt-superuser': 'true',
          'x-sitto-rpt-confidential': 'true',
        },
      });
      const rights = resolveReportingRightsFromRequest(req, true);
      expect(rights.isSuperuser).toBe(false);
      expect(rights.hasConfidentialAccess).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('QA-05 y QA-02: invitación protege privacidad de Sitto ID, exige consentimiento y habilita acceso FREE', async () => {
    const ownerActor = await getMemberActorContext(companyAId, ownerAUserId);

    const { invite, plainToken } = await createCompanyInvite(
      { companyId: companyAId, userId: ownerAUserId },
      ownerActor,
      {
        inviteType: 'PERSONAL',
        targetHandle: `free.${runId}`,
        presetRoleCode: 'CASHIER_POS',
        presetDataScope: 'BRANCH',
        presetBranchIds: [branchA1Id],
        presetPosRegisters: ['CAJA-01'],
      }
    );

    // El listado de invitaciones nunca expone correo/PII privado del usuario destino
    const listed = await listCompanyInvites({ companyId: companyAId, userId: ownerAUserId });
    const found = listed.find((i) => i.inviteId === invite.inviteId);
    expect(found).toBeDefined();
    expect(JSON.stringify(found)).not.toContain(`free.${runId}@sitto.test`);

    const preview = await previewInviteByToken(plainToken);
    expect(preview.companyCode).toBe(companyACode);
    expect(preview.presetRoleCode).toBe('CASHIER_POS');

    // Sin consentimiento explícito de privacidad -> 422 PRIVACY_CONSENT_REQUIRED
    await expect(
      redeemCompanyInvite({
        plainToken,
        sittoAccountId: freeAccountId,
        sittoHandle: `free.${runId}`,
        sittoFullName: 'Invitado Free',
        sittoEmail: `free.${runId}@sitto.test`,
        acceptPrivacyConsent: false,
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'PRIVACY_CONSENT_REQUIRED' });

    // Con consentimiento -> canjea, proyecta al outbox y habilita canAccessErp (no canCreateErpCompany)
    const redeemed = await redeemCompanyInvite({
      plainToken,
      sittoAccountId: freeAccountId,
      sittoHandle: `free.${runId}`,
      sittoFullName: 'Invitado Free',
      sittoEmail: `free.${runId}@sitto.test`,
      acceptPrivacyConsent: true,
    });
    freeUserAId = redeemed.userId;
    expect(redeemed.landingRoute).toBe('/erp/pos');

    const projRes = await iamPool.query<{ erp_company_id: string | number }>(
      `SELECT erp_company_id
         FROM iam_erp_memberships_projection
        WHERE sitto_account_id = $1 AND membership_status = 'ACTIVE'`,
      [freeAccountId]
    );
    const activeIds = projRes.rows.map((r) => Number(r.erp_company_id));
    expect(activeIds).toContain(companyAId);

    const entitlements = resolveProductEntitlements({
      personal: {
        planCode: 'FREE',
        status: 'ACTIVE',
        erpAccessEnabled: false,
        workspacesAccessEnabled: true,
      },
      organizations: [],
      linkedErpOrgIds: [],
      activeErpCompanyIds: activeIds,
    });
    expect(entitlements.canAccessErp).toBe(true);
    expect(entitlements.erpAccess).toBe(true);
    expect(entitlements.canCreateErpCompany).toBe(false);
  });

  it('QA-04: aplica matriz de roles, landing, overrides DENY > GRANT, alcance CRM, Leads sin RUC, PDV, anti-escalada y Last-Owner Guard', async () => {
    // Landings por rol
    expect(resolveErpLandingRoute('OWNER_ADMIN')).toBe('/erp');
    expect(resolveErpLandingRoute('SALES_REP')).toBe('/crm');
    expect(resolveErpLandingRoute('CASHIER_POS')).toBe('/erp/pos');
    expect(resolveErpLandingRoute('EXTERNAL_ACCOUNTANT')).toBe('/erp/accounting/tax-close');

    // Precedencia DENY > GRANT > base
    const eff = resolveEffectivePermissions('SALES_REP', [
      { permissionCode: 'FIN.TAX_CLOSE.READ', effect: 'GRANT' },
      { permissionCode: 'SALES.DOCS.WRITE', effect: 'DENY' },
      { permissionCode: 'FIN.TAX_CLOSE.READ', effect: 'DENY' },
    ]);
    expect(eff).not.toContain('SALES.DOCS.WRITE');
    expect(eff).not.toContain('FIN.TAX_CLOSE.READ');
    expect(eff).toContain('CRM.ACCESS');

    // Anti-escalada: GENERAL_MANAGER no puede asignar OWNER_ADMIN
    expect(() =>
      assertCanAssignRole({
        actorRole: 'GENERAL_MANAGER',
        actorPermissions: resolveEffectivePermissions('GENERAL_MANAGER'),
        targetRole: 'OWNER_ADMIN',
      })
    ).toThrow(/OWNER_ADMIN|propietario/i);

    // Last-Owner Guard físico (trigger PostgreSQL)
    const ownerActor = await getMemberActorContext(companyAId, ownerAUserId);
    await expect(
      updateMemberGovernance(
        { companyId: companyAId, userId: ownerAUserId },
        ownerActor,
        {
          targetUserId: ownerAUserId,
          roleCode: 'GENERAL_MANAGER',
        }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'LAST_OWNER_GUARD' });

    // Restricción de caja PDV en Mod 05 para CASHIER_POS (solo CAJA-01)
    const m2Comp = await mod02Pool.query<{ company_id: number }>(
      `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
      [companyACode]
    );
    const mod02CompanyId = Number(m2Comp.rows[0].company_id);

    await expect(
      mod05Svc.openPosSession(
        {
          companyId: mod02CompanyId,
          userId: freeUserAId,
          branchId: branchA1Id,
          allowedBranchIds: [branchA1Id],
          allowedPosRegisters: ['CAJA-01'],
        },
        { registerCode: 'CAJA-02', cashierName: 'Caja No Permitida', openingFloatLc: 0 }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: 'POS_REGISTER_FORBIDDEN' });

    // Alcance CRM OWN + Lead sin RUC en bp_master
    const leadA = await mod03Svc.createQuickLead(
      {
        companyId: mod02CompanyId,
        userId: 10,
        dataScope: 'OWN',
      },
      {
        contactOrCompanyName: `Prospecto Sin RUC ${runId}`,
        phone: '0981123456',
        createOpportunity: false,
      }
    );
    expect(leadA.leadBp.taxId).toBeNull();

    const listOwn10 = await mod03Svc.listLeads({
      companyId: mod02CompanyId,
      userId: 10,
      dataScope: 'OWN',
    });
    const listOwn99 = await mod03Svc.listLeads({
      companyId: mod02CompanyId,
      userId: 99,
      dataScope: 'OWN',
    });
    expect(listOwn10.leads.some((l) => l.bpId === leadA.leadBp.bpId)).toBe(true);
    expect(listOwn99.leads.some((l) => l.bpId === leadA.leadBp.bpId)).toBe(false);
  });

  it('QA-06: revoca sesión ERP en tiempo real al incrementar session_epoch', async () => {
    const ownerSession = await createErpSession({
      companyId: companyAId,
      userId: ownerAUserId,
      sittoAccountId: ownerAccountId,
      branchId: branchA1Id,
    });
    ownerSessionToken = ownerSession.plainToken;
    expect(ownerSessionToken).toBeTruthy();

    const memberSession = await createErpSession({
      companyId: companyAId,
      userId: freeUserAId,
      sittoAccountId: freeAccountId,
      branchId: branchA1Id,
      posRegister: 'CAJA-01',
    });
    freeErpToken = memberSession.plainToken;

    // Antes de revocar -> válida
    const valid = await validateErpSessionByToken({
      plainToken: freeErpToken,
      sittoAccountId: freeAccountId,
    });
    expect(valid.companyId).toBe(companyAId);
    expect(valid.roleCode).toBe('CASHIER_POS');

    // Propietario revoca miembro -> incrementa session_epoch y marca sesiones revocadas
    const ownerActor = await getMemberActorContext(companyAId, ownerAUserId);
    const revoked = await updateMemberGovernance(
      { companyId: companyAId, userId: ownerAUserId },
      ownerActor,
      {
        targetUserId: freeUserAId,
        membershipStatus: 'REVOKED',
        isActive: false,
      }
    );
    expect(revoked.sessionEpoch).toBeGreaterThan(valid.sessionEpoch);

    // La misma cookie/token ahora falla inmediatamente con 401 ERP_SESSION_REVOKED
    await expect(
      validateErpSessionByToken({
        plainToken: freeErpToken,
        sittoAccountId: freeAccountId,
      })
    ).rejects.toMatchObject({ statusCode: 401, code: 'ERP_SESSION_REVOKED' });
  });

  it('QA-07: aplica límites de creación de empresas por plan (PRO=1, CORE=2, ENTERPRISE=2, override flexible)', () => {
    expect(
      resolveMaxErpCompaniesForPlan({
        canCreateErpCompany: false,
        effectivePlanCode: 'ENTERPRISE',
      })
    ).toBe(0);
    expect(
      resolveMaxErpCompaniesForPlan({
        canCreateErpCompany: true,
        effectivePlanCode: 'PRO',
      })
    ).toBe(1);
    expect(
      resolveMaxErpCompaniesForPlan({
        canCreateErpCompany: true,
        effectivePlanCode: 'CORE',
      })
    ).toBe(2);
    expect(
      resolveMaxErpCompaniesForPlan({
        canCreateErpCompany: true,
        effectivePlanCode: 'ENTERPRISE',
      })
    ).toBe(2);
    expect(
      resolveMaxErpCompaniesForPlan({
        canCreateErpCompany: true,
        effectivePlanCode: 'ENTERPRISE',
        overrideLimit: 5,
      })
    ).toBe(5);
    expect(
      resolveProductEntitlements({
        accountStatus: 'ACTIVE',
        personal: {
          planCode: 'PRO',
          status: 'ACTIVE',
          erpAccessEnabled: true,
          workspacesAccessEnabled: true,
          maxErpCompaniesOverride: null,
        },
        organizations: [],
        linkedErpOrgIds: [],
      }).maxErpCompanies
    ).toBe(1);
    expect(
      resolveProductEntitlements({
        accountStatus: 'ACTIVE',
        personal: {
          planCode: 'CORE',
          status: 'ACTIVE',
          erpAccessEnabled: true,
          workspacesAccessEnabled: true,
          maxErpCompaniesOverride: null,
        },
        organizations: [],
        linkedErpOrgIds: [],
      }).maxErpCompanies
    ).toBe(2);
  });

  it('QA-08: exige credenciales asignadas por empresa y aísla sesiones 1 a 1', async () => {
    // Limpiar sesión activa previa del propietario antes del flujo 1 a 1
    await revokeAllActiveErpSessionsForAccount(ownerAccountId, 'TEST_RESET');

    // Crear cuenta dedicada para probar acceso multi-empresa con aislamiento 1 a 1
    const multiId = crypto.randomUUID();
    const multiHandle = `multi_${runId}`;
    await iamPool.query(
      `INSERT INTO iam_accounts (
         sitto_account_id, handle, full_name, primary_email, password_hash,
         status, platform_role, is_email_verified
       ) VALUES ($1, $2, $3, $4, 'scrypt$test', 'ACTIVE', 'USER', TRUE)`,
      [multiId, multiHandle, `Usuario Multi ${runId}`, `${multiHandle}@sitto.test`]
    );

    const ownerA = await getMemberActorContext(companyAId, ownerAUserId);
    const createdA = await provisionCompanyMemberWithCredentials(
      { companyId: companyAId, userId: ownerAUserId },
      ownerA,
      {
        sittoHandle: multiHandle,
        userCode: `usrA_${runId}`,
        erpPassword: 'ClaveEmpresaA!2026',
        roleCode: 'SALES_REP',
        dataScope: 'OWN',
      }
    );
    expect(createdA.hasErpCredentials).toBe(true);

    // Provisión en Empresa B
    const ownerBRes = await mod01Pool.query<{ user_id: number }>(
      `SELECT user_id FROM adm_users WHERE company_id = $1 ORDER BY user_id ASC LIMIT 1`,
      [companyBId]
    );
    const ownerB = await getMemberActorContext(companyBId, Number(ownerBRes.rows[0].user_id));
    const createdB = await provisionCompanyMemberWithCredentials(
      { companyId: companyBId, userId: Number(ownerBRes.rows[0].user_id) },
      ownerB,
      {
        sittoHandle: multiHandle,
        userCode: `usrB_${runId}`,
        erpPassword: 'ClaveEmpresaB!2026',
        roleCode: 'SALES_REP',
        dataScope: 'OWN',
      }
    );
    expect(createdB.hasErpCredentials).toBe(true);

    // Clave errónea -> 401 ERP_INVALID_CREDENTIALS
    await expect(
      createErpSession({
        companyId: companyAId,
        userId: createdA.userId,
        sittoAccountId: multiId,
        verifyCompanyCredentials: true,
        erpUserCode: createdA.userCode,
        erpPassword: 'WrongPassword123',
      })
    ).rejects.toMatchObject({ statusCode: 401, code: 'ERP_INVALID_CREDENTIALS' });

    // Login correcto en Empresa A -> 200
    const sessA = await createErpSession({
      companyId: companyAId,
      userId: createdA.userId,
      sittoAccountId: multiId,
      verifyCompanyCredentials: true,
      erpUserCode: createdA.userCode,
      erpPassword: 'ClaveEmpresaA!2026',
    });
    expect(sessA.companyId).toBe(companyAId);

    // Intento de entrar a Empresa B con Empresa A abierta -> 409 ERP_ACTIVE_SESSION_CONFLICT
    await expect(
      createErpSession({
        companyId: companyBId,
        userId: createdB.userId,
        sittoAccountId: multiId,
        verifyCompanyCredentials: true,
        erpUserCode: createdB.userCode,
        erpPassword: 'ClaveEmpresaB!2026',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'ERP_ACTIVE_SESSION_CONFLICT' });

    const active = await getActiveErpSessionForAccount(multiId);
    expect(active?.companyId).toBe(companyAId);

    // Cerrar sesión explícitamente -> ahora sí permite entrar a Empresa B con su clave
    await revokeAllActiveErpSessionsForAccount(multiId, 'USER_LOGOUT');
    const sessB = await createErpSession({
      companyId: companyBId,
      userId: createdB.userId,
      sittoAccountId: multiId,
      verifyCompanyCredentials: true,
      erpUserCode: createdB.userCode,
      erpPassword: 'ClaveEmpresaB!2026',
    });
    expect(sessB.companyId).toBe(companyBId);

    // Rotar clave invalida sesión en tiempo real
    await updateMemberGovernance(
      { companyId: companyBId, userId: Number(ownerBRes.rows[0].user_id) },
      ownerB,
      { targetUserId: createdB.userId, newErpPassword: 'NuevaClaveB!2026' }
    );
    await expect(
      validateErpSessionByToken({
        plainToken: sessB.plainToken,
        sittoAccountId: multiId,
      })
    ).rejects.toMatchObject({ statusCode: 401, code: 'ERP_SESSION_REVOKED' });

    // Limpiar cuenta temporal
    await mod01Pool.query(`DELETE FROM adm_erp_sessions WHERE sitto_account_id = $1`, [multiId]);
    await mod01Pool.query(`DELETE FROM adm_users WHERE sitto_account_id = $1`, [multiId]);
    await iamPool.query(`DELETE FROM iam_accounts WHERE sitto_account_id = $1`, [multiId]);
  });
});
