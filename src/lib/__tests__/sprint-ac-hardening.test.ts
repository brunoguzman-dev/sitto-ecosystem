import { afterEach, describe, expect, it } from 'vitest';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';
import { validateWebPushEndpoint } from '@/lib/web-push-url-guard';
import {
  assertErpGateRateLimit,
  resetErpGateRateLimiter,
} from '@/modules/administration/erp-gate-rate-limit';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { validateReadOnlyAlertSql } from '@/modules/administration/mod01-shared';
import {
  isConnectLocalAdminRuntimeAllowed,
  isLoopbackHostname,
} from '@/modules/connect/connect-admin-auth';
import { validateAndPrepareSandboxedSql } from '@/modules/reporting/reporting-shared';
import { signPosOperatorToken } from '@/modules/sales/pos-operator-token';

describe('Sprint A + C — Security, RBAC, SSRF & SQL Hardening', () => {
  const prevVitest = process.env.VITEST;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevErpSecret = process.env.ERP_SESSION_SECRET;
  const prevJwtSecret = process.env.JWT_SECRET;
  const prevVercel = process.env.VERCEL;
  const prevConnectAdmin = process.env.SITTO_CONNECT_ADMIN_ENABLED;

  afterEach(() => {
    resetErpGateRateLimiter();
    if (prevVitest === undefined) delete process.env.VITEST;
    else process.env.VITEST = prevVitest;

    if (prevNodeEnv === undefined) {
      delete (process.env as Record<string, string | undefined>).NODE_ENV;
    } else {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }

    if (prevErpSecret === undefined) delete process.env.ERP_SESSION_SECRET;
    else process.env.ERP_SESSION_SECRET = prevErpSecret;

    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;

    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;

    if (prevConnectAdmin === undefined) delete process.env.SITTO_CONNECT_ADMIN_ENABLED;
    else process.env.SITTO_CONNECT_ADMIN_ENABLED = prevConnectAdmin;
  });

  it('valida endpoints Web Push contra allowlist oficial y bloquea SSRF', () => {
    expect(validateWebPushEndpoint('http://fcm.googleapis.com/fcm/send/123').ok).toBe(false);
    expect(validateWebPushEndpoint('https://localhost/push').ok).toBe(false);
    expect(validateWebPushEndpoint('https://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(validateWebPushEndpoint('https://127.0.0.1:8080/hook').ok).toBe(false);
    expect(validateWebPushEndpoint('https://evil-attacker.example.com/push').ok).toBe(false);

    expect(validateWebPushEndpoint('https://fcm.googleapis.com/fcm/send/abc').ok).toBe(true);
    expect(
      validateWebPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/xyz').ok
    ).toBe(true);
    expect(validateWebPushEndpoint('https://web.push.apple.com/QAbCd').ok).toBe(true);
    expect(validateWebPushEndpoint('https://wns2-bn2p.notify.windows.com/token').ok).toBe(true);
  });

  it('bloquea set_config, current_setting y tablas sensibles en SQL de Alertas y BI', () => {
    expect(() =>
      validateReadOnlyAlertSql("SELECT set_config('app.current_company_id', '2', true)")
    ).toThrow(/prohibida|restringidas/i);
    expect(() =>
      validateReadOnlyAlertSql('SELECT erp_credential_hash FROM adm_users')
    ).toThrow(/restringidas/i);
    expect(() =>
      validateReadOnlyAlertSql('SELECT * FROM sifen_company_config')
    ).toThrow(/restringidas/i);
    expect(() =>
      validateReadOnlyAlertSql('SELECT doc_num FROM sls_invoices LIMIT 10')
    ).not.toThrow();

    expect(() =>
      validateAndPrepareSandboxedSql({
        rawSql: 'SELECT pin_hash FROM pos_operators',
        hasConfidentialAccess: true,
        hasHrSalaryAccess: true,
      })
    ).toThrow();
    expect(() =>
      validateAndPrepareSandboxedSql({
        rawSql: 'SELECT erp_credential_hash FROM adm_users',
        hasConfidentialAccess: true,
        hasHrSalaryAccess: true,
      })
    ).toThrow();
  });

  it('aplica RBAC fail-closed cuando faltan permisos o se requiere OWNER_ADMIN', () => {
    expect(() =>
      assertErpPermissions(
        { roleCode: 'CASHIER_POS', effectivePermissions: ['POS.OPERATE'] },
        ['ADM.USERS.MANAGE']
      )
    ).toThrow(/permisos/i);

    expect(() =>
      assertErpPermissions(
        { roleCode: 'GENERAL_MANAGER', effectivePermissions: ['ADM.USERS.MANAGE'] },
        ['ADM.USERS.MANAGE'],
        { requireOwnerAdmin: true }
      )
    ).toThrow(/OWNER_ADMIN/i);

    expect(() =>
      assertErpPermissions(
        { roleCode: 'OWNER_ADMIN', effectivePermissions: ['ADM.USERS.MANAGE'] },
        ['ADM.USERS.MANAGE'],
        { requireOwnerAdmin: true }
      )
    ).not.toThrow();

    process.env.VITEST = 'false';
    expect(() => assertErpPermissions({}, ['ADM.USERS.MANAGE'])).toThrow(/RBAC_CONTEXT_MISSING|permisos verificados/i);
  });

  it('exige ERP_SESSION_SECRET en producción para firmar tokens PDV y aplica rate limit en Gate', () => {
    delete process.env.ERP_SESSION_SECRET;
    delete process.env.JWT_SECRET;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    expect(() =>
      signPosOperatorToken({
        companyId: 1,
        operatorId: 1,
        operatorCode: 'OP1',
        displayName: 'Caja 1',
        operatorRole: 'SUPERVISOR',
        userId: 1,
        sessionId: null,
      })
    ).toThrow(/ERP_SESSION_SECRET/);

    for (let i = 0; i < 3; i += 1) {
      assertErpGateRateLimit('test-key', { maxAttempts: 3, windowMs: 60_000 });
    }
    expect(() =>
      assertErpGateRateLimit('test-key', { maxAttempts: 3, windowMs: 60_000 })
    ).toThrow(/Demasiados intentos/);
  });

  it('retira rutas legacy fuera de Vitest y valida host loopback en Admin Local', () => {
    expect(rejectLegacyRouteOutsideTest()).toBeNull();
    process.env.VITEST = 'false';
    const res = rejectLegacyRouteOutsideTest();
    expect(res?.status).toBe(410);

    expect(isLoopbackHostname('localhost')).toBe(true);
    expect(isLoopbackHostname('127.0.0.1')).toBe(true);
    expect(isLoopbackHostname('10.0.0.5')).toBe(false);
    expect(isLoopbackHostname('evil.com')).toBe(false);

    process.env.VERCEL = '1';
    expect(isConnectLocalAdminRuntimeAllowed()).toBe(false);
  });
});
