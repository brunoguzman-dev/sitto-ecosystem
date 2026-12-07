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
    const matrix = await service.listDataOwnershipMatrix(ctx);
    const previewUserId = req.nextUrl.searchParams.get('actorUserId');
    const previewObjType = req.nextUrl.searchParams.get('objType');
    const previewBranchId = req.nextUrl.searchParams.get('branchId');
    const documents = previewUserId
      ? await service.getAccessibleDocuments(ctx, {
          actorUserId: Number(previewUserId),
          objType: previewObjType ? Number(previewObjType) : 17,
          requestedBranchId: previewBranchId ? Number(previewBranchId) : undefined,
        })
      : [];
    return NextResponse.json({ matrix, documents }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as {
      rules: Parameters<
        ReturnType<typeof getMod01Service>['setDataOwnershipMatrix']
      >[1];
    };
    await getMod01Service().setDataOwnershipMatrix(ctx, body.rules);
    return NextResponse.json({ updated: true }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
