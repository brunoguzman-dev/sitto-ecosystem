import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
  type ZonaDto,
} from '@/iam/iam-postgres.service';
import { updateSittoIdProfileAndPreferences } from '@/iam/sitto-id-center-pg.service';
import type {
  SittoAccountProfiling,
  SittoAccountSegment,
  SittoNotificationPreferences,
  SittoOrgVisibilitySettings,
  SittoUiPreferences,
} from '@/iam/sitto-id-domain';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      handle?: string;
      fullName?: string;
      locale?: string;
      timezoneIana?: string;
      avatarUrl?: string | null;
      displayTitle?: string;
      avatarAccent?: string;
      coverStyle?: string;
      bio?: string;
      especialidad?: string;
      area?: string;
      equipoNombre?: string;
      zonaPreferida?: ZonaDto;
      horarioHabitual?: string;
      skills?: string[];
      phonePrivate?: string | null;
      privacySettings?: Partial<SittoOrgVisibilitySettings>;
      uiPreferences?: Partial<SittoUiPreferences>;
      notificationPreferences?: Partial<SittoNotificationPreferences>;
      accountSegment?: SittoAccountSegment;
      accountProfiling?: SittoAccountProfiling;
      confirmHandleChange?: boolean;
    };

    const profile = await updateSittoIdProfileAndPreferences({
      sittoAccountId: session.account.sittoAccountId,
      handle: body.handle,
      fullName: body.fullName,
      locale: body.locale,
      timezoneIana: body.timezoneIana,
      avatarUrl: body.avatarUrl,
      displayTitle: body.displayTitle,
      avatarAccent: body.avatarAccent,
      coverStyle: body.coverStyle,
      bio: body.bio,
      especialidad: body.especialidad,
      area: body.area,
      equipoNombre: body.equipoNombre,
      zonaPreferida: body.zonaPreferida,
      horarioHabitual: body.horarioHabitual,
      skills: body.skills,
      phonePrivate: body.phonePrivate,
      privacySettings: body.privacySettings,
      uiPreferences: body.uiPreferences,
      notificationPreferences: body.notificationPreferences,
      accountSegment: body.accountSegment,
      accountProfiling: body.accountProfiling,
      confirmHandleChange: body.confirmHandleChange,
      clientIp,
      userAgent,
    });

    return NextResponse.json(
      { ok: true, profile },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
