// ============================================================================
// SITTO ERP GATE 00 — MOTOR DE PRECISIÓN DECIMAL ARBITRARIA (CERO IEEE-754)
// Cumple MODULES/00.md Ley Inviolable #2: cero aritmética float para finanzas,
// cantidades, tasas de cambio, valoración de inventario e impuestos.
// ============================================================================

export type ExtendedCurrencyCode = 'PYG' | 'USD' | 'EUR' | 'BRL' | 'MXN' | 'CLF';

export const ISO_CURRENCY_DECIMALS: Record<ExtendedCurrencyCode, number> = {
  PYG: 0,
  USD: 2,
  EUR: 2,
  BRL: 2,
  MXN: 2,
  CLF: 4,
};

export type RoundingMethod = 'HALF_UP' | 'HALF_EVEN';

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const FIVE = BigInt(5);
const TEN = BigInt(10);

function pow10(exp: number): bigint {
  if (exp <= 0) return ONE;
  let res = ONE;
  for (let i = 0; i < exp; i++) {
    res *= TEN;
  }
  return res;
}

function absBigInt(v: bigint): bigint {
  return v < ZERO ? -v : v;
}

function roundScaledBigInt(
  raw: bigint,
  currentScale: number,
  targetScale: number,
  mode: RoundingMethod
): bigint {
  if (targetScale < 0) {
    throw new Error(`Escala decimal inválida: ${targetScale}`);
  }
  if (currentScale === targetScale) return raw;
  if (currentScale < targetScale) {
    return raw * pow10(targetScale - currentScale);
  }

  const diff = currentScale - targetScale;
  const factor = pow10(diff);
  const quotient = raw / factor;
  const remainder = raw % factor;
  if (remainder === ZERO) return quotient;

  const sign = raw < ZERO ? BigInt(-1) : ONE;
  const absRem = absBigInt(remainder);
  const half = factor / TWO;

  let roundAway = false;
  if (absRem > half) {
    roundAway = true;
  } else if (absRem === half) {
    if (mode === 'HALF_UP') {
      roundAway = true;
    } else {
      // HALF_EVEN (redondeo bancario al par más cercano)
      const absQuot = absBigInt(quotient);
      roundAway = absQuot % TWO !== ZERO;
    }
  }

  return roundAway ? quotient + sign : quotient;
}

function parseToScaledBigInt(input: string | number | bigint, scale: number): bigint {
  if (typeof input === 'bigint') {
    return input * pow10(scale);
  }

  const rawStr =
    typeof input === 'number'
      ? Number.isFinite(input)
        ? input.toString()
        : (() => {
            throw new Error(`Valor numérico no finito recibido en ErpDecimal: ${input}`);
          })()
      : input.trim();

  if (!rawStr) {
    throw new Error('ErpDecimal no acepta cadena vacía.');
  }

  let normalized = rawStr;
  // Normalizar notación científica sin pasar por aritmética float IEEE 754 (ej. 1.25e-6 -> 0.00000125)
  const sciMatch = /^([+-])?(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(normalized);
  if (sciMatch) {
    const signStr = sciMatch[1] ?? '';
    const intDigits = sciMatch[2];
    const fracDigits = sciMatch[3] ?? '';
    const exp = parseInt(sciMatch[4], 10);
    const allDigits = `${intDigits}${fracDigits}`;
    const decimalPos = intDigits.length + exp;
    if (decimalPos <= 0) {
      normalized = `${signStr}0.${'0'.repeat(-decimalPos)}${allDigits}`;
    } else if (decimalPos >= allDigits.length) {
      normalized = `${signStr}${allDigits}${'0'.repeat(decimalPos - allDigits.length)}`;
    } else {
      normalized = `${signStr}${allDigits.slice(0, decimalPos)}.${allDigits.slice(decimalPos)}`;
    }
  }

  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) {
    throw new Error(`Formato decimal inválido para ErpDecimal: "${rawStr}"`);
  }

  const sign = match[1] === '-' ? BigInt(-1) : ONE;
  const intPart = match[2];
  const fracPart = match[3] ?? '';

  if (fracPart.length <= scale) {
    const paddedFrac = fracPart.padEnd(scale, '0');
    const combined = BigInt(`${intPart}${paddedFrac}`);
    return combined * sign;
  }

  const extraScale = fracPart.length;
  const fullBig = BigInt(`${intPart}${fracPart}`) * sign;
  return roundScaledBigInt(fullBig, extraScale, scale, 'HALF_UP');
}

