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
  roleCode: ErpActorContext['roleCodes'][number],
  branchIds: string[] = []
): ErpActorContext {
  return {
    tenantId,
    userId,
    roleCodes: [roleCode],
    grants: collectGrantsForRoleCodes([roleCode]),
    branchIds,
    teamIds: [],
  };
}

describe('Sprint 5 — Inventario Multi-Almacén, Kardex Valorizado (CPP), ATP, Reorden y Activos Fijos', () => {
  it('exige Feature Flag INVENTORY_LOGISTICS, calcula CPP exacto, bloquea stock negativo y transfiere atómicamente entre depósitos', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Ferretería Industrial del Sur',
      fullName: 'Héctor Benítez',
      username: 'hector.sur',
      email: 'hector@ferreindustrial.py',
      password: 'Password#Sur1',
    });

    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

    // MDM base: 1 sucursal, 2 almacenes, 1 bien inventariable y 1 servicio
    const branch = await erp.mdm.createBranch({
      actor: admin,
      code: 'SUC-CEN',
      name: 'Casa Matriz',
    });
    const whCentral = await erp.mdm.createWarehouse({
      actor: admin,
      branchId: branch.id,
      code: 'ALM-CEN',
      name: 'Depósito Central',
    });
    const whNorte = await erp.mdm.createWarehouse({
      actor: admin,
      branchId: branch.id,
      code: 'ALM-NOR',
      name: 'Depósito Norte',
    });

    const skuDrill = await erp.mdm.createItem({
      actor: admin,
      sku: 'HER-TAL-01',
      name: 'Taladro Percutor Industrial',
      itemType: 'STOCK_GOOD',
      unitOfMeasure: 'UN',
      currency: 'PYG',
      listPriceMinor: 650_000,
      standardCostMinor: 400_000,
      reorderPoint: 8,
    });
    const skuService = await erp.mdm.createItem({
      actor: admin,
      sku: 'SRV-MANT-01',
      name: 'Servicio Técnico',
      itemType: 'SERVICE',
      unitOfMeasure: 'HORA',
      currency: 'PYG',
      listPriceMinor: 150_000,
      standardCostMinor: 80_000,
    });

    // 1. Mientras el Feature Flag INVENTORY_LOGISTICS esté desactivado, rechaza movimientos
    await expect(
      erp.inventory.postReceipt({
        actor: admin,
        itemId: skuDrill.id,
        warehouseId: whCentral.id,
        quantity: 10,
        unitCostMinor: 400_000,
        memo: 'Compra bloqueada por flag',
      })
    ).rejects.toThrow(/está desactivado/);

    // Activar módulo INVENTORY_LOGISTICS
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'INVENTORY_LOGISTICS',
      enabled: true,
    });

    const whOp = makeActor(tenantId, 'usr_wh_1', 'WAREHOUSE_OP', [branch.id]);

    // 2. Un servicio no puede mover stock físico en almacén
    await expect(
      erp.inventory.postReceipt({
        actor: whOp,
        itemId: skuService.id,
        warehouseId: whCentral.id,
        quantity: 5,
        unitCostMinor: 80_000,
        memo: 'Intento inválido',
      })
    ).rejects.toThrow(/STOCK_GOOD/);

    // 3. Cálculo exacto de Costo Promedio Ponderado (CPP):
    // 10 un @ Gs. 400.000 + 10 un @ Gs. 500.000 = 20 un @ Gs. 450.000
    await erp.inventory.postReceipt({
      actor: whOp,
      itemId: skuDrill.id,
      warehouseId: whCentral.id,
      quantity: 10,
      unitCostMinor: 400_000,
      memo: 'Lote inicial #1',
    });
    const second = await erp.inventory.postReceipt({
      actor: whOp,
      itemId: skuDrill.id,
      warehouseId: whCentral.id,
      quantity: 10,
      unitCostMinor: 500_000,
      memo: 'Lote reposición #2',
    });
    expect(second.balance.onHandQty).toBe(20);
    expect(second.balance.avgUnitCostMinor).toBe(450_000);
    expect(second.balance.totalValuationMinor).toBe(9_000_000);

    // 4. Transferencia atómica entre depósitos (6 unidades de ALM-CEN -> ALM-NOR a CPP 450.000)
    const transfer = await erp.inventory.transferBetweenWarehouses({
      actor: whOp,
      itemId: skuDrill.id,
      fromWarehouseId: whCentral.id,
      toWarehouseId: whNorte.id,
      quantity: 6,
      memo: 'Abastecimiento sucursal norte',
    });
    expect(transfer.fromBalance.onHandQty).toBe(14);
    expect(transfer.toBalance.onHandQty).toBe(6);
    expect(transfer.toBalance.avgUnitCostMinor).toBe(450_000);

    // 5. Reserva ATP (10 unidades en Central -> ATP libre queda en 4)
    const reserved = await erp.inventory.reserveStockAtp({
      actor: admin,
      itemId: skuDrill.id,
      warehouseId: whCentral.id,
      quantity: 10,
      referenceDocId: 'so_001',
    });
    expect(reserved.reservedQty).toBe(10);
    expect(reserved.availableToPromiseQty).toBe(4);

    // Salida libre de 5 unidades bloqueada porque ATP libre es 4 (protección anti-sobreventa)
    await expect(
      erp.inventory.postIssue({
        actor: whOp,
        itemId: skuDrill.id,
        warehouseId: whCentral.id,
        quantity: 5,
        memo: 'Intento sobrepasar ATP',
      })
    ).rejects.toThrow(/Stock ATP insuficiente/);

    // Salida consumiendo reserva ATP de 10 unidades funciona y dispara alerta de reorden (total ATP = 4 + 6 = 10 -> luego sacamos 4 más)
    await erp.inventory.postIssue({
      actor: whOp,
      itemId: skuDrill.id,
      warehouseId: whCentral.id,
      quantity: 10,
      consumeReservedQty: 10,
      referenceDocType: 'DN',
      referenceDocId: 'dn_001',
      memo: 'Despacho pedido SO-001',
    });
    await erp.inventory.postIssue({
      actor: whOp,
      itemId: skuDrill.id,
      warehouseId: whCentral.id,
      quantity: 3,
      memo: 'Consumo interno',
    });

    // Total ATP restante = 1 (Central) + 6 (Norte) = 7 <= reorderPoint (8) -> alerta activa
    const alerts = await erp.inventory.getReorderAlerts(tenantId);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].sku).toBe('HER-TAL-01');
    expect(alerts[0].totalAvailableQty).toBe(7);

    // 6. Ajuste por inventario físico (conteo 5 en Norte cuando sistema marcaba 6 -> ajuste -1)
    const adj = await erp.inventory.postPhysicalAdjustment({
      actor: whOp,
      itemId: skuDrill.id,
      warehouseId: whNorte.id,
      countedPhysicalQty: 5,
      memo: 'Conteo cíclico mensual: 1 unidad dañada',
    });
    expect(adj.balance.onHandQty).toBe(5);
    expect(adj.movement?.movementType).toBe('PHYSICAL_ADJUSTMENT_OUT');
  });

  it('gestiona Activos Fijos en Custodia con asignación de colaborador, depreciación lineal y cadena SHA-256 íntegra', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Estudio Arquitectónico Paraguay',
      fullName: 'Valeria Ortiz',
      username: 'valeria.arq',
      email: 'valeria@arq.py',
      password: 'Password#Arq1',
    });

    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'INVENTORY_LOGISTICS',
      enabled: true,
    });

    const emp = await erp.hr.createEmployeeProfile({
      actor: admin,
      userId: 'usr_arq_1',
      employeeCode: 'EMP-010',
      fullName: 'Matías Rojas',
      jobTitle: 'Arquitecto Senior',
      department: 'Diseño',
    });

    const asset = await erp.inventory.registerFixedAsset({
      actor: admin,
      assetTag: 'act-ws-001',
      name: 'Workstation CAD Pro',
      category: 'EQUIPO_IT',
      serialNumber: 'SN-2026-9981',
      acquisitionDateIso: '2026-11-01',
      acquisitionCostMinor: 12_000_000,
      usefulLifeMonths: 24, // Gs. 500.000/mes
    });
    expect(asset.assetTag).toBe('ACT-WS-001');
    expect(asset.bookValueMinor).toBe(12_000_000);

    const assigned = await erp.inventory.assignAssetCustodian({
      actor: admin,
      assetId: asset.id,
      employeeId: emp.id,
      note: 'Acta de entrega de equipamiento #12',
    });
    expect(assigned.status).toBe('ASSIGNED');
    expect(assigned.custodianName).toBe('Matías Rojas');

    const dep = await erp.inventory.postMonthlyDepreciation({
      actor: admin,
      assetId: asset.id,
    });
    expect(dep.depreciationPostedMinor).toBe(500_000);
    expect(dep.asset.accumulatedDepreciationMinor).toBe(500_000);
    expect(dep.asset.bookValueMinor).toBe(11_500_000);

    const summary = await erp.inventory.getSummary(tenantId);
    expect(summary.fixedAssetsCount).toBe(1);
    expect(summary.fixedAssetsBookValuePyg).toBe(11_500_000);

    const chain = await erp.kernel.audit.verifyChain(tenantId);
    expect(chain.valid).toBe(true);
    expect(chain.verifiedCount).toBeGreaterThanOrEqual(6);
  });
});
