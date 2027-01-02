import { NextRequest, NextResponse } from 'next/server';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { getErpTenantModulesService } from '@/modules/administration/erp-tenant-modules-pg.service';
import {
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import { Mod01ApiError } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const modules = await getErpTenantModulesService().listCompanyModules(ctx);
    return NextResponse.json(
      { modules },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertErpPermissions(ctx, ['ADM.COMPANY.MANAGE']);
    const body = (await req.json().catch(() => ({}))) as {
      moduleCode?: string;
      isEnabled?: boolean;
    };
    if (typeof body.moduleCode !== 'string' || typeof body.isEnabled !== 'boolean') {
      throw new Mod01ApiError(
        422,
        'ADM_MODULE_PAYLOAD_INVALID',
        'Indicá moduleCode y isEnabled (boolean).'
      );
    }
    const modules = await getErpTenantModulesService().setCompanyModuleEnabled(
      ctx,
      body.moduleCode,
      body.isEnabled
    );
    return NextResponse.json({ modules }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
