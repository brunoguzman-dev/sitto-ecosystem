import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { objType: string; docEntry: string } }
) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const map = await getMod05Service().getRelationshipMap(
      ctx,
      Number(params.objType),
      Number(params.docEntry)
    );
    return NextResponse.json(map, { status: 200 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
