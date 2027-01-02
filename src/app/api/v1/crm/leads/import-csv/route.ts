import { NextRequest, NextResponse } from 'next/server';
import {
  parseCrmLeadsCsv,
  validateQuickLeadInput,
  type CrmBulkImportLeadRow,
} from '@/modules/crm/crm-standalone-domain';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import { Mod03ApiError } from '@/modules/crm/mod03-shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      csvText?: string;
      rows?: CrmBulkImportLeadRow[];
      createOpportunity?: boolean;
      skipDuplicates?: boolean;
    };

    let rows: CrmBulkImportLeadRow[] = [];
    let parseErrors: Array<{ rowNumber: number; message: string }> = [];
    let truncated = false;

    if (typeof body.csvText === 'string' && body.csvText.trim().length > 0) {
      const parsed = parseCrmLeadsCsv(body.csvText, 100);
      rows = parsed.rows;
      parseErrors = parsed.errors;
      truncated = parsed.truncated;
    } else if (Array.isArray(body.rows)) {
      if (body.rows.length > 100) {
        throw new Mod03ApiError(
          422,
          'CRM_IMPORT_LIMIT_EXCEEDED',
          'El límite por lote es de 100 prospectos.'
        );
      }
      for (let i = 0; i < body.rows.length; i += 1) {
        const raw = body.rows[i] ?? {};
        const rowNumber =
          typeof raw.rowNumber === 'number' && Number.isInteger(raw.rowNumber)
            ? raw.rowNumber
            : i + 1;
        const check = validateQuickLeadInput({
          contactOrCompanyName: raw.contactOrCompanyName ?? '',
          phone: raw.phone ?? null,
          email: raw.email ?? null,
          city: raw.city ?? null,
          estimatedAmount: raw.estimatedAmount ?? null,
          currencyCode: raw.currencyCode === 'USD' ? 'USD' : 'PYG',
          notes: raw.notes ?? null,
        });
        if (!check.ok || !check.data) {
          parseErrors.push({
            rowNumber,
            message: check.error ?? 'Fila inválida.',
          });
          continue;
        }
        rows.push({
          rowNumber,
          contactOrCompanyName: check.data.contactOrCompanyName,
          phone: check.data.phone,
          email: check.data.email,
          city: check.data.city,
          taxId: raw.taxId ? String(raw.taxId).trim() || null : null,
          estimatedAmount: check.data.estimatedAmount,
          currencyCode: check.data.currencyCode,
          notes: check.data.notes,
        });
      }
    } else {
      throw new Mod03ApiError(
        422,
        'CRM_IMPORT_PAYLOAD_REQUIRED',
        'Enviá el contenido CSV o la lista de prospectos a importar.'
      );
    }

    if (rows.length === 0) {
      return NextResponse.json(
        {
          importedCount: 0,
          skippedDuplicates: 0,
          truncated,
          errors: parseErrors,
        },
        { status: 422, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const result = await getMod03CrmService().bulkImportLeads(ctx, rows, {
      createOpportunity: body.createOpportunity,
      skipDuplicates: body.skipDuplicates,
    });

    return NextResponse.json(
      {
        importedCount: result.importedCount,
        skippedDuplicates: result.skippedDuplicates,
        truncated,
        errors: [...parseErrors, ...result.errors],
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
