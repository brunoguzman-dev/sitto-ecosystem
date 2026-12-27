import { NextRequest, NextResponse } from 'next/server';
import {
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import { getMod01CompanyReadiness } from '@/modules/administration/mod01-readiness.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const readiness = await getMod01CompanyReadiness(ctx);
    return NextResponse.json(readiness, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
