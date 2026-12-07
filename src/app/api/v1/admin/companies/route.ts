import { NextRequest, NextResponse } from 'next/server';
import {
  assertMod01Authenticated,
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import { Mod01ApiError } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const service = getMod01Service();
    const [companies, overview] = await Promise.all([
      service.listCompaniesUnscoped(),
      service.getOverviewSnapshot(ctx),
    ]);
    return NextResponse.json({ activeContext: ctx, companies, overview }, { status: 200 });
  } catch (err) {
    if (err instanceof Mod01ApiError && err.code === 'COMPANY_NOT_PROVISIONED') {
      return NextResponse.json(
        { activeContext: null, companies: [], overview: null },
        { status: 200 }
      );
    }
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await assertMod01Authenticated(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod01Service>['createCompany']
    >[0];
    const created = await getMod01Service().createCompany(body);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
