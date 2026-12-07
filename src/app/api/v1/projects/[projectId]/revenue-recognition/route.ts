import { NextRequest, NextResponse } from 'next/server';
import {
  getMod15Service,
  mod15ErrorResponse,
  resolveMod15RequestContext,
} from '@/modules/projects/mod15-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const res = await getMod15Service().runRevenueRecognition(
      ctx,
      Number(params.projectId),
      body
    );
    return NextResponse.json(res, { status: body?.dryRun ? 200 : 201 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}
