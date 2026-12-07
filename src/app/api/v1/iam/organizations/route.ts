import { NextRequest, NextResponse } from 'next/server';
import {
  createDbOrganization,
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    return NextResponse.json(
      { ok: true, organizations: session.companies },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as {
      legalName?: string;
      companyCode?: string;
      taxId?: string;
      sectorPy?: string;
      teamName?: string;
    };
    const { clientIp } = extractIamRequestMeta(req);
    const organization = await createDbOrganization({
      actorAccountId: session.account.sittoAccountId,
      legalName: body.legalName ?? '',
      companyCode: body.companyCode,
      taxId: body.taxId,
      sectorPy: body.sectorPy,
      teamName: body.teamName,
      clientIp,
    });
    return NextResponse.json(
      { ok: true, organization },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
