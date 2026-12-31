import { NextRequest, NextResponse } from 'next/server';
import {
  createQuickLeadBodySchema,
  parseWithSchema,
  validationErrorResponse,
} from '@/lib/sitto-validation';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { CrmQuickLeadInput } from '@/modules/crm/crm-standalone-domain';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const data = await getMod03CrmService().listLeads(ctx);
    return NextResponse.json(data, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const rawBody = await req.json().catch(() => null);
    const parsed = parseWithSchema(createQuickLeadBodySchema, rawBody);
    if (!parsed.ok) {
      return validationErrorResponse(parsed.error);
    }
    const contactOrCompanyName = (
      parsed.data.contactOrCompanyName ??
      parsed.data.fullName ??
      ''
    ).trim();
    const body: CrmQuickLeadInput = {
      ...parsed.data,
      contactOrCompanyName,
    };
    const result = await getMod03CrmService().createQuickLead(ctx, body);
    return NextResponse.json(result, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
