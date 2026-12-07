import { NextResponse } from 'next/server';
import { getSittoIamRuntime } from '@/iam/runtime';

export const dynamic = 'force-dynamic';

export async function GET() {
  const iam = getSittoIamRuntime();
  const jwks = await iam.getPublicJwks();
  return NextResponse.json(jwks, {
    status: 200,
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}
