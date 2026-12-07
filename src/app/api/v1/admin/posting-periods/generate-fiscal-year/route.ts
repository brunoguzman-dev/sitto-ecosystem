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
    const body = (await req.json()) as {
      fiscalYear: number;
      subperiodType: 'YEAR' | 'QUARTER' | 'MONTH';
      periodIndId?: number;
    };
    const periods = await getMod01Service().generateFiscalYear(ctx, body);
    return NextResponse.json({ periods }, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
