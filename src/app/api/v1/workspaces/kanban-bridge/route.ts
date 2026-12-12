import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function goneResponse() {
  return NextResponse.json(
    {
      ok: false,
      code: 'ENDPOINT_DEPRECATED',
      error:
        'El puente legacy fue retirado. Utiliza /api/v1/workspaces/projects/[projectId]/boards y /tasks.',
    },
    { status: 410, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function GET() {
  return goneResponse();
}

export async function POST() {
  return goneResponse();
}
