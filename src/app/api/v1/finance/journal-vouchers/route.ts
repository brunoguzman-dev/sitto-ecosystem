import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const batches = await getMod02FinanceService().listVoucherBatches(ctx);
    return NextResponse.json({ batches }, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod02FinanceService>['createJournalVoucherBatch']
    >[1];
    const batch = await getMod02FinanceService().createJournalVoucherBatch(ctx, body);
    return NextResponse.json(batch, { status: 201 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as { voucherEntryId: number; postingDate: string };
    await getMod02FinanceService().updateVoucherEntryDate(
      ctx,
      Number(body.voucherEntryId),
      body.postingDate
    );
    return NextResponse.json({ updated: true }, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
