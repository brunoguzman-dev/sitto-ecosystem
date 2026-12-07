import { NextRequest, NextResponse } from 'next/server';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod12MrpPgService } from './mod12-postgres.service';
import { Mod12ApiError } from './mod12-shared';

declare global {
  var __sittoMod12MrpService: Mod12MrpPgService | undefined;
}

export function getMod12MrpService(): Mod12MrpPgService {
  if (!globalThis.__sittoMod12MrpService) {
    globalThis.__sittoMod12MrpService = new Mod12MrpPgService();
  }
  return globalThis.__sittoMod12MrpService;
}

export async function resolveMod12RequestContext(req: NextRequest): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  return { ctx };
}

export function mod12ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod12ApiError) {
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
