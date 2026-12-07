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
    const branches = await getMod01Service().listBranches(ctx);
    return NextResponse.json({ branches }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.action === 'ACTIVATE_MULTI_BRANCH_LATE') {
      const result = await service.activateMultiBranchLate(
        ctx,
        typeof body.mainBranchName === 'string' ? body.mainBranchName : undefined
      );
      return NextResponse.json(result, { status: 200 });
    }

    const branch = await service.createBranch(
      ctx,
      body as Parameters<typeof service.createBranch>[1]
    );
    return NextResponse.json({ branch }, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
