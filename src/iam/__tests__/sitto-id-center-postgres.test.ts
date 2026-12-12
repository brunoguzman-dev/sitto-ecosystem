import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { generateTotpCode } from '@/iam/crypto';
import {
  SITTO_SESSION_COOKIE_NAME,
  dbAuthenticateWithGoogleOAuth,
} from '@/iam/iam-postgres.service';
import { computeParaguayRucDv } from '@/lib/paraguay-fiscal-docs';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { POST as dbLoginPost } from '@/app/api/v1/iam/db-login/route';
import { POST as mfaLoginPost } from '@/app/api/v1/iam/id/mfa-login/route';
import { GET as overviewGet } from '@/app/api/v1/iam/id/overview/route';
import { PATCH as profilePatch } from '@/app/api/v1/iam/id/profile/route';
import { GET as sessionGet } from '@/app/api/v1/iam/session/route';
import { PUT as billingPut } from '@/app/api/v1/iam/id/billing/route';
import { POST as kycPost } from '@/app/api/v1/iam/id/kyc/route';
import { POST as mfaPost } from '@/app/api/v1/iam/id/security/mfa/route';
import { PATCH as consentsPatch } from '@/app/api/v1/iam/id/consents/route';
import {
  DELETE as thirdPartyDelete,
  POST as thirdPartyPost,
} from '@/app/api/v1/iam/id/third-party/route';
import { GET as exportGet } from '@/app/api/v1/iam/id/export/route';
import { POST as recoveryPost } from '@/app/api/v1/iam/id/recovery/route';
import {
  GET as adminAccountsGet,
  PATCH as adminAccountsPatch,
} from '@/app/api/v1/iam/id/admin/accounts/route';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';

function extractCookieToken(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? '';
  const m = new RegExp(`${SITTO_SESSION_COOKIE_NAME}=([^;]+)`).exec(raw);
  return m ? decodeURIComponent(m[1]) : '';
}

