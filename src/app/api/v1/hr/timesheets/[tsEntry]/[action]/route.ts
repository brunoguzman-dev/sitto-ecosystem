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
  { params }: { params: { tsEntry: string; action: string } }
) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const action = params.action;
    if (action !== 'submit' && action !== 'approve' && action !== 'reject') {
      throw new Mod14ApiError(404, 'HR_UNKNOWN_ACTION', `Acción '${action}' inválida.`);
    }
    const body = await req.json().catch(() => ({}));
    const timesheet = await getMod14Service().transitionTimesheet(
      ctx,
      Number(params.tsEntry),
      action,
      {
        approverEmpId: body.approverEmpId ? Number(body.approverEmpId) : null,
        rejectionReason: body.rejectionReason ? String(body.rejectionReason) : null,
      }
    );
    return NextResponse.json({ timesheet }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
