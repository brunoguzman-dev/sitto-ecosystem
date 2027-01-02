import { NextRequest } from 'next/server';
import {
  getMod02FixedAssetsService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod02FixedAssetsService>['executeDepreciationRun']
    >[1];
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: 'POST:/api/v1/finance/fixed-assets/depreciation-run',
      payload: body,
      execute: async () => {
        const result = await getMod02FixedAssetsService().executeDepreciationRun(ctx, body);
        return { status: 200, body: result };
      },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
