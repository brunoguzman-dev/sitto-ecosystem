import { NextRequest, NextResponse } from 'next/server';
import {
  getMod15Service,
  mod15ErrorResponse,
  resolveMod15RequestContext,
} from '@/modules/projects/mod15-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const projects = await getMod15Service().listProjects(ctx, {
      status: sp.get('status'),
      rootOnly: sp.get('rootOnly') === 'true',
    });
    return NextResponse.json({ projects }, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const body = await req.json();
    const project = await getMod15Service().createOrUpdateProject(ctx, body);
    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const body = await req.json();
    const project = await getMod15Service().createOrUpdateProject(ctx, body);
    return NextResponse.json({ project }, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}
