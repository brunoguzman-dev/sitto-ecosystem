import { NextRequest, NextResponse } from 'next/server';
import { Mod14ApiError } from '@/modules/hr/mod14-shared';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { absenceId: string } }
) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const body = await req.json();
    const decision = String(body.decision ?? '').toUpperCase();
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      throw new Mod14ApiError(400, 'HR_INVALID_DECISION', "Decision debe ser 'APPROVE' o 'REJECT'.");
    }
    const res = await getMod14Service().decideAbsence(
      ctx,
      Number(params.absenceId),
      decision,
      body.approverEmpId ? Number(body.approverEmpId) : null
    );
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
