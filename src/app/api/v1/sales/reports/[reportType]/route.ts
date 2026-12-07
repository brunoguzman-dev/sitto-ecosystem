import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { reportType: string } }
) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const data = await getMod05Service().runSalesReport(
      ctx,
      params.reportType as
        | 'sales-analysis'
        | 'open-items'
        | 'backorder'
        | 'gross-profit'
        | 'sales-tax-book'
    );
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { reportType: string } }
) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const data = await getMod05Service().runSalesReport(
      ctx,
      params.reportType as
        | 'sales-analysis'
        | 'open-items'
        | 'backorder'
        | 'gross-profit'
        | 'sales-tax-book'
    );
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
