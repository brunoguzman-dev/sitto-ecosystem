import { NextRequest, NextResponse } from 'next/server';
import { authenticateGateCompanyEntry } from '@/modules/administration/erp-governance-pg.service';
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
      throw new Mod01ApiError(401, 'AUTH_REQUIRED', 'Iniciá sesión con Centro ID para ingresar al Portal ERP.');
    }

    if (!identity.session.account.hasPassword) {
      throw new Mod01ApiError(
        403,
        'IAM_PASSWORD_REQUIRED',
        'Definí primero una contraseña en tu cuenta Centro ID antes de ingresar al Portal ERP y CRM.'
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      companyCode?: string;
      erpPassword?: string;
      credential?: string;
      branchId?: number | null;
      posRegister?: string | null;
    };

    const companyCode = String(body.companyCode ?? '').trim();
    if (!companyCode) {
      throw new Mod01ApiError(
        422,
        'COMPANY_CODE_REQUIRED',
        'El Código de Empresa es obligatorio para autenticarte en el Portal.'
      );
    }

    const credential = String(body.credential ?? body.erpPassword ?? '').trim();
    if (!credential) {
      throw new Mod01ApiError(
        422,
        'ERP_PASSWORD_REQUIRED',
        'Ingresá tu credencial de acceso ERP (o tu contraseña de Centro ID si es tu primer ingreso como creador).'
      );
    }

    const result = await authenticateGateCompanyEntry({
      sittoAccountId: identity.sittoAccountId,
      sittoHandle: identity.session.account.handle,
      companyCode,
      credential,
      branchId: body.branchId ?? null,
      posRegister: body.posRegister ?? null,
      mfaVerified: Boolean(identity.session.account.mfaEnabled),
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: req.headers.get('user-agent') ?? null,
    });

    if (result.kind === 'SETUP_REQUIRED') {
      return NextResponse.json(
        {
          ok: true,
          requireCredentialSetup: true,
          setupMode: result.setupMode,
          companyCode: result.companyCode,
          legalName: result.legalName,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const created = result.session;
    const res = NextResponse.json(
      {
        ok: true,
        requireCredentialSetup: false,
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
