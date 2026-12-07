import { NextRequest, NextResponse } from 'next/server';
import {
  getMod12MrpService,
  mod12ErrorResponse,
  resolveMod12RequestContext,
} from '@/modules/mrp/mod12-http';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: { recommendationId: string } }
) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json();
    const recommendation = await getMod12MrpService().updateRecommendation(
      ctx,
      Number(params.recommendationId),
      body
    );
    return NextResponse.json({ recommendation }, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
