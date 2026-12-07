import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';
import { Mod14ApiError, type GeneratePyPayrollInput } from '@/modules/hr/mod14-shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx, actorOpts } = await resolveMod14RequestContext(req);
    const body = (await req.json().catch(() => null)) as GeneratePyPayrollInput | null;
    if (!body || !body.periodYear || !body.periodMonth) {
      throw new Mod14ApiError(
        400,
        'HR_INVALID_PY_PAYROLL_INPUT',
        'Debe especificar periodYear, periodMonth y payrollType.'
      );
    }
    const res = await getMod14Service().generatePy2026PayrollBatch(
      ctx,
      {
        ...body,
        payrollType: body.payrollType === 'BONUS_AGUINALDO' ? 'BONUS_AGUINALDO' : 'REGULAR',
      },
      actorOpts
    );
    return NextResponse.json(res, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
