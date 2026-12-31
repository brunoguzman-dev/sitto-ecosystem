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
    assertErpPermissions(ctx, ['ADM.USERS.MANAGE', 'ADM.SECURITY.MANAGE']);
    const data = await getMod01Service().listAuthorizationsOverview(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertErpPermissions(ctx, ['ADM.USERS.MANAGE', 'ADM.SECURITY.MANAGE']);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.action === 'CREATE_GROUP') {
      const group = await service.createUserGroup(
        ctx,
        body.payload as Parameters<typeof service.createUserGroup>[1]
      );
      return NextResponse.json({ group }, { status: 201 });
    }

    if (body.action === 'ADD_GROUP_MEMBER') {
      await service.addUserToGroup(
        ctx,
        body.payload as Parameters<typeof service.addUserToGroup>[1]
      );
      return NextResponse.json({ assigned: true }, { status: 200 });
    }

    await service.assignUserPermission(
      ctx,
      body as Parameters<typeof service.assignUserPermission>[1]
    );
    return NextResponse.json({ updated: true }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
