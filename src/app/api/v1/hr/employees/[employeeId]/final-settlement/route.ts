import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';
import { Mod14ApiError, type PyFinalSettlementRequestInput } from '@/modules/hr/mod14-shared';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { employeeId: string } }
) {
  try {
    const { ctx, actorOpts } = await resolveMod14RequestContext(req);
    const employeeId = Number(params.employeeId);
    if (!Number.isFinite(employeeId) || employeeId <= 0) {
      throw new Mod14ApiError(400, 'HR_INVALID_EMPLOYEE_ID', 'Identificador de empleado inválido.');
    }
    const items = await getMod14Service().listEmployeeFinalSettlements(ctx, employeeId, actorOpts);
    return NextResponse.json(
      { items },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { employeeId: string } }
) {
  try {
    const { ctx, actorOpts } = await resolveMod14RequestContext(req);
    const employeeId = Number(params.employeeId);
    if (!Number.isFinite(employeeId) || employeeId <= 0) {
      throw new Mod14ApiError(400, 'HR_INVALID_EMPLOYEE_ID', 'Identificador de empleado inválido.');
    }
    const body = (await req.json().catch(() => null)) as PyFinalSettlementRequestInput | null;
    if (!body || !body.terminationDate || !body.terminationType) {
      throw new Mod14ApiError(
        400,
        'HR_INVALID_SETTLEMENT_INPUT',
        'Debe indicar terminationDate y terminationType.'
      );
    }
    const res = await getMod14Service().calculateAndSaveFinalSettlement(
      ctx,
      employeeId,
      body,
      actorOpts
    );
    return NextResponse.json(res, {
      status: body.dryRun ? 200 : 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
