import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  SittoIamService,
  computePkceChallengeS256,
  generateTotpCode,
  generateUuidV7,
  hashIamPassword,
  sha256Hex,
  verifyJwtWithJwks,
} from '@/iam';
import type { BackchannelLogoutPayload, IamJwtClaims } from '@/iam/types';

describe('Gate 17 — Proveedor Central de Identidad Sitto ID (OAuth 2.1 + OIDC + PKCE + MFA)', () => {
  it('Test 1: Endurece registro local (>= 10 chars, @handle case-insensitive, palabras reservadas y puntos consecutivos)', async () => {
    const iam = new SittoIamService({ minFailureDelayMs: 0 });

    // 1.1 Contraseña corta (6 chars) rechazada con 422 IAM_PASSWORD_TOO_SHORT
    await expect(
      iam.registerLocalAccount({
        fullName: 'Carlos Vega',
        handle: '@carlos.vega',
        email: 'carlos@empresa.com',
        password: '123456',
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'IAM_PASSWORD_TOO_SHORT',
    });

    // 1.2 @handle reservado o con '..' rechazado con 422
    await expect(
      iam.registerLocalAccount({
        fullName: 'Admin Fake',
        handle: 'admin',
        email: 'admin.fake@empresa.com',
        password: 'ClaveSegura2026!XYZ',
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'IAM_INVALID_HANDLE',
    });

    await expect(
      iam.registerLocalAccount({
        fullName: 'Puntos Dobles',
        handle: 'carlos..vega',
        email: 'dobles@empresa.com',
        password: 'ClaveSegura2026!XYZ',
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'IAM_INVALID_HANDLE',
    });

    // 1.3 Alta válida >= 10 chars -> normaliza sin '@' y genera UUIDv7
    const created = await iam.registerLocalAccount({
      fullName: 'Carlos Vega',
      handle: '@carlos.vega',
      email: 'Carlos@Empresa.com',
      password: 'ClaveUltraSegura#2026',
    });

    expect(created.account.handle).toBe('carlos.vega');
    expect(created.account.primaryEmail).toBe('carlos@empresa.com');
    // RFC 9562 UUIDv7 nibble check (version 7)
    expect(created.account.sittoAccountId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );

    // 1.4 Unicidad case-insensitive: @CARLOS.VEGA rechazado con 409
    await expect(
      iam.registerLocalAccount({
        fullName: 'Otro Carlos',
        handle: '@CARLOS.VEGA',
        email: 'otro@empresa.com',
        password: 'ClaveUltraSegura#2026',
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'IAM_HANDLE_TAKEN',
    });
  });

  it('Test 2: Login por @handle y correo, bloqueo tras 5 intentos fallidos y normalización temporal >= 180ms ante inexistentes', async () => {
    const iam = new SittoIamService({ minFailureDelayMs: 180 });
    await iam.registerLocalAccount({
      fullName: 'Carlos Vega',
      handle: 'carlos.vega',
      email: 'carlos@empresa.com',
      password: 'ClaveSegura#Carlos26',
    });

    // Login con '@carlos.vega', 'carlos.vega' y 'carlos@empresa.com'
    const byAt = await iam.loginWithPassword({
      identifier: '@carlos.vega',
      password: 'ClaveSegura#Carlos26',
      clientIp: '10.0.0.1',
    });
    expect(byAt.authenticated).toBe(true);

    const byBare = await iam.loginWithPassword({
      identifier: 'carlos.vega',
      password: 'ClaveSegura#Carlos26',
      clientIp: '10.0.0.2',
    });
    expect(byBare.authenticated).toBe(true);

    const byEmail = await iam.loginWithPassword({
      identifier: 'carlos@empresa.com',
      password: 'ClaveSegura#Carlos26',
      clientIp: '10.0.0.3',
    });
    expect(byEmail.authenticated).toBe(true);

    // Usuario inexistente: error genérico + tiempo normalizado >= 180ms
    const t0 = Date.now();
    await expect(
      iam.loginWithPassword({
        identifier: 'no.existe.sitto',
        password: 'CualquierPassword2026!',
        clientIp: '10.0.0.4',
      })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'IAM_INVALID_CREDENTIALS',
      message: 'Credenciales inválidas.',
    });
    const elapsedMs = Date.now() - t0;
    expect(elapsedMs).toBeGreaterThanOrEqual(170);

    // Bloqueo progresivo tras 5 intentos fallidos
    for (let i = 1; i <= 4; i++) {
      await expect(
        iam.loginWithPassword({
          identifier: 'carlos.vega',
          password: `ClaveIncorrecta#${i}`,
          clientIp: `10.0.1.${i}`,
        })
      ).rejects.toMatchObject({
        statusCode: 401,
        code: 'IAM_INVALID_CREDENTIALS',
      });
    }

    await expect(
      iam.loginWithPassword({
        identifier: 'carlos.vega',
        password: 'ClaveIncorrecta#5',
        clientIp: '10.0.1.5',
      })
    ).rejects.toMatchObject({
      statusCode: 423,
      code: 'IAM_ACCOUNT_LOCKED',
    });

    // Incluso con la contraseña real, sigue bloqueado mientras dure la ventana
    await expect(
      iam.loginWithPassword({
        identifier: 'carlos.vega',
        password: 'ClaveSegura#Carlos26',
        clientIp: '10.0.1.6',
      })
    ).rejects.toMatchObject({
      statusCode: 423,
      code: 'IAM_ACCOUNT_LOCKED',
    });
  });

  it('Test 3: OAuth 2.1 + PKCE con Google, Microsoft Entra ID (idp_tid) y Atlassian + rechazo verifier inválido y email_verified=false', async () => {
    const iam = new SittoIamService({ minFailureDelayMs: 0 });
    const verifier = 'verifier-sitto-2026-pkce-high-entropy-secret-string-0001';
    const challenge = await computePkceChallengeS256(verifier);

    // Rechazo si email_verified = false
    await expect(
      iam.completeFederatedCallback({
        provider: 'GOOGLE',
        providerSubjectId: 'g-unverified-1',
        providerEmail: 'sinverificar@gmail.com',
        emailVerified: false,
        fullName: 'Sin Verificar',
        clientId: 'sitto-workspaces',
        redirectUri: 'https://workspaces.sitto.app/auth/callback',
        codeChallenge: challenge,
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'IAM_PROVIDER_EMAIL_UNVERIFIED',
    });

    // Microsoft Entra ID preservando idp_tid + rechazo de code_verifier inválido
    const msFlow = await iam.completeFederatedCallback({
      provider: 'MICROSOFT_ENTRA',
      providerSubjectId: 'oid-ms-999',
      providerEmail: 'ana.entra@corporativo.py',
      emailVerified: true,
      fullName: 'Ana Corporativa',
      providerTenantId: 'entra-tid-corp-py',
      clientId: 'sitto-erp',
      redirectUri: 'https://erp.sitto.app/gate/callback',
      codeChallenge: challenge,
    });

    await expect(
      iam.exchangeAuthorizationCode({
        clientId: 'sitto-erp',
        code: msFlow.authorizationCode,
        redirectUri: 'https://erp.sitto.app/gate/callback',
        codeVerifier: 'verifier-equivocado-que-no-coincide',
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'IAM_INVALID_PKCE_VERIFIER',
    });

    const msExchanged = await iam.exchangeAuthorizationCode({
      clientId: 'sitto-erp',
      code: msFlow.authorizationCode,
      redirectUri: 'https://erp.sitto.app/gate/callback',
      codeVerifier: verifier,
    });
    expect(msExchanged.claims.auth_method).toBe('MICROSOFT_ENTRA');
    expect(msExchanged.claims.idp_tid).toBe('entra-tid-corp-py');
    expect(msExchanged.claims.aud).toBe('sitto-erp-gate');

    // Google y Atlassian también funcionan vía PKCE S256
    const googleCb = await iam.completeFederatedCallback({
      provider: 'GOOGLE',
      providerSubjectId: 'sub-google-123',
      providerEmail: 'luis@gmail.com',
      emailVerified: true,
      fullName: 'Luis Google',
      clientId: 'sitto-workspaces',
      redirectUri: 'https://workspaces.sitto.app/auth/callback',
      codeChallenge: challenge,
    });
    const gTokens = await iam.exchangeAuthorizationCode({
      clientId: 'sitto-workspaces',
      code: googleCb.authorizationCode,
      redirectUri: 'https://workspaces.sitto.app/auth/callback',
      codeVerifier: verifier,
    });
    expect(gTokens.claims.auth_method).toBe('GOOGLE');
    expect(gTokens.claims.aud).toBe('sitto-workspaces');

    const atlCb = await iam.completeFederatedCallback({
      provider: 'ATLASSIAN',
      providerSubjectId: 'atl-555',
      providerEmail: 'dev@equipo.dev',
      emailVerified: true,
      fullName: 'Dev Atlassian',
      providerTenantId: 'cloud-id-77',
      clientId: 'sitto-erp',
      redirectUri: 'https://erp.sitto.app/gate/callback',
      codeChallenge: challenge,
    });
    const aTokens = await iam.exchangeAuthorizationCode({
      clientId: 'sitto-erp',
      code: atlCb.authorizationCode,
      redirectUri: 'https://erp.sitto.app/gate/callback',
      codeVerifier: verifier,
    });
    expect(aTokens.claims.auth_method).toBe('ATLASSIAN');
    expect(aTokens.claims.idp_tid).toBe('cloud-id-77');
  });

  it('Test 4: Regla Anti-Pre-Account-Takeover anula password_hash si la cuenta local no había verificado su correo', async () => {
    const iam = new SittoIamService({ minFailureDelayMs: 0 });
    const verifier = 'verifier-anti-takeover-pkce-code-000000000000000001';
    const challenge = await computePkceChallengeS256(verifier);

    // Atacante pre-registra victima@empresa.com sin verificar email
    const attackerReg = await iam.registerLocalAccount({
      fullName: 'Victima Pre',
      handle: 'victima.pre',
      email: 'victima@empresa.com',
      password: 'ClaveAtacante#2026',
    });
    expect(attackerReg.account.isEmailVerified).toBe(false);

    // Víctima real inicia sesión con Google verificado usando el mismo correo
    await iam.completeFederatedCallback({
      provider: 'GOOGLE',
      providerSubjectId: 'google-victima-real',
      providerEmail: 'victima@empresa.com',
      emailVerified: true,
      fullName: 'Victima Real',
      clientId: 'sitto-workspaces',
      redirectUri: 'https://workspaces.sitto.app/auth/callback',
      codeChallenge: challenge,
    });

    // La contraseña del atacante queda anulada (password_hash = NULL)
    await expect(
      iam.loginWithPassword({
        identifier: 'victima@empresa.com',
        password: 'ClaveAtacante#2026',
      })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'IAM_INVALID_CREDENTIALS',
    });

    const sec = iam.getSecurityProfile(attackerReg.account.sittoAccountId);
    expect(sec.hasPassword).toBe(false);
    expect(sec.account.isEmailVerified).toBe(true);
    expect(sec.linkedProviders[0].provider).toBe('GOOGLE');
  });

  it('Test 5: Aislamiento estricto de audiencias (`sitto-workspaces` vs `sitto-erp-gate`) y validación JWKS', async () => {
    const iam = new SittoIamService({ minFailureDelayMs: 0 });
    const reg = await iam.registerLocalAccount({
      fullName: 'Marcos Dual',
      handle: 'marcos.dual',
      email: 'marcos@dual.py',
      password: 'ClaveMarcosDual#2026',
    });
    await iam.verifyEmail(reg.emailVerificationToken);

    const login = await iam.loginWithPassword({
      identifier: '@marcos.dual',
      password: 'ClaveMarcosDual#2026',
    });
    if (!login.authenticated) throw new Error('Expected authenticated');

    const verifier = 'verifier-dual-audience-isolation-00000000000000001';
    const challenge = await computePkceChallengeS256(verifier);

    const wsAuth = await iam.authorizeSilent({
      iamSessionToken: login.iamSessionToken,
      clientId: 'sitto-workspaces',
      redirectUri: 'https://workspaces.sitto.app/auth/callback',
      codeChallenge: challenge,
    });
    const wsTok = await iam.exchangeAuthorizationCode({
      clientId: 'sitto-workspaces',
      code: wsAuth.authorizationCode,
      redirectUri: 'https://workspaces.sitto.app/auth/callback',
      codeVerifier: verifier,
    });

    const erpAuth = await iam.authorizeSilent({
      iamSessionToken: login.iamSessionToken,
      clientId: 'sitto-erp',
      redirectUri: 'https://erp.sitto.app/gate/callback',
      codeChallenge: challenge,
    });
    const erpTok = await iam.exchangeAuthorizationCode({
      clientId: 'sitto-erp',
      code: erpAuth.authorizationCode,
      redirectUri: 'https://erp.sitto.app/gate/callback',
      codeVerifier: verifier,
    });

    expect(wsTok.claims.aud).toBe('sitto-workspaces');
    expect(wsTok.claims.exp - wsTok.claims.iat).toBe(900);
    expect(erpTok.claims.aud).toBe('sitto-erp-gate');
    expect(erpTok.claims.exp - erpTok.claims.iat).toBe(300);

    const jwks = await iam.getPublicJwks();
    const checkWsWithErpAud = await verifyJwtWithJwks<IamJwtClaims>(
      wsTok.accessToken,
      jwks,
      { expectedIssuer: 'https://iam.sitto.app', expectedAudience: 'sitto-erp-gate' }
    );
    expect(checkWsWithErpAud.valid).toBe(false);
  });

  it('Test 6: Detección de reuso de Refresh Token revoca toda la familia y dispara Back-Channel Logout HMAC hacia Workspaces y ERP', async () => {
    const dispatches: BackchannelLogoutPayload[] = [];
    const iam = new SittoIamService({
      minFailureDelayMs: 0,
      backchannelDispatcher: ({ payload }) => {
        dispatches.push(payload);
      },
    });

    const reg = await iam.registerLocalAccount({
      fullName: 'Lucia Token',
      handle: 'lucia.token',
      email: 'lucia@token.py',
      password: 'ClaveLuciaToken#2026',
    });
    const login = await iam.loginWithPassword({
      identifier: '@lucia.token',
      password: 'ClaveLuciaToken#2026',
    });
    if (!login.authenticated) throw new Error('Expected authenticated');

    const verifier = 'verifier-token-reuse-detection-000000000000000001';
    const challenge = await computePkceChallengeS256(verifier);

    const auth = await iam.authorizeSilent({
      iamSessionToken: login.iamSessionToken,
      clientId: 'sitto-workspaces',
      redirectUri: 'https://workspaces.sitto.app/auth/callback',
      codeChallenge: challenge,
    });
    const initial = await iam.exchangeAuthorizationCode({
      clientId: 'sitto-workspaces',
      code: auth.authorizationCode,
      redirectUri: 'https://workspaces.sitto.app/auth/callback',
      codeVerifier: verifier,
    });

    // Rotación legítima RT_1 -> RT_2
    const rotated = await iam.refreshAccessToken({ rawRefreshToken: initial.refreshToken });
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);

    // Simulación de robo: reenvío de RT_1 ya consumido
    await expect(
      iam.refreshAccessToken({ rawRefreshToken: initial.refreshToken })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'IAM_REFRESH_TOKEN_REUSE',
    });

    // Back-Channel Logout disparado hacia ambos clientes independientes tras detectar reuso de RT_1
    const notifiedClients = dispatches.map((d) => d.client_id).sort();
    expect(notifiedClients).toEqual(['sitto-erp', 'sitto-workspaces']);
    expect(dispatches[0].reason).toBe('TOKEN_REUSE_DETECTED');

    // Toda la familia queda revocada: RT_2 tampoco sirve
    await expect(
      iam.refreshAccessToken({ rawRefreshToken: rotated.refreshToken })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'IAM_REFRESH_TOKEN_REUSE',
    });
  });

  it('Test 7: MFA TOTP RFC 6238 y bloqueo al desvincular último método de acceso', async () => {
    const iam = new SittoIamService({ minFailureDelayMs: 0 });
    const reg = await iam.registerLocalAccount({
      fullName: 'Diego MFA',
      handle: 'diego.mfa',
      email: 'diego.mfa@empresa.py',
      password: 'ClaveDiegoMfa#2026!',
    });

    const enrolled = await iam.enrollTotpMfa(reg.account.sittoAccountId);
    const nowMs = Date.now();
    const validTotp = await generateTotpCode(enrolled.secretBase32, nowMs);
    await iam.confirmTotpMfa(reg.account.sittoAccountId, validTotp, nowMs);

    const loginChallenge = await iam.loginWithPassword({
      identifier: '@diego.mfa',
      password: 'ClaveDiegoMfa#2026!',
    });
    expect(loginChallenge.authenticated).toBe(false);
    if (loginChallenge.mfaRequired) {
      const mfaDone = await iam.verifyMfaChallenge({
        mfaChallengeToken: loginChallenge.mfaChallengeToken,
        code: validTotp,
        nowMs,
      });
      expect(mfaDone.mfaVerified).toBe(true);
    }

    // Cuenta solo SSO no puede desvincular su único proveedor
    const verifier = 'verifier-unlink-last-method-0000000000000000001';
    const challenge = await computePkceChallengeS256(verifier);
    const ssoUser = await iam.completeFederatedCallback({
      provider: 'GOOGLE',
      providerSubjectId: 'g-only-1',
      providerEmail: 'solosso@empresa.py',
      emailVerified: true,
      fullName: 'Solo SSO',
      clientId: 'sitto-erp',
      redirectUri: 'https://erp.sitto.app/gate/callback',
      codeChallenge: challenge,
    });

    expect(() =>
      iam.unlinkFederatedProvider(ssoUser.sittoAccountId, 'GOOGLE')
    ).toThrowError(/único método de acceso/);
  });

  it('Test 8: Base de datos real PostgreSQL 17 `sitto_iam_db` — 8+1 tablas IAM, unicidad case-insensitive y aislamiento de ERP/Workspaces', async () => {
    const connStr =
      process.env.IAM_DATABASE_URL ??
      'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';
    const client = new Client({ connectionString: connStr });
    await client.connect();

    try {
      const ddl = fs.readFileSync(
        path.resolve(process.cwd(), 'prisma/sitto_iam_schema.sql'),
        'utf8'
      );
      await client.query(ddl);

      const tblRes = await client.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename ASC`
      );
      const tableNames = tblRes.rows.map((r) => r.tablename);
      for (const expectedTbl of [
        'iam_accounts',
        'iam_action_tokens',
        'iam_authorization_codes',
        'iam_federated_identities',
        'iam_oauth_clients',
        'iam_refresh_tokens',
        'iam_security_audit_log',
        'iam_signing_keys',
      ]) {
        expect(tableNames).toContain(expectedTbl);
      }
      // Verificar que sitto_iam_db NO contiene tablas de ERP ni de Workspaces
      expect(tableNames.some((t) => t.startsWith('adm_') || t.startsWith('fin_') || t.startsWith('ws_'))).toBe(
        false
      );

      // Probar inserción real en iam_accounts, iam_federated_identities, iam_refresh_tokens e iam_security_audit_log
      const accId = generateUuidV7();
      const suffix = accId.slice(-6);
      const handle = `pg.user.${suffix}`;
      const email = `pg.${suffix}@sitto.app`;
      const pwdDigest = await hashIamPassword('ClavePostgresIam#2026!');
      const phcHash = `$argon2id$v=19$m=${pwdDigest.memoryKiB},t=${pwdDigest.iterations},p=${pwdDigest.parallelism}$${pwdDigest.saltHex}$${pwdDigest.hashHex}`;

      await client.query('BEGIN');
      await client.query(
        `INSERT INTO iam_accounts (sitto_account_id, handle, full_name, primary_email, is_email_verified, password_hash)
         VALUES ($1, $2, 'Usuario PG IAM', $3, TRUE, $4)`,
        [accId, handle, email, phcHash]
      );

      // Unicidad case-insensitive en índice uq_iam_accounts_handle
      await client.query('SAVEPOINT sp_dup_handle');
      let dupFailed = false;
      try {
        await client.query(
          `INSERT INTO iam_accounts (sitto_account_id, handle, full_name, primary_email)
           VALUES ($1, $2, 'Dup', $3)`,
          [generateUuidV7(), handle.toUpperCase(), `other.${suffix}@sitto.app`]
        );
      } catch {
        dupFailed = true;
        await client.query('ROLLBACK TO SAVEPOINT sp_dup_handle');
      }
      expect(dupFailed).toBe(true);

      await client.query(
        `INSERT INTO iam_federated_identities (sitto_account_id, provider, provider_tenant_id, provider_subject_id, provider_email)
         VALUES ($1, 'MICROSOFT_ENTRA', 'tid-pg-1', $2, $3)`,
        [accId, `oid-${suffix}`, email]
      );

      const rtHash = await sha256Hex(`rt-${accId}`);
      await client.query(
        `INSERT INTO iam_refresh_tokens (
           token_id, family_id, sitto_account_id, client_id, token_hash_sha256, auth_method_used, mfa_verified, expires_at
         ) VALUES ($1, $2, $3, 'sitto-erp', $4, 'MICROSOFT_ENTRA', TRUE, NOW() + INTERVAL '30 days')`,
        [generateUuidV7(), generateUuidV7(), accId, rtHash]
      );

      await client.query(
        `INSERT INTO iam_security_audit_log (sitto_account_id, client_id, event_type, provider)
         VALUES ($1, 'sitto-erp', 'LOGIN_SUCCESS', 'MICROSOFT_ENTRA')`,
        [accId]
      );
      await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
  });
});
