import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { batchId: string } }
) {
  try {
    const { ctx, actorOpts } = await resolveMod14RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const res = await getMod14Service().generatePayrollBankFile(
      ctx,
      Number(params.batchId),
      {
        debtorAccount: body.debtorAccount ? String(body.debtorAccount) : undefined,
        executionDate: body.executionDate ? String(body.executionDate) : undefined,
        clientIp: actorOpts.clientIp,
      }
    );
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
