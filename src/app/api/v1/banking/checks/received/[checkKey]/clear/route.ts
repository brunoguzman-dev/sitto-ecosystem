import { NextRequest, NextResponse } from 'next/server';
import {
  getMod08Service,
  mod08ErrorResponse,
  resolveMod08RequestContext,
} from '@/modules/banking/mod08-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { checkKey: string } }
) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const checkKey = Number(params.checkKey);
    if (!Number.isInteger(checkKey) || checkKey <= 0) {
      return NextResponse.json(
        { error: 'Clave de cheque inválida.', code: 'BNK_INVALID_CHECK_KEY' },
        { status: 400 }
      );
    }
    const body = (await req.json().catch(() => ({}))) as { postingDate?: string };
    const postingDate =
      body.postingDate && /^\d{4}-\d{2}-\d{2}$/.test(body.postingDate)
        ? body.postingDate
        : new Date().toISOString().slice(0, 10);
    const res = await getMod08Service().clearPostdatedCheck(ctx, checkKey, {
      postingDate,
    });
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
