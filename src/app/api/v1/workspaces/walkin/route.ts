import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { assertWorkspaceFeatureEnabled } from '@/lib/sitto-features';
import {
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  checkoutCafeWalkInVisit,
  listMyWalkInVisits,
  startCafeWalkInVisit,
} from '@/modules/workspaces/workspaces-reservations-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    assertWorkspaceFeatureEnabled('spaces');
    const session = await resolveDbSessionFromRequest(req);
    const visits = await listMyWalkInVisits({
      actorAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, visits },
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

    const action = String(body?.action ?? 'CHECK_IN').trim().toUpperCase();
    if (action === 'CHECK_IN') {
      const visit = await startCafeWalkInVisit({
        spaceIdOrCode: body?.spaceIdOrCode ?? body?.spaceId ?? body?.spaceCode,
        actorAccountId: session.account.sittoAccountId,
      });
      return NextResponse.json(
        { ok: true, visit },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'CHECK_OUT') {
      const visit = await checkoutCafeWalkInVisit({
        visitId: body?.visitId,
        actorAccountId: session.account.sittoAccountId,
        companies: session.companies,
        consumedRefPyg: body?.consumedRefPyg,
      });
      return NextResponse.json(
        { ok: true, visit },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    throw new WorkspacesPgError(
      422,
      'INVALID_WALKIN_ACTION',
      'Acción inválida. Use CHECK_IN o CHECK_OUT.'
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
