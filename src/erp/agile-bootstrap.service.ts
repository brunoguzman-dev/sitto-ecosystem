// ============================================================================
// SITTO ERP — MOTOR DE ADOPCIÓN ÁGIL Y ORQUESTACIÓN EN 1 CLIC (+HUMANO +ÁGIL)
// Elimina la fricción de configuración inicial de los ERPs tradicionales sin
// sacrificar la integridad ACID, Kardex CPP, 3-Way Match, ATP ni Diario ACDOCA.
// ============================================================================

import {
  TenantModuleService,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantRecord,
} from './kernel';
import { MdmService, type BranchRecord, type CostCenterRecord, type WarehouseRecord } from '@/modules/mdm';
import { HrOperationsService } from '@/modules/hr';
import { WorkspacesService, type RedemptionVoucherRecord } from '@/modules/workspaces';
import { InternalWalletService } from '@/modules/wallet';
import { PurchasingService, type GoodsReceiptRecord, type PurchaseOrderRecord } from '@/modules/purchasing';
import {
  SalesService,
  type CommercialSettlementExport,
  type DeliveryNoteRecord,
  type SalesOrderRecord,
} from '@/modules/sales';
import { AccountingService, type JournalEntryRecord } from '@/modules/accounting';

export type ErpScalePreset = 'MIPYME_AGIL' | 'COMERCIAL_STOCK' | 'ERP_COMPLETO_S4';

export interface AgileBootstrapInput {
  actor: ErpActorContext;
  tenantName?: string;
  companyName?: string;
  founderFullName?: string;
  city?: string;
  monthlyBudgetPyg?: MinorUnitAmount;
  teamId?: string;
  teamMembers?: {
    id: string;
    nombre: string;
    rol?: string;
    area?: string;
    especialidad?: string;
  }[];
}

export interface AgileBootstrapResult {
  branch: BranchRecord;
  costCenter: CostCenterRecord;
  warehouse: WarehouseRecord;
  bootstrappedNow: boolean;
  createdBranch: boolean;
  createdCostCenter: boolean;
  createdWarehouse: boolean;
  createdWallet: boolean;
  syncedEmployees: number;
}

