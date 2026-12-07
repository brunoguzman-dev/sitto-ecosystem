import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';
import type { SvcSolutionStatus } from '@/modules/service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const status = (req.nextUrl.searchParams.get('status') as SvcSolutionStatus) || undefined;
    const solutions = await getMod13Service().listSolutions(ctx, { status });
    return NextResponse.json({ solutions }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const solution = await getMod13Service().createOrUpdateSolution(ctx, body);
    return NextResponse.json({ solution }, { status: 201 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const solution = await getMod13Service().createOrUpdateSolution(ctx, body);
    return NextResponse.json({ solution }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
