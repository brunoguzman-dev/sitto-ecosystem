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
    const { pdf, doc } = await getSifenService().renderKudePdf(ctx, id);
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="KuDE_${doc.cdc44}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
