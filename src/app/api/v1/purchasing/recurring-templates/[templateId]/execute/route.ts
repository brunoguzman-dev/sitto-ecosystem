import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { templateId: string } }
) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const res = await getMod06PurchasingService().executeRecurringTemplate(
      ctx,
      Number(params.templateId)
    );
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
