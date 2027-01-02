import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  parseIsoDateParam,
  parsePositiveIntParam,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx, viewerUserId } = await resolveMod03RequestContext(req);
    const url = new URL(req.url);
    const fromDate = parseIsoDateParam(url.searchParams.get('fromDate'), 'fromDate');
    const toDate = parseIsoDateParam(url.searchParams.get('toDate'), 'toDate');
    const assignedUserId = parsePositiveIntParam(url.searchParams.get('assignedUserId'), 'assignedUserId');
    const format = (url.searchParams.get('format')?.toUpperCase() ?? 'JSON') as 'JSON' | 'ICS';

    const data = await getMod03CrmService().getCalendarFeed(ctx, {
      fromDate,
      toDate,
      assignedUserId,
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
