import { describe, it, expect } from 'vitest';
import {
  InMemoryErpDriver,
  OptimisticLockError,
  collectGrantsForRoleCodes,
  createMoney,
  createSittoErpKernel,
  type ErpActorContext,
} from '../index';
import { GET as healthGet } from '@/app/api/v1/health/route';

describe('Sprint 1 — ERP Kernel Services, Seguridad Real, Persistencia ACID y Workflows', () => {
  it('inicia 100% limpio (Zero-Seed), autentica con PBKDF2-SHA256 real, aplica rate-limit y revocación de sesión', async () => {
    const driver = new InMemoryErpDriver();
    await driver.initialize();
    const kernel = createSittoErpKernel(driver);

    // Zero-Seed: ninguna cuenta ni empresa existe al iniciar
    expect(await driver.collection('tenants').findAllUnscoped()).toHaveLength(0);
    expect(await driver.collection('users').findAllUnscoped()).toHaveLength(0);

    // Registro de empresa y admin titular
    const reg = await kernel.auth.registerTenantAndAdmin({
      tenantName: 'Estudio Guaraní S.A.',
      planTier: 'DEMO',
      fullName: 'Laura Benítez',
      username: 'laura.benitez',
      email: 'laura@estudioguarani.com.py',
      password: 'ClaveSegura#2026',
    });

    expect(reg.tenant.planTier).toBe('DEMO');
    expect(reg.tenant.baseCurrency).toBe('PYG');
    expect(reg.user.roleCodes).toEqual(['ERP_ADMIN']);

    // El token crudo nunca se almacena en claro (solo su SHA-256)
    expect(reg.session.tokenHash).not.toBe(reg.rawSessionToken);
    expect(reg.session.tokenHash).toHaveLength(64);

    // Validación de sesión activa
    const actor = await kernel.auth.validateSessionToken(reg.rawSessionToken);
    expect(actor?.tenantId).toBe(reg.tenant.id);
    expect(actor?.userId).toBe(reg.user.id);

    // Contraseña errónea 5 veces dispara bloqueo temporal (rate limit)
    const baseMs = 1_800_000_000_000;
    for (let i = 1; i <= 4; i++) {
      const fail = await kernel.auth.authenticate('@laura.benitez', 'MalaClave123', baseMs + i * 1000);
      expect(fail.ok).toBe(false);
    }
    const fifth = await kernel.auth.authenticate('@laura.benitez', 'MalaClave123', baseMs + 5000);
    expect(fifth.ok).toBe(false);
    expect(fifth.error).toContain('bloqueada');

    // Intento inmediato bloqueado incluso con clave correcta
    const lockedAttempt = await kernel.auth.authenticate(
      '@laura.benitez',
      'ClaveSegura#2026',
      baseMs + 10_000
    );
    expect(lockedAttempt.ok).toBe(false);
    expect(lockedAttempt.error).toContain('Esperá');

    // Luego de 31 segundos permite acceso normal (incluyendo tildes normalizadas)
    const success = await kernel.auth.authenticate(
      '@laura.benítez',
      'ClaveSegura#2026',
      baseMs + 36_000
    );
    expect(success.ok).toBe(true);
    expect(success.rawSessionToken).toBeDefined();

    // Revocación de sesión invalida el token de inmediato
    expect(await kernel.auth.revokeSession(success.rawSessionToken!)).toBe(true);
    expect(await kernel.auth.validateSessionToken(success.rawSessionToken!)).toBeNull();
  });

  it('soporta invitaciones seguras, aislamiento estricto multi-tenant, rollback ACID y Optimistic Locking', async () => {
    const driver = new InMemoryErpDriver();
    const kernel = createSittoErpKernel(driver);

    const empA = await kernel.auth.registerTenantAndAdmin({
      tenantName: 'Industria Alpha',
      fullName: 'Carlos Paredes',
      username: 'carlos.alpha',
      email: 'carlos@alpha.py',
      password: 'Password#Alpha1',
    });
    const empB = await kernel.auth.registerTenantAndAdmin({
      tenantName: 'Logística Beta',
      fullName: 'Ana Torres',
      username: 'ana.beta',
      email: 'ana@beta.py',
      password: 'Password#Beta2',
    });

    const actorA = (await kernel.auth.validateSessionToken(empA.rawSessionToken))!;
    const invA = await kernel.auth.createInvitation({
      actor: actorA,
      roleCode: 'FINANCE_CONTROLLER',
    });

    const controllerA = await kernel.auth.acceptInvitationAndRegister({
      invitationCode: invA.code,
      fullName: 'Marcos Silva',
      username: 'marcos.alpha',
      email: 'marcos@alpha.py',
      password: 'Password#Marcos3',
    });
    expect(controllerA.user.tenantId).toBe(empA.tenant.id);
    expect(controllerA.user.roleCodes).toEqual(['FINANCE_CONTROLLER']);

    // Invitación de un solo uso: reutilizarla falla
    await expect(
      kernel.auth.acceptInvitationAndRegister({
        invitationCode: invA.code,
        fullName: 'Intruso',
        username: 'intruso.x',
        email: 'intruso@x.py',
        password: 'Password#Intruso',
      })
    ).rejects.toThrow(/no es válido o ya fue utilizado/);

    // Anti-escalamiento de privilegios: un FINANCE_CONTROLLER o TEAM_LEADER no puede invitar ERP_ADMIN
    const controllerActor = (await kernel.auth.validateSessionToken(controllerA.rawSessionToken))!;
    await expect(
      kernel.auth.createInvitation({
        actor: controllerActor,
        roleCode: 'COLLABORATOR',
      })
    ).rejects.toThrow(/Permiso insuficiente/);

    const teamLeaderActor: ErpActorContext = {
      tenantId: empA.tenant.id,
      userId: 'usr_tl_1',
      roleCodes: ['TEAM_LEADER'],
      grants: collectGrantsForRoleCodes(['TEAM_LEADER']),
      branchIds: [],
      teamIds: ['eq-ops'],
    };
    await expect(
      kernel.auth.createInvitation({
        actor: teamLeaderActor,
        roleCode: 'ERP_ADMIN',
        teamId: 'eq-ops',
      })
    ).rejects.toThrow(/Escalamiento de privilegios bloqueado/);

    // Aislamiento estricto: Empresa B no ve usuarios ni ledger de Empresa A
    expect(await driver.collection('users').listByTenant(empB.tenant.id)).toHaveLength(1);
    expect(await driver.collection('users').listByTenant(empA.tenant.id)).toHaveLength(2);
    expect(await driver.collection('users').findById(empB.tenant.id, empA.user.id)).toBeNull();

    // Rollback ACID: si una transacción falla a mitad, nada se persiste
    const seqBefore = await kernel.sequences.nextDocumentNumber(empA.tenant.id, 'PO', 2026);
    expect(seqBefore.documentNumber).toBe('OC-2026-000001');

    await expect(
      driver.runInTransaction(async () => {
        await kernel.sequences.nextDocumentNumber(empA.tenant.id, 'PO', 2026);
        throw new Error('Fallo inducido en medio de transacción');
      })
    ).rejects.toThrow('Fallo inducido');

    const seqAfterRollback = await kernel.sequences.nextDocumentNumber(empA.tenant.id, 'PO', 2026);
    expect(seqAfterRollback.documentNumber).toBe('OC-2026-000002');

    // Optimistic Locking: actualizar con versión obsoleta lanza OptimisticLockError
    const tenantsCol = driver.collection('tenants');
    const tenantRec = (await tenantsCol.findById(empA.tenant.id, empA.tenant.id))!;
    await tenantsCol.updateWithVersion({ ...tenantRec, updatedAtUtc: new Date().toISOString() }, 1);
    await expect(
      tenantsCol.updateWithVersion({ ...tenantRec, updatedAtUtc: new Date().toISOString() }, 1)
    ).rejects.toBeInstanceOf(OptimisticLockError);
  });

  it('ejecuta Workflow de Aprobaciones con RBAC + ABAC + SoD, Outbox y verificación criptográfica SHA-256', async () => {
    const driver = new InMemoryErpDriver();
    const kernel = createSittoErpKernel(driver);

    const emp = await kernel.auth.registerTenantAndAdmin({
      tenantName: 'Constructora Central',
      fullName: 'Sofía Directora',
      username: 'sofia.dir',
      email: 'sofia@central.py',
      password: 'Password#Central1',
    });

    const adminActor = (await kernel.auth.validateSessionToken(emp.rawSessionToken))!;

    // Crear un Comprador (límite 2M) y un Controller Financiero (límite 25M)
    const buyerActor: ErpActorContext = {
      tenantId: emp.tenant.id,
      userId: 'usr_buyer_1',
      roleCodes: ['OPERATIONS_BUYER'],
      grants: collectGrantsForRoleCodes(['OPERATIONS_BUYER']),
      branchIds: ['br-asu'],
      teamIds: [],
    };
    const controllerActor: ErpActorContext = {
      tenantId: emp.tenant.id,
      userId: 'usr_ctrl_1',
      roleCodes: ['FINANCE_CONTROLLER'],
      grants: collectGrantsForRoleCodes(['FINANCE_CONTROLLER']),
      branchIds: ['br-asu'],
      teamIds: [],
    };

    // Configurar regla: OC >= Gs. 1.000.000 requiere FINANCE_CONTROLLER + SoD
    await kernel.approvals.configureRule({
      actor: adminActor,
      moduleKey: 'PURCHASING_P2P',
      docType: 'PO',
      minAmountPyg: 1_000_000,
      maxAmountPyg: 25_000_000,
      requiredRoleCode: 'FINANCE_CONTROLLER',
      enforceSod: true,
      sodThresholdPyg: 1_000_000,
    });

    const { documentNumber } = await kernel.sequences.nextDocumentNumber(emp.tenant.id, 'PO', 2026);
    const req = await kernel.approvals.submitForApproval({
      actor: buyerActor,
      moduleKey: 'PURCHASING_P2P',
      docType: 'PO',
      resourceName: 'purchase_order',
      documentId: 'po_001',
      documentNumber,
      amountPyg: 5_000_000,
      branchId: 'br-asu',
    });

    // Comprador intenta auto-aprobar -> rechazado por límite ABAC (y SoD)
    await expect(
      kernel.approvals.decide({
        actor: buyerActor,
        requestId: req.id,
        decision: 'APPROVED',
      })
    ).rejects.toThrow(/excede tu límite|SoD/);

    // Controller aprueba correctamente (distinto usuario + dentro de su límite 25M)
    const approved = await kernel.approvals.decide({
      actor: controllerActor,
      requestId: req.id,
      decision: 'APPROVED',
      note: 'Aprobado conforme presupuesto Q4',
    });
    expect(approved.status).toBe('APPROVED');
    expect(approved.decidedByUserId).toBe(controllerActor.userId);

    // Outbox recibió eventos de envío y aprobación
    const pendingEvents = await kernel.outbox.listPending(emp.tenant.id);
    expect(pendingEvents.map((e) => e.eventType)).toEqual([
      'erp.approval.submitted',
      'erp.approval.approved',
    ]);
    await kernel.outbox.markDispatched(emp.tenant.id, pendingEvents[0].id);
    expect(await kernel.outbox.listPending(emp.tenant.id)).toHaveLength(1);

    // Cadena criptográfica Audit Ledger SHA-256 íntegra
    const verification = await kernel.audit.verifyChain(emp.tenant.id);
    expect(verification.valid).toBe(true);
    expect(verification.verifiedCount).toBeGreaterThanOrEqual(4);

    // Multimoneda histórica PYG/USD
    await kernel.exchangeRates.registerRate({
      tenantId: emp.tenant.id,
      fromCurrency: 'USD',
      toCurrency: 'PYG',
      rate: 6240,
      effectiveDateIso: '2026-11-18',
    });
    const conv = await kernel.exchangeRates.convertForTenant({
      tenantId: emp.tenant.id,
      money: createMoney(25_000, 'USD'), // USD 250.00
      targetCurrency: 'PYG',
      asOfDateIso: '2026-11-18',
    });
    expect(conv.converted.amountMinor).toBe(1_560_000);
  });

  it('detecta adulteración en el Audit Ledger SHA-256 y expone /api/v1/health en HTTP 200', async () => {
    const driver = new InMemoryErpDriver();
    const kernel = createSittoErpKernel(driver);

    const emp = await kernel.auth.registerTenantAndAdmin({
      tenantName: 'Auditoría Segura S.A.',
      fullName: 'Elena Ruiz',
      username: 'elena.ruiz',
      email: 'elena@segura.py',
      password: 'Password#Segura1',
    });

    await kernel.audit.record({
      tenantId: emp.tenant.id,
      actorUserId: emp.user.id,
      module: 'ACCOUNTING_INTERNAL',
      entityType: 'JOURNAL_ENTRY',
      entityId: 'je_1',
      action: 'POST_JOURNAL',
      after: { totalDebit: 900_000 },
    });

    expect((await kernel.audit.verifyChain(emp.tenant.id)).valid).toBe(true);

    // Simular alteración ilícita directa en la fila 2
    const rows = await kernel.audit.listByTenant(emp.tenant.id);
    const tampered = { ...rows[1], afterSnapshotJson: '{"totalDebit":900001}' };
    await driver.collection('audit_ledger').updateWithVersion(tampered, rows[1].version);

    const checkTampered = await kernel.audit.verifyChain(emp.tenant.id);
    expect(checkTampered.valid).toBe(false);
    expect(checkTampered.corruptedSequence).toBe(2);

    // Endpoint productivo /api/v1/health
    const resp = await healthGet();
    expect(resp.status).toBe(200);
    const body = (await resp.json()) as {
      ok: boolean;
      persistence: { zeroSeedBoot: boolean; registeredTables: number };
      security: { passwordKdf: string; segregationOfDuties: boolean };
    };
    expect(body.ok).toBe(true);
    expect(body.persistence.zeroSeedBoot).toBe(true);
    expect(body.persistence.registeredTables).toBeGreaterThanOrEqual(40);
    expect(body.security.passwordKdf).toBe('PBKDF2-HMAC-SHA256-120k');
    expect(body.security.segregationOfDuties).toBe(true);
  });
});
