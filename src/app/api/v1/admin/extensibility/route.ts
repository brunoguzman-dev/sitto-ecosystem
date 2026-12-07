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
    const data = await getMod01Service().listExtensibilityRegistry(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.kind === 'FORMATTED_SEARCH') {
      const fms = await service.createFormattedSearch(
        ctx,
        body.payload as Parameters<typeof service.createFormattedSearch>[1]
      );
      return NextResponse.json({ created: fms }, { status: 201 });
    }

    const udf = await service.createUdfDefinition(
      ctx,
      (body.payload ?? body) as Parameters<typeof service.createUdfDefinition>[1]
    );
    return NextResponse.json({ created: udf }, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
