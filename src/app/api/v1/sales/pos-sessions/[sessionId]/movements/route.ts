import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';
import { Mod05ApiError } from '@/modules/sales/mod05-shared';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const { sessionId } = await params;
    const id = Number(sessionId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Mod05ApiError(400, 'SLS_INVALID_POS_SESSION_ID', 'Identificador de sesión POS inválido.');
    }
    const { ctx } = await resolveMod05RequestContext(req);
    const operatorToken = req.headers.get('x-pos-operator-token');
    const report = await getMod05Service().getPosSessionXReport(ctx, id, operatorToken);
    return NextResponse.json(report, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const { sessionId } = await params;
    const id = Number(sessionId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Mod05ApiError(400, 'SLS_INVALID_POS_SESSION_ID', 'Identificador de sesión POS inválido.');
    }
    const { ctx } = await resolveMod05RequestContext(req);
    const operatorTokenHeader = req.headers.get('x-pos-operator-token');
    const body = (await req.json().catch(() => ({}))) as {
      movementType?: 'CASH_IN' | 'CASH_OUT';
      amountLc?: number | string;
      reason?: string;
      operatorToken?: string | null;
      supervisorOperatorId?: number;
      supervisorOperatorCode?: string;
      supervisorPin?: string;
    };
    const res = await getMod05Service().recordPosCashMovement(ctx, id, {
      movementType: body.movementType === 'CASH_IN' ? 'CASH_IN' : 'CASH_OUT',
      amountLc: body.amountLc ?? 0,
      reason: String(body.reason ?? ''),
      operatorToken: body.operatorToken ?? operatorTokenHeader,
      supervisorOperatorId: body.supervisorOperatorId,
      supervisorOperatorCode: body.supervisorOperatorCode,
      supervisorPin: body.supervisorPin,
    });
    return NextResponse.json(res, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
