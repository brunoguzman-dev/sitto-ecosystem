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
    const data = await getMod15Service().getEligibleBillingItems(
      ctx,
      Number(params.projectId)
    );
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}
