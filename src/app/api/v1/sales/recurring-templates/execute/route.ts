import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const executionDate =
      typeof body.executionDate === 'string' && body.executionDate
        ? body.executionDate
        : new Date().toISOString().slice(0, 10);
    const res = await getMod05Service().executeRecurringTemplates(ctx, executionDate);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
