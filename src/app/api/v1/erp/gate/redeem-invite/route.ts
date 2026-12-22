import { NextRequest, NextResponse } from 'next/server';
import {
  createErpSession,
  previewInviteByToken,
  redeemCompanyInvite,
} from '@/modules/administration/erp-governance-pg.service';
import {
  buildErpSessionCookieOptions,
  resolveErpCookieIdentity,
  SITTO_ERP_SESSION_COOKIE,
} from '@/modules/administration/erp-session-auth';
import { mod01ErrorResponse } from '@/modules/administration/mod01-http';
import { Mod01ApiError } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get('token')?.trim() ?? '';
    if (!token) {
      throw new Mod01ApiError(422, 'INVITE_TOKEN_REQUIRED', 'Ingresá el código o token de invitación.');
    }
    const preview = await previewInviteByToken(token);
    return NextResponse.json(
      { ok: true, preview },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const identity = await resolveErpCookieIdentity(req, {
      allowUnenrolledForInvite: true,
    });
    if (!identity) {
      throw new Mod01ApiError(
        401,
        'AUTH_REQUIRED',
        'Iniciá sesión con tu cuenta Sitto ID para canjear la invitación.'
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      token?: string;
      acceptPrivacyConsent?: boolean;
      erpPassword?: string;
    };
    const token = String(body.token ?? '').trim();
    if (!token) {
      throw new Mod01ApiError(422, 'INVITE_TOKEN_REQUIRED', 'Ingresá el token de invitación.');
    }

    const redeemed = await redeemCompanyInvite({
      plainToken: token,
      sittoAccountId: identity.sittoAccountId,
      sittoHandle: identity.session.account.handle,
      sittoFullName: identity.session.account.fullName,
      sittoEmail: identity.session.account.email,
      acceptPrivacyConsent: Boolean(body.acceptPrivacyConsent),
      erpPassword: body.erpPassword ?? null,
    });

    try {
      const erpSession = await createErpSession({
        companyId: redeemed.companyId,
        userId: redeemed.userId,
        sittoAccountId: identity.sittoAccountId,
        mfaVerified: Boolean(identity.session.account.mfaEnabled),
        ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
        userAgent: req.headers.get('user-agent') ?? null,
      });

      const res = NextResponse.json(
        {
          ok: true,
          ...redeemed,
          activeSessionConflict: false,
          erpSessionId: erpSession.erpSessionId,
          sessionEpoch: erpSession.sessionEpoch,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
      res.cookies.set(
        SITTO_ERP_SESSION_COOKIE,
        erpSession.plainToken,
        buildErpSessionCookieOptions()
      );
      return res;
    } catch (sessionErr) {
      if (sessionErr instanceof Mod01ApiError && sessionErr.code === 'ERP_ACTIVE_SESSION_CONFLICT') {
        return NextResponse.json(
          {
            ok: true,
            ...redeemed,
            activeSessionConflict: true,
            message:
              'Invitación canjeada. Como ya tenés una sesión activa en otra empresa, cerrala en el Portal ERP para ingresar a esta sociedad.',
          },
          { status: 200, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      throw sessionErr;
    }
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
