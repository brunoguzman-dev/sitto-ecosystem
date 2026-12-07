import { NextRequest, NextResponse } from 'next/server';
import { getSittoIamRuntime } from '@/iam/runtime';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const iam = getSittoIamRuntime();
  const origin = req.nextUrl.origin || 'https://iam.sitto.app';
  return NextResponse.json(iam.getOpenIdConfiguration(origin), {
    status: 200,
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}
