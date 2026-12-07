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
    const project = await getMod15Service().recalculateProject(
      ctx,
      Number(params.projectId)
    );
    return NextResponse.json({ project }, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}
