import { NextRequest, NextResponse } from 'next/server';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import {
  getSifenService,
  resolveSifenRequestContext,
  sifenErrorResponse,
} from '@/modules/sifen/sifen-http';
import type { SifenPgService } from '@/modules/sifen/sifen-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    assertErpPermissions(ctx, [
      'ADM.TIMBRADOS.MANAGE',
      'ADM.COMPANY.MANAGE',
      'FIN.TAX_CLOSE.READ',
    ]);
    const config = await getSifenService().getConfig(ctx);
    return NextResponse.json(
      { config },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    assertErpPermissions(ctx, ['ADM.TIMBRADOS.MANAGE', 'ADM.SECURITY.MANAGE']);
    const body = (await req.json()) as Parameters<SifenPgService['upsertConfig']>[1];
    const config = await getSifenService().upsertConfig(ctx, body);
    return NextResponse.json(
      { config },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    assertErpPermissions(ctx, ['ADM.TIMBRADOS.MANAGE', 'ADM.SECURITY.MANAGE']);
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      idCsc?: string;
      csc?: string;
      p12Base64?: string;
      p12Passphrase?: string;
      certPem?: string;
      keyPem?: string;
    };
    const config =
      body.p12Base64 || (body.certPem && body.keyPem)
        ? await getSifenService().upsertConfig(ctx, body)
        : await getSifenService().provisionOfflineTestCertificate(ctx, {
            idCsc: body.idCsc,
            csc: body.csc,
          });
    return NextResponse.json(
      { config },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
