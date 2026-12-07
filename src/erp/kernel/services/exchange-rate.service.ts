// ============================================================================
// SITTO ERP KERNEL — SERVICIO MULTIMONEDA Y TIPOS DE CAMBIO HISTÓRICOS (PYG/USD)
// ============================================================================

import type { ErpPersistenceDriver, VersionedTenantEntity } from '../../persistence/driver';
import { generateSecureId } from '../crypto';
import { convertMoney } from '../money';
import type {
  CurrencyCode,
  ExchangeRateRecord,
  MoneyValue,
  TenantId,
} from '../types';

export interface PersistedExchangeRateRecord
  extends ExchangeRateRecord,
    VersionedTenantEntity {}

export class ExchangeRateService {
  constructor(private readonly driver: ErpPersistenceDriver) {}

  async registerRate(params: {
    tenantId: TenantId;
    fromCurrency: CurrencyCode;
    toCurrency: CurrencyCode;
    rate: number;
    effectiveDateIso: string;
    source?: ExchangeRateRecord['source'];
  }): Promise<PersistedExchangeRateRecord> {
    if (params.fromCurrency === params.toCurrency) {
      throw new Error('Las monedas origen y destino deben ser distintas.');
    }
    if (params.rate <= 0 || !Number.isFinite(params.rate)) {
      throw new Error('El tipo de cambio debe ser un número positivo válido.');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(params.effectiveDateIso)) {
      throw new Error('La fecha efectiva debe usar formato ISO YYYY-MM-DD.');
    }

    const col = this.driver.collection<PersistedExchangeRateRecord>('exchange_rates');
    const existing = (await col.listByTenant(params.tenantId)).find(
      (r) =>
        r.fromCurrency === params.fromCurrency &&
        r.toCurrency === params.toCurrency &&
        r.effectiveDateIso === params.effectiveDateIso
    );
    const nowUtc = new Date().toISOString();

    if (existing) {
      return col.updateWithVersion(
        {
          ...existing,
          rate: params.rate,
          source: params.source ?? existing.source,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );
    }

    return col.insert({
      id: generateSecureId('fx'),
      tenantId: params.tenantId,
      fromCurrency: params.fromCurrency,
      toCurrency: params.toCurrency,
      rate: params.rate,
      effectiveDateIso: params.effectiveDateIso,
      source: params.source ?? 'BCP_REF',
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async getEffectiveRate(params: {
    tenantId: TenantId;
    fromCurrency: CurrencyCode;
    toCurrency: CurrencyCode;
    asOfDateIso: string;
  }): Promise<PersistedExchangeRateRecord | null> {
    const col = this.driver.collection<PersistedExchangeRateRecord>('exchange_rates');
    const rates = (await col.listByTenant(params.tenantId)).filter(
      (r) =>
        ((r.fromCurrency === params.fromCurrency && r.toCurrency === params.toCurrency) ||
          (r.fromCurrency === params.toCurrency && r.toCurrency === params.fromCurrency)) &&
        r.effectiveDateIso <= params.asOfDateIso
    );
    if (rates.length === 0) return null;
    rates.sort((a, b) => b.effectiveDateIso.localeCompare(a.effectiveDateIso));
    return rates[0];
  }

  async convertForTenant(params: {
    tenantId: TenantId;
    money: MoneyValue;
    targetCurrency: CurrencyCode;
    asOfDateIso: string;
  }): Promise<{ converted: MoneyValue; appliedRate: PersistedExchangeRateRecord | null }> {
    if (params.money.currency === params.targetCurrency) {
      return { converted: { ...params.money }, appliedRate: null };
    }
    const rate = await this.getEffectiveRate({
      tenantId: params.tenantId,
      fromCurrency: params.money.currency,
      toCurrency: params.targetCurrency,
      asOfDateIso: params.asOfDateIso,
    });
    if (!rate) {
      throw new Error(
        `No existe tipo de cambio registrado para ${params.money.currency}/${params.targetCurrency} a la fecha ${params.asOfDateIso}.`
      );
    }
    return {
      converted: convertMoney(params.money, params.targetCurrency, rate),
      appliedRate: rate,
    };
  }
}
