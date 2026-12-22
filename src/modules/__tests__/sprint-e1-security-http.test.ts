import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { encryptPiiValue, decryptPiiValue } from '@/modules/hr/mod14-shared';
import { resolveSimulatedHrPermissions } from '@/modules/hr/mod14-http';
import { resolveReportingRightsFromRequest } from '@/modules/reporting/reporting-http';
import {
  setActiveErpCompanyId,
  setErpAccessToken,
  sittoErpFetch,
  SittoHttpError,
} from '@/lib/sitto-http-client';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('Sprint E1 — Hardening HTTP Multi-Tenant, Secretos Fail-Fast y sittoErpFetch', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('encryptPiiValue falla rápido en producción si falta SITTO_PII_ENCRYPTION_KEY', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VITEST', '');
    vi.stubEnv('SITTO_PII_ENCRYPTION_KEY', '');
    vi.stubEnv('PII_ENCRYPTION_KEY', '');

    expect(() => encryptPiiValue('80012345-6')).toThrow(
      /SITTO_PII_ENCRYPTION_KEY obligatoria en producción/i
    );
  });

  it('encryptPiiValue y decryptPiiValue funcionan con clave >= 32 caracteres en producción', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VITEST', '');
    vi.stubEnv(
      'SITTO_PII_ENCRYPTION_KEY',
      'clave-segura-produccion-sitto-2026-minimo-32-chars'
    );

    const encrypted = encryptPiiValue('CI-4567890');
    expect(encrypted).not.toBeNull();
    expect(decryptPiiValue(encrypted)).toBe('CI-4567890');
  });

  it('resolveReportingRightsFromRequest ignora headers x-sitto-rpt-* fuera de Vitest', () => {
    vi.stubEnv('VITEST', '');
    const req = new NextRequest('https://erp.sitto.app/api/v1/reporting/catalog', {
      headers: {
        'x-sitto-rpt-superuser': 'true',
        'x-sitto-rpt-confidential': 'true',
        'x-sitto-rpt-hr-salary': 'true',
        'x-sitto-rpt-group-mask': '1048575',
        'x-sitto-rpt-owner-employee-id': '7',
        'x-sitto-rpt-branch-id': '3',
      },
    });

    const rights = resolveReportingRightsFromRequest(req, true);
    expect(rights).toEqual({
      queryGroupMask: 0,
      isSuperuser: false,
      hasConfidentialAccess: false,
      hasHrSalaryAccess: false,
      allowedObjTypes: null,
      ownerEmployeeId: null,
      branchId: null,
    });
  });

  it('resolveSimulatedHrPermissions ignora headers y query params fuera de Vitest', () => {
    vi.stubEnv('VITEST', '');
    const req = new NextRequest(
      'https://erp.sitto.app/api/v1/hr/employees?simulatePerms=HR.PAYROLL.MANAGE',
      {
        headers: {
          'x-hr-simulate-perms': 'HR.EMPLOYEE.SALARY_READ,HR.PAYROLL.POST',
        },
      }
    );

    expect(resolveSimulatedHrPermissions(req)).toBeUndefined();
  });

  it('resolveSimulatedHrPermissions permite simulación únicamente dentro de Vitest', () => {
    vi.stubEnv('VITEST', 'true');
    const req = new NextRequest('https://erp.sitto.app/api/v1/hr/employees', {
      headers: {
        'x-hr-simulate-perms': 'HR.DIRECTORY.READ, HR.ABSENCE.READ',
      },
    });

    expect(resolveSimulatedHrPermissions(req)).toEqual([
      'HR.DIRECTORY.READ',
      'HR.ABSENCE.READ',
    ]);
  });

  it('sittoErpFetch envía credentials, cache no-store, Bearer, X-Company-Id e Idempotency-Key en POST', async () => {
    const sessionStorage = createMemoryStorage();
    const localStorage = createMemoryStorage();
    localStorage.setItem('sitto_mod01_active_company_id', '99');

    (globalThis as { window?: unknown }).window = {
      sessionStorage,
      localStorage,
    };

    setActiveErpCompanyId(42);
    expect(localStorage.getItem('sitto_mod01_active_company_id')).toBeNull();
    setErpAccessToken('jwt-test-token');

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await sittoErpFetch<{ ok: boolean }>('/api/v1/sales/orders', {
      method: 'POST',
      body: JSON.stringify({ bpCode: 'C-001' }),
    });

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/sales/orders');
    expect(init.credentials).toBe('include');
    expect(init.cache).toBe('no-store');
    const headers = init.headers as Headers;
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Authorization')).toBe('Bearer jwt-test-token');
    expect(headers.get('X-Company-Id')).toBe('42');
    expect(headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('sittoErpFetch transforma errores RFC 9457 en SittoHttpError', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          type: 'https://erp.sitto.app/errors/finance/tenant_spoofing_blocked',
          title: 'Forbidden',
          status: 403,
          code: 'TENANT_SPOOFING_BLOCKED',
          detail: 'El tenant solicitado no coincide con el token autenticado.',
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(sittoErpFetch('/api/v1/finance/overview')).rejects.toMatchObject({
      name: 'SittoHttpError',
      status: 403,
      code: 'TENANT_SPOOFING_BLOCKED',
      message: 'El tenant solicitado no coincide con el token autenticado.',
    });

    try {
      await sittoErpFetch('/api/v1/finance/overview');
    } catch (err) {
      expect(err).toBeInstanceOf(SittoHttpError);
    }
  });
});
