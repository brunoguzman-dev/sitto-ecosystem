import { NextRequest, NextResponse } from 'next/server';
import {
  getMod12MrpService,
  mod12ErrorResponse,
  resolveMod12RequestContext,
} from '@/modules/mrp/mod12-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json();
    const res = await getMod12MrpService().convertRecommendations(
      ctx,
      Number(params.runId),
      body
    );
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
