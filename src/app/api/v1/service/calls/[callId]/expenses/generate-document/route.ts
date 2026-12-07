import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { callId: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const result = await getMod13Service().generateCallExpenseDocument(
      ctx,
      Number(params.callId),
      body
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
