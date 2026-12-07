import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FixedAssetsService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod02ApiError } from '@/modules/finance/mod02-shared';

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

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ kind: string }> }
) {
  try {
    const { kind } = await params;
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const fa = getMod02FixedAssetsService();

    if (kind === 'areas') {
      return NextResponse.json(
        await fa.upsertDepreciationArea(ctx, body as Parameters<typeof fa.upsertDepreciationArea>[1]),
        { status: 201 }
      );
    }
    if (kind === 'dep-types') {
      return NextResponse.json(
        await fa.upsertDepreciationType(ctx, body as Parameters<typeof fa.upsertDepreciationType>[1]),
        { status: 201 }
      );
    }
    if (kind === 'acct-det') {
      return NextResponse.json(
        await fa.upsertAccountDetermination(ctx, body as Parameters<typeof fa.upsertAccountDetermination>[1]),
        { status: 201 }
      );
    }
    if (kind === 'classes') {
      return NextResponse.json(
        await fa.createAssetClass(ctx, body as Parameters<typeof fa.createAssetClass>[1]),
        { status: 201 }
      );
    }
    throw new Mod02ApiError(400, 'FIN_VALIDATION_ERROR', `Tipo de setup AF desconocido: ${kind}`);
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
