import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02PyTaxService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const now = new Date();
    const yearRaw = Number(req.nextUrl.searchParams.get('year'));
    const monthRaw = Number(req.nextUrl.searchParams.get('month'));
    const year = Number.isInteger(yearRaw) && yearRaw >= 2000 ? yearRaw : now.getUTCFullYear();
    const month =
      Number.isInteger(monthRaw) && monthRaw >= 1 && monthRaw <= 12
        ? monthRaw
        : now.getUTCMonth() + 1;

    const overview = await getMod02PyTaxService().getTaxOverviewAndCalendar(ctx, year, month);
    return NextResponse.json(overview, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
