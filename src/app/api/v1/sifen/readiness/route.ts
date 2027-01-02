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
    const readiness = await getSifenService().getHomologationReadiness(ctx);
    return NextResponse.json(
      { readiness },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
