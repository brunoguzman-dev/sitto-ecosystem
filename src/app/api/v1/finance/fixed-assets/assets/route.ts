import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FixedAssetsService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const overview = await getMod02FixedAssetsService().getFixedAssetsOverview(ctx);
    return NextResponse.json(overview, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod02FixedAssetsService>['createFixedAsset']
    >[1];
    const created = await getMod02FixedAssetsService().createFixedAsset(ctx, body);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
