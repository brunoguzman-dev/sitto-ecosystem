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
    assertErpPermissions(ctx, ['ADM.SECURITY.MANAGE'], {
      requireOwnerAdmin: true,
    });
    const service = getMod01Service();
    const [registry, businessPartners] = await Promise.all([
      service.listPiiRegistry(ctx),
      service.listBusinessPartners(ctx),
    ]);
    return NextResponse.json({ ...registry, businessPartners }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertErpPermissions(ctx, ['ADM.SECURITY.MANAGE'], {
      requireOwnerAdmin: true,
    });
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.action === 'REGISTER_PII_POLICY') {
      await service.registerPiiPolicy(
        ctx,
        body.payload as Parameters<typeof service.registerPiiPolicy>[1]
      );
      return NextResponse.json({ registered: true }, { status: 201 });
    }

    const result = await service.anonymizeBusinessPartnerPii(ctx, {
      bpId: Number(body.bpId),
      clientIp: req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? '127.0.0.1',
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