export class ErpDecimal {
  readonly scaled: bigint;
  readonly scale: number;

  private constructor(scaled: bigint, scale: number) {
    this.scaled = scaled;
    this.scale = scale;
  }

  static from(
    value: string | number | bigint | ErpDecimal,
    scale = 6
  ): ErpDecimal {
    if (value instanceof ErpDecimal) {
      if (value.scale === scale) return value;
      return new ErpDecimal(
        roundScaledBigInt(value.scaled, value.scale, scale, 'HALF_UP'),
        scale
      );
    }
    return new ErpDecimal(parseToScaledBigInt(value, scale), scale);
  }

  static zero(scale = 6): ErpDecimal {
    return new ErpDecimal(ZERO, scale);
  }

  static fromMinorUnits(
    minorAmount: number | bigint,
    currency: ExtendedCurrencyCode,
    targetScale = 6
  ): ErpDecimal {
    const dec = ISO_CURRENCY_DECIMALS[currency];
    const minorBig = typeof minorAmount === 'bigint' ? minorAmount : BigInt(Math.trunc(minorAmount));
    return new ErpDecimal(
      roundScaledBigInt(minorBig, dec, targetScale, 'HALF_UP'),
      targetScale
    );
  }

  private alignWith(other: string | number | bigint | ErpDecimal): [bigint, bigint, number] {
    const b = other instanceof ErpDecimal ? other : ErpDecimal.from(other, this.scale);
    const maxScale = Math.max(this.scale, b.scale);
    const left =
      this.scale === maxScale
        ? this.scaled
        : this.scaled * pow10(maxScale - this.scale);
    const right =
      b.scale === maxScale ? b.scaled : b.scaled * pow10(maxScale - b.scale);
    return [left, right, maxScale];
  }

  add(other: string | number | bigint | ErpDecimal): ErpDecimal {
    const [a, b, s] = this.alignWith(other);
    return new ErpDecimal(a + b, s);
  }

  sub(other: string | number | bigint | ErpDecimal): ErpDecimal {
    const [a, b, s] = this.alignWith(other);
    return new ErpDecimal(a - b, s);
  }

  mul(
    other: string | number | bigint | ErpDecimal,
    targetScale = this.scale,
    mode: RoundingMethod = 'HALF_UP'
  ): ErpDecimal {
    const b = other instanceof ErpDecimal ? other : ErpDecimal.from(other, this.scale);
    const product = this.scaled * b.scaled;
    const totalScale = this.scale + b.scale;
    return new ErpDecimal(
      roundScaledBigInt(product, totalScale, targetScale, mode),
      targetScale
    );
  }

  div(
    other: string | number | bigint | ErpDecimal,
    targetScale = this.scale,
    mode: RoundingMethod = 'HALF_UP'
  ): ErpDecimal {
    const b = other instanceof ErpDecimal ? other : ErpDecimal.from(other, this.scale);
    if (b.scaled === ZERO) {
      throw new Error('División por cero prohibida en ErpDecimal.');
    }
    const numerator = this.scaled * pow10(targetScale + b.scale);
    const denominator = b.scaled * pow10(this.scale);

    const sign =
      (numerator < ZERO) !== (denominator < ZERO) ? BigInt(-1) : ONE;
    const absNum = absBigInt(numerator);
    const absDen = absBigInt(denominator);

    const quotient = absNum / absDen;
    const rem = absNum % absDen;
    if (rem === ZERO) {
      return new ErpDecimal(quotient * sign, targetScale);
    }

    const twiceRem = rem * TWO;
    let inc = false;
    if (twiceRem > absDen) {
      inc = true;
    } else if (twiceRem === absDen) {
      inc = mode === 'HALF_UP' ? true : quotient % TWO !== ZERO;
    }

    const finalAbs = inc ? quotient + ONE : quotient;
    return new ErpDecimal(finalAbs * sign, targetScale);
  }

