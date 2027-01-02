import fs from 'node:fs';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import {
  ensureInvWarehouseInTx,
  mirrorCommittedOrderedDeltaToMod09InTx,
  mirrorWarehouseTransferToMod09InTx,
  resolveDefaultWarehouseCodeInTx,
} from '@/modules/inventory/mod09-operational-sync';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Sprint 8 — Modulos Avanzados hacia Nivel Productivo (Mod 10, 11, 12, 13, 15)', () => {
  it('Step 1: mod09-operational-sync exporta helpers de sincronizacion y resuelve almacen real sin hardcodes', async () => {
    expect(typeof resolveDefaultWarehouseCodeInTx).toBe('function');
    expect(typeof ensureInvWarehouseInTx).toBe('function');
    expect(typeof mirrorCommittedOrderedDeltaToMod09InTx).toBe('function');
    expect(typeof mirrorWarehouseTransferToMod09InTx).toBe('function');

    // Caso 1: inv_warehouses tiene un almacen activo por defecto
    const invClient = {
      query: vi.fn().mockImplementation(async (sql: string) => {
        if (sql.includes("to_regclass('public.inv_warehouses')")) {
          return { rows: [{ has_inv_wh: true, has_mrp_wh: true }] };
        }
        if (sql.includes('FROM inv_warehouses')) {
          return { rows: [{ warehouse_code: 'SUC-01-CEN' }] };
        }
        return { rows: [] };
      }),
    } as unknown as PoolClient;
    expect(await resolveDefaultWarehouseCodeInTx(invClient, 1)).toBe('SUC-01-CEN');
    expect(await resolveDefaultWarehouseCodeInTx(invClient, 1, 'SUC-EXPLICITA')).toBe('SUC-EXPLICITA');

    // Caso 2: inv_warehouses vacio -> cae a mrp_warehouses
    const mrpClient = {
      query: vi.fn().mockImplementation(async (sql: string) => {
        if (sql.includes("to_regclass('public.inv_warehouses')")) {
          return { rows: [{ has_inv_wh: true, has_mrp_wh: true }] };
        }
        if (sql.includes('FROM inv_warehouses')) {
          return { rows: [] };
        }
        if (sql.includes('FROM mrp_warehouses')) {
          return { rows: [{ warehouse_code: 'DEP-PROD-PY' }] };
        }
        return { rows: [] };
      }),
    } as unknown as PoolClient;
    expect(await resolveDefaultWarehouseCodeInTx(mrpClient, 1)).toBe('DEP-PROD-PY');

    // Caso 3: sin almacenes configurados -> fallback DEP-01
    const emptyClient = {
      query: vi.fn().mockImplementation(async (sql: string) => {
        if (sql.includes("to_regclass('public.inv_warehouses')")) {
          return { rows: [{ has_inv_wh: false, has_mrp_wh: false }] };
        }
        return { rows: [] };
      }),
    } as unknown as PoolClient;
    expect(await resolveDefaultWarehouseCodeInTx(emptyClient, 1)).toBe('DEP-01');
  });

  it('Step 1b: mod06-postgres.service expone createRequestInTx para conversion atomica desde MRP', () => {
    const mod06Src = readSrc('src/modules/purchasing/mod06-postgres.service.ts');
    expect(mod06Src).toContain('async createRequestInTx(');
  });

  it('Step 2: Mod 10 Resources elimina ALM-PLANTA-01 en runtime y carga almacenes/ordenes reales', () => {
    const mod10Src = readSrc('src/modules/resources/mod10-postgres.service.ts');
    expect(mod10Src).toContain('resolveDefaultWarehouseCodeInTx');
    const overviewStart = mod10Src.indexOf('async getOverview(');
    const overviewBody = mod10Src.slice(overviewStart, mod10Src.indexOf('\n  async ', overviewStart + 20));
    expect(overviewBody).toContain('inv_warehouses');
    expect(overviewBody).toContain('openOrders');

    // Sin ALM-PLANTA-01 en metodos de runtime (> linea 270, fuera del seed inicial)
    const runtimeBody = mod10Src.split('\n').slice(270).join('\n');
    expect(runtimeBody).not.toContain('ALM-PLANTA-01');
  });

  it('Step 3: Mod 11 Production sincroniza valuacion, comprometido/pedido e inventario real Mod 09 sin llamar sync en getOverview', () => {
    const mod11Src = readSrc('src/modules/production/mod11-postgres.service.ts');
    expect(mod11Src).toContain('resolveDefaultWarehouseCodeInTx');
    expect(mod11Src).toContain('mirrorValueRevaluationToMod09InTx');
    expect(mod11Src).toContain('mirrorCommittedOrderedDeltaToMod09InTx');
    expect(mod11Src).toContain('skipMod09Mirror');

    const overviewStart = mod11Src.indexOf('async getOverview(');
    const overviewBody = mod11Src.slice(overviewStart, mod11Src.indexOf('\n  async ', overviewStart + 20));
    expect(overviewBody).not.toContain('syncMod09CatalogToOperationalInTx');
    expect(overviewBody).toContain('inv_items');
    expect(overviewBody).toContain('inv_warehouses');

    // Sin ALM-PLANTA-01 en metodos de runtime (> linea 270, fuera del seed inicial)
    const runtimeBody = mod11Src.split('\n').slice(270).join('\n');
    expect(runtimeBody).not.toContain('ALM-PLANTA-01');
  });

  it('Step 4: Mod 12 MRP opera directo con inv_*, sls_orders, sls_invoices, SAVEPOINT limpio, createRequestInTx y sin demoHist', () => {
    const mod12Src = readSrc('src/modules/mrp/mod12-postgres.service.ts');
    expect(mod12Src).toContain('resolveDefaultWarehouseCodeInTx');
    expect(mod12Src).toContain('inv_item_warehouse_stock');
    expect(mod12Src).toContain('sls_orders');
    expect(mod12Src).toContain('sls_invoices');
    expect(mod12Src).toContain('RELEASE SAVEPOINT');
    expect(mod12Src).toContain('createRequestInTx');

    // Sin ALM-PLANTA-01 en metodos de runtime (> linea 270, fuera del seed inicial)
    const runtimeBody = mod12Src.split('\n').slice(270).join('\n');
    expect(runtimeBody).not.toContain('ALM-PLANTA-01');

    const mod12UiForecast = readSrc('src/components/erp/mod12/Mod12OverviewAndForecastsViews.tsx');
    expect(mod12UiForecast).not.toContain('demoHist');
  });

  it('Step 5a: Mod 13 Service sincroniza Van Stock hacia Mod 09, consulta FX real y factura contra sls_invoices', () => {
    const mod13Src = readSrc('src/modules/service/mod13-postgres.service.ts');
    expect(mod13Src).toContain('ensureInvWarehouseInTx');
    expect(mod13Src).toContain('mirrorWarehouseTransferToMod09InTx');
    expect(mod13Src).toContain('lookupExchangeRateInTx');
    expect(mod13Src).toContain('resolveDefaultWarehouseCodeInTx');
    expect(mod13Src).toContain('prc_item_prices');

    const mod13CallsUi = readSrc('src/components/erp/mod13/Mod13OverviewCallsAndEquipmentViews.tsx');
    expect(mod13CallsUi).toContain('/bill-invoice');
  });

  it('Step 5b: Mod 15 Projects factura y anula directo en sls_invoices sin demo_sales_invoices, 00000000 ni 2.1.04.001', () => {
    const mod15Src = readSrc('src/modules/projects/mod15-postgres.service.ts');
    expect(mod15Src).toContain('resolveDefaultWarehouseCodeInTx');
    expect(mod15Src).toContain('allocatePyTimbradoInTx');
    expect(mod15Src).toContain("cancel_status = 'CANCELLED_ORIG'");
    expect(mod15Src).toContain("'2.1.05.001'");
    expect(mod15Src).toContain("'2.1.05.002'");
    expect(mod15Src).toContain('lookupExchangeRateInTx');

    expect(mod15Src).not.toContain('demo_sales_invoices');
    expect(mod15Src).not.toContain("'00000000'");
    expect(mod15Src).not.toContain("'44444401-7'");
    expect(mod15Src).not.toContain("'2.1.04.001'");
    expect(mod15Src).not.toContain("'WH-01'");
  });

  it('Step 5c: Mod 10, 11, 12, 13 y 15 UI usan ErpResponsiveTable sin <table> crudos ni defaults 2026/2027', () => {
    const uiFiles = [
      'src/components/erp/mod10/Mod10OverviewAndMasterViews.tsx',
      'src/components/erp/mod10/Mod10CapacitiesAndReportsViews.tsx',
      'src/components/erp/mod11/Mod11OverviewAndBomViews.tsx',
      'src/components/erp/mod11/Mod11OrdersExecutionAndReportsViews.tsx',
      'src/components/erp/mod12/Mod12OverviewAndForecastsViews.tsx',
      'src/components/erp/mod12/Mod12WizardRecommendationsAndReportsViews.tsx',
      'src/components/erp/mod13/Mod13OverviewCallsAndEquipmentViews.tsx',
      'src/components/erp/mod13/Mod13ContractsSolutionsMonitorAndReportsViews.tsx',
      'src/components/erp/mod15/Mod15OverviewFinancialAndManageViews.tsx',
      'src/components/erp/mod15/Mod15GanttBillingRevRecAndReportsViews.tsx',
    ];

    for (const rel of uiFiles) {
      const content = readSrc(rel);
      expect(content).toContain('ErpResponsiveTable');
      expect(content).not.toMatch(/<table[\s>]/);
      expect(content).not.toContain("useState('2026-");
      expect(content).not.toContain("useState('2027-");
    }
  });
});
