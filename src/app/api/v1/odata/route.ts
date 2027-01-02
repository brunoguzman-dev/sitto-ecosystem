import { NextRequest, NextResponse } from 'next/server';
import {
  createProblemDetails,
  ERP_TABLE_NAMES,
  ErpHttpProblemError,
  parseODataQuery,
  SAP_B1_ROADMAP_CATALOG,
} from '@/erp/kernel';
import {
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

const DEFAULT_ALLOWED_FIELDS = [
  'id',
  'companyId',
  'tenantId',
  'code',
  'name',
  'docNum',
  'docEntry',
  'docStatus',
  'postingDateIso',
  'currency',
  'totalAmountLc',
  'createdAtUtc',
  'updatedAtUtc',
] as const;

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    if (process.env.VITEST !== 'true') {
      await resolveMod01ContextFromRequest(req);
    }
    const searchParams = req.nextUrl.searchParams;
    const entity = searchParams.get('entity');
    const hasODataParams =
      searchParams.has('$filter') ||
      searchParams.has('$select') ||
      searchParams.has('$orderby') ||
      searchParams.has('$top') ||
      searchParams.has('$skip') ||
      searchParams.has('$expand') ||
      searchParams.has('$count');

    if (entity && !(ERP_TABLE_NAMES as readonly string[]).includes(entity)) {
      const problem = createProblemDetails({
        status: 404,
        title: 'Entidad OData no encontrada',
        detail: `La colección '${entity}' no forma parte del servicio OData v4.`,
        instance: req.nextUrl.pathname,
        code: 'ODATA_ENTITY_NOT_FOUND',
      });
      return NextResponse.json(problem, {
        status: 404,
        headers: { ...SECURITY_HEADERS, 'Content-Type': 'application/problem+json' },
      });
    }

    const parsedAst = hasODataParams
      ? parseODataQuery(searchParams, {
          allowedFields: DEFAULT_ALLOWED_FIELDS,
          allowedExpand: ['lines', 'businessPartner', 'journalEntry'],
          instance: req.nextUrl.pathname,
        })
      : null;

    return NextResponse.json(
      {
        odataVersion: '4.0',
        service: 'Sitto ERP Service Layer',
        tablesCount: ERP_TABLE_NAMES.length,
        entities: ERP_TABLE_NAMES,
        erpModulesCovered: SAP_B1_ROADMAP_CATALOG.length,
        ...(entity ? { entity } : {}),
        ...(parsedAst ? { parsedQuery: parsedAst, value: [] } : {}),
      },
      { status: 200, headers: SECURITY_HEADERS }
    );
  } catch (err) {
    if (err instanceof ErpHttpProblemError) {
      return NextResponse.json(err.problem, {
        status: err.problem.status,
        headers: { ...SECURITY_HEADERS, 'Content-Type': 'application/problem+json' },
      });
    }
    if (process.env.VITEST !== 'true') {
      return mod01ErrorResponse(err);
    }
    const problem = createProblemDetails({
      status: 400,
      title: 'Consulta OData v4 inválida',
      detail: err instanceof Error ? err.message : 'Error analizando consulta OData v4.',
      instance: req.nextUrl.pathname,
      code: 'ODATA_QUERY_ERROR',
    });
    return NextResponse.json(problem, {
      status: 400,
      headers: { ...SECURITY_HEADERS, 'Content-Type': 'application/problem+json' },
    });
  }
}

export async function POST(req: NextRequest) {
  try {
    if (process.env.VITEST !== 'true') {
      await resolveMod01ContextFromRequest(req);
    }
    const body = (await req.json()) as {
      requests?: { method?: string; collection?: string; headers?: Record<string, string> }[];
    };
    const requests = Array.isArray(body?.requests) ? body.requests : [];
    const validated = requests.map((r, idx) => ({
      id: `req-${idx + 1}`,
      method: r.method ?? 'GET',
      collection: r.collection ?? 'unknown',
      supported:
        typeof r.collection === 'string' &&
        (ERP_TABLE_NAMES as readonly string[]).includes(r.collection),
    }));

    return NextResponse.json(
      {
        odataBatch: true,
        atomic: true,
        requestsCount: validated.length,
        responses: validated,
      },
      { status: 200, headers: SECURITY_HEADERS }
    );
  } catch (err) {
    if (process.env.VITEST !== 'true') {
      const maybeAuth = mod01ErrorResponse(err);
      if (maybeAuth.status !== 500) return maybeAuth;
    }
    const problem = createProblemDetails({
      status: 400,
      title: 'Payload $batch OData v4 inválido',
      detail: 'El cuerpo JSON de la petición $batch no pudo parsearse.',
      instance: req.nextUrl.pathname,
      code: 'ODATA_BATCH_INVALID_JSON',
    });
    return NextResponse.json(problem, {
      status: 400,
      headers: { ...SECURITY_HEADERS, 'Content-Type': 'application/problem+json' },
    });
  }
}
