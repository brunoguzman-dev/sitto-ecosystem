import { NextRequest, NextResponse } from 'next/server';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertErpPermissions(ctx, ['ADM.COMPANY.MANAGE', 'ERP.DASHBOARD.VIEW']);
    const data = await getMod01Service().getCompanyWithSettings(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

async function handlePatchOrPut(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertErpPermissions(ctx, ['ADM.COMPANY.MANAGE']);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.target === 'COMPANY_DETAILS') {
      const company = await service.updateCompanyDetails(
        ctx,
        body.payload as Parameters<typeof service.updateCompanyDetails>[1]
      );
      return NextResponse.json({ company }, { status: 200 });
    }

    const settingsPayload = (body.payload ?? body) as Parameters<
      typeof service.updateCompanySettings
    >[1];
    const settings = await service.updateCompanySettings(ctx, settingsPayload);
    return NextResponse.json({ settings }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  return handlePatchOrPut(req);
}

export async function PUT(req: NextRequest) {
  return handlePatchOrPut(req);
}
