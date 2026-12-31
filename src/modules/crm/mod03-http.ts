import { NextRequest, NextResponse } from 'next/server';
import { isDirectPgTestBypassAllowed } from '@/lib/demo-mode';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { getMod02Pool, type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod03CrmPgService } from './mod03-postgres.service';
import { Mod03ApiError } from './mod03-shared';

declare global {
  var __sittoMod03CrmService: Mod03CrmPgService | undefined;
}

export function getMod03CrmService(): Mod03CrmPgService {
  if (!globalThis.__sittoMod03CrmService) {
    globalThis.__sittoMod03CrmService = new Mod03CrmPgService(getMod02Pool());
  }
  return globalThis.__sittoMod03CrmService;
}

export async function resolveMod03RequestContext(req: NextRequest): Promise<{
  ctx: Mod02Context;
  viewerUserId: number;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  assertErpPermissions(ctx, ['CRM.ACCESS']);
  let viewerUserId = ctx.userId;
  if (isDirectPgTestBypassAllowed()) {
    const viewerHdr = req.headers.get('x-viewer-user-id') ?? req.headers.get('x-user-id');
    if (viewerHdr && Number.isFinite(Number(viewerHdr))) {
      viewerUserId = Number(viewerHdr);
    }
  }
  return { ctx, viewerUserId };
}

export function mod03ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod03ApiError) {
    return NextResponse.json(
      {
        type: `https://erp.sitto.local/errors/${err.code}`,
        title: err.name,
        status: err.statusCode,
        code: err.code,
        detail: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  return mod02ErrorResponse(err);
}
