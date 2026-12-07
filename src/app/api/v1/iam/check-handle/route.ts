import { NextRequest, NextResponse } from 'next/server';
import { extractRequestMeta, iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const handle = req.nextUrl.searchParams.get('handle') ?? '';
    const { clientIp } = extractRequestMeta(req);
    const result = getSittoIamRuntime().checkHandleAvailability(handle, clientIp);
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return iamErrorResponse(err);
  }
}
