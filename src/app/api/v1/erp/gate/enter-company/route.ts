import { NextRequest, NextResponse } from 'next/server';
import { createErpSession } from '@/modules/administration/erp-governance-pg.service';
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
    const identity = await resolveErpCookieIdentity(req);
    if (!identity) {
      throw new Mod01ApiError(401, 'AUTH_REQUIRED', 'Iniciá sesión con Sitto ID para ingresar al ERP.');
    }

    const body = (await req.json().catch(() => ({}))) as {
      companyId?: number;
      companyCode?: string;
      userCode?: string;
      erpPassword?: string;
      branchId?: number | null;
      posRegister?: string | null;
    };

    const erpPassword = String(body.erpPassword ?? '').trim();
    if (!erpPassword) {
      throw new Mod01ApiError(
        422,
        'ERP_PASSWORD_REQUIRED',
        'Ingresá la clave de acceso ERP asignada por el administrador de tu empresa.'
      );
    }

    const target = identity.authorizedCompanies.find((c) => {
      if (body.companyId && Number(body.companyId) > 0) {
        return c.companyId === Number(body.companyId);
      }
      if (body.companyCode?.trim()) {
        return c.companyCode.toLowerCase() === body.companyCode.trim().toLowerCase();
      }
      return false;
    });

    if (!target) {
      throw new Mod01ApiError(
        401,
        'ERP_INVALID_CREDENTIALS',
        'No se encontró acceso activo con el código de empresa y Sitto ID indicados.'
      );
    }

    const created = await createErpSession({
      companyId: target.companyId,
      userId: target.userId,
      sittoAccountId: identity.sittoAccountId,
      branchId: body.branchId ?? target.defaultBranchId,
      posRegister: body.posRegister ?? null,
      mfaVerified: Boolean(identity.session.account.mfaEnabled),
      verifyCompanyCredentials: true,
      erpUserCode: body.userCode ?? null,
      erpPassword,
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: req.headers.get('user-agent') ?? null,
    });

    const res = NextResponse.json(
      {
        ok: true,
        erpSessionId: created.erpSessionId,
        companyId: created.companyId,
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
