import { NextRequest, NextResponse } from 'next/server';
import type { PyDocTypeCode } from '@/lib/paraguay-catalog-2026';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import { Mod01ApiError } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertErpPermissions(ctx, [
      'ADM.TIMBRADOS.MANAGE',
      'SALES.DOCS.READ',
      'FIN.TAX_CLOSE.READ',
    ]);
    const sp = req.nextUrl.searchParams;
    const docTypeCode = (sp.get('docTypeCode') ?? '') as PyDocTypeCode | '';
    const activeOnly = sp.get('activeOnly') === 'true';
    const asOfDateIso = sp.get('asOf') ?? undefined;
    const items = await getMod01Service().listPyTimbrados(ctx, {
      docTypeCode: docTypeCode || undefined,
      activeOnly,
      asOfDateIso,
    });
    return NextResponse.json({ items }, { status: 200 });
  } catch (err) {
    if (err instanceof Mod01ApiError && err.code === 'COMPANY_NOT_PROVISIONED') {
      return NextResponse.json({ items: [], companyProvisioned: false }, { status: 200 });
    }
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertErpPermissions(ctx, ['ADM.TIMBRADOS.MANAGE']);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod01Service>['createPyTimbrado']
    >[1];
    const item = await getMod01Service().createPyTimbrado(ctx, body);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertErpPermissions(ctx, ['ADM.TIMBRADOS.MANAGE']);
    const body = (await req.json()) as {
      timbradoId?: number;
      isActive?: boolean;
      validTo?: string;
      numberTo?: number;
      cscId?: string | null;
      isContingency?: boolean;
    };
    const timbradoId = Number(body.timbradoId);
    if (!Number.isInteger(timbradoId) || timbradoId <= 0) {
      throw new Mod01ApiError(422, 'ADM_INVALID_TIMBRADO_ID', 'timbradoId válido requerido.');
    }
    const item = await getMod01Service().updatePyTimbrado(ctx, timbradoId, {
      isActive: body.isActive,
      validTo: body.validTo,
      numberTo: body.numberTo,
      cscId: body.cscId,
      isContingency: body.isContingency,
    });
    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
