import { NextRequest, NextResponse } from 'next/server';
import { listPublicConnectListings } from '@/modules/connect/connect-catalog-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

function parseOptionalNumber(raw: string | null): number | null {
  if (!raw || !raw.trim()) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const limitRaw = parseOptionalNumber(sp.get('limit'));
    const offsetRaw = parseOptionalNumber(sp.get('offset'));

    const catalog = await listPublicConnectListings({
      kind: sp.get('kind'),
      nature: sp.get('nature'),
      category: sp.get('category'),
      coverageMode: sp.get('coverageMode'),
      popularOnly: sp.get('popularOnly') === 'true' || sp.get('popularOnly') === '1',
      minPrice: parseOptionalNumber(sp.get('minPrice')),
      maxPrice: parseOptionalNumber(sp.get('maxPrice')),
      currency: sp.get('currency'),
      city: sp.get('city'),
      search: sp.get('search'),
      sort: sp.get('sort'),
      limit: limitRaw !== null ? Math.trunc(limitRaw) : undefined,
      offset: offsetRaw !== null ? Math.trunc(offsetRaw) : undefined,
    });

    return NextResponse.json(
      { ok: true, ...catalog },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return connectPgErrorResponse(err);
  }
}
