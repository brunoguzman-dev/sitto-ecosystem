import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Client } from 'pg';
import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import {
  computePkceChallengeS256,
  generateTotpCode,
  generateUuidV7,
  sha256Hex,
} from '@/iam/crypto';
import { resetSittoIamRuntimeForTest } from '@/iam/runtime';
import { SittoIamService } from '@/iam/iam.service';
import { RequireErpTenantAuth, RequireSittoGateAuth } from '@/erp/auth-gate';
import { resetErpAuthGateRuntimeForTest, getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import { resetWorkspacesAuthRuntimeForTest, getWorkspacesAuthRuntime } from '@/modules/workspaces/workspaces-auth.service';
import { GET as gateMyCompaniesGet } from '@/app/api/v1/auth/gate/my-companies/route';
import { POST as gateEnterCompanyPost } from '@/app/api/v1/auth/gate/enter-company/route';
import { POST as gateRedeemInvitePost } from '@/app/api/v1/auth/gate/redeem-invite/route';
import { POST as gateCreateCompanyPost } from '@/app/api/v1/auth/gate/create-company/route';
import { GET as adminInvitesGet, POST as adminInvitesPost } from '@/app/api/v1/admin/users/invitations/route';
import { PUT as adminPolicyPut } from '@/app/api/v1/admin/security/auth-policy/route';
import { GET as salesInvoicesGet, POST as salesInvoicesPost } from '@/app/api/v1/sales/invoices/route';
import { GET as coaGet } from '@/app/api/v1/finance/chart-of-accounts/route';
import { POST as iamLogoutPost } from '@/app/api/v1/iam/logout/route';
import { GET as wsSessionGet } from '@/app/api/v1/workspaces/session/route';
import SittoGateRootPage from '@/app/gate/page';
import SittoErpGatePage from '@/app/erp/gate/page';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

function walkDirFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkDirFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      files.push(full);
    }
  }
  return files;
}

async function issueTokenForAccount(params: {
  iam: SittoIamService;
  iamSessionToken: string;
  clientId: 'sitto-erp' | 'sitto-workspaces';
}) {
  const redirectUri =
    params.clientId === 'sitto-erp'
      ? 'https://erp.sitto.app/gate/callback'
      : 'https://workspaces.sitto.app/auth/callback';
  const verifier = `verifier-${params.clientId}-gate18-0000000000000000000001`;
  const challenge = await computePkceChallengeS256(verifier);

  const auth = await params.iam.authorizeSilent({
    iamSessionToken: params.iamSessionToken,
    clientId: params.clientId,
    redirectUri,
    codeChallenge: challenge,
  });

  const exchanged = await params.iam.exchangeAuthorizationCode({
    clientId: params.clientId,
    code: auth.authorizationCode,
    redirectUri,
    codeVerifier: verifier,
  });
  return exchanged.accessToken;
}

