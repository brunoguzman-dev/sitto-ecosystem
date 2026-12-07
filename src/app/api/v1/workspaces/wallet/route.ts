import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import {
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  ensureProjectWallet,
  getWalletDashboard,
} from '@/modules/workspaces/workspaces-wallet-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const dashboard = await getWalletDashboard({
      sittoAccountId: session.account.sittoAccountId,
      handle: session.account.handle,
      companies: session.companies,
    });
    return NextResponse.json(
      { ok: true, dashboard },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    if (body?.action !== 'ENSURE_PROJECT_WALLET') {
      throw new WorkspacesPgError(
        422,
        'UNSUPPORTED_ACTION',
        'Acción no soportada. Use ENSURE_PROJECT_WALLET.'
      );
    }

    const wallet = await ensureProjectWallet({
      projectId: body?.projectId,
      actorAccountId: session.account.sittoAccountId,
      companies: session.companies,
    });

    return NextResponse.json(
      { ok: true, wallet },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
