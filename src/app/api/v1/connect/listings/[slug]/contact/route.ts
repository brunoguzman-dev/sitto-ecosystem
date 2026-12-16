import { NextRequest, NextResponse } from 'next/server';
import {
  IamPgServiceError,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { registerContactAndRevealChannels } from '@/modules/connect/connect-catalog-pg.service';
import type { ConnectContactChannel } from '@/modules/connect/connect-domain';
import { ConnectPgError, connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as {
      channel?: string;
    };

    const rawChannel = String(body.channel ?? '')
      .trim()
      .toUpperCase();
    if (rawChannel !== 'WHATSAPP' && rawChannel !== 'EMAIL') {
      throw new ConnectPgError(
        400,
        'INVALID_CONTACT_CHANNEL',
        'Indicá un canal de contacto válido (WHATSAPP o EMAIL).'
      );
    }

    const slug = decodeURIComponent(context.params.slug ?? '').trim();
    const contact = await registerContactAndRevealChannels({
      slug,
      clientAccountId: session.account.sittoAccountId,
      clientName: session.account.fullName || session.account.handle,
      clientHandle: session.account.handle,
      channel: rawChannel as ConnectContactChannel,
    });

    return NextResponse.json(
      { ok: true, contact },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) {
      return iamPgErrorResponse(err);
    }
    return connectPgErrorResponse(err);
  }
}
