import { NextRequest, NextResponse } from 'next/server';
import {
  getSifenService,
  resolveSifenRequestContext,
  sifenErrorResponse,
} from '@/modules/sifen/sifen-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';
import type { SifenPgService } from '@/modules/sifen/sifen-postgres.service';
import type { SifenDocStatus, SifenDocTypeCode } from '@/modules/sifen/sifen-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    const docTypeCode = req.nextUrl.searchParams.get('docTypeCode') as SifenDocTypeCode | null;
    const status = req.nextUrl.searchParams.get('status') as SifenDocStatus | null;
    const svc = getSifenService();
    const [items, summary] = await Promise.all([
      svc.listDocuments(ctx, {
        ...(docTypeCode ? { docTypeCode } : {}),
        ...(status ? { status } : {}),
      }),
      svc.getMonitorSummary(ctx),
    ]);
    return NextResponse.json(
      { items, summary },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    const body = (await req.json()) as Parameters<SifenPgService['emitDeFromErpDocument']>[1];
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: 'POST:/api/v1/sifen/documents',
      payload: body,
      execute: async () => {
        const item = await getSifenService().emitDeFromErpDocument(ctx, body);
        return { status: 201, body: { item } };
      },
    });
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
