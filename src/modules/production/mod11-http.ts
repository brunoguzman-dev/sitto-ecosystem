import { NextRequest, NextResponse } from 'next/server';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod11ProductionPgService } from './mod11-postgres.service';
import { Mod11ApiError } from './mod11-shared';

declare global {
  var __sittoMod11ProductionService: Mod11ProductionPgService | undefined;
}

export function getMod11ProductionService(): Mod11ProductionPgService {
  if (!globalThis.__sittoMod11ProductionService) {
    globalThis.__sittoMod11ProductionService = new Mod11ProductionPgService();
  }
  return globalThis.__sittoMod11ProductionService;
}

export async function resolveMod11RequestContext(req: NextRequest): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  return { ctx };
}

export function mod11ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod11ApiError) {
    return NextResponse.json(
      {
        type: `https://erp.sitto.local/errors/${err.code}`,
        title: err.name,
        status: err.statusCode,
        code: err.code,
        detail: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      { status: err.statusCode }
    );
  }
  return mod02ErrorResponse(err);
}
