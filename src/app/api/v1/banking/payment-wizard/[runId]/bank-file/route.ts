import { NextRequest, NextResponse } from 'next/server';
import { getMod08Service, mod08ErrorResponse, resolveMod08RequestContext } from '@/modules/banking/mod08-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const fmtRaw = (req.nextUrl.searchParams.get('format') ?? 'ISO20022').trim().toUpperCase();
    const format = fmtRaw === 'SIPAP_CSV' ? 'SIPAP_CSV' : 'ISO20022';
    const { filename, content, contentType } = await getMod08Service().getPaymentWizardBankFile(
      ctx,
      Number(params.runId),
      format
    );
    return new NextResponse(content, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
