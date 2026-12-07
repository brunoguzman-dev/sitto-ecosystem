import { NextRequest, NextResponse } from 'next/server';
import {
  getMod08Service,
  mod08ErrorResponse,
  resolveMod08RequestContext,
} from '@/modules/banking/mod08-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const result = await getMod08Service().seedParaguayBanksCatalog(ctx);
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
