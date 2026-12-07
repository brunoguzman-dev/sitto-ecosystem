import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { employeeId: string } }
) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const yearParam = req.nextUrl.searchParams.get('year');
    const balance = await getMod14Service().getVacationBalance(
      ctx,
      Number(params.employeeId),
      yearParam ? Number(yearParam) : undefined
    );
    return NextResponse.json({ balance }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
