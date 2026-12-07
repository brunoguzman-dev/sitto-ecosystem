import { NextRequest, NextResponse } from 'next/server';
import {
  getMod15Service,
  mod15ErrorResponse,
  resolveMod15RequestContext,
} from '@/modules/projects/mod15-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { projectId: string; stageId: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const issues = await getMod15Service().listOpenIssues(
      ctx,
      Number(params.projectId),
      Number(params.stageId)
    );
    return NextResponse.json({ issues }, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string; stageId: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const body = await req.json();
    const issue = await getMod15Service().upsertOpenIssue(
      ctx,
      Number(params.projectId),
      Number(params.stageId),
      body
    );
    return NextResponse.json({ issue }, { status: 201 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { projectId: string; stageId: string } }
) {
  return POST(req, { params });
}
