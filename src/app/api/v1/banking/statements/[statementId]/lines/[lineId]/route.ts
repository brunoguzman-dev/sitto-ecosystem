import { NextRequest, NextResponse } from 'next/server';
import { getMod08Service, mod08ErrorResponse, resolveMod08RequestContext } from '@/modules/banking/mod08-http';

export async function PATCH(
  req: NextRequest,
  { params }: { params: { statementId: string; lineId: string } }
) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const body = await req.json();
    const res = await getMod08Service().patchBankStatementLine(
      ctx,
      Number(params.statementId),
      Number(params.lineId),
      body
    );
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
