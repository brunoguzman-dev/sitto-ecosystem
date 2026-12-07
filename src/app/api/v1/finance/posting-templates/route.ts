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
    const templates = await getMod02FinanceService().listPostingTemplates(ctx);
    return NextResponse.json({ templates }, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod02FinanceService>['createPostingTemplate']
    >[1];
    const created = await getMod02FinanceService().createPostingTemplate(ctx, body);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
