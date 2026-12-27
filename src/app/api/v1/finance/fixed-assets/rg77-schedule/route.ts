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
    const fyRaw = Number(req.nextUrl.searchParams.get('fiscalYear'));
    const fiscalYear =
      Number.isInteger(fyRaw) && fyRaw >= 2000 ? fyRaw : new Date().getUTCFullYear();
    const schedule = await getMod02FixedAssetsService().getRg77DepreciationSchedule(
      ctx,
      fiscalYear
    );
    return NextResponse.json(schedule, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'SEED_CLASSES' | 'SET_REVAL_COEFFICIENT';
      fiscalYear?: number;
      ipcCoefficient?: string | number;
      applyRevaluation?: boolean;
      legalResolution?: string;
    };
    const service = getMod02FixedAssetsService();
    if (body.action === 'SET_REVAL_COEFFICIENT') {
      const updated = await service.upsertRg77RevalCoefficient(ctx, {
        fiscalYear: Number(body.fiscalYear ?? new Date().getUTCFullYear()),
        ipcCoefficient: body.ipcCoefficient ?? '1.000000',
        applyRevaluation: Boolean(body.applyRevaluation),
        legalResolution: body.legalResolution,
      });
      return NextResponse.json(updated, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    const seeded = await service.seedParaguayFixedAssetClasses(ctx);
    return NextResponse.json(seeded, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
