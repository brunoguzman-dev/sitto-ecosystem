import { NextRequest, NextResponse } from 'next/server';
import {
  IamPgServiceError,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { registerContactAndRevealChannels } from '@/modules/connect/connect-catalog-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import {
  connectContactBodySchema,
  parseConnectValidatedBody,
} from '@/modules/connect/connect-schemas';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await parseConnectValidatedBody(req, connectContactBodySchema);

    const slug = decodeURIComponent(context.params.slug ?? '').trim();
    const contact = await registerContactAndRevealChannels({
      slug,
      clientAccountId: session.account.sittoAccountId,
      clientName: session.account.fullName || session.account.handle,
      clientHandle: session.account.handle,
      channel: body.channel,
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
