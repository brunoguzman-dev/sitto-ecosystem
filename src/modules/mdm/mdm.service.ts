// ============================================================================
// SITTO ERP — SERVICIO MDM (MASTER DATA MANAGEMENT) TRANSACCIONAL Y AUDITADO
// ============================================================================

import {
  AuditLedgerService,
  DocumentSequenceService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  resolveCorrelativeCode,
  type CurrencyCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
} from '@/erp/kernel';
import type {
  BranchRecord,
  BusinessPartnerRecord,
  BusinessPartnerRole,
  CostCenterRecord,
  ItemMasterRecord,
  ItemType,
  MdmSummarySnapshot,
  UnitOfMeasure,
  WarehouseRecord,
} from './types';

export class MdmService {
  private readonly audit: AuditLedgerService;
  private readonly sequences: DocumentSequenceService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.sequences = new DocumentSequenceService(driver);
  }

  private assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'void' | 'admin'
  ) {
    const res = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'CORE_ORG',
      resource,
      action,
    });
    if (!res.allowed) {
      throw new Error(res.reason ?? `Sin autorización para ${action} en ${resource}.`);
    }
  }

  // --------------------------------------------------------------------------
  // 1. SUCURSALES (BRANCHES)
  // --------------------------------------------------------------------------

  async createBranch(params: {
    actor: ErpActorContext;
    code?: string;
    name: string;
    city?: string;
    address?: string;
    isPrimary?: boolean;
  }): Promise<BranchRecord> {
    this.assertAuthorized(params.actor, 'branch', 'create');
    const name = params.name.trim();
    if (name.length < 2) {
      throw new Error('El nombre de la sucursal es obligatorio.');
    }

    const col = this.driver.collection<BranchRecord>('branches');
    const existing = await col.listByTenant(params.actor.tenantId);
    const code = resolveCorrelativeCode(
      existing.map((b) => b.code),
      params.code,
      'SUC',
      2,
      'El código de sucursal'
    );
    if (existing.some((b) => b.code === code)) {
      throw new Error(`Ya existe una sucursal con código ${code} en tu empresa.`);
    }

    const nowUtc = new Date().toISOString();
    const isPrimary = params.isPrimary ?? existing.length === 0;

    return this.driver.runInTransaction(async () => {
      if (isPrimary) {
        for (const prev of existing.filter((b) => b.isPrimary)) {
          await col.updateWithVersion(
            { ...prev, isPrimary: false, updatedAtUtc: nowUtc },
            prev.version
          );
        }
      }

      const branch = await col.insert({
        id: generateSecureId('br'),
        tenantId: params.actor.tenantId,
        code,
        name,
        city: params.city?.trim() || 'Asunción',
        address: params.address?.trim() || undefined,
        isPrimary,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'BRANCH',
        entityId: branch.id,
        action: 'CREATE_BRANCH',
        after: branch,
      });

      return branch;
    });
  }

  async listBranches(tenantId: TenantId): Promise<BranchRecord[]> {
    const col = this.driver.collection<BranchRecord>('branches');
    const list = await col.listByTenant(tenantId);
    return list.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.code.localeCompare(b.code));
  }

  // --------------------------------------------------------------------------
  // 2. CENTROS DE COSTO (CO)
  // --------------------------------------------------------------------------

  async createCostCenter(params: {
    actor: ErpActorContext;
    code?: string;
    name: string;
    branchId?: string;
    monthlyBudgetPyg: MinorUnitAmount;
    responsibleUserId?: string;
  }): Promise<CostCenterRecord> {
    this.assertAuthorized(params.actor, 'cost_center', 'create');
    const name = params.name.trim();
    if (name.length < 2) {
      throw new Error('El nombre del centro de costo es obligatorio.');
    }
    assertSafeMinorAmount(params.monthlyBudgetPyg, 'Presupuesto mensual (PYG)');
    if (params.monthlyBudgetPyg < 0) {
      throw new Error('El presupuesto mensual del centro de costo no puede ser negativo.');
    }

    if (params.branchId) {
      const branch = await this.driver
        .collection<BranchRecord>('branches')
        .findById(params.actor.tenantId, params.branchId);
      if (!branch) {
        throw new Error('La sucursal asociada al centro de costo no existe en tu empresa.');
      }
    }

    const col = this.driver.collection<CostCenterRecord>('cost_centers');
    const existing = await col.listByTenant(params.actor.tenantId);
    const code = resolveCorrelativeCode(
      existing.map((c) => c.code),
      params.code,
      'CC',
      2,
      'El código de centro de costo'
    );
    if (existing.some((c) => c.code === code)) {
      throw new Error(`Ya existe un centro de costo con código ${code}.`);
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const cc = await col.insert({
        id: generateSecureId('cc'),
        tenantId: params.actor.tenantId,
        branchId: params.branchId,
        code,
        name,
        monthlyBudgetPyg: params.monthlyBudgetPyg,
        responsibleUserId: params.responsibleUserId,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'COST_CENTER',
        entityId: cc.id,
        action: 'CREATE_COST_CENTER',
        after: cc,
      });

      return cc;
    });
  }

  async updateCostCenterBudget(params: {
    actor: ErpActorContext;
    costCenterId: string;
    monthlyBudgetPyg: MinorUnitAmount;
    expectedVersion: number;
  }): Promise<CostCenterRecord> {
    this.assertAuthorized(params.actor, 'cost_center', 'update');
    assertSafeMinorAmount(params.monthlyBudgetPyg, 'Presupuesto mensual (PYG)');
    if (params.monthlyBudgetPyg < 0) {
      throw new Error('El presupuesto mensual no puede ser negativo.');
    }

    const col = this.driver.collection<CostCenterRecord>('cost_centers');
    const existing = await col.findById(params.actor.tenantId, params.costCenterId);
    if (!existing) {
      throw new Error('Centro de costo no encontrado.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...existing,
          monthlyBudgetPyg: params.monthlyBudgetPyg,
          updatedAtUtc: nowUtc,
        },
        params.expectedVersion
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'COST_CENTER',
        entityId: updated.id,
        action: 'UPDATE_COST_CENTER_BUDGET',
        before: { monthlyBudgetPyg: existing.monthlyBudgetPyg },
        after: { monthlyBudgetPyg: updated.monthlyBudgetPyg },
      });

      return updated;
    });
  }

  async listCostCenters(tenantId: TenantId): Promise<CostCenterRecord[]> {
    const col = this.driver.collection<CostCenterRecord>('cost_centers');
    const list = await col.listByTenant(tenantId);
    return list.sort((a, b) => a.code.localeCompare(b.code));
  }

  // --------------------------------------------------------------------------
  // 3. ALMACENES / DEPÓSITOS (WAREHOUSES)
  // --------------------------------------------------------------------------

  async createWarehouse(params: {
    actor: ErpActorContext;
    branchId: string;
    code?: string;
    name: string;
    address?: string;
    isDefault?: boolean;
  }): Promise<WarehouseRecord> {
    this.assertAuthorized(params.actor, 'warehouse', 'create');
    const name = params.name.trim();
    if (name.length < 2) {
      throw new Error('El nombre del almacén es obligatorio.');
    }

    const branch = await this.driver
      .collection<BranchRecord>('branches')
      .findById(params.actor.tenantId, params.branchId);
    if (!branch) {
      throw new Error('Debés vincular el almacén a una sucursal válida de tu empresa.');
    }

    const col = this.driver.collection<WarehouseRecord>('warehouses');
    const existing = await col.listByTenant(params.actor.tenantId);
    const code = resolveCorrelativeCode(
      existing.map((w) => w.code),
      params.code,
      'ALM',
      2,
      'El código de almacén'
    );
    if (existing.some((w) => w.code === code)) {
      throw new Error(`Ya existe un almacén con código ${code}.`);
    }

    const nowUtc = new Date().toISOString();
    const isDefault = params.isDefault ?? existing.length === 0;

    return this.driver.runInTransaction(async () => {
      if (isDefault) {
        for (const prev of existing.filter((w) => w.isDefault)) {
          await col.updateWithVersion(
            { ...prev, isDefault: false, updatedAtUtc: nowUtc },
            prev.version
          );
        }
      }

      const wh = await col.insert({
        id: generateSecureId('wh'),
        tenantId: params.actor.tenantId,
        branchId: branch.id,
        code,
        name,
        address: params.address?.trim() || undefined,
        isDefault,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'WAREHOUSE',
        entityId: wh.id,
        action: 'CREATE_WAREHOUSE',
        after: wh,
      });

      return wh;
    });
  }

  async listWarehouses(tenantId: TenantId): Promise<WarehouseRecord[]> {
    const col = this.driver.collection<WarehouseRecord>('warehouses');
    const list = await col.listByTenant(tenantId);
    return list.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.code.localeCompare(b.code));
  }

  // --------------------------------------------------------------------------
  // 4. SOCIO DE NEGOCIO UNIFICADO (BUSINESS PARTNER 360° — ESTILO SAP S/4HANA)
  // --------------------------------------------------------------------------

  async createBusinessPartner(params: {
    actor: ErpActorContext;
    code?: string;
    name: string;
    legalName?: string;
    taxIdOpt?: string;
    roles: BusinessPartnerRole[];
    contactName?: string;
    contactEmail?: string;
    contactPhone?: string;
    city?: string;
    creditLimitPyg?: MinorUnitAmount;
    paymentTermsDays?: number;
    notes?: string;
  }): Promise<BusinessPartnerRecord> {
    this.assertAuthorized(params.actor, 'business_partner', 'create');
    const name = params.name.trim();
    if (name.length < 2) {
      throw new Error('El nombre comercial del Socio de Negocio es obligatorio.');
    }

    const uniqueRoles = Array.from(new Set(params.roles));
    if (uniqueRoles.length === 0) {
      throw new Error(
        'Seleccioná al menos un rol para el Socio de Negocio (Cliente, Proveedor, Espacio Aliado o Lead).'
      );
    }

    const creditLimitPyg = params.creditLimitPyg ?? 0;
    assertSafeMinorAmount(creditLimitPyg, 'Límite de crédito (PYG)');
    if (creditLimitPyg < 0) {
      throw new Error('El límite de crédito no puede ser negativo.');
    }

    const paymentTermsDays = params.paymentTermsDays ?? 30;
    if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365) {
      throw new Error('La condición de pago debe estar entre 0 y 365 días.');
    }

    const col = this.driver.collection<BusinessPartnerRecord>('business_partners');
    const existing = await col.listByTenant(params.actor.tenantId);

    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const code = params.code?.trim()
        ? resolveCorrelativeCode([], params.code, 'BP', 2, 'El código de Socio de Negocio')
        : (await this.sequences.nextDocumentNumber(params.actor.tenantId, 'BP')).documentNumber;

      if (existing.some((bp) => bp.code === code)) {
        throw new Error(`Ya existe un Socio de Negocio con código ${code}.`);
      }

      const partner = await col.insert({
        id: generateSecureId('bp'),
        tenantId: params.actor.tenantId,
        code,
        name,
        legalName: params.legalName?.trim() || undefined,
        taxIdOpt: params.taxIdOpt?.trim() || undefined,
        roles: uniqueRoles,
        contactName: params.contactName?.trim() || undefined,
        contactEmail: params.contactEmail?.trim().toLowerCase() || undefined,
        contactPhone: params.contactPhone?.trim() || undefined,
        city: params.city?.trim() || 'Asunción',
        creditLimitPyg,
        paymentTermsDays,
        notes: params.notes?.trim() || undefined,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'BUSINESS_PARTNER',
        entityId: partner.id,
        action: 'CREATE_BUSINESS_PARTNER',
        after: partner,
      });

      return partner;
    });
  }

  async updateBusinessPartnerRoles(params: {
    actor: ErpActorContext;
    partnerId: string;
    roles: BusinessPartnerRole[];
    creditLimitPyg?: MinorUnitAmount;
    expectedVersion: number;
  }): Promise<BusinessPartnerRecord> {
    this.assertAuthorized(params.actor, 'business_partner', 'update');
    const uniqueRoles = Array.from(new Set(params.roles));
    if (uniqueRoles.length === 0) {
      throw new Error('Un Socio de Negocio debe mantener al menos un rol.');
    }

    const col = this.driver.collection<BusinessPartnerRecord>('business_partners');
    const existing = await col.findById(params.actor.tenantId, params.partnerId);
    if (!existing) {
      throw new Error('Socio de Negocio no encontrado.');
    }

    const nextCredit = params.creditLimitPyg ?? existing.creditLimitPyg;
    assertSafeMinorAmount(nextCredit, 'Límite de crédito (PYG)');
    if (nextCredit < 0) {
      throw new Error('El límite de crédito no puede ser negativo.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...existing,
          roles: uniqueRoles,
          creditLimitPyg: nextCredit,
          updatedAtUtc: nowUtc,
        },
        params.expectedVersion
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'BUSINESS_PARTNER',
        entityId: updated.id,
        action: 'UPDATE_BUSINESS_PARTNER',
        before: { roles: existing.roles, creditLimitPyg: existing.creditLimitPyg },
        after: { roles: updated.roles, creditLimitPyg: updated.creditLimitPyg },
      });

      return updated;
    });
  }

  async listBusinessPartners(
    tenantId: TenantId,
    filter?: { role?: BusinessPartnerRole; search?: string; onlyActive?: boolean }
  ): Promise<BusinessPartnerRecord[]> {
    const col = this.driver.collection<BusinessPartnerRecord>('business_partners');
    const all = await col.listByTenant(tenantId);
    const q = filter?.search?.trim().toLowerCase();

    return all
      .filter((bp) => {
        if (filter?.onlyActive && !bp.active) return false;
        if (filter?.role && !bp.roles.includes(filter.role)) return false;
        if (q) {
          const hay = `${bp.code} ${bp.name} ${bp.legalName ?? ''} ${bp.contactEmail ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // --------------------------------------------------------------------------
  // 5. CATÁLOGO MAESTRO DE ÍTEMS / SERVICIOS (ITEM MASTER & SKU)
  // --------------------------------------------------------------------------

  async createItem(params: {
    actor: ErpActorContext;
    sku?: string;
    name: string;
    description?: string;
    category?: string;
    itemType: ItemType;
    unitOfMeasure?: UnitOfMeasure;
    listPriceMinor: MinorUnitAmount;
    standardCostMinor: MinorUnitAmount;
    currency?: CurrencyCode;
    reorderPoint?: number;
    defaultWarehouseId?: string;
  }): Promise<ItemMasterRecord> {
    this.assertAuthorized(params.actor, 'item', 'create');
    const name = params.name.trim();
    if (name.length < 2) {
      throw new Error('El nombre del ítem o servicio es obligatorio.');
    }

    assertSafeMinorAmount(params.listPriceMinor, 'Precio de lista');
    assertSafeMinorAmount(params.standardCostMinor, 'Costo estándar');
    if (params.listPriceMinor < 0 || params.standardCostMinor < 0) {
      throw new Error('Precio de lista y costo estándar no pueden ser negativos.');
    }

    const reorderPoint = params.reorderPoint ?? 0;
    if (!Number.isInteger(reorderPoint) || reorderPoint < 0) {
      throw new Error('El punto de reorden debe ser un entero mayor o igual a 0.');
    }

    if (params.defaultWarehouseId) {
      const wh = await this.driver
        .collection<WarehouseRecord>('warehouses')
        .findById(params.actor.tenantId, params.defaultWarehouseId);
      if (!wh) {
        throw new Error('El almacén por defecto no existe en tu empresa.');
      }
    }

    const col = this.driver.collection<ItemMasterRecord>('items');
    const existing = await col.listByTenant(params.actor.tenantId);
    const prefix = params.itemType === 'SERVICE' ? 'SRV' : params.itemType === 'FIXED_ASSET' ? 'ACT' : 'SKU';
    const sku = resolveCorrelativeCode(
      existing.map((i) => i.sku),
      params.sku,
      prefix,
      3,
      'El código SKU'
    );
    if (existing.some((i) => i.sku === sku)) {
      throw new Error(`El SKU ${sku} ya está registrado en el catálogo de tu empresa.`);
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const item = await col.insert({
        id: generateSecureId('itm'),
        tenantId: params.actor.tenantId,
        sku,
        name,
        description: params.description?.trim() || undefined,
        category: params.category?.trim() || undefined,
        itemType: params.itemType,
        unitOfMeasure: params.unitOfMeasure ?? 'UN',
        listPriceMinor: params.listPriceMinor,
        standardCostMinor: params.standardCostMinor,
        currency: params.currency ?? 'PYG',
        reorderPoint,
        defaultWarehouseId: params.defaultWarehouseId,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'ITEM_MASTER',
        entityId: item.id,
        action: 'CREATE_ITEM',
        after: item,
      });

      return item;
    });
  }

  async deactivateItem(params: {
    actor: ErpActorContext;
    itemId: string;
    expectedVersion: number;
  }): Promise<ItemMasterRecord> {
    this.assertAuthorized(params.actor, 'item', 'update');
    const col = this.driver.collection<ItemMasterRecord>('items');
    const existing = await col.findById(params.actor.tenantId, params.itemId);
    if (!existing) {
      throw new Error('Ítem no encontrado en el catálogo.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        { ...existing, active: false, updatedAtUtc: nowUtc },
        params.expectedVersion
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'ITEM_MASTER',
        entityId: updated.id,
        action: 'DEACTIVATE_ITEM',
        before: { active: existing.active },
        after: { active: false },
      });

      return updated;
    });
  }

  async listItems(
    tenantId: TenantId,
    filter?: { itemType?: ItemType; search?: string; onlyActive?: boolean }
  ): Promise<ItemMasterRecord[]> {
    const col = this.driver.collection<ItemMasterRecord>('items');
    const all = await col.listByTenant(tenantId);
    const q = filter?.search?.trim().toLowerCase();

    return all
      .filter((item) => {
        if (filter?.onlyActive && !item.active) return false;
        if (filter?.itemType && item.itemType !== filter.itemType) return false;
        if (q) {
          const hay = `${item.sku} ${item.name} ${item.category ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.sku.localeCompare(b.sku));
  }

  // --------------------------------------------------------------------------
  // 6. RESUMEN CONSOLIDADO MDM
  // --------------------------------------------------------------------------

  async getSummary(tenantId: TenantId): Promise<MdmSummarySnapshot> {
    const [branches, costCenters, warehouses, partners, items] = await Promise.all([
      this.listBranches(tenantId),
      this.listCostCenters(tenantId),
      this.listWarehouses(tenantId),
      this.listBusinessPartners(tenantId),
      this.listItems(tenantId),
    ]);

    const partnersByRole: Record<BusinessPartnerRole, number> = {
      CUSTOMER: 0,
      SUPPLIER: 0,
      WORKSPACE_PARTNER: 0,
      LEAD: 0,
    };
    for (const bp of partners) {
      for (const role of bp.roles) {
        partnersByRole[role] += 1;
      }
    }

    const itemsByType: Record<ItemType, number> = {
      STOCK_GOOD: 0,
      SERVICE: 0,
      FIXED_ASSET: 0,
    };
    for (const item of items) {
      itemsByType[item.itemType] += 1;
    }

    return {
      branchesCount: branches.length,
      costCentersCount: costCenters.length,
      totalMonthlyBudgetPyg: costCenters.reduce((acc, c) => acc + c.monthlyBudgetPyg, 0),
      warehousesCount: warehouses.length,
      partnersCount: partners.length,
      partnersByRole,
      itemsCount: items.length,
      itemsByType,
    };
  }
}
