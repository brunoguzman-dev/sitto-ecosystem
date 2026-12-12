import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { assertWorkspaceFeatureEnabled } from '@/lib/sitto-features';
import {
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  cancelSpaceReservation,
  getReservationDetail,
} from '@/modules/workspaces/workspaces-reservations-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { reservationId: string } }
) {
  try {
    assertWorkspaceFeatureEnabled('spaces');
    const session = await resolveDbSessionFromRequest(req);
    const reservation = await getReservationDetail({
      reservationId: context.params.reservationId,
      actorAccountId: session.account.sittoAccountId,
      companies: session.companies,
    });
    return NextResponse.json(
      { ok: true, reservation },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: { reservationId: string } }
) {
  try {
    assertWorkspaceFeatureEnabled('spaces');
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const action = String(body?.action ?? '').trim().toUpperCase();
    if (action !== 'CANCEL') {
      throw new WorkspacesPgError(
        422,
        'UNSUPPORTED_ACTION',
        'Acción no soportada. Use CANCEL.'
      );
    }

    const reservation = await cancelSpaceReservation({
      reservationId: context.params.reservationId,
      actorAccountId: session.account.sittoAccountId,
      companies: session.companies,
      reason: body?.reason,
    });

    return NextResponse.json(
      { ok: true, reservation },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
