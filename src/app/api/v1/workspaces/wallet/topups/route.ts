import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { assertWorkspaceFeatureEnabled } from '@/lib/sitto-features';
import {
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import { createTopupRequest } from '@/modules/workspaces/workspaces-wallet-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertWorkspaceFeatureEnabled('wallet');
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const result = await createTopupRequest({
      walletId: body?.walletId,
      actorAccountId: session.account.sittoAccountId,
      handle: session.account.handle,
      companies: session.companies,
      amountPyg: body?.amountPyg,
      bankReference: body?.bankReference,
      receiptUrl: body?.receiptUrl ?? null,
    });

    return NextResponse.json(
      { ok: true, ...result },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
