import { NextRequest, NextResponse } from 'next/server';
import {
  getSifenService,
  resolveSifenRequestContext,
  sifenErrorResponse,
} from '@/modules/sifen/sifen-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    const limitParam = req.nextUrl.searchParams.get('limit');
    const items = await getSifenService().listInboxDocuments(
      ctx,
      limitParam ? Number(limitParam) : 50
    );
    return NextResponse.json(
      { items },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    const body = (await req.json()) as {
      action?: 'IMPORT_XML' | 'REGISTER_EVENT';
      xmlRaw?: string;
      syncToRg90?: boolean;
      creditIvaAllocation?: 'DIRECT_TAXABLE' | 'DIRECT_EXEMPT' | 'PROPORTIONAL';
      linkedPurDocEntry?: number | null;
      inboxDocId?: number;
      eventType?: 'NOTIFICACION_RECEPCION' | 'CONFORMIDAD' | 'DISCONFORMIDAD' | 'DESCONOCIMIENTO';
      reason?: string;
    };

    if (body.action === 'REGISTER_EVENT') {
      const res = await getSifenService().registerReceptorEventOnInbox(ctx, {
        inboxDocId: Number(body.inboxDocId),
        eventType: body.eventType ?? 'CONFORMIDAD',
        reason: body.reason ?? '',
      });
      return NextResponse.json(res, { status: 201, headers: { 'Cache-Control': 'no-store' } });
    }

    const inboxDoc = await getSifenService().importSupplierDeXml(ctx, {
      xmlRaw: body.xmlRaw ?? '',
      syncToRg90: body.syncToRg90,
      creditIvaAllocation: body.creditIvaAllocation,
      linkedPurDocEntry: body.linkedPurDocEntry,
    });
    return NextResponse.json({ inboxDoc }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
