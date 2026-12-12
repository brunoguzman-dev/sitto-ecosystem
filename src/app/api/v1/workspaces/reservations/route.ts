import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { assertWorkspaceFeatureEnabled } from '@/lib/sitto-features';
import {
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  createSpaceReservation,
  listMyReservations,
} from '@/modules/workspaces/workspaces-reservations-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    assertWorkspaceFeatureEnabled('spaces');
    const session = await resolveDbSessionFromRequest(req);
    const reservations = await listMyReservations({
      actorAccountId: session.account.sittoAccountId,
      companies: session.companies,
    });
    return NextResponse.json(
      { ok: true, reservations },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertWorkspaceFeatureEnabled('spaces');
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const result = await createSpaceReservation({
      spaceIdOrCode: body?.spaceIdOrCode ?? body?.spaceId ?? body?.spaceCode,
      rateId: body?.rateId,
      rateType: body?.rateType,
      walletId: body?.walletId,
      projectId: body?.projectId ?? null,
      scheduledDate: body?.scheduledDate,
      startTime: body?.startTime,
      endTime: body?.endTime,
      seatsCount: body?.seatsCount,
      attendees: body?.attendees,
      notes: body?.notes,
      actorAccountId: session.account.sittoAccountId,
      companies: session.companies,
    });

    return NextResponse.json(
      { ok: true, ...result },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
