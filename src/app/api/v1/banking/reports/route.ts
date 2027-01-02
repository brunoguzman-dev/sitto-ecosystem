import { NextRequest, NextResponse } from 'next/server';
import { getMod08Service, mod08ErrorResponse, resolveMod08RequestContext } from '@/modules/banking/mod08-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const type = (req.nextUrl.searchParams.get('type') ?? 'cash-flow-forecast') as
      | 'cash-flow-forecast'
      | 'cash-flow-statement'
      | 'bank-reconciliation'
      | 'check-register';
    const securityLevel = Number(req.nextUrl.searchParams.get('securityLevel') ?? 5);
    const res = await getMod08Service().runBankingReport(ctx, type, { securityLevel });
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
