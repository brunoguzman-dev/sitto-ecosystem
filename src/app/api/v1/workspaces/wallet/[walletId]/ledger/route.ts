import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { workspacesPgErrorResponse } from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  getWalletLedger,
  type LedgerEntryType,
} from '@/modules/workspaces/workspaces-wallet-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { walletId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const sp = req.nextUrl.searchParams;
    const entryType = (sp.get('entryType') || undefined) as
      | LedgerEntryType
      | undefined;
    const limitParam = sp.get('limit');
    const limit = limitParam ? Number(limitParam) : undefined;

    const result = await getWalletLedger({
      walletId: context.params.walletId,
      actorAccountId: session.account.sittoAccountId,
      companies: session.companies,
      entryType,
      limit,
    });

    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
