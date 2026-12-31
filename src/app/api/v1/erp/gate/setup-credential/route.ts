import { NextRequest, NextResponse } from 'next/server';
import { completeGateFirstLoginCredentialSetup } from '@/modules/administration/erp-governance-pg.service';
import { assertErpGateRateLimit } from '@/modules/administration/erp-gate-rate-limit';
import {
  buildErpSessionCookieOptions,
  resolveErpCookieIdentity,
  SITTO_ERP_SESSION_COOKIE,
} from '@/modules/administration/erp-session-auth';
import { mod01ErrorResponse } from '@/modules/administration/mod01-http';
import { Mod01ApiError } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const identity = await resolveErpCookieIdentity(req, {
      allowUnenrolledForInvite: true,
    });
    if (!identity) {
      throw new Mod01ApiError(401, 'AUTH_REQUIRED', 'Iniciá sesión con Centro ID para continuar.');
    }

    if (!identity.session.account.hasPassword) {
      throw new Mod01ApiError(
        403,
        'IAM_PASSWORD_REQUIRED',
        'Definí primero una contraseña en tu cuenta Centro ID antes de configurar tu Credencial ERP.'
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      companyCode?: string;
      currentCredential?: string;
      newErpPassword?: string;
      branchId?: number | null;
      posRegister?: string | null;
    };

    const companyCode = String(body.companyCode ?? '').trim();
    const currentCredential = String(body.currentCredential ?? '').trim();
    const newErpPassword = String(body.newErpPassword ?? '').trim();

    if (!companyCode || !currentCredential || !newErpPassword) {
      throw new Mod01ApiError(
        422,
        'ERP_CREDENTIAL_SETUP_FIELDS_REQUIRED',
        'Completá el Código de Empresa, la credencial actual y tu nueva Credencial ERP.'
      );
    }

    const ipAddress = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
    if (process.env.VITEST !== 'true') {
      assertErpGateRateLimit(
        `setup:${identity.sittoAccountId}:${ipAddress ?? 'unknown'}`
      );
    }

    const created = await completeGateFirstLoginCredentialSetup({
      sittoAccountId: identity.sittoAccountId,
      sittoHandle: identity.session.account.handle,
      sittoEmail: identity.session.account.email,
      companyCode,
      currentCredential,
      newErpPassword,
      branchId: body.branchId ?? null,
      posRegister: body.posRegister ?? null,
      mfaVerified: Boolean(identity.session.account.mfaEnabled),
      ipAddress,
      userAgent: req.headers.get('user-agent') ?? null,
    });

    const res = NextResponse.json(
      {
        ok: true,
        erpSessionId: created.erpSessionId,
        companyId: created.companyId,
        companyCode: created.companyCode,
        legalName: created.legalName,
        userId: created.userId,
        roleCode: created.roleCode,
        dataScope: created.dataScope,
        landingRoute: created.landingRoute,
        sessionEpoch: created.sessionEpoch,
        expiresAt: created.expiresAt,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
    res.cookies.set(
      SITTO_ERP_SESSION_COOKIE,
      created.plainToken,
      buildErpSessionCookieOptions()
    );
    return res;
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
