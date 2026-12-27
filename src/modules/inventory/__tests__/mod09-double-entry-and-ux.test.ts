import { describe, expect, it } from 'vitest';
import {
  computeStockSemaphore,
  verifyDoubleEntryConservation,
} from '@/modules/inventory/mod09-shared';

describe('Mod09 — Inventario de Doble Entrada y Semáforo MiPyME', () => {
  it('calcula correctamente el semáforo de stock (Verde, Amarillo y Rojo)', () => {
    expect(
      computeStockSemaphore({ inStockQty: 0, minStockQty: 5 }).status
    ).toBe('RED');

    expect(
      computeStockSemaphore({ inStockQty: 3, minStockQty: 5 }).status
    ).toBe('RED');

    expect(
      computeStockSemaphore({ inStockQty: 6, minStockQty: 5 }).status
    ).toBe('YELLOW');

    expect(
      computeStockSemaphore({ inStockQty: 10, minStockQty: 5, reorderPointQty: 10 }).status
    ).toBe('YELLOW');

    expect(
      computeStockSemaphore({ inStockQty: 2, minStockQty: 0, reorderPointQty: 0 }).status
    ).toBe('YELLOW');

    expect(
      computeStockSemaphore({ inStockQty: 15, minStockQty: 5, reorderPointQty: 8 }).status
    ).toBe('GREEN');
  });

  it('verifica conservación exacta suma-cero en movimientos de doble entrada (ErpDecimal)', () => {
    const SUPPLIER = 1;
    const WH_CENTRAL = 2;
    const WH_SUCURSAL = 3;
    const CUSTOMER = 4;
    const LOSS = 5;

    const validResult = verifyDoubleEntryConservation([
      { sourceLocationId: SUPPLIER, destLocationId: WH_CENTRAL, quantity: '25.500000' },
      { sourceLocationId: WH_CENTRAL, destLocationId: WH_SUCURSAL, quantity: '10.250000' },
      { sourceLocationId: WH_SUCURSAL, destLocationId: CUSTOMER, quantity: '4.000000' },
      { sourceLocationId: WH_CENTRAL, destLocationId: LOSS, quantity: '1.250000' },
    ]);

    expect(validResult.valid).toBe(true);
    expect(validResult.netZero).toBe(true);
    expect(validResult.totalMovedQty).toBe('41.000000');
    expect(validResult.balancesByLocation[SUPPLIER]).toBe('-25.500000');
    expect(validResult.balancesByLocation[WH_CENTRAL]).toBe('14.000000');
    expect(validResult.balancesByLocation[WH_SUCURSAL]).toBe('6.250000');
    expect(validResult.balancesByLocation[CUSTOMER]).toBe('4.000000');
    expect(validResult.balancesByLocation[LOSS]).toBe('1.250000');

    const invalidSameLocation = verifyDoubleEntryConservation([
      { sourceLocationId: WH_CENTRAL, destLocationId: WH_CENTRAL, quantity: 5 },
    ]);
    expect(invalidSameLocation.valid).toBe(false);

    const invalidNonPositive = verifyDoubleEntryConservation([
      { sourceLocationId: SUPPLIER, destLocationId: WH_CENTRAL, quantity: 0 },
    ]);
    expect(invalidNonPositive.valid).toBe(false);
  });
});
