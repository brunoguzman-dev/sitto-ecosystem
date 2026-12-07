import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import { DEFAULT_SYSTEM_ALERTS } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const data = await getMod01Service().listAlertsAndMessages(ctx);
    return NextResponse.json(
      { ...data, systemCatalog: DEFAULT_SYSTEM_ALERTS },
      { status: 200 }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.action === 'DRY_RUN_SQL') {
      const preview = await service.executeAlertQueryReadOnly(
        ctx,
        String(body.querySql ?? '')
      );
      return NextResponse.json(preview, { status: 200 });
    }

    const result = await service.createAndEvaluateAlert(
      ctx,
      body as Parameters<typeof service.createAndEvaluateAlert>[1]
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
