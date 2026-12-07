import { NextRequest, NextResponse } from 'next/server';
import {
  getMod15Service,
  mod15ErrorResponse,
  resolveMod15RequestContext,
} from '@/modules/projects/mod15-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const cutoff = req.nextUrl.searchParams.get('cutoffDate') ?? undefined;
    const summary = await getMod15Service().getProjectSummary(
      ctx,
      Number(params.projectId),
      cutoff
    );
    return NextResponse.json(summary, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}
