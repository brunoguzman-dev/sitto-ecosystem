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
    const yearRaw = req.nextUrl.searchParams.get('year');
    const monthRaw = req.nextUrl.searchParams.get('month');
    const taxType = req.nextUrl.searchParams.get('taxType') ?? undefined;
    const certificates = await getMod02PyTaxService().listWhtCertificates(ctx, {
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
