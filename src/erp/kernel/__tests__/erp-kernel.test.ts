import { describe, it, expect } from 'vitest';
import {
  addMoney,
  assertValidDocumentTransition,
  canHardDeleteDocument,
  computeWeightedAverageUnitCost,
  convertMoney,
  createDefaultTenantModules,
  createMoney,
  evaluateErpAuthorization,
  formatCorrelativeDocumentNumber,
  formatMoney,
  validateDoubleEntryJournalLines,
  validateSegregationOfDuties,
  validateTenantModuleToggle,
  type ErpActorContext,
  type ExchangeRateRecord,
} from '../index';

describe('Sitto ERP Kernel — Invariantes Empresariales (SAP B1 → S/4HANA)', () => {
  it('garantiza precisión monetaria entera en PYG/USD, conversión histórica y CPP', () => {
    const a = createMoney(1_250_000, 'PYG');
    const b = createMoney(350_000, 'PYG');
    expect(addMoney(a, b)).toEqual({ amountMinor: 1_600_000, currency: 'PYG' });
    expect(formatMoney(addMoney(a, b))).toBe('Gs. 1.600.000');

    expect(() => createMoney(125.5, 'PYG')).toThrow(/entero seguro/);

    const rate: ExchangeRateRecord = {
      id: 'fx-1',
      tenantId: 'ten-1',
      fromCurrency: 'USD',
      toCurrency: 'PYG',
      rate: 6240,
      effectiveDateIso: '2026-11-18',
      source: 'BCP_REF',
      createdAtUtc: '2026-11-18T18:00:00Z',
    };
    const usd100 = createMoney(10_000, 'USD'); // USD 100.00
    expect(convertMoney(usd100, 'PYG', rate)).toEqual({
      amountMinor: 624_000,
      currency: 'PYG',
    });

    // Costo Promedio Ponderado (CPP): 10 u a Gs. 100.000 + 10 u a Gs. 140.000 = Gs. 120.000
    expect(
      computeWeightedAverageUnitCost({
        currentQty: 10,
        currentUnitCostMinor: 100_000,
        incomingQty: 10,
        incomingUnitCostMinor: 140_000,
      })
    ).toBe(120_000);
  });

  it('impone la invariante ACID de Partida Doble (Debe === Haber) estilo Universal Journal ACDOCA', () => {
    const ok = validateDoubleEntryJournalLines([
      { accountCode: '1.1.04.01', debitMinor: 500_000, creditMinor: 0, currency: 'PYG' },
      { accountCode: '2.1.01.01', debitMinor: 0, creditMinor: 500_000, currency: 'PYG' },
    ]);
    expect(ok.balanced).toBe(true);
    expect(ok.differenceMinor).toBe(0);

    const unbalanced = validateDoubleEntryJournalLines([
      { accountCode: '1.1.04.01', debitMinor: 500_001, creditMinor: 0, currency: 'PYG' },
      { accountCode: '2.1.01.01', debitMinor: 0, creditMinor: 500_000, currency: 'PYG' },
    ]);
    expect(unbalanced.balanced).toBe(false);
    expect(unbalanced.differenceMinor).toBe(1);
    expect(unbalanced.error).toContain('descuadrado');
  });

  it('aplica aislamiento estricto multi-tenant, límites ABAC y Segregación de Funciones (SoD)', () => {
    const buyer: ErpActorContext = {
      tenantId: 'ten-A',
      userId: 'usr-1',
      roleCodes: ['OPERATIONS_BUYER'],
      branchIds: ['br-1'],
      teamIds: ['eq-1'],
      grants: [
        {
          module: 'PURCHASING_P2P',
          resource: 'purchase_order',
          actions: ['read', 'create', 'approve'],
          maxApprovalAmountPyg: 2_000_000,
          scope: 'BRANCH',
        },
      ],
    };

    // Bloqueo cross-tenant
    expect(
      evaluateErpAuthorization({
        actor: buyer,
        targetTenantId: 'ten-B',
        module: 'PURCHASING_P2P',
        resource: 'purchase_order',
        action: 'read',
      }).allowed
    ).toBe(false);

    // Aprobación dentro de límite y sucursal
    expect(
      evaluateErpAuthorization({
        actor: buyer,
        targetTenantId: 'ten-A',
        module: 'PURCHASING_P2P',
        resource: 'purchase_order',
        action: 'approve',
        amountPyg: 1_500_000,
        targetBranchId: 'br-1',
      }).allowed
    ).toBe(true);

    // Excede límite monetario ABAC
    expect(
      evaluateErpAuthorization({
        actor: buyer,
        targetTenantId: 'ten-A',
        module: 'PURCHASING_P2P',
        resource: 'purchase_order',
        action: 'approve',
        amountPyg: 3_000_000,
        targetBranchId: 'br-1',
      }).allowed
    ).toBe(false);

    // Segregación de Funciones (SoD): el creador no puede auto-aprobar >= Gs. 1.000.000
    expect(
      validateSegregationOfDuties({
        creatorUserId: 'usr-1',
        approverUserId: 'usr-1',
        amountPyg: 1_200_000,
      }).allowed
    ).toBe(false);

    expect(
      validateSegregationOfDuties({
        creatorUserId: 'usr-1',
        approverUserId: 'usr-2',
        amountPyg: 1_200_000,
      }).allowed
    ).toBe(true);
  });

  it('controla transiciones documentales, numeración correlativa y prohíbe borrado físico de documentos cerrados', () => {
    expect(formatCorrelativeDocumentNumber('PO', 2026, 42)).toBe('OC-2026-000042');
    expect(formatCorrelativeDocumentNumber('JE', 2026, 1)).toBe('AST-2026-000001');

    expect(() => assertValidDocumentTransition('DRAFT', 'PENDING_APPROVAL', 'OC-1')).not.toThrow();
    expect(() => assertValidDocumentTransition('CLOSED', 'DRAFT', 'OC-1')).toThrow(
      /Transición documental prohibida/
    );
    expect(canHardDeleteDocument('DRAFT')).toBe(true);
    expect(canHardDeleteDocument('POSTED')).toBe(false);
    expect(canHardDeleteDocument('CLOSED')).toBe(false);
  });

  it('valida dependencias de activación modular progresiva (Feature Flags por empresa)', () => {
    const defaults = createDefaultTenantModules('2026-11-18T18:00:00Z');
    // No se puede activar Compras P2P sin activar primero Inventario
    expect(validateTenantModuleToggle(defaults, 'PURCHASING_P2P', true).ok).toBe(false);
    // Activar Inventario sí está permitido (depende de CORE_ORG ya activo)
    expect(validateTenantModuleToggle(defaults, 'INVENTORY_LOGISTICS', true).ok).toBe(true);
    // CORE_ORG jamás puede apagarse
    expect(validateTenantModuleToggle(defaults, 'CORE_ORG', false).ok).toBe(false);
  });
});
