import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod05SalesPgService } from '../mod05-postgres.service';
import {
  buildPosClosureZTicket80mmText,
  computePygDenominationsTotal,
} from '../pos-agile-domain';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let bpSvc: Mod07BpPgService;
let invSvc: Mod09InventoryPgService;
let salesSvc: Mod05SalesPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  bpSvc = new Mod07BpPgService(pool);
  invSvc = new Mod09InventoryPgService(pool);
  salesSvc = new Mod05SalesPgService(pool);
  await bpSvc.ensureMod07SchemaInitialized();
  await invSvc.ensureMod09SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedPosShiftCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `PSEC-${label}-${runTag}`,
    legalName: `PDV Seguridad ${label} S.A.`,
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
    roleCode: 'OWNER_ADMIN',
  };
  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-11-01', '7500');
  await salesSvc.ensureCompanySalesBootstrapped(ctx);

  const wh = await invSvc.createWarehouse(ctx, {
    warehouseCode: `WH-${label}`,
    name: 'Depósito PDV',
  });
  const item = await invSvc.createItem(ctx, {
    itemCode: `ART-${label}`,
    itemName: 'Producto Prueba Seguridad PDV',
    defaultTaxCode: 'IVA10',
  });
  await invSvc.createGoodsReceipt(ctx, {
    postingDate: '2026-11-01',
    remarks: 'Stock inicial seguridad PDV',
    lines: [{ itemId: item.itemId, warehouseId: wh.warehouseId, quantity: 50, unitCostLc: 20000 }],
  });

  await bpSvc.createBusinessPartner(ctx, {
    bpCode: 'CF-0001',
    bpType: 'CUSTOMER',
    bpName: 'Consumidor Final',
  });

  return { ctx, wh, item };
}

