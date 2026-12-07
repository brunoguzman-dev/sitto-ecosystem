import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const rules = await getMod01Service().listGlDeterminationRules(ctx);
    return NextResponse.json({ rules }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod01Service>['upsertGlDeterminationRule']
    >[1];
    const rule = await getMod01Service().upsertGlDeterminationRule(ctx, body);
    return NextResponse.json({ rule }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
