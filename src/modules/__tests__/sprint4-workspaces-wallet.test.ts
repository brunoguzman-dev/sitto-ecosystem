import { describe, it, expect } from 'vitest';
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

describe('Sprint 4 — Módulos +Sitto: Espacios Aliados, Redención QR/PIN y Billetera Presupuestaria Interna', () => {
  it('opera las 4 tipologías de espacios aliados, valida PIN SHA-256 sin reutilización, mide Tasa de Redención y calcula 5% DEMO vs 12% Comercial', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    // Empresa 1: Plan DEMO (5% comisión por aliado)
    const demoReg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'MiPyME Piloto Asunción',
      planTier: 'DEMO',
      fullName: 'Sofía Benítez',
      username: 'sofia.piloto',
      email: 'sofia@piloto.py',
      password: 'Password#Demo1',
    });

    // Empresa 2: Plan COMERCIAL (8%–15% comisión por aliado)
    const comReg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Grupo Comercial Este',
      planTier: 'COMERCIAL',
      fullName: 'Andrés Giménez',
      username: 'andres.com',
      email: 'andres@comercial.py',
      password: 'Password#Com1',
    });

    const demoAdmin = makeActor(demoReg.tenant.id, demoReg.user.id, 'ERP_ADMIN');
    const demoHost = makeActor(demoReg.tenant.id, 'usr_host_1', 'PARTNER_HOST');
    const comAdmin = makeActor(comReg.tenant.id, comReg.user.id, 'ERP_ADMIN');
    const comHost = makeActor(comReg.tenant.id, 'usr_host_2', 'PARTNER_HOST');

    // Zero-Seed inicial
    expect((await erp.workspaces.getAnalytics(demoReg.tenant.id)).spacesCount).toBe(0);

    // Registrar las 4 tipologías oficiales de Sitto en Empresa DEMO
    const cafe = await erp.workspaces.registerPartnerSpace({
      actor: demoAdmin,
      code: 'CAF-VM-01',
      name: 'Café WorkFriendly Villa Morra',
      category: 'CAFETERIA_WORKFRIENDLY',
      zone: 'Villa Morra',
      address: 'Av. España 1234',
      capacitySeats: 10,
      referenceRatePerPersonPyg: 45_000,
      benefitDescription: '15% off cafetería + Wi-Fi simétrico',
      commercialCommissionBps: 1200, // 12% en comercial; en DEMO aplicará 5% (500 bps)
    });
    await erp.workspaces.registerPartnerSpace({
      actor: demoAdmin,
      code: 'CWK-CAR-01',
      name: 'Cowork Carmelitas Hub',
      category: 'COWORKING',
      zone: 'Carmelitas',
      address: 'San Martín 890',
      capacitySeats: 20,
      referenceRatePerPersonPyg: 80_000,
      benefitDescription: 'Sala de directorio 2h incluida',
      commercialCommissionBps: 1000,
    });
    await erp.workspaces.registerPartnerSpace({
      actor: demoAdmin,
      code: 'OFI-CEN-01',
      name: 'Oficina Flexible Centro',
      category: 'ALQUILER_OFICINA',
      zone: 'Centro',
      address: 'Palma 450',
      capacitySeats: 8,
      referenceRatePerPersonPyg: 120_000,
      benefitDescription: 'Acceso mensual sin depósito rígido',
      commercialCommissionBps: 900,
    });
    await erp.workspaces.registerPartnerSpace({
      actor: demoAdmin,
      code: 'PRI-LM-01',
      name: 'Primera Oficina Las Mercedes',
      category: 'PRIMERA_OFICINA',
      zone: 'Las Mercedes',
      address: 'Padre Cardozo 320',
      capacitySeats: 6,
      referenceRatePerPersonPyg: 150_000,
      benefitDescription: 'Paquete primera oficina llave en mano para MiPyME',
      commercialCommissionBps: 1500,
    });

    // Comisión fuera de rango (5%..18%) rechazada
    await expect(
      erp.workspaces.registerPartnerSpace({
        actor: demoAdmin,
        code: 'BAD-LOW',
        name: 'Comisión muy baja',
        category: 'COWORKING',
        zone: 'Central',
        address: 'Dir',
        capacitySeats: 5,
        referenceRatePerPersonPyg: 50_000,
        benefitDescription: 'Test',
        commercialCommissionBps: 400, // 4% < 5%
      })
    ).rejects.toThrow(/5% \(500 bps\) y 18% \(1800 bps\)/);

    await expect(
      erp.workspaces.registerPartnerSpace({
        actor: demoAdmin,
        code: 'BAD-HIGH',
        name: 'Fuera de rango',
        category: 'COWORKING',
        zone: 'Centro',
        address: 'Dir',
        capacitySeats: 5,
        referenceRatePerPersonPyg: 50_000,
        benefitDescription: 'Test',
        commercialCommissionBps: 2000, // 20% > 18%
      })
    ).rejects.toThrow(/5% \(500 bps\) y 18% \(1800 bps\)/);

    // Exceso de aforo bloqueado
    await expect(
      erp.workspaces.createReservationWithVoucher({
        actor: demoAdmin,
        spaceId: cafe.id,
        scheduledDateIso: '2026-11-20',
        attendeesCount: 15, // max 10
      })
    ).rejects.toThrow(/Aforo excedido/);

    // Emitir 2 reservas con voucher QR/PIN en DEMO
    const rsv1 = await erp.workspaces.createReservationWithVoucher({
      actor: demoAdmin,
      spaceId: cafe.id,
      scheduledDateIso: '2026-11-20',
      attendeesCount: 4,
    });
    await erp.workspaces.createReservationWithVoucher({
      actor: demoAdmin,
      spaceId: cafe.id,
      scheduledDateIso: '2026-11-21',
      attendeesCount: 3,
    });

    // El PIN jamás se almacena en claro (solo hash SHA-256)
    expect(rsv1.voucher.pinHashSha256).toHaveLength(64);
    expect(rsv1.voucher.pinHashSha256).not.toBe(rsv1.plainRedemptionPin);

    // PIN erróneo bloqueado
    await expect(
      erp.workspaces.redeemVoucher({
        actor: demoHost,
        voucherCode: rsv1.voucher.voucherCode,
        redemptionPin: '000000',
        consumedAmountPyg: 200_000,
      })
    ).rejects.toThrow(/PIN de redención inválido/);

    // Redención válida por anfitrión aliado en plan DEMO -> 5% de Gs. 200.000 = Gs. 10.000
    const redeemedDemo = await erp.workspaces.redeemVoucher({
      actor: demoHost,
      voucherCode: rsv1.voucher.voucherCode,
      redemptionPin: rsv1.plainRedemptionPin,
      consumedAmountPyg: 200_000,
    });
    expect(redeemedDemo.voucher.status).toBe('REDEEMED');
    expect(redeemedDemo.voucher.commissionRateBps).toBe(500);
    expect(redeemedDemo.voucher.commissionAmountPyg).toBe(10_000);
    expect(redeemedDemo.reservation.status).toBe('CHECKED_IN');

    // Doble redención bloqueada
    await expect(
      erp.workspaces.redeemVoucher({
        actor: demoHost,
        voucherCode: rsv1.voucher.voucherCode,
        redemptionPin: rsv1.plainRedemptionPin,
        consumedAmountPyg: 200_000,
      })
    ).rejects.toThrow(/estado REDEEMED/);

    // Micro-Pulso de Calidad + Tasa de Redención real (1 redimido / 2 emitidos = 50%)
    await erp.workspaces.submitQualityPulse({
      actor: demoAdmin,
      spaceId: cafe.id,
      reservationId: rsv1.reservation.id,
      wifiScore: 5,
      comfortScore: 4,
      serviceScore: 5,
      comment: 'Excelente conectividad y atención.',
    });

    const analyticsDemo = await erp.workspaces.getAnalytics(demoReg.tenant.id);
    expect(analyticsDemo.spacesCount).toBe(4);
    expect(analyticsDemo.issuedVouchers).toBe(2);
    expect(analyticsDemo.redeemedVouchers).toBe(1);
    expect(analyticsDemo.redemptionRatePct).toBe(50);
    expect(analyticsDemo.totalPartnerCommissionPyg).toBe(10_000);
    expect(analyticsDemo.avgQualityScore).toBe(4.7);

    // Verificar Plan COMERCIAL: espacio con 12% (1200 bps) sobre Gs. 500.000 -> Gs. 60.000
    const comSpace = await erp.workspaces.registerPartnerSpace({
      actor: comAdmin,
      code: 'CWK-COM-01',
      name: 'Torre Empresarial Cowork',
      category: 'COWORKING',
      zone: 'Aviadores',
      address: 'Aviadores del Chaco 2500',
      capacitySeats: 30,
      referenceRatePerPersonPyg: 100_000,
      benefitDescription: 'Acceso corporativo',
      commercialCommissionBps: 1200,
    });
    const comRsv = await erp.workspaces.createReservationWithVoucher({
      actor: comAdmin,
      spaceId: comSpace.id,
      scheduledDateIso: '2026-11-22',
      attendeesCount: 5,
    });
    const redeemedCom = await erp.workspaces.redeemVoucher({
      actor: comHost,
      voucherCode: comRsv.voucher.voucherCode,
      redemptionPin: comRsv.plainRedemptionPin,
      consumedAmountPyg: 500_000,
    });
    expect(redeemedCom.voucher.commissionRateBps).toBe(1200);
    expect(redeemedCom.voucher.commissionAmountPyg).toBe(60_000);

    // Liquidación pro-forma por aliado (sin pasarela ni factura fiscal)
    const settlementCom = await erp.wallet.getPartnerCommissionSettlement(comReg.tenant.id);
    expect(settlementCom).toHaveLength(1);
    expect(settlementCom[0].commissionRatePct).toBe(12);
    expect(settlementCom[0].totalCommissionPyg).toBe(60_000);
    expect(settlementCom[0].netManualReferencePyg).toBe(440_000);
  });

  it('controla Billetera Presupuestaria Interna con holds, protección anti-sobregiro, liberación parcial y conciliación manual auditada', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Servicios Logísticos Chaco',
      fullName: 'Esteban Morales',
      username: 'esteban.chaco',
      email: 'esteban@chaco.py',
      password: 'Password#Chaco1',
    });

    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');
    const controller = makeActor(tenantId, 'usr_ctrl_fin', 'FINANCE_CONTROLLER');

    const cc = await erp.mdm.createCostCenter({
      actor: admin,
      code: 'CC-COM',
      name: 'Comercial y Campo',
      monthlyBudgetPyg: 4_000_000,
    });

    const alloc = await erp.wallet.createAllocation({
      actor: controller,
      code: 'WAL-COM-2026-11',
      costCenterId: cc.id,
      periodYearMonth: '2026-11',
      allocatedLimitPyg: 1_000_000,
    });
    expect(alloc.availablePyg).toBe(1_000_000);

    // Sobregiro estrictamente bloqueado
    await expect(
      erp.wallet.holdBudget({
        actor: controller,
        allocationId: alloc.id,
        amountPyg: 1_200_000,
        memo: 'Intento de sobregiro',
      })
    ).rejects.toThrow(/Sobregiro presupuestario bloqueado/);

    // Reserva de Gs. 400.000 -> disponible baja a Gs. 600.000
    const held = await erp.wallet.holdBudget({
      actor: controller,
      allocationId: alloc.id,
      amountPyg: 400_000,
      memo: 'Reserva sesión trimestral',
    });
    expect(held.allocation.reservedPyg).toBe(400_000);
    expect(held.allocation.availablePyg).toBe(600_000);

    // Liquidación real de Gs. 320.000 liberando los Gs. 400.000 reservados -> disponible sube a Gs. 680.000
    const settled = await erp.wallet.settleConsumption({
      actor: controller,
      allocationId: alloc.id,
      consumedAmountPyg: 320_000,
      releaseReservedPyg: 400_000,
      commissionRateBps: 500, // 5% DEMO = Gs. 16.000
      memo: 'Liquidación real de consumo en Café Aliado',
    });
    expect(settled.allocation.reservedPyg).toBe(0);
    expect(settled.allocation.consumedPyg).toBe(320_000);
    expect(settled.allocation.availablePyg).toBe(680_000);
    expect(settled.movement.commissionPyg).toBe(16_000);
    expect(settled.movement.documentNumber).toMatch(/^BIL-\d{4}-000003$/);

    // Conciliación administrativa manual (cero pasarela)
    const conciliated = await erp.wallet.markMovementConciliated({
      actor: controller,
      movementId: settled.movement.id,
      note: 'Verificado por planilla interna #44',
    });
    expect(conciliated.reconciliationStatus).toBe('CONCILIATED_MANUAL');

    // Cadena Audit Ledger SHA-256 100% íntegra
    const chain = await erp.kernel.audit.verifyChain(tenantId);
    expect(chain.valid).toBe(true);
    expect(chain.verifiedCount).toBeGreaterThanOrEqual(6);
  });
});
