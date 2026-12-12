import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import {
  getSittoIdOverview,
  submitMyKycVerification,
} from '@/iam/sitto-id-center-pg.service';
import type { SittoDocumentType, SittoKycLevel } from '@/iam/sitto-id-domain';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const overview = await getSittoIdOverview({
      sittoAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, kyc: overview.kyc },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      documentType?: SittoDocumentType;
      documentNumber?: string;
      issuingCountry?: string;
      fullLegalName?: string;
      birthOrIncorporationDate?: string | null;
      requestedLevel?: SittoKycLevel;
    };

    const kyc = await submitMyKycVerification({
      sittoAccountId: session.account.sittoAccountId,
      documentType: body.documentType ?? 'CI_PY',
      documentNumber: body.documentNumber ?? '',
      issuingCountry: body.issuingCountry,
      fullLegalName: body.fullLegalName ?? '',
      birthOrIncorporationDate: body.birthOrIncorporationDate,
      requestedLevel: body.requestedLevel,
      clientIp,
      userAgent,
    });

    return NextResponse.json(
      { ok: true, kyc },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
