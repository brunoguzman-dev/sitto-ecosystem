import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import { updateAdminConnectListingReportStatus } from '@/modules/connect/connect-report-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import {
  connectAdminReportPatchSchema,
  parseConnectValidatedBody,
} from '@/modules/connect/connect-schemas';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { reportId: string } }
) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    const body = await parseConnectValidatedBody(
      req,
      connectAdminReportPatchSchema
    );
    const result = await updateAdminConnectListingReportStatus({
      reportId: context.params.reportId,
      status: body.status,
      resolutionNotes: body.resolutionNotes,
      actorLabel: admin.actorLabel,
    });

    return NextResponse.json(
      { ok: true, report: result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
