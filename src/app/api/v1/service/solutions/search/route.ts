import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';
import type { SvcSolutionStatus } from '@/modules/service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const solutions = await getMod13Service().searchSolutionsFullText(ctx, {
      q: sp.get('q') ?? '',
      status: (sp.get('status') as SvcSolutionStatus) || null,
      itemId: sp.get('itemId') ? Number(sp.get('itemId')) : null,
      limit: sp.get('limit') ? Number(sp.get('limit')) : undefined,
    });
    return NextResponse.json({ solutions }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
