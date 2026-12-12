import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { assertWorkspaceFeatureEnabled } from '@/lib/sitto-features';
import {
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import { transferBetweenWallets } from '@/modules/workspaces/workspaces-wallet-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertWorkspaceFeatureEnabled('wallet');
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const headerKey = req.headers.get('idempotency-key') ?? undefined;
    const result = await transferBetweenWallets({
      sourceWalletId: body?.sourceWalletId,
      targetWalletId: body?.targetWalletId,
      targetHandle: body?.targetHandle,
      actorAccountId: session.account.sittoAccountId,
      companies: session.companies,
      amountPyg: body?.amountPyg,
      memo: body?.memo,
      idempotencyKey: body?.idempotencyKey ?? headerKey,
    });

    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
