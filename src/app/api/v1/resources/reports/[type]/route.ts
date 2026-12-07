import { NextRequest, NextResponse } from 'next/server';
import {
  getMod10ResourcesService,
  mod10ErrorResponse,
  resolveMod10RequestContext,
} from '@/modules/resources/mod10-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { type: string } }
) {
  try {
    const { ctx } = await resolveMod10RequestContext(req);
    const data = await getMod10ResourcesService().getReport(ctx, params.type);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod10ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { type: string } }
) {
  return GET(req, { params });
}
