import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  getMyFullProfile,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
  updateMyProfile,
  type IamProfilePrivacySettings,
  type ZonaDto,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const profile = await getMyFullProfile(session.account.sittoAccountId);
    return NextResponse.json(
      { ok: true, profile },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      fullName?: string;
      avatarUrl?: string | null;
      bio?: string;
      especialidad?: string;
      area?: string;
      equipoNombre?: string;
      zonaPreferida?: ZonaDto;
      horarioHabitual?: string;
      skills?: string[];
      phonePrivate?: string | null;
      privacySettings?: Partial<IamProfilePrivacySettings>;
    };

    const profile = await updateMyProfile({
      sittoAccountId: session.account.sittoAccountId,
      fullName: body.fullName,
      avatarUrl: body.avatarUrl,
      bio: body.bio,
      especialidad: body.especialidad,
      area: body.area,
      equipoNombre: body.equipoNombre,
      zonaPreferida: body.zonaPreferida,
      horarioHabitual: body.horarioHabitual,
      skills: body.skills,
      phonePrivate: body.phonePrivate,
      privacySettings: body.privacySettings,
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
