import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx, actorOpts } = await resolveMod14RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const employees = await getMod14Service().listEmployees(
      ctx,
      {
        filter: sp.get('$filter') ?? sp.get('filter'),
        orderby: sp.get('$orderby') ?? sp.get('orderby'),
        top: sp.get('$top') ? Number(sp.get('$top')) : undefined,
        skip: sp.get('$skip') ? Number(sp.get('$skip')) : undefined,
      },
      actorOpts
    );
    return NextResponse.json({ employees, count: employees.length }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx, actorOpts } = await resolveMod14RequestContext(req);
    const body = await req.json();
    const employee = await getMod14Service().createOrUpdateEmployee(ctx, body, actorOpts);
    return NextResponse.json({ employee }, { status: 201 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx, actorOpts } = await resolveMod14RequestContext(req);
    const body = await req.json();
    const employee = await getMod14Service().createOrUpdateEmployee(ctx, body, actorOpts);
    return NextResponse.json({ employee }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
