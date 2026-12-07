import { NextRequest, NextResponse } from 'next/server';
import type { Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { SifenPgService } from './sifen-postgres.service';
import { SifenApiError } from './sifen-shared';

declare global {
  var __sittoSifenService: SifenPgService | undefined;
}

export function getSifenService(): SifenPgService {
  if (!globalThis.__sittoSifenService) {
    globalThis.__sittoSifenService = new SifenPgService();
  }
  return globalThis.__sittoSifenService;
}

export async function resolveSifenRequestContext(req: NextRequest): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  return { ctx };
}

export function sifenErrorResponse(err: unknown): NextResponse {
  if (err instanceof SifenApiError) {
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
