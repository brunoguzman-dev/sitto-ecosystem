import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import {
  getSittoIdOverview,
  upsertMyBillingProfile,
} from '@/iam/sitto-id-center-pg.service';
import type { BillingInputPayload } from '@/iam/sitto-id-domain';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const overview = await getSittoIdOverview({
      sittoAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, billing: overview.billing },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as Partial<BillingInputPayload>;
    const billing = await upsertMyBillingProfile({
      sittoAccountId: session.account.sittoAccountId,
      input: {
        taxpayerType: body.taxpayerType ?? 'NO_CONTRIBUYENTE',
        legalName: body.legalName ?? '',
        ruc: body.ruc,
        fiscalAddress: body.fiscalAddress,
        city: body.city,
        department: body.department,
        countryCode: body.countryCode,
        billingEmail: body.billingEmail,
        billingPhone: body.billingPhone,
        invoiceNotes: body.invoiceNotes,
      },
      clientIp,
      userAgent,
    });

    return NextResponse.json(
      { ok: true, billing },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