  round(decimals: number, mode: RoundingMethod = 'HALF_UP'): ErpDecimal {
    return new ErpDecimal(
      roundScaledBigInt(this.scaled, this.scale, decimals, mode),
      decimals
    );
  }

  negate(): ErpDecimal {
    return new ErpDecimal(-this.scaled, this.scale);
  }

  abs(): ErpDecimal {
    return new ErpDecimal(absBigInt(this.scaled), this.scale);
  }

  cmp(other: string | number | bigint | ErpDecimal): -1 | 0 | 1 {
    const [a, b] = this.alignWith(other);
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  eq(other: string | number | bigint | ErpDecimal): boolean {
    return this.cmp(other) === 0;
  }

  gt(other: string | number | bigint | ErpDecimal): boolean {
    return this.cmp(other) === 1;
  }

  gte(other: string | number | bigint | ErpDecimal): boolean {
    return this.cmp(other) >= 0;
  }

  lt(other: string | number | bigint | ErpDecimal): boolean {
    return this.cmp(other) === -1;
  }

  lte(other: string | number | bigint | ErpDecimal): boolean {
    return this.cmp(other) <= 0;
  }

  isZero(): boolean {
    return this.scaled === ZERO;
  }

  toFixed(decimals = this.scale): string {
    const rounded = roundScaledBigInt(this.scaled, this.scale, decimals, 'HALF_UP');
    const sign = rounded < ZERO ? '-' : '';
    const absVal = absBigInt(rounded).toString();

    if (decimals === 0) {
      return `${sign}${absVal}`;
    }
    const padded = absVal.padStart(decimals + 1, '0');
    const intPart = padded.slice(0, padded.length - decimals);
    const fracPart = padded.slice(padded.length - decimals);
    return `${sign}${intPart}.${fracPart}`;
  }

  toString(): string {
    return this.toFixed(this.scale);
  }

  toMinorUnits(
    currency: ExtendedCurrencyCode,
    mode: RoundingMethod = 'HALF_UP'
  ): bigint {
    const decimals = ISO_CURRENCY_DECIMALS[currency];
    return roundScaledBigInt(this.scaled, this.scale, decimals, mode);
  }

  toSafeMinorNumber(
    currency: ExtendedCurrencyCode,
    mode: RoundingMethod = 'HALF_UP'
  ): number {
    const minor = this.toMinorUnits(currency, mode);
    const asNumber = Number(minor);
    if (!Number.isSafeInteger(asNumber)) {
      throw new Error(
        `El monto ${minor.toString()} en ${currency} excede el rango seguro entero.`
      );
    }
    return asNumber;
  }

  static sum(
    values: Array<string | number | bigint | ErpDecimal>,
    scale = 6
  ): ErpDecimal {
    let acc = ErpDecimal.zero(scale);
    for (const v of values) {
      acc = acc.add(ErpDecimal.from(v, scale));
    }
    return acc;
  }

  /** Helper para dividir entre 100 exacto usando ErpDecimal. */
  static percentOf(base: ErpDecimal, pct: string | number | ErpDecimal): ErpDecimal {
    const pctDec = ErpDecimal.from(pct, 6);
    return base.mul(pctDec, 6).div(ErpDecimal.from(100, 6), 6);
  }
}

export const ERP_DECIMAL_FIVE = FIVE;
