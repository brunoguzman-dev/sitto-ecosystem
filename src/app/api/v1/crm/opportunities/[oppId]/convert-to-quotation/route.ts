import { NextRequest } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';
import { Mod03ApiError } from '@/modules/crm/mod03-shared';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ oppId: string }> }
) {
  try {
    const { oppId } = await params;
    const id = Number(oppId);
    if (!Number.isFinite(id) || id <= 0) {
      throw new Mod03ApiError(400, 'CRM_INVALID_OPP_ID', 'Identificador de oportunidad inválido.');
    }
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['convertOpportunityToQuotation']
    >[2];
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: `POST:/api/v1/crm/opportunities/${oppId}/convert-to-quotation`,
      payload: { oppId: id, ...body },
      execute: async () => {
        const result = await getMod03CrmService().convertOpportunityToQuotation(ctx, id, {
          ...body,
          postingDate: body?.postingDate ?? new Date().toISOString().slice(0, 10),
        });
        return { status: 201, body: result };
      },
    });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
