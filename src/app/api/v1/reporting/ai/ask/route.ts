import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const history = await getMod16ReportingService().listAiHistory(ctx, 25);
    return NextResponse.json({ history }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx, rights } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      sessionId?: string;
      prompt?: string;
    };
    const interaction = await getMod16ReportingService().askAiCopilot(ctx, {
      sessionId: body.sessionId,
      prompt: String(body.prompt ?? ''),
      rights,
    });
    return NextResponse.json({ interaction }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
