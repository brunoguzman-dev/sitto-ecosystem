// ============================================================================
// SITTO ERP KERNEL — MOTOR MONETARIO ENTERO Y PARTIDA DOBLE (ACDOCA INVARIANTS)
// Garantiza exactitud matemática sin errores de punto flotante en PYG y USD.
// ============================================================================

import type {
  CurrencyCode,
  ExchangeRateRecord,
  MinorUnitAmount,
  MoneyValue,
  UniversalJournalLineInput,
} from './types';

export const CURRENCY_DECIMALS: Record<CurrencyCode, number> = {
  PYG: 0,
  USD: 2,
};

export function assertSafeMinorAmount(
  amount: MinorUnitAmount,
  label = 'monto'
): MinorUnitAmount {
  if (!Number.isInteger(amount) || !Number.isSafeInteger(amount)) {
    throw new Error(
      `Invariante monetaria violada: ${label} debe ser un entero seguro (recibido: ${String(amount)}).`
    );
  }
  return amount;
}

export function createMoney(
  amountMinor: MinorUnitAmount,
  currency: CurrencyCode
): MoneyValue {
  return {
    amountMinor: assertSafeMinorAmount(amountMinor, `monto ${currency}`),
    currency,
  };
}

export function addMoney(a: MoneyValue, b: MoneyValue): MoneyValue {
  if (a.currency !== b.currency) {
    throw new Error(
      `No se pueden sumar montos de distintas monedas sin conversión (${a.currency} vs ${b.currency}).`
    );
  }
  return createMoney(a.amountMinor + b.amountMinor, a.currency);
}

export function subtractMoney(a: MoneyValue, b: MoneyValue): MoneyValue {
  if (a.currency !== b.currency) {
    throw new Error(
      `No se pueden restar montos de distintas monedas sin conversión (${a.currency} vs ${b.currency}).`
    );
  }
  return createMoney(a.amountMinor - b.amountMinor, a.currency);
}

/**
 * Convierte un monto entre PYG (0 dec) y USD (2 dec) usando un tipo de cambio histórico validado.
 */
export function convertMoney(
  money: MoneyValue,
  targetCurrency: CurrencyCode,
  exchangeRate: ExchangeRateRecord
): MoneyValue {
  assertSafeMinorAmount(money.amountMinor, 'monto origen');
  if (money.currency === targetCurrency) {
    return { ...money };
  }
  if (exchangeRate.rate <= 0 || !Number.isFinite(exchangeRate.rate)) {
    throw new Error('Tipo de cambio inválido: debe ser mayor a cero.');
  }

  const sourceFactor = 10 ** CURRENCY_DECIMALS[money.currency];
  const targetFactor = 10 ** CURRENCY_DECIMALS[targetCurrency];

  let convertedMajor: number;
  if (
    exchangeRate.fromCurrency === money.currency &&
    exchangeRate.toCurrency === targetCurrency
  ) {
    convertedMajor = (money.amountMinor / sourceFactor) * exchangeRate.rate;
  } else if (
    exchangeRate.fromCurrency === targetCurrency &&
    exchangeRate.toCurrency === money.currency
  ) {
    convertedMajor = (money.amountMinor / sourceFactor) / exchangeRate.rate;
  } else {
    throw new Error(
      `Tipo de cambio incompatible (${exchangeRate.fromCurrency}/${exchangeRate.toCurrency}) para ${money.currency} -> ${targetCurrency}.`
    );
  }

  return createMoney(Math.round(convertedMajor * targetFactor), targetCurrency);
}

/**
 * Calcula Costo Promedio Ponderado (CPP / Moving Average Price estilo SAP MM) en unidades enteras.
 */