describe('Gate 18 — Sitto ERP Auth Gate, Company/Token Security & Cero Acoplamiento con Workspaces', () => {
  beforeEach(() => {
    useSittoOpsStore.getState().resetearDemo();
    resetSittoIamRuntimeForTest(new SittoIamService({ minFailureDelayMs: 0 }));
    resetErpAuthGateRuntimeForTest();
    resetWorkspacesAuthRuntimeForTest();
    // Inicializar ambos receptores Back-Channel
    getErpAuthGateRuntime();
    getWorkspacesAuthRuntime();
  });

  it('Test 1: Bloqueo obligatorio antes del Gate — /erp/gate anónimo nunca muestra Código de Empresa ni Token, y /api/v1/auth/gate/* retorna 401 sin token Sitto Gate', async () => {
    const htmlAnon = renderToString(React.createElement(SittoErpGatePage)).replace(/<!-- -->/g, '');
    expect(htmlAnon).toContain('Iniciar sesión');
    expect(htmlAnon).not.toContain('Continuar con Google');
    expect(htmlAnon).not.toContain('Código de Empresa');
    expect(htmlAnon).not.toContain('Token de invitación');

    const htmlRootGateAnon = renderToString(React.createElement(SittoGateRootPage)).replace(/<!-- -->/g, '');
    expect(htmlRootGateAnon).toContain('Iniciar sesión');
    expect(htmlRootGateAnon).not.toContain('Continuar con Microsoft');
    expect(htmlRootGateAnon).not.toContain('Continuar con Atlassian');
    expect(htmlRootGateAnon).not.toContain('Código de Empresa');
    expect(htmlRootGateAnon).not.toContain('Token de invitación');

    await expect(RequireSittoGateAuth(null)).rejects.toMatchObject({
      statusCode: 401,
      code: 'AUTH_SITTO_GATE_TOKEN_REQUIRED',
    });
    await expect(RequireErpTenantAuth({ authorizationHeader: null })).rejects.toMatchObject({
      statusCode: 401,
      code: 'AUTH_ERP_TENANT_TOKEN_REQUIRED',
    });

    const resMyComp = await gateMyCompaniesGet(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/my-companies')
    );
    expect(resMyComp.status).toBe(401);

    const resEnter = await gateEnterCompanyPost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/enter-company', {
        method: 'POST',
        body: JSON.stringify({ companyCode: 'empresa-01' }),
      })
    );
    expect(resEnter.status).toBe(401);

    const resRedeem = await gateRedeemInvitePost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/redeem-invite', {
        method: 'POST',
        body: JSON.stringify({ inviteToken: 'SITTO-0000' }),
      })
    );
    expect(resRedeem.status).toBe(401);
  });

  it('Test 2: Cero acoplamiento con Workspaces/Wallet (inspección estática + rechazo 401 a token aud=sitto-workspaces)', async () => {
    const erpAuthFiles = [
      ...walkDirFiles(path.resolve(process.cwd(), 'src/erp/auth-gate')),
      ...walkDirFiles(path.resolve(process.cwd(), 'src/app/api/v1/auth')),
      ...walkDirFiles(path.resolve(process.cwd(), 'src/app/api/v1/admin')),
    ].filter((f) => !f.includes('__tests__') && !f.includes('/admin/global/'));

    expect(erpAuthFiles.length).toBeGreaterThan(5);
    for (const file of erpAuthFiles) {
      const content = fs.readFileSync(file, 'utf8').toLowerCase();
      expect(content).not.toContain('workspaces');
      expect(content).not.toContain('wallet');
    }

    // Token de Sitto Workspaces rechazado con 401 en ERP Gate y en Plan de Cuentas ERP
    const iam = resetSittoIamRuntimeForTest(new SittoIamService({ minFailureDelayMs: 0 }));
    resetErpAuthGateRuntimeForTest();
    resetWorkspacesAuthRuntimeForTest();
    getErpAuthGateRuntime();
    getWorkspacesAuthRuntime();

    const reg = await iam.registerLocalAccount({
      fullName: 'Usuario Aislado',
      handle: 'usuario.aislado',
      email: 'aislado@sitto.py',
      password: 'ClaveAislada#2026!',
    });
    const login = await iam.loginWithPassword({
      identifier: '@usuario.aislado',
      password: 'ClaveAislada#2026!',
    });
    if (!login.authenticated) throw new Error('Expected login');

    const wsToken = await issueTokenForAccount({
      iam,
      iamSessionToken: login.iamSessionToken,
      clientId: 'sitto-workspaces',
    });

    const gateWithWsToken = await gateMyCompaniesGet(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/my-companies', {
        headers: { authorization: `Bearer ${wsToken}` },
      })
    );
    expect(gateWithWsToken.status).toBe(401);

    const coaWithWsToken = await coaGet(
      new NextRequest('http://localhost:3000/api/v1/finance/chart-of-accounts', {
        headers: { authorization: `Bearer ${wsToken}` },
      })
    );
    expect(coaWithWsToken.status).toBe(401);
  });

  it('Test 3: E2E primera vinculación — anti-enumeración 403 >= 150ms, canje de invitación, RLS, rechazo reuso 409 e invite mismatch 403', async () => {
    const iam = resetSittoIamRuntimeForTest(new SittoIamService({ minFailureDelayMs: 0 }));
    resetErpAuthGateRuntimeForTest();
    getErpAuthGateRuntime();

    // 1. Admin crea Empresa 01 y genera invitación nominativa para @carlos.vega
    const adminReg = await iam.registerLocalAccount({
      fullName: 'Admin Sur',
      handle: 'admin.sur',
      email: 'admin@empresa01.py',
      password: 'ClaveAdminSur#2026!',
    });
    const adminLogin = await iam.loginWithPassword({
      identifier: '@admin.sur',
      password: 'ClaveAdminSur#2026!',
    });
    if (!adminLogin.authenticated) throw new Error('Expected admin login');
    const adminGateToken = await issueTokenForAccount({
      iam,
      iamSessionToken: adminLogin.iamSessionToken,
      clientId: 'sitto-erp',
    });

    const createCompRes = await gateCreateCompanyPost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/create-company', {
        method: 'POST',
        headers: { authorization: `Bearer ${adminGateToken}` },
        body: JSON.stringify({
          companyCode: 'empresa-01',
          legalName: 'Empresa 01 S.A.',
        }),
      })
    );
    expect(createCompRes.status).toBe(201);
    const adminErpSession = await createCompRes.json();

    const inviteRes = await adminInvitesPost(
      new NextRequest('http://localhost:3000/api/v1/admin/users/invitations', {
        method: 'POST',
        headers: { authorization: `Bearer ${adminErpSession.erpAccessToken}` },
        body: JSON.stringify({
          inviteType: 'PERSONAL',
          targetEmail: 'carlos@empresa01.py',
          targetHandle: 'carlos.vega',
        }),
      })
    );
    expect(inviteRes.status).toBe(201);
    const inviteJson = await inviteRes.json();
    const plainInviteToken = inviteJson.plainInviteToken as string;

    // Verificar que el admin NO ve el texto plano guardado en la lista (solo SHA-256 hash)
    const listInvitesRes = await adminInvitesGet(
      new NextRequest('http://localhost:3000/api/v1/admin/users/invitations', {
        headers: { authorization: `Bearer ${adminErpSession.erpAccessToken}` },
      })
    );
    const listInvJson = await listInvitesRes.json();
    expect(JSON.stringify(listInvJson)).not.toContain(plainInviteToken);

    // 2. Carlos se registra en Sitto ID -> intenta entrar a empresa-01 sin invitación -> 403 genérico >= 150ms
    await iam.registerLocalAccount({
      fullName: 'Carlos Vega',
      handle: 'carlos.vega',
      email: 'carlos@empresa01.py',
      password: 'ClaveCarlosVega#2026!',
    });
    const carlosLogin = await iam.loginWithPassword({
      identifier: '@carlos.vega',
      password: 'ClaveCarlosVega#2026!',
    });
    if (!carlosLogin.authenticated) throw new Error('Expected carlos login');
    const carlosGateToken = await issueTokenForAccount({
      iam,
      iamSessionToken: carlosLogin.iamSessionToken,
      clientId: 'sitto-erp',
    });

    const t0 = Date.now();
    const deniedExisting = await gateEnterCompanyPost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/enter-company', {
        method: 'POST',
        headers: { authorization: `Bearer ${carlosGateToken}` },
        body: JSON.stringify({ companyCode: 'empresa-01' }),
      })
    );
    const elapsedExisting = Date.now() - t0;
    expect(deniedExisting.status).toBe(403);
    expect(elapsedExisting).toBeGreaterThanOrEqual(140);
    const bodyExisting = await deniedExisting.json();

    const deniedUnknown = await gateEnterCompanyPost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/enter-company', {
        method: 'POST',
        headers: { authorization: `Bearer ${carlosGateToken}` },
        body: JSON.stringify({ companyCode: 'no-existe-empresa' }),
      })
    );
    const bodyUnknown = await deniedUnknown.json();
    expect(bodyExisting.code).toBe('ERP_COMPANY_ACCESS_DENIED');
    expect(bodyExisting.detail).toBe(bodyUnknown.detail);

    // 3. Cuenta equivocada intenta canjear invitación nominativa -> 403 ERP_INVITE_ACCOUNT_MISMATCH
    await iam.registerLocalAccount({
      fullName: 'Persona Equivocada',
      handle: 'carlos.personal',
      email: 'carlos.personal@gmail.com',
      password: 'ClavePersonal#2026!',
    });
    const wrongLogin = await iam.loginWithPassword({
      identifier: '@carlos.personal',
      password: 'ClavePersonal#2026!',
    });
    if (!wrongLogin.authenticated) throw new Error('Expected wrong login');
    const wrongGateToken = await issueTokenForAccount({
      iam,
      iamSessionToken: wrongLogin.iamSessionToken,
      clientId: 'sitto-erp',
    });

    const mismatchRes = await gateRedeemInvitePost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/redeem-invite', {
        method: 'POST',
        headers: { authorization: `Bearer ${wrongGateToken}` },
        body: JSON.stringify({ inviteToken: plainInviteToken }),
      })
    );
    expect(mismatchRes.status).toBe(403);
    expect((await mismatchRes.json()).code).toBe('ERP_INVITE_ACCOUNT_MISMATCH');

    // 4. Carlos canjea correctamente su token -> emite erpAccessToken con aud='sitto-erp' + RLS
    const redeemOk = await gateRedeemInvitePost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/redeem-invite', {
        method: 'POST',
        headers: { authorization: `Bearer ${carlosGateToken}` },
        body: JSON.stringify({ inviteToken: plainInviteToken }),
      })
    );
    expect(redeemOk.status).toBe(200);
    const redeemBody = await redeemOk.json();
    expect(redeemBody.claims.aud).toBe('sitto-erp');
    expect(redeemBody.company.companyCode).toBe('empresa-01');

    // Gate Token jamás puede entrar directo a finanzas
    const coaWithGate = await coaGet(
      new NextRequest('http://localhost:3000/api/v1/finance/chart-of-accounts', {
        headers: { authorization: `Bearer ${carlosGateToken}` },
      })
    );
    expect(coaWithGate.status).toBe(401);

    // Con erpAccessToken sí entra a finanzas con SET LOCAL RLS
    const coaOk = await coaGet(
      new NextRequest('http://localhost:3000/api/v1/finance/chart-of-accounts', {
        headers: { authorization: `Bearer ${redeemBody.erpAccessToken}` },
      })
    );
    expect(coaOk.status).toBe(200);
    const coaJson = await coaOk.json();
    expect(coaJson.rlsStatements[0]).toContain(
      `SET LOCAL app.current_company_id = '${redeemBody.company.companyId}'`
    );

    // 5. Reuso del mismo inviteToken -> 409 ERP_INVITE_ALREADY_REDEEMED
    const reuseRes = await gateRedeemInvitePost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/redeem-invite', {
        method: 'POST',
        headers: { authorization: `Bearer ${carlosGateToken}` },
        body: JSON.stringify({ inviteToken: plainInviteToken }),
      })
    );
    expect(reuseRes.status).toBe(409);
  });

  it('Test 4: Step-Up Auth (requireMfaInErp + Microsoft Entra ID) retorna 403 ERP_STEP_UP_REQUIRED y aprueba tras completar Step-Up', async () => {
    const iam = resetSittoIamRuntimeForTest(new SittoIamService({ minFailureDelayMs: 0 }));
    resetErpAuthGateRuntimeForTest();
    getErpAuthGateRuntime();

    const verifier = 'verifier-step-up-entra-mfa-00000000000000000000001';
    const challenge = await computePkceChallengeS256(verifier);

    // 1. Usuario corporativo se registra con clave local primero (sin MFA ni Entra)
    const corpReg = await iam.registerLocalAccount({
      fullName: 'Sofia Corp',
      handle: 'sofia.corp',
      email: 'sofia@corp-entra.py',
      password: 'ClaveSofiaCorp#2026!',
    });
    await iam.verifyEmail(corpReg.emailVerificationToken);

    const passLogin = await iam.loginWithPassword({
      identifier: '@sofia.corp',
      password: 'ClaveSofiaCorp#2026!',
    });
    if (!passLogin.authenticated) throw new Error('Expected login');
    const gatePassToken = await issueTokenForAccount({
      iam,
      iamSessionToken: passLogin.iamSessionToken,
      clientId: 'sitto-erp',
    });

    // Crea empresa y configura política estricta: solo MICROSOFT_ENTRA + MFA obligatorio
    const createRes = await gateCreateCompanyPost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/create-company', {
        method: 'POST',
        headers: { authorization: `Bearer ${gatePassToken}` },
        body: JSON.stringify({
          companyCode: 'corp-entra',
          legalName: 'Corp Entra S.A.',
        }),
      })
    );
    const created = await createRes.json();

    const policyRes = await adminPolicyPut(
      new NextRequest('http://localhost:3000/api/v1/admin/security/auth-policy', {
        method: 'PUT',
        headers: { authorization: `Bearer ${created.erpAccessToken}` },
        body: JSON.stringify({
          allowedAuthMethods: ['MICROSOFT_ENTRA'],
          allowedEntraTenantId: 'tid-corp-entra-py',
          requireMfaInErp: true,
        }),
      })
    );
    expect(policyRes.status).toBe(200);

    // 2. Intentar entrar con token de contraseña sin MFA -> 403 ERP_STEP_UP_REQUIRED
    const blockedRes = await gateEnterCompanyPost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/enter-company', {
        method: 'POST',
        headers: { authorization: `Bearer ${gatePassToken}` },
        body: JSON.stringify({ companyCode: 'corp-entra' }),
      })
    );
    expect(blockedRes.status).toBe(403);
    const blockedJson = await blockedRes.json();
    expect(blockedJson.code).toBe('ERP_STEP_UP_REQUIRED');
    expect(blockedJson.requiredActions).toEqual(
      expect.arrayContaining(['MICROSOFT_ENTRA', 'MFA_TOTP'])
    );

    // 3. Usuario completa Entra ID corporativo + MFA TOTP y reintenta -> 200 OK
    const enrolled = await iam.enrollTotpMfa(corpReg.account.sittoAccountId);
    const totpCode = await generateTotpCode(enrolled.secretBase32);
    await iam.confirmTotpMfa(corpReg.account.sittoAccountId, totpCode);

    const msCallback = await iam.completeFederatedCallback({
      provider: 'MICROSOFT_ENTRA',
      providerSubjectId: 'oid-sofia-corp',
      providerEmail: 'sofia@corp-entra.py',
      emailVerified: true,
      fullName: 'Sofia Corp',
      providerTenantId: 'tid-corp-entra-py',
      clientId: 'sitto-erp',
      redirectUri: 'https://erp.sitto.app/gate/callback',
      codeChallenge: challenge,
      mfaVerified: true,
    });

    const stepUpTokens = await iam.exchangeAuthorizationCode({
      clientId: 'sitto-erp',
      code: msCallback.authorizationCode,
      redirectUri: 'https://erp.sitto.app/gate/callback',
      codeVerifier: verifier,
    });

    const okRes = await gateEnterCompanyPost(
      new NextRequest('http://localhost:3000/api/v1/auth/gate/enter-company', {
        method: 'POST',
        headers: { authorization: `Bearer ${stepUpTokens.accessToken}` },
        body: JSON.stringify({ companyCode: 'corp-entra' }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.claims.tid).toBe(created.company.companyId);
  });

  it('Test 5: Protección Multi-Pestaña (`X-Company-Id` != `jwt.tid`) rechaza con 409 ERP_TENANT_CONTEXT_MISMATCH y 0 lecturas', async () => {
    const iam = resetSittoIamRuntimeForTest(new SittoIamService({ minFailureDelayMs: 0 }));
    resetErpAuthGateRuntimeForTest();
    getErpAuthGateRuntime();

    await iam.registerLocalAccount({
      fullName: 'Multi Empresa',
      handle: 'multi.emp',
      email: 'multi@empresa.py',
      password: 'ClaveMultiEmpresa#26',
    });
    const login = await iam.loginWithPassword({
      identifier: '@multi.emp',
      password: 'ClaveMultiEmpresa#26',
    });
    if (!login.authenticated) throw new Error('Expected login');
    const gateTok = await issueTokenForAccount({
      iam,
      iamSessionToken: login.iamSessionToken,
      clientId: 'sitto-erp',
    });

    const emp1 = await (
      await gateCreateCompanyPost(
        new NextRequest('http://localhost:3000/api/v1/auth/gate/create-company', {
          method: 'POST',
          headers: { authorization: `Bearer ${gateTok}` },
          body: JSON.stringify({ companyCode: 'emp-uno', legalName: 'Empresa Uno S.A.' }),
        })
      )
    ).json();

    const emp2 = await (
      await gateCreateCompanyPost(
        new NextRequest('http://localhost:3000/api/v1/auth/gate/create-company', {
          method: 'POST',
          headers: { authorization: `Bearer ${gateTok}` },
          body: JSON.stringify({ companyCode: 'emp-dos', legalName: 'Empresa Dos S.A.' }),
        })
      )
    ).json();

    // Se inserta factura en Empresa Dos
    const inv2Res = await salesInvoicesPost(
      new NextRequest('http://localhost:3000/api/v1/sales/invoices', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${emp2.erpAccessToken}`,
          'x-company-id': emp2.company.companyId,
        },
        body: JSON.stringify({ invoiceId: 'FAC-EMP2-001', totalMinor: 750_000 }),
      })
    );
    expect(inv2Res.status).toBe(201);

    // Pestaña con token de Empresa Uno intentando leer con cabecera X-Company-Id de Empresa Dos -> 409 inmediato
    const crossRes = await salesInvoicesGet(
      new NextRequest('http://localhost:3000/api/v1/sales/invoices', {
        headers: {
          authorization: `Bearer ${emp1.erpAccessToken}`,
          'x-company-id': emp2.company.companyId,
        },
      })
    );
    expect(crossRes.status).toBe(409);
    const crossBody = await crossRes.json();
    expect(crossBody.code).toBe('ERP_TENANT_CONTEXT_MISMATCH');
    expect(crossBody.invoices).toBeUndefined();
  });

  it('Test 6: Revocación instantánea — offboarding Empresa A conserva Empresa B y Workspaces; luego logout global Sitto ID corta todo en < 100ms', async () => {
    const iam = resetSittoIamRuntimeForTest(new SittoIamService({ minFailureDelayMs: 0 }));
    const gate = resetErpAuthGateRuntimeForTest();
    resetWorkspacesAuthRuntimeForTest();
    getWorkspacesAuthRuntime();

    // Admin Dueño de Empresa A invita a Consultor; Consultor también tiene Empresa B propia y sesión en Workspaces
    await iam.registerLocalAccount({
      fullName: 'Owner A',
      handle: 'owner.a',
      email: 'owner@empa.py',
      password: 'ClaveOwnerEmpA#2026!',
    });
    const ownerLogin = await iam.loginWithPassword({
      identifier: '@owner.a',
      password: 'ClaveOwnerEmpA#2026!',
    });
    if (!ownerLogin.authenticated) throw new Error('Expected owner login');
    const ownerGate = await issueTokenForAccount({
      iam,
      iamSessionToken: ownerLogin.iamSessionToken,
      clientId: 'sitto-erp',
    });

    const empA = await (
      await gateCreateCompanyPost(
        new NextRequest('http://localhost:3000/api/v1/auth/gate/create-company', {
          method: 'POST',
          headers: { authorization: `Bearer ${ownerGate}` },
          body: JSON.stringify({ companyCode: 'emp-a', legalName: 'Empresa A' }),
        })
      )
    ).json();

    const invA = await (
      await adminInvitesPost(
        new NextRequest('http://localhost:3000/api/v1/admin/users/invitations', {
          method: 'POST',
          headers: { authorization: `Bearer ${empA.erpAccessToken}` },
          body: JSON.stringify({
            inviteType: 'PERSONAL',
            targetHandle: 'consultor.multi',
            targetEmail: 'consultor@multi.py',
          }),
        })
      )
    ).json();

    const consReg = await iam.registerLocalAccount({
      fullName: 'Consultor Multi',
      handle: 'consultor.multi',
      email: 'consultor@multi.py',
      password: 'ClaveConsultor#2026!',
    });
    const consLogin = await iam.loginWithPassword({
      identifier: '@consultor.multi',
      password: 'ClaveConsultor#2026!',
    });
    if (!consLogin.authenticated) throw new Error('Expected cons login');
    const consGate = await issueTokenForAccount({
      iam,
      iamSessionToken: consLogin.iamSessionToken,
      clientId: 'sitto-erp',
    });

    // Sesión en Empresa A + Empresa B + Sitto Workspaces
    const consEmpA = await (
      await gateRedeemInvitePost(
        new NextRequest('http://localhost:3000/api/v1/auth/gate/redeem-invite', {
          method: 'POST',
          headers: { authorization: `Bearer ${consGate}` },
          body: JSON.stringify({ inviteToken: invA.plainInviteToken }),
        })
      )
    ).json();

    const consEmpB = await (
      await gateCreateCompanyPost(
        new NextRequest('http://localhost:3000/api/v1/auth/gate/create-company', {
          method: 'POST',
          headers: { authorization: `Bearer ${consGate}` },
          body: JSON.stringify({ companyCode: 'emp-b', legalName: 'Empresa B' }),
        })
      )
    ).json();

    const consWsToken = await issueTokenForAccount({
      iam,
      iamSessionToken: consLogin.iamSessionToken,
      clientId: 'sitto-workspaces',
    });

    // (a) Offboarding en Empresa A
    const offRes = gate.deactivateCompanyUser({
      actor: empA.claims,
      targetUserId: consEmpA.user.erpUserId,
    });
    expect(offRes.revokedSessions).toBe(1);

    const tA0 = Date.now();
    const resEmpAAfterOff = await salesInvoicesGet(
      new NextRequest('http://localhost:3000/api/v1/sales/invoices', {
        headers: { authorization: `Bearer ${consEmpA.erpAccessToken}` },
      })
    );
    expect(resEmpAAfterOff.status).toBe(401);
    expect(Date.now() - tA0).toBeLessThan(50);

    // Empresa B y Sitto Workspaces siguen operativos
    const resEmpBStillOk = await salesInvoicesGet(
      new NextRequest('http://localhost:3000/api/v1/sales/invoices', {
        headers: { authorization: `Bearer ${consEmpB.erpAccessToken}` },
      })
    );
    expect(resEmpBStillOk.status).toBe(200);

    const resWsStillOk = await wsSessionGet(
      new NextRequest('http://localhost:3000/api/v1/workspaces/session', {
        headers: { authorization: `Bearer ${consWsToken}` },
      })
    );
    expect(resWsStillOk.status).toBe(200);

    // (b) Logout global en Sitto ID -> Back-Channel Logout instantáneo corta Empresa B y Sitto Workspaces en < 100ms
    const tGlobal0 = Date.now();
    const logoutRes = await iamLogoutPost(
      new NextRequest('http://localhost:3000/api/v1/iam/logout', {
        method: 'POST',
        body: JSON.stringify({ sittoAccountId: consReg.account.sittoAccountId }),
      })
    );
    expect(logoutRes.status).toBe(200);

    const resEmpBAfterGlobal = await salesInvoicesGet(
      new NextRequest('http://localhost:3000/api/v1/sales/invoices', {
        headers: { authorization: `Bearer ${consEmpB.erpAccessToken}` },
      })
    );
    const resWsAfterGlobal = await wsSessionGet(
      new NextRequest('http://localhost:3000/api/v1/workspaces/session', {
        headers: { authorization: `Bearer ${consWsToken}` },
      })
    );
    expect(resEmpBAfterGlobal.status).toBe(401);
    expect(resWsAfterGlobal.status).toBe(401);
    expect(Date.now() - tGlobal0).toBeLessThan(100);
  });

  it('Test 7: Base de datos real PostgreSQL 17 `sitto_erp_db` — adm_users.sitto_account_id sin password humano, políticas, invitaciones, sesiones y RLS', async () => {
    const connStr =
      process.env.ERP_GATE_DATABASE_URL ??
      'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_db';
    const client = new Client({ connectionString: connStr });
    await client.connect();

    try {
      const ddl = fs.readFileSync(
        path.resolve(process.cwd(), 'prisma/sitto_erp_auth_gate.sql'),
        'utf8'
      );
      await client.query(ddl);

      await client.query('BEGIN');
      const c1Res = await client.query<{ company_id: string }>(
        `INSERT INTO adm_companies (company_code, legal_name)
         VALUES ($1, 'Sociedad RLS Uno S.A.') RETURNING company_id`,
        [`rls-co1-${Date.now()}`]
      );
      const c2Res = await client.query<{ company_id: string }>(
        `INSERT INTO adm_companies (company_code, legal_name)
         VALUES ($1, 'Sociedad RLS Dos S.A.') RETURNING company_id`,
        [`rls-co2-${Date.now()}`]
      );
      const co1 = c1Res.rows[0].company_id;
      const co2 = c2Res.rows[0].company_id;
      const sittoAcc = generateUuidV7();

      // Insertar usuario en Empresa 2 con password_hash = NULL y sitto_account_id vinculado
      await client.query('SET LOCAL ROLE erp_app_user');
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [co2]);

      const u2Res = await client.query<{ user_id: string; password_hash: string | null }>(
        `INSERT INTO adm_users (company_id, user_code, full_name, email, password_hash, sitto_account_id, sitto_handle_cached, linked_at)
         VALUES ($1, 'carlos.vega', 'Carlos Vega', 'carlos@co2.py', NULL, $2, 'carlos.vega', NOW())
         RETURNING user_id, password_hash`,
        [co2, sittoAcc]
      );
      expect(u2Res.rows[0].password_hash).toBeNull();

      await client.query(
        `INSERT INTO adm_company_auth_policies (company_id, require_mfa_in_erp, updated_by)
         VALUES ($1, TRUE, $2)`,
        [co2, u2Res.rows[0].user_id]
      );

      const invHash = await sha256Hex(`SITTO-PG-${co2}`);
      await client.query(
        `INSERT INTO adm_company_access_invites (invite_id, company_id, invite_type, invite_code_hash, target_handle, expires_at, created_by)
         VALUES ($1, $2, 'PERSONAL', $3, 'carlos.vega', NOW() + INTERVAL '48 hours', $4)`,
        [generateUuidV7(), co2, invHash, u2Res.rows[0].user_id]
      );

      await client.query(
        `INSERT INTO adm_erp_sessions (session_id, company_id, user_id, sitto_account_id, auth_method_used, mfa_verified, refresh_token_hash_sha256, expires_at)
         VALUES ($1, $2, $3, $4, 'MICROSOFT_ENTRA', TRUE, $5, NOW() + INTERVAL '12 hours')`,
        [generateUuidV7(), co2, u2Res.rows[0].user_id, sittoAcc, await sha256Hex(`sess-${co2}`)]
      );

      // Cambiar sesión RLS a Empresa 1 -> 0 filas de Empresa 2 visibles en adm_users, políticas, invites y sesiones
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [co1]);
      const usersInCo1 = await client.query(`SELECT * FROM adm_users WHERE company_id = $1`, [co2]);
      const polInCo1 = await client.query(`SELECT * FROM adm_company_auth_policies WHERE company_id = $1`, [co2]);
      const invInCo1 = await client.query(`SELECT * FROM adm_company_access_invites WHERE company_id = $1`, [co2]);
      const sesInCo1 = await client.query(`SELECT * FROM adm_erp_sessions WHERE company_id = $1`, [co2]);

      expect(usersInCo1.rows).toHaveLength(0);
      expect(polInCo1.rows).toHaveLength(0);
      expect(invInCo1.rows).toHaveLength(0);
      expect(sesInCo1.rows).toHaveLength(0);

      await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
  });
});
