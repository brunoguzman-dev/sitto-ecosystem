import { NextRequest, NextResponse } from 'next/server';
import {
  getMod12MrpService,
  mod12ErrorResponse,
  resolveMod12RequestContext,
} from '@/modules/mrp/mod12-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { type: string } }
) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const runIdParam = req.nextUrl.searchParams.get('runId');
    const data = await getMod12MrpService().getReport(ctx, params.type, {
      runId: runIdParam ? Number(runIdParam) : null,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { type: string } }
) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const runIdParam = req.nextUrl.searchParams.get('runId');
    const data = await getMod12MrpService().getReport(ctx, params.type, {
      runId: body.runId ? Number(body.runId) : runIdParam ? Number(runIdParam) : null,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
