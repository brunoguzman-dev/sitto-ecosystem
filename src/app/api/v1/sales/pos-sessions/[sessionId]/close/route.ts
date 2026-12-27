import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';
import type { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import { Mod05ApiError } from '@/modules/sales/mod05-shared';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const { sessionId } = await params;
    const id = Number(sessionId);
    if (!Number.isFinite(id) || id <= 0) {
      throw new Mod05ApiError(400, 'SLS_INVALID_POS_SESSION_ID', 'Identificador de sesión POS inválido.');
    }
    const { ctx } = await resolveMod05RequestContext(req);
    const operatorTokenHeader = req.headers.get('x-pos-operator-token');
    const body = (await req.json()) as Parameters<
      Mod05SalesPgService['closePosSession']
    >[2];
    const session = await getMod05Service().closePosSession(ctx, id, {
      ...body,
      operatorToken: body.operatorToken ?? operatorTokenHeader,
      enforceVarianceReason: body.enforceVarianceReason ?? true,
    });
    return NextResponse.json(
      { session, reconciliation: session.reconciliation ?? null },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
