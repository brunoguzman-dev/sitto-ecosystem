import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';
import type { SvcContractStatus } from '@/modules/service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const contracts = await getMod13Service().listContracts(ctx, {
      status: (sp.get('status') as SvcContractStatus) || undefined,
      bpCode: sp.get('bpCode') || undefined,
    });
    return NextResponse.json({ contracts }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const contract = await getMod13Service().createOrUpdateContract(ctx, body);
    return NextResponse.json({ contract }, { status: 201 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const contract = await getMod13Service().createOrUpdateContract(ctx, body);
    return NextResponse.json({ contract }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
