import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';
import type { SvcCardType, SvcEquipmentStatus } from '@/modules/service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const equipmentCards = await getMod13Service().listEquipmentCards(ctx, {
      cardType: (sp.get('cardType') as SvcCardType) || undefined,
      bpCode: sp.get('bpCode') || undefined,
      status: (sp.get('status') as SvcEquipmentStatus) || undefined,
    });
    return NextResponse.json({ equipmentCards }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const svc = getMod13Service();
    if (body.action === 'PROCESS_DOC') {
      const result = await svc.processSerializedDeliveryOrReturn(ctx, body);
      return NextResponse.json(result, { status: 201 });
    }
    if (body.action === 'TRANSFER_WARRANTY') {
      const result = await svc.transferWarrantyCoverage(ctx, body);
      return NextResponse.json(result, { status: 200 });
    }
    const equipmentCard = await svc.createOrUpdateEquipmentCard(ctx, body);
    return NextResponse.json({ equipmentCard }, { status: 201 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const equipmentCard = await getMod13Service().createOrUpdateEquipmentCard(ctx, body);
    return NextResponse.json({ equipmentCard }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