export class AgileErpService {
  private readonly modules: TenantModuleService;
  private readonly mdm: MdmService;
  private readonly hr: HrOperationsService;
  private readonly workspaces: WorkspacesService;
  private readonly wallet: InternalWalletService;
  private readonly purchasing: PurchasingService;
  private readonly sales: SalesService;
  private readonly accounting: AccountingService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.modules = new TenantModuleService(driver);
    this.mdm = new MdmService(driver);
    this.hr = new HrOperationsService(driver);
    this.workspaces = new WorkspacesService(driver);
    this.wallet = new InternalWalletService(driver);
    this.purchasing = new PurchasingService(driver);
    this.sales = new SalesService(driver);
    this.accounting = new AccountingService(driver);
  }

  /**
   * Sincroniza de forma idempotente y silenciosa la empresa creada en Onboarding
   * con el Kernel ERP (Casa Matriz, Centro de Costo, Depósito, Legajos y Billetera del mes).
   * Solo se ejecuta para una empresa activa real, manteniendo el arranque frío en Zero-Seed.
   */
  async ensureCompanyBootstrapped(
    input: AgileBootstrapInput
  ): Promise<AgileBootstrapResult> {
    const { actor } = input;
    const tenantId = actor.tenantId;
    const resolvedName =
      (input.tenantName ?? input.companyName ?? 'Mi Empresa Sitto').trim() ||
      'Mi Empresa Sitto';
    const resolvedFounder =
      (input.founderFullName ?? 'Dirección General').trim() || 'Dirección General';
    const resolvedCity = (input.city ?? 'Asunción').trim() || 'Asunción';
    const nowUtc = new Date().toISOString();
    const periodYearMonth = nowUtc.slice(0, 7);
    const budgetPyg = Math.max(
      500_000,
      Math.round(input.monthlyBudgetPyg ?? 3_000_000)
    );

    await this.driver.initialize();

    // 1. Asegurar registro de Tenant en tabla `tenants` y Feature Flags base
    const tenantsCol = this.driver.collection<TenantRecord>('tenants');
    const existingTenant = await tenantsCol.findById(tenantId, tenantId);
    if (!existingTenant) {
      await tenantsCol.insert({
        id: tenantId,
        tenantId,
        name: resolvedName,
        planTier: 'DEMO',
        baseCurrency: 'PYG',
        timezone: 'America/Asuncion',
        status: 'ACTIVE',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
    }
    await this.modules.ensureInitialized(tenantId);

    // 2. Sucursal principal (Casa Matriz)
    let branches = await this.mdm.listBranches(tenantId);
    let bootstrappedNow = false;
    let createdBranch = false;
    if (branches.length === 0) {
      const br = await this.mdm.createBranch({
        actor,
        code: 'SUC-01',
        name: `Casa Matriz — ${resolvedName}`,
        city: resolvedCity,
        isPrimary: true,
      });
      branches = [br];
      bootstrappedNow = true;
      createdBranch = true;
    }
    const primaryBranch = branches[0];

    // 3. Centro de Costo principal
    let costCenters = await this.mdm.listCostCenters(tenantId);
    let createdCostCenter = false;
    if (costCenters.length === 0) {
      const cc = await this.mdm.createCostCenter({
        actor,
        code: 'CC-01',
        name: 'Operaciones y Equipo Principal',
        branchId: primaryBranch.id,
        monthlyBudgetPyg: budgetPyg,
      });
      costCenters = [cc];
      bootstrappedNow = true;
      createdCostCenter = true;
    }
    const primaryCc = costCenters[0];

    // 4. Almacén / Depósito principal
    let warehouses = await this.mdm.listWarehouses(tenantId);
    let createdWarehouse = false;
    if (warehouses.length === 0) {
      const wh = await this.mdm.createWarehouse({
        actor,
        branchId: primaryBranch.id,
        code: 'ALM-01',
        name: 'Depósito Principal',
        isDefault: true,
      });
      warehouses = [wh];
      bootstrappedNow = true;
      createdWarehouse = true;
    }
    const primaryWh = warehouses[0];

    // 5. Legajos digitales iniciales (Fundador + miembros del equipo activo)
    const employees = await this.hr.listEmployeeProfiles(actor);
    let syncedEmployees = 0;
    if (employees.length === 0) {
      const founderFromList = (input.teamMembers ?? []).find(
        (m) => m.id === actor.userId
      );
      await this.hr.createEmployeeProfile({
        actor,
        userId: actor.userId,
        employeeCode: 'EMP-001',
        fullName: founderFromList?.nombre?.trim() || resolvedFounder,
        jobTitle:
          founderFromList?.rol?.trim() ||
          founderFromList?.especialidad?.trim() ||
          'Dirección / Líder de Empresa',
        department: founderFromList?.area?.trim() || 'Dirección',
        branchId: primaryBranch.id,
        costCenterId: primaryCc.id,
        teamId: input.teamId,
      });
      syncedEmployees += 1;

      const extraMembers = (input.teamMembers ?? []).filter(
        (m) => m.id && m.id !== actor.userId && m.nombre.trim().length >= 2
      );
      for (let i = 0; i < extraMembers.length; i++) {
        const m = extraMembers[i];
        try {
          await this.hr.createEmployeeProfile({
            actor,
            userId: m.id,
            employeeCode: `EMP-${String(i + 2).padStart(3, '0')}`,
            fullName: m.nombre.trim(),
            jobTitle:
              m.rol?.trim() ||
              m.especialidad?.trim() ||
              'Colaborador Operativo',
            department: m.area?.trim() || 'Operaciones',
            branchId: primaryBranch.id,
            costCenterId: primaryCc.id,
            teamId: input.teamId,
          });
          syncedEmployees += 1;
        } catch {
          // Si ya existía el userId, continuar limpiamente
        }
      }
    }

    // 6. Billetera Presupuestaria Interna del mes en curso (solo si está activa; opcional)
    const walletEnabled = await this.modules.isModuleEnabled(
      tenantId,
      'SITTO_WALLET_INTERNAL'
    );
    const allocations = walletEnabled ? await this.wallet.listAllocations(tenantId) : [];
    let createdWallet = false;
    if (walletEnabled && allocations.length === 0) {
      await this.wallet.createAllocation({
        actor,
        code: `WAL-${periodYearMonth}`,
        costCenterId: primaryCc.id,
        teamId: input.teamId,
        periodYearMonth,
        allocatedLimitPyg: budgetPyg,
      });
      createdWallet = true;
    }

    return {
      branch: primaryBranch,
      costCenter: primaryCc,
      warehouse: primaryWh,
      bootstrappedNow,
      createdBranch,
      createdCostCenter,
      createdWarehouse,
      createdWallet,
      syncedEmployees,
    };
  }

  /**
   * Cambia la escala modular del ERP en 1 solo clic respetando el grafo de dependencias:
   * - MIPYME_AGIL: 6 módulos núcleo +Sitto (oculta complejidad de stock/contabilidad).
   * - COMERCIAL_STOCK: + Inventario Multi-Almacén, Compras P2P y Ventas O2C.
   * - ERP_COMPLETO_S4: 10/10 módulos + Plan de Cuentas Base Paraguay listo para usar.
   */
  async applyScalePreset(params: {
    actor: ErpActorContext;
    preset: ErpScalePreset;
  }): Promise<{
    activeModulesCount: number;
    enabledCount: number;
    preset: ErpScalePreset;
    summary: string;
  }> {
    const { actor, preset } = params;
    const tenantId = actor.tenantId;
    await this.modules.ensureInitialized(tenantId);

    if (preset === 'MIPYME_AGIL') {
      // Desactivar en orden inverso de dependencias
      for (const mod of [
        'PURCHASING_P2P',
        'SALES_CRM_O2C',
        'INVENTORY_LOGISTICS',
        'ACCOUNTING_INTERNAL',
      ] as const) {
        if (await this.modules.isModuleEnabled(tenantId, mod)) {
          await this.modules.toggleModule({ actor, moduleKey: mod, enabled: false });
        }
      }
    } else if (preset === 'COMERCIAL_STOCK') {
      if (await this.modules.isModuleEnabled(tenantId, 'ACCOUNTING_INTERNAL')) {
        await this.modules.toggleModule({
          actor,
          moduleKey: 'ACCOUNTING_INTERNAL',
          enabled: false,
        });
      }
      for (const mod of [
        'INVENTORY_LOGISTICS',
        'PURCHASING_P2P',
        'SALES_CRM_O2C',
      ] as const) {
        if (!(await this.modules.isModuleEnabled(tenantId, mod))) {
          await this.modules.toggleModule({ actor, moduleKey: mod, enabled: true });
        }
      }
    } else {
      for (const mod of [
        'INVENTORY_LOGISTICS',
        'PURCHASING_P2P',
        'SALES_CRM_O2C',
        'ACCOUNTING_INTERNAL',
      ] as const) {
        if (!(await this.modules.isModuleEnabled(tenantId, mod))) {
          await this.modules.toggleModule({ actor, moduleKey: mod, enabled: true });
        }
      }
      await this.accounting.initializeParaguayChartOfAccounts(actor);
    }

    const all = await this.modules.listModules(tenantId);
    const enabledCount = all.filter((m) => m.enabled).length;
    return {
      activeModulesCount: enabledCount,
      enabledCount,
      preset,
      summary: `Escala ${preset} aplicada (${enabledCount}/${all.length} módulos activos).`,
    };
  }

  /**
   * COMPRA ÁGIL EN 1 CLIC (End-to-End P2P):
   * Crea proveedor/producto al vuelo si aún no existen, emite OC, aprueba,
   * ingresa stock a Kardex CPP, concilia 3-Way Match y contabiliza en ACDOCA si está activo.
   */
  async executeAgilePurchase(params: {
    actor: ErpActorContext;
    supplierPartnerId?: string;
    newSupplierName?: string;
    supplierName?: string;
    itemId?: string;
    newItemName?: string;
    itemName?: string;
    newItemSku?: string;
    newItemListPricePyg?: MinorUnitAmount;
    unitListPriceMinor?: MinorUnitAmount;
    warehouseId?: string;
    quantity: number;
    unitCostPyg?: MinorUnitAmount;
    unitCostMinor?: MinorUnitAmount;
    proformaReferenceCode?: string;
  }): Promise<{
    purchaseOrder: PurchaseOrderRecord;
    receipt: GoodsReceiptRecord;
    itemId: string;
    supplierPartnerId: string;
    journalEntry: JournalEntryRecord | null;
    summary: string;
  }> {
    const { actor } = params;
    const tenantId = actor.tenantId;
    const resolvedUnitCost = Math.max(
      0,
      Math.round(params.unitCostPyg ?? params.unitCostMinor ?? 0)
    );
    const resolvedSupplierName = (
      params.newSupplierName ??
      params.supplierName ??
      ''
    ).trim();
    const resolvedItemName = (params.newItemName ?? params.itemName ?? '').trim();
    const resolvedListPrice =
      params.newItemListPricePyg ??
      params.unitListPriceMinor ??
      Math.round(resolvedUnitCost * 1.4);

    // Asegurar módulos de Inventario y Compras activos
    await this.modules.ensureInitialized(tenantId);
    if (!(await this.modules.isModuleEnabled(tenantId, 'INVENTORY_LOGISTICS'))) {
      await this.modules.toggleModule({
        actor,
        moduleKey: 'INVENTORY_LOGISTICS',
        enabled: true,
      });
    }
    if (!(await this.modules.isModuleEnabled(tenantId, 'PURCHASING_P2P'))) {
      await this.modules.toggleModule({
        actor,
        moduleKey: 'PURCHASING_P2P',
        enabled: true,
      });
    }

    // Resolver almacén (usa el predeterminado si no se indica)
    let warehouseId = params.warehouseId;
    if (!warehouseId) {
      const whs = await this.mdm.listWarehouses(tenantId);
      if (whs.length === 0) {
        const boot = await this.ensureCompanyBootstrapped({
          actor,
          tenantName: 'Mi Empresa',
          founderFullName: 'Administrador',
        });
        warehouseId = boot.warehouse.id;
      } else {
        warehouseId = whs[0].id;
      }
    }

    // Resolver proveedor (existente o creado al vuelo)
    let supplierId = params.supplierPartnerId;
    if (!supplierId) {
      if (!resolvedSupplierName) {
        throw new Error('Seleccioná un proveedor o escribí el nombre de uno nuevo.');
      }
      const createdSup = await this.mdm.createBusinessPartner({
        actor,
        name: resolvedSupplierName,
        roles: ['SUPPLIER'],
        paymentTermsDays: 30,
      });
      supplierId = createdSup.id;
    }

    // Resolver ítem (existente o creado al vuelo)
    let itemId = params.itemId;
    if (!itemId) {
      if (!resolvedItemName) {
        throw new Error('Seleccioná un producto o escribí el nombre de uno nuevo.');
      }
      const createdItem = await this.mdm.createItem({
        actor,
        sku: params.newItemSku,
        name: resolvedItemName,
        itemType: 'STOCK_GOOD',
        unitOfMeasure: 'UN',
        currency: 'PYG',
        listPriceMinor: resolvedListPrice,
        standardCostMinor: resolvedUnitCost,
        reorderPoint: 3,
        defaultWarehouseId: warehouseId,
      });
      itemId = createdItem.id;
    }

    const ccs = await this.mdm.listCostCenters(tenantId);
    const costCenterId = ccs[0]?.id;

    // 1. Crear Orden de Compra
    const po = await this.purchasing.createPurchaseOrder({
      actor,
      supplierPartnerId: supplierId,
      costCenterId,
      lines: [
        {
          itemId,
          warehouseId,
          quantity: params.quantity,
          unitCostMinor: resolvedUnitCost,
        },
      ],
    });

    // 2. Aprobar OC (habilitando excepción controlada de propietario único en flujo ágil)
    await this.purchasing.decidePurchaseOrder({
      actor,
      purchaseOrderId: po.id,
      decision: 'APPROVED',
      allowSingleOwnerException: true,
      note: 'Aprobación en flujo de Compra Ágil',
    });

    // 3. Recepcionar en almacén (actualiza Kardex CPP)
    const grnRes = await this.purchasing.postGoodsReceipt({
      actor,
      purchaseOrderId: po.id,
      receivedLines: [{ lineNo: 1, quantityReceived: params.quantity }],
    });

    // 4. Conciliar 3-Way Match pro-forma
    const matchRes = await this.purchasing.performThreeWayMatch({
      actor,
      purchaseOrderId: po.id,
      proformaReferenceCode:
        params.proformaReferenceCode?.trim() || `PF-${po.documentNumber}`,
      proformaAmountMinor: po.totalMinor,
    });

    // 5. Si Contabilidad Interna está activa, contabilizar asiento automático en ACDOCA
    let journalEntry: JournalEntryRecord | null = null;
    if (await this.modules.isModuleEnabled(tenantId, 'ACCOUNTING_INTERNAL')) {
      await this.accounting.initializeParaguayChartOfAccounts(actor);
      const todayIso = new Date().toISOString().slice(0, 10);
      try {
        journalEntry = await this.accounting.postEntryForGoodsReceipt({
          actor,
          receiptId: grnRes.receipt.id,
          postingDateIso: todayIso,
          costCenterId,
        });
      } catch {
        // Si el período actual estuviera cerrado manualmente, no bloquear la compra física
      }
    }

    return {
      purchaseOrder: matchRes.purchaseOrder,
      receipt: grnRes.receipt,
      itemId,
      supplierPartnerId: supplierId,
      journalEntry,
      summary: `Compra Ágil ${matchRes.purchaseOrder.documentNumber} ingresada a stock CPP y conciliada (3-Way Match).`,
    };
  }

  /**
   * VENTA ÁGIL EN 1 CLIC (End-to-End O2C):
   * Crea cliente al vuelo si no existe, confirma pedido reservando ATP,
   * despacha descontando Kardex CPP y calculando COGS, exporta liquidación CSV
   * y contabiliza en ACDOCA si está activo.
   */
  async executeAgileSale(params: {
    actor: ErpActorContext;
    customerPartnerId?: string;
    newCustomerName?: string;
    customerName?: string;
    itemId: string;
    warehouseId?: string;
    quantity: number;
    unitPricePyg?: MinorUnitAmount;
    unitPriceMinor?: MinorUnitAmount;
  }): Promise<{
    salesOrder: SalesOrderRecord;
    delivery: DeliveryNoteRecord;
    deliveryNote: DeliveryNoteRecord;
    settlement: CommercialSettlementExport;
    settlementCsv: string;
    journalEntry: JournalEntryRecord | null;
    summary: string;
  }> {
    const { actor } = params;
    const tenantId = actor.tenantId;
    const resolvedCustomerName = (
      params.newCustomerName ??
      params.customerName ??
      ''
    ).trim();
    const resolvedUnitPrice = params.unitPricePyg ?? params.unitPriceMinor;

    await this.modules.ensureInitialized(tenantId);
    if (!(await this.modules.isModuleEnabled(tenantId, 'INVENTORY_LOGISTICS'))) {
      await this.modules.toggleModule({
        actor,
        moduleKey: 'INVENTORY_LOGISTICS',
        enabled: true,
      });
    }
    if (!(await this.modules.isModuleEnabled(tenantId, 'SALES_CRM_O2C'))) {
      await this.modules.toggleModule({
        actor,
        moduleKey: 'SALES_CRM_O2C',
        enabled: true,
      });
    }

    let customerId = params.customerPartnerId;
    if (!customerId) {
      if (!resolvedCustomerName) {
        throw new Error('Seleccioná un cliente o escribí el nombre de uno nuevo.');
      }
      const createdCust = await this.mdm.createBusinessPartner({
        actor,
        name: resolvedCustomerName,
        roles: ['CUSTOMER'],
        paymentTermsDays: 15,
      });
      customerId = createdCust.id;
    }

    let warehouseId = params.warehouseId;
    if (!warehouseId) {
      const whs = await this.mdm.listWarehouses(tenantId);
      warehouseId = whs[0]?.id;
    }

    const ccs = await this.mdm.listCostCenters(tenantId);
    const costCenterId = ccs[0]?.id;

    // 1. Confirmar Pedido con reserva ATP
    const so = await this.sales.confirmSalesOrder({
      actor,
      customerPartnerId: customerId,
      costCenterId,
      lines: [
        {
          itemId: params.itemId,
          warehouseId,
          quantity: params.quantity,
          unitPriceMinor: resolvedUnitPrice,
        },
      ],
    });

    // 2. Despachar mercadería (descuenta Kardex CPP y calcula COGS/margen)
    const dnRes = await this.sales.postDeliveryNote({
      actor,
      salesOrderId: so.id,
      deliverLines: [{ lineNo: 1, quantityDelivered: params.quantity }],
    });

    // 3. Generar liquidación comercial CSV para facturador externo
    const expRes = await this.sales.exportCommercialSettlement({
      actor,
      salesOrderId: so.id,
    });

    // 4. Si Contabilidad Interna está activa, contabilizar asiento de 4 líneas (Ingreso + COGS)
    let journalEntry: JournalEntryRecord | null = null;
    if (await this.modules.isModuleEnabled(tenantId, 'ACCOUNTING_INTERNAL')) {
      await this.accounting.initializeParaguayChartOfAccounts(actor);
      const todayIso = new Date().toISOString().slice(0, 10);
      try {
        journalEntry = await this.accounting.postEntryForDeliveryNote({
          actor,
          deliveryId: dnRes.delivery.id,
          postingDateIso: todayIso,
          costCenterId,
        });
      } catch {
        // Si el período estuviera cerrado, conservar venta y despacho
      }
    }

    return {
      salesOrder: expRes.salesOrder,
      delivery: dnRes.delivery,
      deliveryNote: dnRes.delivery,
      settlement: expRes.payload,
      settlementCsv: expRes.payload.csv,
      journalEntry,
      summary: `Venta Ágil ${expRes.salesOrder.documentNumber} confirmada, despachada de Kardex y lista en CSV.`,
    };
  }

  /**
   * REDENCIÓN ÁGIL DE VOUCHER EN ESPACIO ALIADO:
   * Valida el PIN criptográfico, actualiza la Tasa de Redención, descuenta
   * automáticamente de la Billetera Mensual activa y contabiliza el gasto en ACDOCA.
   */
  async executeAgileWorkspaceRedemption(params: {
    actor: ErpActorContext;
    voucherCode: string;
    redemptionPin: string;
    consumedAmountPyg: MinorUnitAmount;
    allocationId?: string;
  }): Promise<{
    voucher: RedemptionVoucherRecord;
    walletImputed: boolean;
    walletSettled: boolean;
    journalEntry: JournalEntryRecord | null;
    summary: string;
  }> {
    const { actor } = params;
    const tenantId = actor.tenantId;

    const redeemed = await this.workspaces.redeemVoucher({
      actor,
      voucherCode: params.voucherCode,
      redemptionPin: params.redemptionPin,
      consumedAmountPyg: params.consumedAmountPyg,
    });

    let walletImputed = false;
    let journalEntry: JournalEntryRecord | null = null;

    if (params.consumedAmountPyg > 0) {
      const allocations = await this.wallet.listAllocations(tenantId);
      const activeAlloc = params.allocationId
        ? allocations.find(
            (a) =>
              a.id === params.allocationId &&
              a.status === 'ACTIVE' &&
              a.availablePyg >= params.consumedAmountPyg
          )
        : allocations.find(
            (a) => a.status === 'ACTIVE' && a.availablePyg >= params.consumedAmountPyg
          );
      if (activeAlloc) {
        const settled = await this.wallet.settleConsumption({
          actor,
          allocationId: activeAlloc.id,
          consumedAmountPyg: params.consumedAmountPyg,
          commissionRateBps: redeemed.voucher.commissionRateBps,
          partnerSpaceId: redeemed.voucher.spaceId,
          reservationId: redeemed.reservation.id,
          voucherId: redeemed.voucher.id,
          memo: `Redención voucher ${redeemed.voucher.voucherCode}`,
        });
        walletImputed = true;

        if (await this.modules.isModuleEnabled(tenantId, 'ACCOUNTING_INTERNAL')) {
          await this.accounting.initializeParaguayChartOfAccounts(actor);
          const todayIso = new Date().toISOString().slice(0, 10);
          try {
            journalEntry = await this.accounting.postEntryForWalletMovement({
              actor,
              movementId: settled.movement.id,
              postingDateIso: todayIso,
              costCenterId: activeAlloc.costCenterId,
            });
          } catch {
            // ignorar si el período contable está cerrado
          }
        }
      }
    }

    return {
      voucher: redeemed.voucher,
      walletImputed,
      walletSettled: walletImputed,
      journalEntry,
      summary: `Voucher ${redeemed.voucher.voucherCode} redimido${
        walletImputed ? ' e imputado automáticamente en la Billetera Mensual' : ''
      }.`,
    };
  }
}
