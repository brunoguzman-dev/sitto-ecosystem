import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const rootEmployeeId = sp.get('rootEmployeeId') ? Number(sp.get('rootEmployeeId')) : null;
    const orgChart = await getMod14Service().getOrgChart(ctx, rootEmployeeId);

    const viewerEmpId = sp.get('viewerEmpId') ? Number(sp.get('viewerEmpId')) : null;
    const ownerEmpId = sp.get('ownerEmpId') ? Number(sp.get('ownerEmpId')) : null;
    const ownershipResolution =
      viewerEmpId && ownerEmpId
        ? await getMod14Service().resolveDataOwnershipRelation(ctx, viewerEmpId, ownerEmpId)
        : null;

    return NextResponse.json({ ...orgChart, ownershipResolution }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
