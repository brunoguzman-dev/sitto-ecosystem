import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { assertWorkspaceFeatureEnabled } from '@/lib/sitto-features';
import {
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  markTopupWhatsappNotified,
  reviewTopupRequest,
} from '@/modules/workspaces/workspaces-wallet-pg.service';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { topupId: string } }
) {
  try {
    assertWorkspaceFeatureEnabled('wallet');
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const action = String(body?.action ?? '').trim().toUpperCase();
    if (action === 'NOTIFY_WHATSAPP') {
      const result = await markTopupWhatsappNotified({
        topupId: context.params.topupId,
        actorAccountId: session.account.sittoAccountId,
        companies: session.companies,
      });
      return NextResponse.json(
        { ok: true, ...result },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'APPROVE' || action === 'REJECT') {
      const result = await reviewTopupRequest({
        topupId: context.params.topupId,
        actorAccountId: session.account.sittoAccountId,
        companies: session.companies,
        decision: action,
        reviewNote: body?.reviewNote,
      });
      return NextResponse.json(
        { ok: true, ...result },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    throw new WorkspacesPgError(
      422,
      'INVALID_TOPUP_ACTION',
      'Acción inválida. Use NOTIFY_WHATSAPP, APPROVE o REJECT.'
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
