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

describe('Sprint 6 — Compras P2P (3-Way Match + SoD) y Ventas/CRM O2C (ATP + COGS + Exportación Comercial)', () => {
  it('ejecuta ciclo P2P completo (PR -> OC SoD -> GRN a Kardex CPP -> 3-Way Match) y ciclo O2C completo (COT -> PV ATP -> ENT COGS -> CSV)', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Distribuidora Chaco Central S.A.',
      fullName: 'Luciano Benítez',
      username: 'luciano.chaco',
      email: 'luciano@chacocentral.py',
      password: 'Password#Chaco6',
    });

    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');

    // Activar cadena modular: Inventario -> Compras P2P + Ventas O2C
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'INVENTORY_LOGISTICS',
      enabled: true,
    });
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'PURCHASING_P2P',
      enabled: true,
    });
    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'SALES_CRM_O2C',
      enabled: true,
    });

    // MDM base
    const branch = await erp.mdm.createBranch({
      actor: admin,
      code: 'SUC-01',
      name: 'Casa Matriz',
    });
    const wh = await erp.mdm.createWarehouse({
      actor: admin,
      branchId: branch.id,
      code: 'ALM-01',
      name: 'Depósito Principal',
    });
    const supplier = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Importadora Mayorista Guaraní',
      roles: ['SUPPLIER'],
      paymentTermsDays: 30,
    });
    const customer = await erp.mdm.createBusinessPartner({
      actor: admin,
      name: 'Supermercados del Norte',
      roles: ['CUSTOMER'],
      creditLimitPyg: 6_000_000,
      paymentTermsDays: 15,
    });
    const item = await erp.mdm.createItem({
      actor: admin,
      sku: 'CAF-GRANO-5K',
      name: 'Café Tostado en Grano 5Kg',
      itemType: 'STOCK_GOOD',
      unitOfMeasure: 'PAQUETE',
      currency: 'PYG',
      listPriceMinor: 350_000,
      standardCostMinor: 200_000,
      reorderPoint: 5,
      defaultWarehouseId: wh.id,
    });

    const buyer = makeActor(tenantId, 'usr_buyer_1', 'OPERATIONS_BUYER', [branch.id]);
    const controller = makeActor(tenantId, 'usr_ctrl_1', 'FINANCE_CONTROLLER', [branch.id]);
    const warehouseOp = makeActor(tenantId, 'usr_wh_1', 'WAREHOUSE_OP', [branch.id]);
    const salesRep = makeActor(tenantId, 'usr_sales_1', 'SALES_EXEC', [branch.id]);

    // =========================================================================
    // FASE 1: PROCURE-TO-PAY (P2P)
    // 10 paquetes @ Gs. 200.000 = Gs. 2.000.000 (>= umbral SoD 1.000.000)
    // =========================================================================
    const pr = await erp.purchasing.createRequisition({
      actor: buyer,
      branchId: branch.id,
      justification: 'Reposición stock Q4 café en grano',
      lines: [{ itemId: item.id, warehouseId: wh.id, quantity: 10, unitCostMinor: 200_000 }],
    });
    expect(pr.documentNumber).toMatch(/^SC-\d{4}-000001$/);

    // Controller aprueba Solicitud de Compra (SC)
    const prApproved = await erp.purchasing.decideRequisition({
      actor: controller,
      requisitionId: pr.id,
      decision: 'APPROVED',
    });
    expect(prApproved.status).toBe('APPROVED');

    // Comprador emite Orden de Compra (OC) desde SC aprobada
    const po = await erp.purchasing.createPurchaseOrder({
      actor: buyer,
      supplierPartnerId: supplier.id,
      requisitionId: pr.id,
      branchId: branch.id,
    });
    expect(po.documentNumber).toMatch(/^OC-\d{4}-000001$/);
    expect(po.totalMinor).toBe(2_000_000);

    // SoD: el comprador NO puede auto-aprobar la OC >= Gs. 1.000.000
    await expect(
      erp.purchasing.decidePurchaseOrder({
        actor: buyer,
        purchaseOrderId: po.id,
        decision: 'APPROVED',
      })
    ).rejects.toThrow(/rol|SoD|límite/);

    // Controller aprueba la OC
    const poApproved = await erp.purchasing.decidePurchaseOrder({
      actor: controller,
      purchaseOrderId: po.id,
      decision: 'APPROVED',
      note: 'Aprobado conforme presupuesto compras',
    });
    expect(poApproved.status).toBe('APPROVED');

    // Recepción parcial (6) y luego final (4) en almacén -> alimenta Kardex CPP automáticamente
    const grn1 = await erp.purchasing.postGoodsReceipt({
      actor: warehouseOp,
      purchaseOrderId: po.id,
      receivedLines: [{ lineNo: 1, quantityReceived: 6 }],
    });
    expect(grn1.purchaseOrder.status).toBe('PARTIALLY_RECEIVED');

    const grn2 = await erp.purchasing.postGoodsReceipt({
      actor: warehouseOp,
      purchaseOrderId: po.id,
      receivedLines: [{ lineNo: 1, quantityReceived: 4 }],
    });
    expect(grn2.purchaseOrder.status).toBe('FULLY_RECEIVED');

    // Verificar Kardex automáticamente actualizado: 10 unidades @ CPP Gs. 200.000
    const stockAfterGrn = (await erp.inventory.listStockBalances(tenantId))[0];
    expect(stockAfterGrn.onHandQty).toBe(10);
    expect(stockAfterGrn.avgUnitCostMinor).toBe(200_000);

    // 3-Way Match con monto pro-forma alterado (Gs. 2.150.000 vs 2.000.000) -> DISCREPANCY
    const badMatch = await erp.purchasing.performThreeWayMatch({
      actor: controller,
      purchaseOrderId: po.id,
      proformaReferenceCode: 'PROF-ERR-99',
      proformaAmountMinor: 2_150_000,
    });
    expect(badMatch.match.matched).toBe(false);
    expect(badMatch.match.status).toBe('DISCREPANCY');
    expect(badMatch.match.priceVarianceMinor).toBe(150_000);

    // 3-Way Match exacto (Gs. 2.000.000) -> MATCHED_AP_PROFORMA sin RUC ni pasarela
    const okMatch = await erp.purchasing.performThreeWayMatch({
      actor: controller,
      purchaseOrderId: po.id,
      proformaReferenceCode: 'PROF-OK-100',
      proformaAmountMinor: 2_000_000,
      matchDateIso: '2026-11-18',
    });
    expect(okMatch.match.matched).toBe(true);
    expect(okMatch.purchaseOrder.status).toBe('MATCHED_AP_PROFORMA');
    expect(okMatch.purchaseOrder.payableDueDateIso).toBe('2026-12-18');

    // =========================================================================
    // FASE 2: ORDER-TO-CASH (O2C)
    // =========================================================================
    // Cotización por 8 paquetes @ Gs. 350.000 = Gs. 2.800.000
    const quote = await erp.sales.createQuote({
      actor: salesRep,
      customerPartnerId: customer.id,
      branchId: branch.id,
      lines: [{ itemId: item.id, warehouseId: wh.id, quantity: 8 }],
    });
    expect(quote.documentNumber).toMatch(/^COT-\d{4}-000001$/);
    expect(quote.totalMinor).toBe(2_800_000);

    // Confirmar Pedido de Venta -> reserva 8 unidades ATP en depósito (quedan 2 ATP libres)
    const so = await erp.sales.confirmSalesOrder({
      actor: salesRep,
      quoteId: quote.id,
      branchId: branch.id,
      orderDateIso: '2026-11-18',
    });
    expect(so.documentNumber).toMatch(/^PV-\d{4}-000001$/);
    expect(so.status).toBe('CONFIRMED_ATP');
    expect(so.receivableDueDateIso).toBe('2026-12-03');

    const stockAfterAtp = (await erp.inventory.listStockBalances(tenantId))[0];
    expect(stockAfterAtp.reservedQty).toBe(8);
    expect(stockAfterAtp.availableToPromiseQty).toBe(2);

    // Intento de segundo pedido por 5 unidades -> BLOQUEADO por ATP (solo quedan 2 libres)
    await expect(
      erp.sales.confirmSalesOrder({
        actor: salesRep,
        customerPartnerId: customer.id,
        branchId: branch.id,
        lines: [{ itemId: item.id, warehouseId: wh.id, quantity: 5 }],
      })
    ).rejects.toThrow(/Sin disponibilidad ATP/);

    // Intento de pedido que supera límite de crédito del cliente (exposición 2.8M + 4M = 6.8M > 6M)
    await expect(
      erp.sales.confirmSalesOrder({
        actor: salesRep,
        customerPartnerId: customer.id,
        branchId: branch.id,
        lines: [{ itemId: item.id, warehouseId: wh.id, quantity: 2, unitPriceMinor: 2_000_000 }],
      })
    ).rejects.toThrow(/Límite de crédito excedido/);

    // Despacho físico (ENT): consume las 8 unidades reservadas y calcula COGS real (8 * 200k = 1.6M)
    const delivery = await erp.sales.postDeliveryNote({
      actor: warehouseOp,
      salesOrderId: so.id,
      deliverLines: [{ lineNo: 1, quantityDelivered: 8 }],
    });
    expect(delivery.delivery.documentNumber).toMatch(/^ENT-\d{4}-000001$/);
    expect(delivery.delivery.totalRevenueMinor).toBe(2_800_000);
    expect(delivery.delivery.totalCogsMinor).toBe(1_600_000); // Margen bruto real: Gs. 1.200.000
    expect(delivery.salesOrder.status).toBe('DELIVERED');

    const stockAfterDelivery = (await erp.inventory.listStockBalances(tenantId))[0];
    expect(stockAfterDelivery.onHandQty).toBe(2);
    expect(stockAfterDelivery.reservedQty).toBe(0);
    expect(stockAfterDelivery.availableToPromiseQty).toBe(2);

    // Exportar Liquidación Comercial CSV/JSON para el facturador fiscal externo (sin SIFEN)
    const exp = await erp.sales.exportCommercialSettlement({
      actor: salesRep,
      salesOrderId: so.id,
    });
    expect(exp.salesOrder.status).toBe('SETTLED_COMMERCIAL');
    expect(exp.payload.disclaimer).toContain('No constituye factura fiscal electrónica');
    expect(exp.payload.csv).toContain('CAF-GRANO-5K');
    expect(exp.payload.csv).toContain('2800000');

    // Cadena Audit Ledger SHA-256 100% íntegra de extremo a extremo
    const chain = await erp.kernel.audit.verifyChain(tenantId);
    expect(chain.valid).toBe(true);
    expect(chain.verifiedCount).toBeGreaterThanOrEqual(20);
  });
});
