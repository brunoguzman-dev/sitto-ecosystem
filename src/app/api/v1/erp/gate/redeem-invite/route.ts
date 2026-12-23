import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      ok: false,
      code: 'INVITE_TOKENS_DEPRECATED',
      error:
        'El canje por tokens de invitación fue deshabilitado. Tu administrador debe habilitarte directamente por @handle desde el panel ERP.',
    },
    { status: 410, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      code: 'INVITE_TOKENS_DEPRECATED',
      error:
        'El canje por tokens de invitación fue deshabilitado. Tu administrador debe habilitarte directamente por @handle desde el panel ERP.',
    },
    { status: 410, headers: { 'Cache-Control': 'no-store' } }
  );
}
