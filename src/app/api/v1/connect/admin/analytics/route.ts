import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import { getAdminConnectAnalytics } from '@/modules/connect/connect-analytics-pg.service';
import type {
  ConnectCommissionModel,
  ConnectListingKind,
} from '@/modules/connect/connect-domain';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

const VALID_MODELS = new Set<ConnectCommissionModel>([
  'PERCENTAGE_PER_CLIENT',
  'FIXED_PER_CLIENT',
  'HYBRID_PER_CLIENT',
  'NONE',
]);

export async function GET(req: NextRequest) {
  try {
    await requireConnectLocalAdmin(req);
    const sp = req.nextUrl.searchParams;

    const daysParam = sp.get('days')?.trim().toLowerCase();
    const days =
      !daysParam || daysParam === 'all'
        ? null
        : Number.isFinite(Number(daysParam))
          ? Math.trunc(Number(daysParam))
          : 90;

    const kindRaw = sp.get('kind')?.trim().toUpperCase();
    const kind: ConnectListingKind | null =
      kindRaw === 'SERVICE' || kindRaw === 'SPACE' ? kindRaw : null;

    const allyId = sp.get('allyId')?.trim() || null;

    const modelRaw = sp.get('commissionModel')?.trim().toUpperCase();
    const commissionModel = VALID_MODELS.has(modelRaw as ConnectCommissionModel)
      ? (modelRaw as ConnectCommissionModel)
      : null;

    const usdRateRaw = Number(sp.get('usdRate'));
    const usdToPygRate =
      Number.isFinite(usdRateRaw) && usdRateRaw >= 1000 && usdRateRaw <= 50000
        ? Math.round(usdRateRaw)
        : undefined;

    const alliesLimitRaw = Number(sp.get('alliesLimit'));
    const alliesOffsetRaw = Number(sp.get('alliesOffset'));
    const listingsLimitRaw = Number(sp.get('listingsLimit'));
    const listingsOffsetRaw = Number(sp.get('listingsOffset'));

    const analytics = await getAdminConnectAnalytics({
      days,
      kind,
      allyId,
      commissionModel,
      usdToPygRate,
      alliesLimit:
        Number.isFinite(alliesLimitRaw) && alliesLimitRaw > 0
          ? alliesLimitRaw
          : 15,
      alliesOffset:
        Number.isFinite(alliesOffsetRaw) && alliesOffsetRaw >= 0
          ? alliesOffsetRaw
          : 0,
      listingsLimit:
        Number.isFinite(listingsLimitRaw) && listingsLimitRaw > 0
          ? listingsLimitRaw
          : 15,
      listingsOffset:
        Number.isFinite(listingsOffsetRaw) && listingsOffsetRaw >= 0
          ? listingsOffsetRaw
          : 0,
    });

    return NextResponse.json(
      { ok: true, analytics },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
