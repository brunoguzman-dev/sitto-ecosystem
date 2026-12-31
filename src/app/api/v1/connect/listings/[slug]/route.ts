import { NextRequest, NextResponse } from 'next/server';
import { isLocalScreenshotDemoServer } from '@/lib/local-demo-screenshots';
import { getPublicConnectListingBySlug } from '@/modules/connect/connect-catalog-pg.service';
import { getDemoConnectListingBySlug } from '@/modules/connect/connect-demo-fixtures';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  try {
    const slug = decodeURIComponent(context.params.slug ?? '').trim();
    const demoParam = req.nextUrl.searchParams.get('demo');
    const isDemo = isLocalScreenshotDemoServer(demoParam);
    const listing = isDemo
      ? getDemoConnectListingBySlug(slug)
      : await getPublicConnectListingBySlug(slug);
    if (!listing) {
      return NextResponse.json(
        {
          ok: false,
          error: 'No encontramos una oferta publicada con ese identificador.',
          code: 'CONNECT_LISTING_NOT_FOUND',
        },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      { ok: true, listing },
      {
        status: 200,
        headers: {
          'Cache-Control': isDemo
            ? 'no-store'
            : 'public, s-maxage=60, stale-while-revalidate=300',
        },
      }
    );
  } catch (err) {
    return connectPgErrorResponse(err);
  }
}
