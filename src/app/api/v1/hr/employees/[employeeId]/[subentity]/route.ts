import { NextRequest, NextResponse } from 'next/server';
import { Mod14ApiError, type HrEmployeeSubentityName } from '@/modules/hr/mod14-shared';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

const VALID_SUBENTITIES = new Set<string>([
  'absences',
  'education',
  'reviews',
  'prev-employment',
]);

export async function GET(
  req: NextRequest,
  { params }: { params: { employeeId: string; subentity: string } }
) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    if (!VALID_SUBENTITIES.has(params.subentity)) {
      throw new Mod14ApiError(
        404,
        'HR_UNKNOWN_SUBENTITY',
        `Subentidad '${params.subentity}' no existe.`
      );
    }
    if (params.employeeId === 'all' && params.subentity === 'absences') {
      const rows = await getMod14Service().listAbsences(ctx);
      return NextResponse.json({ rows }, { status: 200 });
    }
    const rows = await getMod14Service().listEmployeeSubentity(
      ctx,
      Number(params.employeeId),
      params.subentity as HrEmployeeSubentityName
    );
    return NextResponse.json({ rows }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { employeeId: string; subentity: string } }
) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    if (!VALID_SUBENTITIES.has(params.subentity)) {
      throw new Mod14ApiError(
        404,
        'HR_UNKNOWN_SUBENTITY',
        `Subentidad '${params.subentity}' no existe.`
      );
    }
    const body = await req.json();
    const item = await getMod14Service().createEmployeeSubentity(
      ctx,
      Number(params.employeeId),
      params.subentity as HrEmployeeSubentityName,
      body
    );
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
