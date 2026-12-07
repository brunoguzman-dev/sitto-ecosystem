import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const empParam = req.nextUrl.searchParams.get('employeeId');
    const timesheets = await getMod14Service().listTimesheets(
      ctx,
      empParam ? Number(empParam) : undefined
    );
    return NextResponse.json({ timesheets }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const body = await req.json();
    const res = await getMod14Service().createOrUpdateTimesheet(ctx, body);
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const body = await req.json();
    const res = await getMod14Service().createOrUpdateTimesheet(ctx, body);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
