import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { logSitto, redactSensitiveFields } from '@/lib/sitto-logger';
import {
  createCompanyBodySchema,
  createQuickLeadBodySchema,
  cronOutboxQuerySchema,
  parseWithSchema,
  posInvoiceWithPaymentBodySchema,
} from '@/lib/sitto-validation';
import {
  clearOfflineSales,
  enqueueOfflineSale,
  flushOfflineSalesQueue,
  listOfflineSales,
  markOfflineSaleAttempt,
  type PosOfflineStorageAdapter,
} from '@/lib/pos-offline-queue';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import {
  CATALOGO_TIPOS_ESPACIO_ALIADO,
  MODULOS_MERCADO_ERP,
  MODULOS_SITTO_PLUS,
  ZONAS,
} from '@/data/sitto-catalog';
import { SITTO_PRICING_FINANCE_MODEL } from '@/lib/sitto-pricing-catalog';

const mockProcessOutbox = vi.fn(async (limit: number) => ({
  processed: limit > 0 ? 3 : 0,
}));

vi.mock('@/modules/administration/erp-governance-pg.service', () => ({
  processIamSyncOutboxBatch: (limit: number) => mockProcessOutbox(limit),
}));

function createMemoryStorage(): PosOfflineStorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('Sprint D — Logger, Validación Zod, Cola Offline, Cron Outbox y Producto', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    mockProcessOutbox.mockClear();
  });

  it('sitto-logger emite JSON estructurado y redacta secretos recursivamente', () => {
    const redacted = redactSensitiveFields({
      companyCode: 'SITTO-PY',
      password: 'mi-clave-super-secreta',
      token: 'tok_123456',
      nested: {
        authorization: 'Bearer abc',
        vapidPrivateKey: 'priv_999',
        safeCount: 4,
      },
    }) as Record<string, unknown>;

    expect(redacted.companyCode).toBe('SITTO-PY');
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.token).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).authorization).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).vapidPrivateKey).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).safeCount).toBe(4);

    const logSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    logSitto('info', 'sprint_d', 'test.event', {
      companyCode: 'PY-01',
      password: 'secret',
    });
    expect(logSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(String(logSpy.mock.calls[0][0]));
    expect(parsed.level).toBe('info');
    expect(parsed.scope).toBe('sprint_d');
    expect(parsed.event).toBe('test.event');
    expect(parsed.companyCode).toBe('PY-01');
    expect(parsed.password).toBe('[REDACTED]');
  });

  it('sitto-validation valida schemas críticos de empresa, PDV, CRM y cron', () => {
    const okCompany = parseWithSchema(createCompanyBodySchema, {
      companyCode: 'SITTO-ASUNCION',
      legalName: 'Sitto Paraguay S.A.',
      taxId: '80012345-7',
      pyTaxRegime: 'IRE_GENERAL',
    });
    expect(okCompany.ok).toBe(true);

    const badCompany = parseWithSchema(createCompanyBodySchema, {
      companyCode: 'A',
      legalName: 'X',
    });
    expect(badCompany.ok).toBe(false);

    const okPos = parseWithSchema(posInvoiceWithPaymentBodySchema, {
      invoice: {
        bpCode: 'CF-0001',
        postingDate: '2026-12-29',
        lines: [
          {
            itemCode: 'ITEM-1',
            description: 'Producto prueba',
            quantity: '1',
            unitPrice: '15000',
          },
        ],
      },
      payment: {
        paymentSplits: [{ method: 'CASH', amountPyg: 15000 }],
      },
    });
    expect(okPos.ok).toBe(true);

    const badPos = parseWithSchema(posInvoiceWithPaymentBodySchema, {
      invoice: { bpCode: 'CF-0001', postingDate: '2026-12-29', lines: [] },
      payment: {},
    });
    expect(badPos.ok).toBe(false);

    const okLead = parseWithSchema(createQuickLeadBodySchema, {
      contactOrCompanyName: 'Comercial Guaraní S.R.L.',
      email: 'compras@guarani.com.py',
    });
    expect(okLead.ok).toBe(true);

    const badLead = parseWithSchema(createQuickLeadBodySchema, {
      contactOrCompanyName: 'A',
    });
    expect(badLead.ok).toBe(false);

    const badCron = parseWithSchema(cronOutboxQuerySchema, { limit: '500' });
    expect(badCron.ok).toBe(false);
    const okCron = parseWithSchema(cronOutboxQuerySchema, { limit: '25' });
    expect(okCron.ok).toBe(true);
    if (okCron.ok) {
      expect(okCron.data.limit).toBe(25);
    }
  });

  it('pos-offline-queue encola, deduplica idempotencia, reintenta y sincroniza ventas', async () => {
    const store = createMemoryStorage();
    enqueueOfflineSale(
      {
        queueId: 'pos-q-1',
        idempotencyKey: 'idemp-1',
        queuedAtIso: '2026-12-29T12:00:00.000Z',
        payloadJson: '{"invoice":{}}',
        buyerName: 'Consumidor Final',
        totalGrossPyg: 45000,
        voucherPreview: '001-001-0000001',
      },
      store
    );
    // Deduplica por idempotencyKey
    enqueueOfflineSale(
      {
        queueId: 'pos-q-1-dup',
        idempotencyKey: 'idemp-1',
        queuedAtIso: '2026-12-29T12:01:00.000Z',
        payloadJson: '{"invoice":{}}',
        buyerName: 'Consumidor Final',
        totalGrossPyg: 45000,
        voucherPreview: '001-001-0000001',
      },
      store
    );
    expect(listOfflineSales(store)).toHaveLength(1);

    markOfflineSaleAttempt('pos-q-1', 'Timeout 504', store);
    expect(listOfflineSales(store)[0].attempts).toBe(1);

    enqueueOfflineSale(
      {
        queueId: 'pos-q-2',
        idempotencyKey: 'idemp-2',
        queuedAtIso: '2026-12-29T12:02:00.000Z',
        payloadJson: '{"invoice":{}}',
        buyerName: 'Cliente RUC',
        totalGrossPyg: 90000,
        voucherPreview: '001-001-0000002',
      },
      store
    );

    const result = await flushOfflineSalesQueue(async (item) => {
      if (item.idempotencyKey === 'idemp-2') {
        throw new Error('Red interrumpida');
      }
    }, store);

    expect(result).toEqual({ synced: 1, failed: 1, remaining: 1 });
    expect(listOfflineSales(store)[0].idempotencyKey).toBe('idemp-2');

    clearOfflineSales(store);
    expect(listOfflineSales(store)).toHaveLength(0);
  });

  it('GET /api/v1/internal/cron/iam-outbox protege con CRON_SECRET (503 / 401 / 200)', async () => {
    const { GET } = await import('@/app/api/v1/internal/cron/iam-outbox/route');

    vi.stubEnv('CRON_SECRET', '');
    const res503 = await GET(
      new NextRequest('https://sitto.test/api/v1/internal/cron/iam-outbox')
    );
    expect(res503.status).toBe(503);

    vi.stubEnv('CRON_SECRET', 'super-secret-cron-token');
    const res401 = await GET(
      new NextRequest('https://sitto.test/api/v1/internal/cron/iam-outbox', {
        headers: { authorization: 'Bearer wrong-token' },
      })
    );
    expect(res401.status).toBe(401);

    const res200 = await GET(
      new NextRequest('https://sitto.test/api/v1/internal/cron/iam-outbox?limit=25', {
        headers: { authorization: 'Bearer super-secret-cron-token' },
      })
    );
    expect(res200.status).toBe(200);
    const body = await res200.json();
    expect(body.ok).toBe(true);
    expect(body.data.processed).toBe(3);
    expect(mockProcessOutbox).toHaveBeenCalledWith(25);
  });

  it('SEO robots/sitemap exponen /docs y catálogo ya no contiene Sitto Wallet', async () => {
    const r = robots();
    const firstRule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(firstRule.allow).toContain('/docs');
    expect(firstRule.allow).toContain('/docs/guides');

    const sm = await sitemap();
    expect(sm.some((entry) => entry.url.endsWith('/docs'))).toBe(true);

    expect(
      MODULOS_SITTO_PLUS.some((sol) => sol.id === 'CRM_COMERCIAL')
    ).toBe(true);
    expect(
      JSON.stringify({
        ZONAS,
        MODULOS_MERCADO_ERP,
        MODULOS_SITTO_PLUS,
        CATALOGO_TIPOS_ESPACIO_ALIADO,
      })
    ).not.toMatch(/Sitto Wallet|BILLETERA_SITTO|créditos Wallet/i);
    expect('walletConsolidationFeePct' in SITTO_PRICING_FINANCE_MODEL).toBe(false);
  });
});
