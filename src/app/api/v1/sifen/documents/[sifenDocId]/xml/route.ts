import { NextRequest, NextResponse } from 'next/server';
import {
  getSifenService,
  resolveSifenRequestContext,
  sifenErrorResponse,
} from '@/modules/sifen/sifen-http';
import { SifenApiError } from '@/modules/sifen/sifen-shared';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sifenDocId: string }> }
) {
  try {
    const { sifenDocId } = await params;
    const id = Number(sifenDocId);
    if (!Number.isFinite(id) || id <= 0) {
      throw new SifenApiError(400, 'SIFEN_INVALID_DOC_ID', 'Identificador de DE inválido.');
    }
    const { ctx } = await resolveSifenRequestContext(req);
    const doc = await getSifenService().getDocument(ctx, id);
    const xml = doc.xmlSigned ?? doc.xmlUnsigned ?? '';
    return new NextResponse(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="DE_${doc.cdc44}.xml"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
