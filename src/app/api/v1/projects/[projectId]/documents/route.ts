import { NextRequest, NextResponse } from 'next/server';
import {
  getMod15Service,
  mod15ErrorResponse,
  resolveMod15RequestContext,
} from '@/modules/projects/mod15-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const documents = await getMod15Service().listLinkedDocuments(
      ctx,
      Number(params.projectId)
    );
    return NextResponse.json({ documents }, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const body = await req.json();
    const document = await getMod15Service().linkOrRecordProjectDocument(
      ctx,
      Number(params.projectId),
      body
    );
    return NextResponse.json({ document }, { status: 201 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const linkId = Number(req.nextUrl.searchParams.get('linkId') ?? 0);
    const res = await getMod15Service().deleteLinkedDocument(
      ctx,
      Number(params.projectId),
      linkId
    );
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}
