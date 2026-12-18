import { NextRequest, NextResponse } from 'next/server';
import {
  applyPersistentSessionCookies,
  type CompanyRoleDto,
  type ZonaDto,
  dbRegisterAccount,
  extractIamRequestMeta,
  iamPgErrorResponse,
} from '@/iam/iam-postgres.service';
import type { SittoAccountProfiling, SittoAccountSegment } from '@/iam/sitto-id-domain';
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
      brandColor?: string | null;
      inviteToken?: string;
      avatarAccent?: string;
      avatarUrl?: string | null;
      displayTitle?: string;
      marketingConsent?: boolean;
      accountSegment?: SittoAccountSegment;
      accountProfiling?: SittoAccountProfiling;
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
      brandColor: body.brandColor,
      inviteToken: body.inviteToken,
      accountSegment: body.accountSegment,
      accountProfiling: body.accountProfiling,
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

    const res = NextResponse.json(
      {
        ok: true,
        account: result.account,
        companies: result.companies,
        teammates: result.teammates,
        sessionExpiresAt: result.sessionExpiresAt,
      },
      { status: 201 }
    );

    applyPersistentSessionCookies(res, req, {
      sessionToken: result.sessionToken,
      refreshToken: result.refreshToken,
    });

    return res;
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
