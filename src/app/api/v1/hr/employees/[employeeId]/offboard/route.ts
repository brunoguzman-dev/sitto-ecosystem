import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { employeeId: string } }
) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const body = await req.json();
    const empId = Number(params.employeeId);
    if (body?.action === 'anonymize') {
      const anonymized = await getMod14Service().anonymizeEmployee(ctx, empId);
      return NextResponse.json({ anonymized }, { status: 200 });
    }
    const result = await getMod14Service().offboardEmployee(ctx, empId, body);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
