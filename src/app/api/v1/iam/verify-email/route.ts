import { NextRequest, NextResponse } from 'next/server';
import { iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { token?: string };
    const result = await getSittoIamRuntime().verifyEmail(body.token ?? '');
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return iamErrorResponse(err);
  }
}
