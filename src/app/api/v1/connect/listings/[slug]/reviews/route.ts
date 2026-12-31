import { NextRequest, NextResponse } from 'next/server';
import { listPublicConnectListingReviews } from '@/modules/connect/connect-catalog-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  try {
    const sp = req.nextUrl.searchParams;
    const limitRaw = Number(sp.get('limit'));
    const offsetRaw = Number(sp.get('offset'));

    const data = await listPublicConnectListingReviews({
      slug: context.params.slug,
      limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 5,
      offset: Number.isFinite(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0,
    });

    return NextResponse.json(
      { ok: true, ...data },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
        },
      }
    );
  } catch (err) {
    return connectPgErrorResponse(err);
  }
}
