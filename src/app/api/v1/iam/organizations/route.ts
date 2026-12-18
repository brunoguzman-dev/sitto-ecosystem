import { NextRequest, NextResponse } from 'next/server';
import {
  createDbOrganization,
  deleteDbOrganization,
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
  updateDbOrganization,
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
      brandColor?: string | null;
      logoUrl?: string | null;
    };
    const { clientIp } = extractIamRequestMeta(req);
    const organization = await createDbOrganization({
      actorAccountId: session.account.sittoAccountId,
      legalName: body.legalName ?? '',
      companyCode: body.companyCode,
      taxId: body.taxId,
      sectorPy: body.sectorPy,
      teamName: body.teamName,
      brandColor: body.brandColor,
      logoUrl: body.logoUrl,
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

export async function PATCH(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as {
      orgId?: string;
      legalName?: string;
      orgSlug?: string;
      organizationSize?: string;
      timezoneIana?: string;
      sectorPy?: string;
      taxId?: string | null;
      logoUrl?: string | null;
      brandColor?: string | null;
    };
    const { clientIp } = extractIamRequestMeta(req);
    const organization = await updateDbOrganization({
      actorAccountId: session.account.sittoAccountId,
      orgId: body.orgId ?? '',
      legalName: body.legalName,
      orgSlug: body.orgSlug,
      organizationSize: body.organizationSize,
      timezoneIana: body.timezoneIana,
      sectorPy: body.sectorPy,
      taxId: body.taxId,
      logoUrl: body.logoUrl,
      brandColor: body.brandColor,
      clientIp,
    });
    return NextResponse.json(
      { ok: true, organization },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}


export async function DELETE(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as {
      orgId?: string;
      confirmName?: string;
    };
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const result = await deleteDbOrganization({
      actorAccountId: session.account.sittoAccountId,
      orgId: body.orgId ?? '',
      confirmName: body.confirmName ?? '',
      clientIp,
      userAgent,
    });
    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
