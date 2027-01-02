import { NextRequest, NextResponse } from 'next/server';
import { getMod08Service, mod08ErrorResponse, resolveMod08RequestContext } from '@/modules/banking/mod08-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const { houseBankAccounts } = await getMod08Service().listSetup(ctx);
    return NextResponse.json({ houseBankAccounts }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const body = await req.json();
    const created = await getMod08Service().createHouseBankAccount(ctx, body);
    return NextResponse.json(created, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
