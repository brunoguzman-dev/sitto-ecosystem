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
    const ruc = req.nextUrl.searchParams.get('ruc') ?? '';
    const result = await getSifenService().queryRucFromDnit(ctx, ruc);
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
