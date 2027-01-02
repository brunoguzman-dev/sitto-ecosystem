import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx, viewerUserId } = await resolveMod03RequestContext(req);
    const url = new URL(req.url);
    const fromDate = url.searchParams.get('fromDate') ?? undefined;
    const toDate = url.searchParams.get('toDate') ?? undefined;
    const assignedUserIdRaw = url.searchParams.get('assignedUserId');
    const format = (url.searchParams.get('format')?.toUpperCase() ?? 'JSON') as 'JSON' | 'ICS';

    const data = await getMod03CrmService().getCalendarFeed(ctx, {
      fromDate,
      toDate,
      assignedUserId: assignedUserIdRaw ? Number(assignedUserIdRaw) : undefined,
      viewerUserId,
      format,
    });

    if (format === 'ICS' && data.icsText) {
      return new NextResponse(data.icsText, {
        status: 200,
        headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'attachment; filename="sitto-crm-calendar.ics"',
          'Cache-Control': 'no-store',
        },
      });
    }

    return NextResponse.json(data, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
