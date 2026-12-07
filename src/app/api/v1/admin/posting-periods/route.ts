import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import type { PeriodStatus } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const periods = await getMod01Service().listPostingPeriods(ctx);
    return NextResponse.json({ periods }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.action === 'VALIDATE_POSTING') {
      const period = await service.validatePostingPeriod(ctx, {
        postingDate: String(body.postingDate),
        objType: Number(body.objType),
        actorUserId: body.actorUserId ? Number(body.actorUserId) : undefined,
      });
      return NextResponse.json({ allowed: true, period }, { status: 200 });
    }

    const period = await service.createPostingPeriod(
      ctx,
      body as Parameters<typeof service.createPostingPeriod>[1]
    );
    return NextResponse.json({ period }, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as { periodId: number; periodStatus: PeriodStatus };
    const period = await getMod01Service().updatePeriodStatus(
      ctx,
      Number(body.periodId),
      body.periodStatus
    );
    return NextResponse.json({ period }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
