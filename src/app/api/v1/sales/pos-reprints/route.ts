import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.OPERATE' });
    const url = req.nextUrl;
    const page = Number(url.searchParams.get('page') ?? '1');
    const pageSize = Number(url.searchParams.get('pageSize') ?? '10');
    const invoiceQuery = url.searchParams.get('q') ?? url.searchParams.get('invoiceNumber') ?? '';

    const data = await getMod05Service().listPosInvoicesForReprint(ctx, {
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 10,
      invoiceQuery: invoiceQuery.trim() || null,
    });
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.OPERATE' });
    const body = (await req.json()) as {
      docEntry: number;
      paperFormat?: '80MM' | 'A4' | 'OFICIO';
      printedByUserId?: number;
      printedByName?: string | null;
    };
    const res = await getMod05Service().recordPosInvoiceReprint(ctx, {
      docEntry: Number(body.docEntry),
      paperFormat: body.paperFormat ?? '80MM',
      printedByUserId: body.printedByUserId,
      printedByName: body.printedByName,
    });
    return NextResponse.json(res, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
