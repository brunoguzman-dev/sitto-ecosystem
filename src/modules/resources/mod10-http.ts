import { NextRequest, NextResponse } from 'next/server';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod10ResourcesPgService } from './mod10-postgres.service';
import { Mod10ApiError } from './mod10-shared';

declare global {
  var __sittoMod10ResourcesService: Mod10ResourcesPgService | undefined;
}

export function getMod10ResourcesService(): Mod10ResourcesPgService {
  if (!globalThis.__sittoMod10ResourcesService) {
    globalThis.__sittoMod10ResourcesService = new Mod10ResourcesPgService();
  }
  return globalThis.__sittoMod10ResourcesService;
}

export async function resolveMod10RequestContext(req: NextRequest): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  return { ctx };
}

export function mod10ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod10ApiError) {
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
