import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.OPERATE' });
    const operatorToken = req.headers.get('x-pos-operator-token');
    const [bootstrap, mod01Company] = await Promise.all([
      getMod05Service().getPosBootstrap(ctx, operatorToken),
      resolveMod01ContextFromRequest(req, { requiredPermissions: ['POS.OPERATE'] })
        .then((m1Ctx) => getMod01Service().getCompanyWithSettings(m1Ctx))
        .catch(() => null),
    ]);

    return NextResponse.json(
      {
        ...bootstrap,
        company: mod01Company?.company ?? null,
        rbac: {
          roleCode: ctx.roleCode ?? 'OWNER_ADMIN',
          effectivePermissions: ctx.effectivePermissions ?? [],
          allowedPosRegisters: ctx.allowedPosRegisters ?? null,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
