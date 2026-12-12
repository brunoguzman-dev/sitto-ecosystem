import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { assertWorkspaceFeatureEnabled } from '@/lib/sitto-features';
import {
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  checkInReservationAttendee,
  checkOutReservationAttendee,
} from '@/modules/workspaces/workspaces-reservations-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertWorkspaceFeatureEnabled('spaces');
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const action = String(body?.action ?? '').trim().toUpperCase();
    if (action === 'CHECK_IN') {
      const reservation = await checkInReservationAttendee({
        passCode: body?.passCode ?? body?.qrPayload,
        pin: body?.pin,
        actorAccountId: session.account.sittoAccountId,
        companies: session.companies,
      });
      return NextResponse.json(
        { ok: true, reservation },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'CHECK_OUT') {
      const reservation = await checkOutReservationAttendee({
        passCode: body?.passCode ?? body?.qrPayload,
        attendeeId: body?.attendeeId,
        actorAccountId: session.account.sittoAccountId,
        companies: session.companies,
      });
      return NextResponse.json(
        { ok: true, reservation },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    throw new WorkspacesPgError(
      422,
      'INVALID_CHECKIN_ACTION',
      'Acción inválida. Use CHECK_IN o CHECK_OUT.'
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
