import { NextRequest, NextResponse } from 'next/server';
import type { PyWhtCertificateInput } from '@/modules/finance/mod02-py-tax.service';
import {
  getMod02PyTaxService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const formatRaw = (req.nextUrl.searchParams.get('format') ?? '').toUpperCase();
    const yearRaw = req.nextUrl.searchParams.get('year');
    const monthRaw = req.nextUrl.searchParams.get('month');
    const taxType = req.nextUrl.searchParams.get('taxType') ?? undefined;
    const svc = getMod02PyTaxService();

    if (formatRaw === 'TESAKA_JSON' || formatRaw === 'TESAKA_CSV') {
      const now = new Date();
      const year = Number(yearRaw ?? now.getUTCFullYear());
      const month = Number(monthRaw ?? now.getUTCMonth() + 1);
      const markExported = req.nextUrl.searchParams.get('markExported') === '1';
      const exported = await svc.exportTesakaWithholdings(ctx, {
        year,
        month,
        format: formatRaw === 'TESAKA_CSV' ? 'CSV' : 'JSON',
        markExported,
      });
      if (formatRaw === 'TESAKA_CSV' || req.nextUrl.searchParams.get('download') === '1') {
        return new NextResponse(exported.content, {
          status: 200,
          headers: {
            'Content-Type': exported.contentType,
            'Content-Disposition': `attachment; filename="${exported.filename}"`,
            'Cache-Control': 'no-store',
          },
        });
      }
      return NextResponse.json(exported, { status: 200, headers: { 'Cache-Control': 'no-store' } });
    }

    const certificates = await svc.listWhtCertificates(ctx, {
      year: yearRaw ? Number(yearRaw) : undefined,
      month: monthRaw ? Number(monthRaw) : undefined,
      taxType,
    });
    return NextResponse.json({ certificates }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as PyWhtCertificateInput;
    const created = await getMod02PyTaxService().createWhtCertificate(ctx, body);
    return NextResponse.json(created, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as { whtCertId: number; action: 'CANCEL' };
    const updated = await getMod02PyTaxService().cancelWhtCertificate(ctx, Number(body.whtCertId));
    return NextResponse.json(updated, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
