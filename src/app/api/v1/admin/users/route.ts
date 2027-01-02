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
    assertErpPermissions(ctx, ['ADM.USERS.MANAGE', 'ADM.COMPANY.MANAGE']);
    const service = getMod01Service();
    const [users, branches] = await Promise.all([
      service.listUsers(ctx),
      service.listBranches(ctx),
    ]);
    return NextResponse.json({ users, branches }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST() {
  return NextResponse.json(
    {
      error: 'El alta legacy de usuarios fue deshabilitada. Usá /api/v1/admin/members con Sitto ID y RBAC 1 a 1.',
      code: 'LEGACY_USER_ENDPOINT_DEPRECATED',
    },
    { status: 410 }
  );
}

export async function PATCH() {
  return NextResponse.json(
    {
      error: 'La mutación legacy de usuarios fue deshabilitada. Usá /api/v1/admin/members con Sitto ID y RBAC 1 a 1.',
      code: 'LEGACY_USER_ENDPOINT_DEPRECATED',
    },
    { status: 410 }
  );
}
