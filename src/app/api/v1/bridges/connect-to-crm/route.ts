import { NextRequest, NextResponse } from 'next/server';
import {
  IamPgServiceError,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import {
  buildCrmLeadPayloadFromConnectInquiry,
  findImportedOpportunityByAttribution,
  type ConnectInquiryBridgeItem,
} from '@/modules/bridges/ecosystem-bridges-domain';
import { getConnectActivityOverview } from '@/modules/connect/connect-activity-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import { Mod03ApiError } from '@/modules/crm/mod03-shared';

export const dynamic = 'force-dynamic';

function mapAllyItemsToInquiries(
  overview: Awaited<ReturnType<typeof getConnectActivityOverview>>,
  opportunities: Awaited<ReturnType<ReturnType<typeof getMod03CrmService>['listOpportunities']>>
): ConnectInquiryBridgeItem[] {
  return overview.allyItems.map((item) => {
    const existing = findImportedOpportunityByAttribution(
      opportunities,
      item.attributionCode
    );
    return {
      confirmationId: item.confirmationId,
      attributionCode: item.attributionCode,
      listingTitle: item.listingTitle,
      listingKind: item.listingKind,
      clientName: item.clientName,
      clientHandle: item.clientHandle || null,
      channel: 'SITTO_CONNECT',
      city: 'Asunción',
      contactedAt: item.clientConfirmedAt || item.expiresAt,
      status: item.status,
      alreadyImported: Boolean(existing),
      importedOppId: existing?.oppId ?? null,
    };
  });
}

export async function GET(req: NextRequest) {
  try {
    const [session, { ctx }] = await Promise.all([
      resolveDbSessionFromRequest(req),
      resolveMod03RequestContext(req),
    ]);

    const [activityOverview, opportunities] = await Promise.all([
      getConnectActivityOverview(session.account.sittoAccountId),
      getMod03CrmService().listOpportunities(ctx, { oppType: 'SALES' }),
    ]);

    const inquiries = mapAllyItemsToInquiries(activityOverview, opportunities);
    return NextResponse.json(
      { ok: true, inquiries },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    if (err instanceof Mod03ApiError) return mod03ErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const [session, { ctx }] = await Promise.all([
      resolveDbSessionFromRequest(req),
      resolveMod03RequestContext(req),
    ]);

    const body = (await req.json().catch(() => ({}))) as {
      confirmationId?: string;
      attributionCode?: string;
    };

    const [activityOverview, opportunities] = await Promise.all([
      getConnectActivityOverview(session.account.sittoAccountId),
      getMod03CrmService().listOpportunities(ctx, { oppType: 'SALES' }),
    ]);

    const inquiries = mapAllyItemsToInquiries(activityOverview, opportunities);
    const target = inquiries.find(
      (i) =>
        (body.confirmationId && i.confirmationId === body.confirmationId) ||
        (body.attributionCode &&
          i.attributionCode.toUpperCase() === body.attributionCode.trim().toUpperCase())
    );

    if (!target) {
      return NextResponse.json(
        {
          ok: false,
          code: 'CONNECT_INQUIRY_NOT_FOUND',
          detail: 'La consulta indicada no pertenece a tu bandeja de aliado en Sitto Connect.',
        },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const existing = findImportedOpportunityByAttribution(
      opportunities,
      target.attributionCode
    );
    if (existing) {
      return NextResponse.json(
        { ok: true, alreadyExisted: true, opportunity: existing },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const payload = buildCrmLeadPayloadFromConnectInquiry(target);
    const result = await getMod03CrmService().createQuickLead(ctx, payload);
    return NextResponse.json(
      { ok: true, alreadyExisted: false, ...result },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    if (err instanceof Mod03ApiError) return mod03ErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
