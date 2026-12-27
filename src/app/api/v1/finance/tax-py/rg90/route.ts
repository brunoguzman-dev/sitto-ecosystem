import { NextRequest, NextResponse } from 'next/server';
import type { PyRg90EntryInput } from '@/modules/finance/mod02-py-tax.service';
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
    const year = Number(req.nextUrl.searchParams.get('year') ?? now.getUTCFullYear());
    const month = Number(req.nextUrl.searchParams.get('month') ?? now.getUTCMonth() + 1);
    const bookRaw = (req.nextUrl.searchParams.get('bookType') ?? 'ALL').toUpperCase();
    const formatRaw = (req.nextUrl.searchParams.get('format') ?? 'JSON').toUpperCase();
    const format =
      formatRaw === 'CSV' || formatRaw === 'TSV' || formatRaw === 'MARANGATU_TXT'
        ? formatRaw
        : 'JSON';
    const bookType =
      bookRaw === 'VENTAS' ||
      bookRaw === 'COMPRAS' ||
      bookRaw === 'INGRESOS' ||
      bookRaw === 'EGRESOS'
        ? bookRaw
        : 'ALL';

    const exported = await getMod02PyTaxService().exportRg90(ctx, {
      year,
      month,
      bookType,
      format,
    });

    if (
      req.nextUrl.searchParams.get('download') === '1' ||
      format === 'CSV' ||
      format === 'TSV' ||
      format === 'MARANGATU_TXT'
    ) {
      return new NextResponse(exported.content, {
        status: 200,
        headers: {
          'Content-Type': exported.contentType,
          'Content-Disposition': `attachment; filename="${exported.filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return NextResponse.json(exported, {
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
    const body = (await req.json()) as
      | { action: 'SYNC'; year: number; month: number }
      | ({ action?: 'REGISTER' } & PyRg90EntryInput);

    const svc = getMod02PyTaxService();
    if ('action' in body && body.action === 'SYNC') {
      const synced = await svc.syncRg90FromOperations(ctx, {
        year: Number(body.year),
        month: Number(body.month),
      });
      return NextResponse.json(synced, { status: 200, headers: { 'Cache-Control': 'no-store' } });
    }

    const created = await svc.registerRg90Entry(ctx, body as PyRg90EntryInput);
    return NextResponse.json(created, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