describe('Sitto ID Center E2E PostgreSQL (sitto_iam_db)', () => {
  beforeAll(async () => {
    const pool = new Pool({ connectionString: IAM_URL, max: 2 });
    try {
      const ddl = fs.readFileSync(
        path.resolve(process.cwd(), 'prisma/sitto_iam_schema.sql'),
        'utf8'
      );
      await pool.query(ddl);
    } finally {
      await pool.end();
    }
  }, 30_000);

  it('ejecuta flujo completo de identidad, perfil, RUC PY, KYC, MFA TOTP, 3 ejes privacidad, recuperación y admin plataforma', async () => {
    const suffix = Date.now().toString(36);
    const userHandle = `sitto.id.${suffix}`;
    const userEmail = `sitto.${suffix}@empresa.py`;
    const initialPassword = 'ClaveSegura#2026!';

    // 1. Registro en PostgreSQL
    const regRes = await dbRegisterPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Sofía Benítez',
          handle: userHandle,
          email: userEmail,
          password: initialPassword,
          mode: 'CREAR_ESPACIO',
          organizationName: `Empresa Sitto ${suffix}`,
          teamName: 'Dirección Digital',
        }),
      })
    );
    expect(regRes.status).toBe(201);
    const cookieToken = extractCookieToken(regRes);
    expect(cookieToken).toBeTruthy();
    const regJson = (await regRes.json()) as {
      account: { sittoAccountId: string };
    };
    const userAccountId = regJson.account.sittoAccountId;

    // 2. Overview inicial
    const ov1Res = await overviewGet(
      new NextRequest('http://localhost:3000/api/v1/iam/id/overview', {
        headers: { cookie: `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}` },
      })
    );
    expect(ov1Res.status).toBe(200);
    const ov1Json = (await ov1Res.json()) as {
      overview: {
        account: { status: string; kycStatus: string; mfaEnabled: boolean };
        organizations: Array<{ legalName: string }>;
        subscriptions: { personal: { planCode: string }; organizations: Array<{ planCode: string }> };
      };
    };
    expect(ov1Json.overview.account.status).toBe('ACTIVE');
    expect(ov1Json.overview.organizations.length).toBeGreaterThanOrEqual(1);
    expect(ov1Json.overview.subscriptions.personal.planCode).toBe('FREE');

    // 3. Customizar perfil y preferencias Studio + PFP compacta + privacidad organizacional
    const compactWebpDataUrl =
      'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const profRes = await profilePatch(
      new NextRequest('http://localhost:3000/api/v1/iam/id/profile', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}`,
        },
        body: JSON.stringify({
          displayTitle: 'Arquitecta Principal',
          avatarUrl: compactWebpDataUrl,
          avatarAccent: '#243016',
          coverStyle: 'CYPRESS_BAND',
          skills: ['Paraguay PY', 'Finanzas', 'Zero Trust'],
          uiPreferences: { theme: 'DARK', density: 'COMPACT', textScale: 'NORMAL' },
          privacySettings: { showPhoneInOrganization: true, showBillingToOrgAdmins: true },
        }),
      })
    );
    expect(profRes.status).toBe(200);
    const profJson = (await profRes.json()) as {
      profile: {
        displayTitle: string;
        avatarUrl: string | null;
        avatarAccent: string;
        privacySettings: { showPhoneInOrganization: boolean; showBillingToOrgAdmins: boolean };
      };
    };
    expect(profJson.profile.displayTitle).toBe('Arquitecta Principal');
    expect(profJson.profile.avatarUrl).toBe(compactWebpDataUrl);
    expect(profJson.profile.privacySettings.showPhoneInOrganization).toBe(true);

    // Verificar propagación real de PFP en /api/v1/iam/session y bloqueo de data:image/svg+xml
    const sessWithAvatar = await sessionGet(
      new NextRequest('http://localhost:3000/api/v1/iam/session', {
        headers: { cookie: `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}` },
      })
    );
    expect(sessWithAvatar.status).toBe(200);
    const sessAvatarJson = (await sessWithAvatar.json()) as {
      account: { avatarUrl: string | null };
    };
    expect(sessAvatarJson.account.avatarUrl).toBe(compactWebpDataUrl);

    const svgAttempt = await profilePatch(
      new NextRequest('http://localhost:3000/api/v1/iam/id/profile', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}`,
        },
        body: JSON.stringify({
          avatarUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        }),
      })
    );
    expect(svgAttempt.status).toBe(200);
    const svgJson = (await svgAttempt.json()) as { profile: { avatarUrl: string | null } };
    expect(svgJson.profile.avatarUrl).toBeNull();

    // Restaurar PFP válida tras validar bloqueo SVG
    await profilePatch(
      new NextRequest('http://localhost:3000/api/v1/iam/id/profile', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}`,
        },
        body: JSON.stringify({ avatarUrl: compactWebpDataUrl }),
      })
    );

    // 4. Facturación PY con RUC Módulo 11 válido + rechazo inválido
    const dv = computeParaguayRucDv('80091234');
    const billOk = await billingPut(
      new NextRequest('http://localhost:3000/api/v1/iam/id/billing', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}`,
        },
        body: JSON.stringify({
          taxpayerType: 'PERSONA_JURIDICA',
          legalName: `Empresa Sitto ${suffix} S.A.`,
          ruc: `80091234-${dv}`,
          fiscalAddress: 'Avda. Mariscal López 950',
          city: 'Asunción',
        }),
      })
    );
    expect(billOk.status).toBe(200);

    // 5. Envío KYC cifrado AES-256-GCM (solo últimos 4 dígitos en respuesta)
    const kycRes = await kycPost(
      new NextRequest('http://localhost:3000/api/v1/iam/id/kyc', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}`,
        },
        body: JSON.stringify({
          documentType: 'CI_PY',
          documentNumber: '4582190',
          fullLegalName: 'Sofía Benítez',
          requestedLevel: 'VERIFIED_IDENTITY',
        }),
      })
    );
    expect(kycRes.status).toBe(201);
    const kycJson = (await kycRes.json()) as {
      kyc: { status: string; maskedDocument: string };
    };
    expect(kycJson.kyc.status).toBe('PENDING_REVIEW');
    expect(kycJson.kyc.maskedDocument).toBe('••••2190');

    // 6. Enrolar y confirmar MFA TOTP real, luego probar login con desafío
    const enrollRes = await mfaPost(
      new NextRequest('http://localhost:3000/api/v1/iam/id/security/mfa', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}`,
        },
        body: JSON.stringify({ action: 'enroll' }),
      })
    );
    expect(enrollRes.status).toBe(200);
    const { secretBase32 } = (await enrollRes.json()) as { secretBase32: string };
    const code1 = await generateTotpCode(secretBase32);

    const confirmMfaRes = await mfaPost(
      new NextRequest('http://localhost:3000/api/v1/iam/id/security/mfa', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}`,
        },
        body: JSON.stringify({ action: 'confirm', code: code1 }),
      })
    );
    expect(confirmMfaRes.status).toBe(200);
    const confirmMfaJson = (await confirmMfaRes.json()) as {
      mfaEnabled: boolean;
      recoveryCodes: string[];
    };
    expect(confirmMfaJson.mfaEnabled).toBe(true);
    expect(confirmMfaJson.recoveryCodes).toHaveLength(10);

    // Login debe exigir desafío MFA y no emitir cookie todavía
    const loginChallRes = await dbLoginPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          identifier: `@${userHandle}`,
          password: initialPassword,
        }),
      })
    );
    expect(loginChallRes.status).toBe(200);
    const challJson = (await loginChallRes.json()) as {
      mfaRequired: boolean;
      challengeToken: string;
    };
    expect(challJson.mfaRequired).toBe(true);
    expect(extractCookieToken(loginChallRes)).toBe('');

    // Completar login MFA usando código de respaldo
    const mfaDoneRes = await mfaLoginPost(
      new NextRequest('http://localhost:3000/api/v1/iam/id/mfa-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          challengeToken: challJson.challengeToken,
          code: confirmMfaJson.recoveryCodes[0],
        }),
      })
    );
    expect(mfaDoneRes.status).toBe(200);
    const mfaCookie = extractCookieToken(mfaDoneRes);
    expect(mfaCookie).toBeTruthy();

    // 7. Consentimientos con nosotros (security_alerts_mandatory siempre true) + Terceros + ARCO
    const consRes = await consentsPatch(
      new NextRequest('http://localhost:3000/api/v1/iam/id/consents', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${mfaCookie}`,
        },
        body: JSON.stringify({
          updates: {
            security_alerts_mandatory: false,
            telemetry_analytics: false,
            product_communications: true,
          },
        }),
      })
    );
    expect(consRes.status).toBe(200);
    const consJson = (await consRes.json()) as {
      consents: Array<{ key: string; granted: boolean }>;
    };
    expect(
      consJson.consents.find((c) => c.key === 'security_alerts_mandatory')?.granted
    ).toBe(true);
    expect(
      consJson.consents.find((c) => c.key === 'telemetry_analytics')?.granted
    ).toBe(false);

    const grantCreateRes = await thirdPartyPost(
      new NextRequest('http://localhost:3000/api/v1/iam/id/third-party', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${mfaCookie}`,
        },
        body: JSON.stringify({
          partnerKey: 'estudio-contable-py',
          partnerName: 'Estudio Contable Paraguay',
          scopes: ['billing:read'],
          sharedFields: ['ruc', 'legalName'],
        }),
      })
    );
    expect(grantCreateRes.status).toBe(201);
    const { grant } = (await grantCreateRes.json()) as {
      grant: { grantId: string; status: string };
    };
    expect(grant.status).toBe('ACTIVE');

    const grantRevRes = await thirdPartyDelete(
      new NextRequest(
        `http://localhost:3000/api/v1/iam/id/third-party?grantId=${grant.grantId}`,
        {
          method: 'DELETE',
          headers: { cookie: `${SITTO_SESSION_COOKIE_NAME}=${mfaCookie}` },
        }
      )
    );
    expect(grantRevRes.status).toBe(200);

    const exportRes = await exportGet(
      new NextRequest('http://localhost:3000/api/v1/iam/id/export', {
        headers: { cookie: `${SITTO_SESSION_COOKIE_NAME}=${mfaCookie}` },
      })
    );
    expect(exportRes.status).toBe(200);
    const exportText = await exportRes.text();
    expect(exportText).not.toContain('4582190');
    expect(exportText).toContain('••••2190');

    // 8. Usuario sin rol plataforma recibe 403 en consola administrativa
    const forbiddenAdmin = await adminAccountsGet(
      new NextRequest('http://localhost:3000/api/v1/iam/id/admin/accounts', {
        headers: { cookie: `${SITTO_SESSION_COOKIE_NAME}=${mfaCookie}` },
      })
    );
    expect(forbiddenAdmin.status).toBe(403);

    // 9. Registrar Platform Admin, aprobar KYC y suspender/reactivar cuenta
    const admReg = await dbRegisterPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Platform Admin Sitto',
          handle: `plat.adm.${suffix}`,
          email: `plat.adm.${suffix}@sitto.app`,
          password: initialPassword,
          mode: 'CUENTA_SOLA',
        }),
      })
    );
    expect(admReg.status).toBe(201);
    const admCookie = extractCookieToken(admReg);
    const admJson = (await admReg.json()) as {
      account: { sittoAccountId: string };
    };

    const pool = new Pool({ connectionString: IAM_URL, max: 2 });
    try {
      await pool.query(
        `UPDATE iam_accounts SET platform_role = 'PLATFORM_ADMIN' WHERE sitto_account_id = $1`,
        [admJson.account.sittoAccountId]
      );
      // Confirmar aislamiento estricto de sitto_iam_db
      const tblRes = await pool.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
      );
      const tbls = tblRes.rows.map((r) => r.tablename);
      expect(
        tbls.some(
          (t) => t.startsWith('adm_') || t.startsWith('fin_') || t.startsWith('ws_')
        )
      ).toBe(false);
    } finally {
      await pool.end();
    }

    const kycApproveRes = await adminAccountsPatch(
      new NextRequest('http://localhost:3000/api/v1/iam/id/admin/accounts', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${admCookie}`,
        },
        body: JSON.stringify({
          action: 'REVIEW_KYC',
          targetAccountId: userAccountId,
          decision: 'VERIFIED',
          approvedLevel: 'VERIFIED_IDENTITY',
        }),
      })
    );
    expect(kycApproveRes.status).toBe(200);

    const suspendRes = await adminAccountsPatch(
      new NextRequest('http://localhost:3000/api/v1/iam/id/admin/accounts', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${admCookie}`,
        },
        body: JSON.stringify({
          action: 'SET_STATUS',
          targetAccountId: userAccountId,
          nextStatus: 'SUSPENDED',
          reason: 'Prueba de suspensión administrativa',
        }),
      })
    );
    expect(suspendRes.status).toBe(200);

    // Login de cuenta suspendida debe devolver 403 IAM_ACCOUNT_SUSPENDED
    const suspendedLogin = await dbLoginPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          identifier: `@${userHandle}`,
          password: initialPassword,
        }),
      })
    );
    expect(suspendedLogin.status).toBe(403);
    const suspendedJson = (await suspendedLogin.json()) as { code: string };
    expect(suspendedJson.code).toBe('IAM_ACCOUNT_SUSPENDED');

    // Reactivar y probar recuperación de contraseña
    const reactivateRes = await adminAccountsPatch(
      new NextRequest('http://localhost:3000/api/v1/iam/id/admin/accounts', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          cookie: `${SITTO_SESSION_COOKIE_NAME}=${admCookie}`,
        },
        body: JSON.stringify({
          action: 'SET_STATUS',
          targetAccountId: userAccountId,
          nextStatus: 'ACTIVE',
          reason: 'Reactivación verificada',
        }),
      })
    );
    expect(reactivateRes.status).toBe(200);

    const reqRecRes = await recoveryPost(
      new NextRequest('http://localhost:3000/api/v1/iam/id/recovery', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'request-password-reset',
          identifier: userEmail,
        }),
      })
    );
    expect(reqRecRes.status).toBe(200);
    const { devRecoveryToken } = (await reqRecRes.json()) as {
      devRecoveryToken?: string;
    };
    expect(devRecoveryToken).toBeTruthy();

    const confRecRes = await recoveryPost(
      new NextRequest('http://localhost:3000/api/v1/iam/id/recovery', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm-password-reset',
          token: devRecoveryToken,
          newPassword: 'NuevaClaveSegura#2027!',
        }),
      })
    );
    expect(confRecRes.status).toBe(200);
  });

  it('autentica y crea cuenta FREE con Google OAuth2 sin duplicar al reingresar', async () => {
    const uniqueSuffix = Date.now().toString(36);
    const googleSub = `google-sub-${uniqueSuffix}`;
    const googleEmail = `google.tester.${uniqueSuffix}@gmail.com`;

    const pool = new Pool({ connectionString: IAM_URL, max: 2 });
    let createdAccountId: string | null = null;
    try {
      const first = await dbAuthenticateWithGoogleOAuth({
        googleSub,
        email: googleEmail,
        emailVerified: true,
        fullName: 'Tester Google Sitto',
        avatarUrl: 'https://lh3.googleusercontent.com/a/default-user',
        clientIp: '127.0.0.1',
        userAgent: 'vitest-google-oauth',
      });
      createdAccountId = first.account.sittoAccountId;
      expect(first.isNewAccount).toBe(true);
      expect(first.account.email).toBe(googleEmail);
      expect(first.sessionToken).toBeTruthy();

      const subRes = await pool.query<{
        plan_code: string;
        workspaces_access_enabled: boolean;
        erp_access_enabled: boolean;
      }>(
        `SELECT plan_code, workspaces_access_enabled, erp_access_enabled
         FROM iam_account_subscriptions
         WHERE sitto_account_id = $1`,
        [createdAccountId]
      );
      expect(subRes.rows[0]).toMatchObject({
        plan_code: 'FREE',
        workspaces_access_enabled: true,
        erp_access_enabled: false,
      });

      const second = await dbAuthenticateWithGoogleOAuth({
        googleSub,
        email: googleEmail,
        emailVerified: true,
        fullName: 'Tester Google Sitto',
        avatarUrl: null,
        clientIp: '127.0.0.1',
        userAgent: 'vitest-google-oauth',
      });
      expect(second.isNewAccount).toBe(false);
      expect(second.account.sittoAccountId).toBe(createdAccountId);
    } finally {
      if (createdAccountId) {
        await pool.query(
          `DELETE FROM iam_accounts WHERE sitto_account_id = $1`,
          [createdAccountId]
        );
      }
      await pool.end();
    }
  });
});
