import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  parsePositiveIntParam,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const url = new URL(req.url);
    const rawBpType = (url.searchParams.get('bpType') ?? 'ALL').trim().toUpperCase();
    const bpType: 'LEAD' | 'CUSTOMER' | 'ALL' =
      rawBpType === 'LEAD' || rawBpType === 'CUSTOMER' ? rawBpType : 'ALL';
    const salespersonId = parsePositiveIntParam(url.searchParams.get('salespersonId'), 'salespersonId');
    const search = url.searchParams.get('search') ?? undefined;
    const page = parsePositiveIntParam(url.searchParams.get('page'), 'page') ?? 1;
    const pageSize = parsePositiveIntParam(url.searchParams.get('pageSize'), 'pageSize') ?? 20;

    const result = await getMod03CrmService().listScopedBusinessPartnersPaged(ctx, {
      bpType,
      includeVendors: false,
      salespersonId,
      search,
      page,
      pageSize,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
