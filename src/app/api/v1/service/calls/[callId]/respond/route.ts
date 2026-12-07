import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { callId: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const call = await getMod13Service().recordFirstResponse(
      ctx,
      Number(params.callId),
      body.respondedAt
    );
    return NextResponse.json({ call }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