describe('PDV — Seguridad de Sesión, Apertura Segura, Sangría con Supervisor y Arqueo Ciego', () => {
  it('1. Bloquea cobros sin turno abierto, bloquea PIN tras 5 fallos y audita intentos', async () => {
    const { ctx, wh, item } = await seedPosShiftCompany('LOCK');

    const cashier = await salesSvc.upsertPosOperator(ctx, {
      operatorCode: 'CAJ-01',
      displayName: 'Cajero Bruno',
      operatorRole: 'CASHIER',
      pin: '2468',
    });

    // Bloqueo duro de venta POS sin turno abierto
    await expect(
      salesSvc.createInvoiceWithPayment(ctx, {
        requireOpenPosSession: true,
        invoice: {
          bpCode: 'CF-0001',
          docType: 'ITEM',
          isPosInvoicePayment: true,
          pySaleCondition: 'CONTADO',
          postingDate: '2026-11-10',
          currencyCode: 'PYG',
          lines: [
            {
              itemCode: item.itemCode,
              description: item.itemName,
              warehouseId: wh.warehouseId,
              warehouseCode: wh.warehouseCode,
              quantity: '1',
              unitPrice: '50000',
              taxCode: 'IVA10',
            },
          ],
        },
        payment: {
          paymentSplits: [{ method: 'CASH', amountPyg: 50000 }],
        },
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'SLS_POS_SESSION_REQUIRED' });

    // Apertura sin PIN cuando existen operadores activos -> 401
    await expect(
      salesSvc.openPosSession(ctx, {
        registerCode: 'CAJA-SEC-01',
        openingFloatLc: 200000,
      })
    ).rejects.toMatchObject({ statusCode: 401, code: 'POS_OPERATOR_PIN_REQUIRED' });

    // 4 fallos -> 401 POS_PIN_MISMATCH, 5to fallo -> 429 POS_PIN_LOCKED
    for (let i = 1; i <= 4; i += 1) {
      await expect(
        salesSvc.verifyPosOperatorPin(ctx, {
          operatorId: cashier.operatorId,
          pin: '0000',
        })
      ).rejects.toMatchObject({ statusCode: 401, code: 'POS_PIN_MISMATCH' });
    }
    await expect(
      salesSvc.verifyPosOperatorPin(ctx, {
        operatorId: cashier.operatorId,
        pin: '0000',
      })
    ).rejects.toMatchObject({ statusCode: 429, code: 'POS_PIN_LOCKED' });

    // Aun con PIN correcto mientras está bloqueado -> sigue 429 POS_PIN_LOCKED
    await expect(
      salesSvc.verifyPosOperatorPin(ctx, {
        operatorId: cashier.operatorId,
        pin: '2468',
      })
    ).rejects.toMatchObject({ statusCode: 429, code: 'POS_PIN_LOCKED' });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const evs = await client.query(
        `SELECT event_type FROM sls_pos_audit_events WHERE company_id = $1 ORDER BY event_id ASC`,
        [ctx.companyId]
      );
      const types = evs.rows.map((r) => String(r.event_type));
      expect(types.filter((t) => t === 'PIN_FAILED').length).toBe(4);
      expect(types).toContain('PIN_LOCKED');
    });
  });

  it('2. Ciclo completo: Apertura con denominaciones -> Sangría con PIN Supervisor -> Arqueo Ciego -> Cierre Z + Rendición -> Validación Traspaso', async () => {
    const { ctx, wh, item } = await seedPosShiftCompany('ZFLOW');

    const cashier = await salesSvc.upsertPosOperator(ctx, {
      operatorCode: 'CAJ-A',
      displayName: 'Cajera Ana',
      operatorRole: 'CASHIER',
      pin: '1357',
    });
    const supervisor = await salesSvc.upsertPosOperator(ctx, {
      operatorCode: 'SUP-1',
      displayName: 'Supervisor Luis',
      operatorRole: 'SUPERVISOR',
      pin: '9988',
    });

    const openDenoms = { '100000': 2, '50000': 1, '10000': 5 }; // 300.000 Gs.
    expect(computePygDenominationsTotal(openDenoms).totalPyg).toBe(300_000);

    const opened = await salesSvc.openPosSession(ctx, {
      registerCode: 'CAJA-F1',
      shiftLabel: 'MANANA',
      operatorId: cashier.operatorId,
      operatorPin: '1357',
      openingDenominations: openDenoms,
      openingPosBatchLc: 100_000,
      openingTransferLc: 50_000,
    });
    expect(opened.status).toBe('OPEN');
    expect(opened.shiftLabel).toBe('MANANA');
    expect(Number(opened.openingFloatLc)).toBe(300_000);
    expect(Number(opened.openingPosBatchLc)).toBe(100_000);
    expect(Number(opened.openingTransferLc)).toBe(50_000);
    expect(opened.operatorToken).toBeTruthy();

    // Venta multi-medio: 80.000 Efectivo + 60.000 TD + 40.000 QR Crédito = 180.000
    await salesSvc.createInvoiceWithPayment(ctx, {
      requireOpenPosSession: true,
      operatorToken: opened.operatorToken,
      invoice: {
        bpCode: 'CF-0001',
        docType: 'ITEM',
        isPosInvoicePayment: true,
        pySaleCondition: 'CONTADO',
        posSessionId: opened.sessionId,
        postingDate: '2026-11-10',
        currencyCode: 'PYG',
        lines: [
          {
            itemCode: item.itemCode,
            description: item.itemName,
            warehouseId: wh.warehouseId,
            warehouseCode: wh.warehouseCode,
            quantity: '2',
            unitPrice: '90000',
            taxCode: 'IVA10',
          },
        ],
      },
      payment: {
        posSessionId: opened.sessionId,
        paymentSplits: [
          { method: 'CASH', amountPyg: 80_000 },
          { method: 'DEBIT_CARD', amountPyg: 60_000, reference: 'TD-01' },
          { method: 'QR_CREDIT', amountPyg: 40_000, reference: 'QR-01' },
        ],
      },
    });

    // Sangría sin PIN de Supervisor -> 403 POS_SUPERVISOR_PIN_REQUIRED
    await expect(
      salesSvc.recordPosCashMovement(ctx, opened.sessionId, {
        movementType: 'CASH_OUT',
        amountLc: 50_000,
        reason: 'Retiro a bóveda sin supervisor',
        operatorToken: opened.operatorToken,
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'POS_SUPERVISOR_PIN_REQUIRED' });

    // Ingreso de cambio (CASH_IN) NO requiere PIN de Supervisor
    const cashInRes = await salesSvc.recordPosCashMovement(ctx, opened.sessionId, {
      movementType: 'CASH_IN',
      amountLc: 20_000,
      reason: 'Cambio en monedas de 1.000',
      operatorToken: opened.operatorToken,
    });
    expect(cashInRes.movement.authorizedByName).toBeNull();

    // Sangría autorizada con PIN de Supervisor -> OK
    const cashOutRes = await salesSvc.recordPosCashMovement(ctx, opened.sessionId, {
      movementType: 'CASH_OUT',
      amountLc: 50_000,
      reason: 'Retiro a bóveda mediodía',
      operatorToken: opened.operatorToken,
      supervisorOperatorId: supervisor.operatorId,
      supervisorPin: '9988',
    });
    expect(cashOutRes.movement.authorizedByOperatorId).toBe(supervisor.operatorId);
    expect(cashOutRes.movement.authorizedByName).toBe('Supervisor Luis');

    // Corte X para cajero está en modo ciego (sin revelar montos esperados)
    const xCajero = await salesSvc.getPosSessionXReport(ctx, opened.sessionId, opened.operatorToken);
    expect(xCajero.blindMode).toBe(true);
    expect(xCajero.summary).toBeNull();
    expect(Number(xCajero.session.expectedCashLc)).toBe(0);

    // Esperado real en caja: 300.000 + 80.000 + 20.000 - 50.000 = 350.000
    // POS esperado cierre: 100.000 + 60.000 = 160.000
    // Transf/QR esperado cierre: 50.000 + 40.000 = 90.000
    // Cajera declara 345.000 (faltante -5.000) sin observaciones -> 422 SLS_POS_VARIANCE_REMARKS_REQUIRED
    const closeDenomsShort = { '100000': 3, '20000': 2, '5000': 1 }; // 345.000 Gs.
    await expect(
      salesSvc.closePosSession(ctx, opened.sessionId, {
        closingDenominations: closeDenomsShort,
        retainedFloatLc: 200_000,
        countedPosTotalLc: 160_000,
        countedTransferTotalLc: 90_000,
        countedCheckTotalLc: 0,
        closingDate: '2026-11-10',
        operatorToken: opened.operatorToken,
        enforceVarianceReason: true,
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'SLS_POS_VARIANCE_REMARKS_REQUIRED' });

    // Reintento con observación obligatoria -> Cierre Z confirmado + asiento JE (faltante 5.000 + rendición 145.000)
    const closed = await salesSvc.closePosSession(ctx, opened.sessionId, {
      closingDenominations: closeDenomsShort,
      retainedFloatLc: 200_000,
      countedPosTotalLc: 160_000,
      countedTransferTotalLc: 90_000,
      countedCheckTotalLc: 0,
      closingDate: '2026-11-10',
      remarks: 'Faltante de 5.000 verificado en conteo físico',
      operatorToken: opened.operatorToken,
      enforceVarianceReason: true,
    });
    expect(closed.status).toBe('CLOSED');
    expect(closed.blindCloseApplied).toBe(true);
    expect(Number(closed.cashVarianceLc)).toBe(-5_000);
    expect(Number(closed.posVarianceLc)).toBe(0);
    expect(Number(closed.transferVarianceLc)).toBe(0);
    expect(Number(closed.closingRetainedFloatLc)).toBe(200_000);
    expect(Number(closed.cashToRemitLc)).toBe(145_000);
    expect(closed.reconciliation?.declaredPosTurnPyg).toBe(60_000);
    expect(closed.reconciliation?.declaredTransferTurnPyg).toBe(40_000);
    expect(closed.zClosureJeId).toBeGreaterThan(0);

    // Verificar ticket 80mm Cierre Z
    const ticketZ = buildPosClosureZTicket80mmText({
      companyName: 'PDV Seguridad Test',
      registerCode: closed.registerCode,
      sessionId: closed.sessionId,
      shiftLabel: closed.shiftLabel,
      cashierName: closed.cashierName,
      closedByName: closed.closedByName,
      openedAt: closed.openedAt,
      closedAt: closed.closedAt ?? new Date().toISOString(),
      salesCount: closed.salesCount,
      totalSalesPyg: Number(closed.totalSalesLc),
      closingDenominations: closeDenomsShort,
      reconciliation: closed.reconciliation!,
      remarks: closed.remarks,
    });
    expect(ticketZ).toContain('CIERRE DE TURNO - CORTE Z');
    expect(ticketZ).toContain('Fondo prox. turno:');
    expect(ticketZ).toContain('Efectivo a rendir:');
    expect(ticketZ).toContain('Firma Cajero');

    // Siguiente turno debe validar traspaso contra 200.000 dejados
    await expect(
      salesSvc.openPosSession(ctx, {
        registerCode: 'CAJA-F1',
        shiftLabel: 'TARDE',
        operatorId: cashier.operatorId,
        operatorPin: '1357',
        openingDenominations: { '100000': 1, '50000': 1 }, // 150.000 != 200.000
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'SLS_POS_HANDOVER_REMARKS_REQUIRED' });

    const nextShift = await salesSvc.openPosSession(ctx, {
      registerCode: 'CAJA-F1',
      shiftLabel: 'TARDE',
      operatorId: cashier.operatorId,
      operatorPin: '1357',
      openingDenominations: { '100000': 1, '50000': 1 }, // 150.000
      remarks: 'Supervisor retiró 50.000 antes de iniciar tarde',
    });
    expect(nextShift.previousSessionId).toBe(closed.sessionId);
    expect(Number(nextShift.handoverVarianceLc)).toBe(-50_000);
  });
});
