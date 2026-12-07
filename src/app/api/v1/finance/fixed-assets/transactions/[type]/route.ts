import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FixedAssetsService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod02ApiError } from '@/modules/finance/mod02-shared';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ type: string }> }
) {
  try {
    const { type } = await params;
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const fa = getMod02FixedAssetsService();
    const norm = type.trim().toUpperCase().replace(/-/g, '_');

    if (norm === 'CAPITALIZATION') {
      return NextResponse.json(
        await fa.capitalizeFixedAsset(ctx, body as Parameters<typeof fa.capitalizeFixedAsset>[1]),
        { status: 201 }
      );
    }
    if (norm === 'CAPITALIZATION_CREDIT_MEMO') {
      return NextResponse.json(
        await fa.postCapitalizationCreditMemo(
          ctx,
          body as Parameters<typeof fa.postCapitalizationCreditMemo>[1]
        ),
        { status: 201 }
      );
    }
    if (norm === 'RETIREMENT_SALES' || norm === 'RETIREMENT_SCRAPPING' || norm === 'RETIREMENT') {
      const retireType =
        norm === 'RETIREMENT_SCRAPPING'
          ? 'RETIREMENT_SCRAPPING'
          : (String(body.retireType ?? 'RETIREMENT_SALES') as 'RETIREMENT_SALES' | 'RETIREMENT_SCRAPPING');
      return NextResponse.json(
        await fa.retireFixedAsset(ctx, {
          ...(body as Omit<Parameters<typeof fa.retireFixedAsset>[1], 'retireType'>),
          retireType,
        }),
        { status: 201 }
      );
    }
    if (norm === 'TRANSFER_CLASS' || norm === 'TRANSFER') {
      return NextResponse.json(
        await fa.transferAssetClass(ctx, body as Parameters<typeof fa.transferAssetClass>[1]),
        { status: 201 }
      );
    }
    if (norm === 'REVALUATION') {
      return NextResponse.json(
        await fa.revaluateFixedAsset(ctx, body as Parameters<typeof fa.revaluateFixedAsset>[1]),
        { status: 201 }
      );
    }
    if (
      norm === 'MANUAL_DEPRECIATION' ||
      norm === 'UNPLANNED_DEPRECIATION' ||
      norm === 'SPECIAL_DEPRECIATION' ||
      norm === 'APPRECIATION'
    ) {
      return NextResponse.json(
        await fa.postManualDepreciationOrWriteUp(ctx, {
          ...(body as Omit<Parameters<typeof fa.postManualDepreciationOrWriteUp>[1], 'transType'>),
          transType: norm,
        }),
        { status: 201 }
      );
    }
    throw new Mod02ApiError(400, 'FIN_VALIDATION_ERROR', `Transacción AF no soportada: ${type}`);
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
