import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.OPERATE' });
    const body = (await req.json()) as {
      operatorId?: number;
      operatorCode?: string;
      pin: string;
      sessionId?: number | null;
    };
    const operator = await getMod05Service().verifyPosOperatorPin(ctx, body);
    return NextResponse.json(
      { operator, operatorToken: operator.operatorToken ?? null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
