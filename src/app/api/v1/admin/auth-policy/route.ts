import { NextRequest, NextResponse } from 'next/server';
import {
  getCompanyAuthPolicy,
  getMemberActorContext,
  updateCompanyAuthPolicy,
} from '@/modules/administration/erp-governance-pg.service';
import {
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const policy = await getCompanyAuthPolicy(ctx);
    return NextResponse.json(
      { policy },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const actor = await getMemberActorContext(ctx.companyId, ctx.userId);
    const body = (await req.json().catch(() => ({}))) as {
      requireMfaInErp?: boolean;
      allowedEmailDomains?: string[];
      ipAllowlist?: string[];
      erpSessionMaxHours?: number;
    };
    const policy = await updateCompanyAuthPolicy(ctx, actor, body);
    return NextResponse.json(
      { ok: true, policy },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
