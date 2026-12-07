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
    const stages = await getMod15Service().listStages(ctx, Number(params.projectId));
    return NextResponse.json({ stages }, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const body = await req.json();
    if (body?.action === 'add-dependency') {
      const dep = await getMod15Service().addStageDependency(
        ctx,
        Number(params.projectId),
        body
      );
      return NextResponse.json({ dependency: dep }, { status: 201 });
    }
    const stage = await getMod15Service().upsertStage(
      ctx,
      Number(params.projectId),
      body
    );
    return NextResponse.json({ stage }, { status: 201 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  return POST(req, { params });
}
