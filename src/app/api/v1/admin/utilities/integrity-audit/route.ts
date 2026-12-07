import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as { action?: string };
    const service = getMod01Service();

    if (body.action === 'EXPORT_QUICKCOPY') {
      const bundle = await service.exportQuickCopyBundle(ctx);
      return NextResponse.json({ bundle }, { status: 200 });
    }

    const report = await service.runIntegrityAudit(ctx);
    return NextResponse.json(report, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
