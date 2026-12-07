import { NextRequest, NextResponse } from 'next/server';
import {
  getMod12MrpService,
  mod12ErrorResponse,
  resolveMod12RequestContext,
} from '@/modules/mrp/mod12-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { scenarioId: string } }
) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const result = await getMod12MrpService().runScenario(
      ctx,
      Number(params.scenarioId),
      body
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
