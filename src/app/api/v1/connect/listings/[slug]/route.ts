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
    const listing = isLocalScreenshotDemoServer(demoParam)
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
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return connectPgErrorResponse(err);
  }
}