export function computeWeightedAverageUnitCost(params: {
  currentQty: number;
  currentUnitCostMinor: MinorUnitAmount;
  incomingQty: number;
  incomingUnitCostMinor: MinorUnitAmount;
}): MinorUnitAmount {
  const { currentQty, currentUnitCostMinor, incomingQty, incomingUnitCostMinor } = params;
  assertSafeMinorAmount(currentUnitCostMinor, 'costo unitario actual');
  assertSafeMinorAmount(incomingUnitCostMinor, 'costo unitario entrante');

  if (currentQty < 0 || incomingQty <= 0) {
    throw new Error('Las cantidades para cálculo de CPP deben ser no negativas y la entrada > 0.');
  }
  const totalQty = currentQty + incomingQty;
  const totalValuation =
    currentQty * currentUnitCostMinor + incomingQty * incomingUnitCostMinor;

  return Math.round(totalValuation / totalQty);
}

export interface DoubleEntryValidationResult {
  balanced: boolean;
  totalDebitMinor: MinorUnitAmount;
  totalCreditMinor: MinorUnitAmount;
  differenceMinor: MinorUnitAmount;
  error?: string;
}

/**
 * Invariante contable ACID (SAP Universal Journal / ACDOCA):
 * - Mínimo 2 líneas
 * - Cada línea debe tener Debe >= 0, Haber >= 0 y exactamente uno mayor que cero
 * - Todas las líneas de un asiento deben compartir la misma moneda de registro
 * - SUM(Debe) === SUM(Haber) con diferencia exacta de 0 unidades mínimas
 */
export function validateDoubleEntryJournalLines(
  lines: UniversalJournalLineInput[]
): DoubleEntryValidationResult {
  if (lines.length < 2) {
    return {
      balanced: false,
      totalDebitMinor: 0,
      totalCreditMinor: 0,
      differenceMinor: 0,
      error: 'Un asiento de partida doble requiere al menos 2 líneas balanceadas.',
    };
  }

  const currency = lines[0].currency;
  let totalDebitMinor = 0;
  let totalCreditMinor = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.accountCode.trim()) {
      return {
        balanced: false,
        totalDebitMinor,
        totalCreditMinor,
        differenceMinor: totalDebitMinor - totalCreditMinor,
        error: `La línea #${i + 1} no tiene cuenta contable asignada.`,
      };
    }
    if (line.currency !== currency) {
      return {
        balanced: false,
        totalDebitMinor,
        totalCreditMinor,
        differenceMinor: totalDebitMinor - totalCreditMinor,
        error: `Todas las líneas del asiento deben usar la misma moneda (${currency}).`,
      };
    }
    if (
      !Number.isInteger(line.debitMinor) ||
      !Number.isInteger(line.creditMinor) ||
      line.debitMinor < 0 ||
      line.creditMinor < 0
    ) {
      return {
        balanced: false,
        totalDebitMinor,
        totalCreditMinor,
        differenceMinor: totalDebitMinor - totalCreditMinor,
        error: `La línea #${i + 1} contiene montos negativos o no enteros.`,
      };
    }
    if (
      (line.debitMinor > 0 && line.creditMinor > 0) ||
      (line.debitMinor === 0 && line.creditMinor === 0)
    ) {
      return {
        balanced: false,
        totalDebitMinor,
        totalCreditMinor,
        differenceMinor: totalDebitMinor - totalCreditMinor,
        error: `La línea #${i + 1} debe imputar exactamente Debe o Haber mayor a cero.`,
      };
    }
    totalDebitMinor += line.debitMinor;
    totalCreditMinor += line.creditMinor;
  }

  const differenceMinor = totalDebitMinor - totalCreditMinor;
  if (differenceMinor !== 0) {
    return {
      balanced: false,
      totalDebitMinor,
      totalCreditMinor,
      differenceMinor,
      error: `Asiento descuadrado: Debe (${totalDebitMinor}) != Haber (${totalCreditMinor}), diferencia ${differenceMinor} ${currency}.`,
    };
  }

  return {
    balanced: true,
    totalDebitMinor,
    totalCreditMinor,
    differenceMinor: 0,
  };
}

export function formatMoney(money: MoneyValue): string {
  if (money.currency === 'PYG') {
    const sign = money.amountMinor < 0 ? '-' : '';
    const abs = Math.abs(money.amountMinor)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${sign}Gs. ${abs}`;
  }
  const major = (money.amountMinor / 100).toFixed(2);
  return `USD ${major}`;
}
