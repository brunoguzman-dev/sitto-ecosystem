import { NextRequest, NextResponse } from 'next/server';
import {
  getMod08Service,
  mod08ErrorResponse,
  resolveMod08RequestContext,
} from '@/modules/banking/mod08-http';
import {
  parseParaguayBankStatementCsv,
  serializeParsedBankLinesToCanonicalCsv,
} from '@/modules/banking/py-bank-csv-domain';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      houseBankId?: number;
      statementDate?: string;
      csvText?: string;
    };

    const houseBankId = Number(body.houseBankId);
    if (!Number.isInteger(houseBankId) || houseBankId <= 0) {
      return NextResponse.json(
        {
          code: 'BNK_INVALID_HOUSE_BANK',
          detail: 'Seleccioná una cuenta bancaria válida.',
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const csvText = String(body.csvText ?? '').trim();
    const parsedLines = parseParaguayBankStatementCsv(csvText);
    if (parsedLines.length === 0) {
      return NextResponse.json(
        {
          code: 'BNK_EMPTY_CSV',
          detail:
            'No se detectaron movimientos válidos en el CSV. Verificá columnas de Fecha y Débito/Crédito o Importe.',
        },
        { status: 422, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const canonicalCsv = serializeParsedBankLinesToCanonicalCsv(parsedLines);
    const statementDate = (body.statementDate ?? new Date().toISOString().slice(0, 10)).slice(
      0,
      10
    );

    const statement = await getMod08Service().importBankStatement(ctx, {
      houseBankId,
      statementDate,
      fileFormat: 'CSV',
      rawContent: canonicalCsv,
    });

    return NextResponse.json(
      {
        statement,
        parsedLinesCount: parsedLines.length,
        lines: parsedLines,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
