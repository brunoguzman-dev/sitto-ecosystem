import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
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

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod01Service>['createUser']
    >[1];
    const user = await getMod01Service().createUser(ctx, body);
    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as {
      userId: number;
      isSuperuser?: boolean;
      isActive?: boolean;
      isLocked?: boolean;
    };
    const user = await getMod01Service().updateUserPrivileges(
      ctx,
      Number(body.userId),
      {
        isSuperuser: body.isSuperuser,
        isActive: body.isActive,
        isLocked: body.isLocked,
      }
    );
    return NextResponse.json({ user }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
