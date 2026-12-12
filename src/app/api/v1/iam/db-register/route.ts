import { NextRequest, NextResponse } from 'next/server';
import {
  SITTO_SESSION_COOKIE_NAME,
  type CompanyRoleDto,
  type ZonaDto,
  dbRegisterAccount,
  extractIamRequestMeta,
  iamPgErrorResponse,
} from '@/iam/iam-postgres.service';
import {
  updateMyPlatformConsents,
  updateSittoIdProfileAndPreferences,
} from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      fullName?: string;
      handle?: string;
      email?: string;
      password?: string;
      especialidad?: string;
      area?: string;
      rolOperativo?: CompanyRoleDto;
      zonaPreferida?: ZonaDto;
      horarioHabitual?: string;
      mode?: 'CUENTA_SOLA' | 'CREAR_ESPACIO' | 'INVITACION';
      organizationName?: string;
      companyCode?: string;
      taxId?: string;
      sectorPy?: string;
      teamName?: string;
      inviteToken?: string;
      avatarAccent?: string;
      avatarUrl?: string | null;
      displayTitle?: string;
      marketingConsent?: boolean;
    };

    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const result = await dbRegisterAccount({
      fullName: body.fullName ?? '',
      handle: body.handle ?? '',
      email: body.email ?? '',
      password: body.password ?? '',
      especialidad: body.especialidad,
      area: body.area,
      rolOperativo: body.rolOperativo,
      zonaPreferida: body.zonaPreferida,
      horarioHabitual: body.horarioHabitual,
      mode: body.mode,
      organizationName: body.organizationName,
      companyCode: body.companyCode,
      taxId: body.taxId,
      sectorPy: body.sectorPy,
      teamName: body.teamName,
      inviteToken: body.inviteToken,
      clientIp,
      userAgent,
    });

    if (
      body.avatarAccent ||
      body.avatarUrl !== undefined ||
      body.displayTitle
    ) {
      await updateSittoIdProfileAndPreferences({
        sittoAccountId: result.account.sittoAccountId,
        avatarAccent: body.avatarAccent,
        avatarUrl: body.avatarUrl,
        displayTitle: body.displayTitle,
        clientIp,
        userAgent,
      }).catch(() => undefined);
    }

    if (typeof body.marketingConsent === 'boolean') {
      await updateMyPlatformConsents({
        sittoAccountId: result.account.sittoAccountId,
        updates: { product_communications: body.marketingConsent },
        clientIp,
        userAgent,
      }).catch(() => undefined);
    }

    const isHttps =
      req.headers.get('x-forwarded-proto') === 'https' ||
      req.nextUrl.protocol === 'https:';

    const res = NextResponse.json(
      {
        ok: true,
        account: result.account,
        companies: result.companies,
        teammates: result.teammates,
        sessionExpiresAt: result.sessionExpiresAt,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );

    res.cookies.set(SITTO_SESSION_COOKIE_NAME, result.sessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/',
      maxAge: 24 * 60 * 60,
    });

    return res;
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
