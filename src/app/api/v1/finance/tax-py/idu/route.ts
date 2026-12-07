import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02PyTaxService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as {
      distributionDate: string;
      grossDividendLc: string | number;
      beneficiaryType: 'RESIDENT' | 'FOREIGN';
      beneficiaryName: string;
      beneficiaryTaxId: string;
      certificateNumber: string;
      postJournalEntry?: boolean;
    };
    const result = await getMod02PyTaxService().computeIduDistribution(ctx, body);
    return NextResponse.json(result, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
