import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { FIN_DRAWERS } from '@/modules/finance/mod02-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const accounts = await getMod02FinanceService().listChartOfAccountsTree(ctx);
    const drawers = FIN_DRAWERS.map((d) => ({
      ...d,
      accounts: accounts.filter((a) => a.drawerCode === d.code),
    }));
    return NextResponse.json({ drawers, accounts }, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
