import { NextResponse } from 'next/server';
import { z } from 'zod';

export type ParseSchemaResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: z.ZodError };

export function parseWithSchema<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  input: unknown
): ParseSchemaResult<z.infer<TSchema>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }
  return { ok: false, error: parsed.error };
}

export function validationErrorResponse(
  error: z.ZodError,
  options?: { title?: string; detail?: string }
): NextResponse {
  const issues = error.issues.map((iss) => ({
    path: iss.path.join('.') || '(root)',
    message: iss.message,
    code: iss.code,
  }));
  return NextResponse.json(
    {
      type: 'https://erp.sitto.local/errors/VALIDATION_ERROR',
      title: options?.title ?? 'Unprocessable Entity',
      status: 422,
      code: 'VALIDATION_ERROR',
      detail:
        options?.detail ??
        (issues[0]?.message || 'Los datos enviados no cumplen el esquema requerido.'),
      details: { issues },
    },
    { status: 422, headers: { 'Cache-Control': 'no-store' } }
  );
}

export const createCompanyBodySchema = z
  .object({
    companyCode: z.string().trim().min(2).max(30),
    legalName: z.string().trim().min(2).max(160),
    tradeName: z.string().trim().max(160).nullable().optional(),
    taxId: z.string().trim().max(32).nullable().optional(),
    legalEntityType: z.string().trim().max(40).nullable().optional(),
    taxRegime: z.string().trim().max(40).nullable().optional(),
    pyLegalEntityType: z.string().trim().max(40).nullable().optional(),
    pyTaxRegime: z.string().trim().max(40).nullable().optional(),
    branchCode: z.string().trim().max(10).nullable().optional(),
    branchName: z.string().trim().max(120).nullable().optional(),
    founderSittoAccountId: z.string().trim().max(80).nullable().optional(),
    founderHandle: z.string().trim().max(80).nullable().optional(),
  })
  .passthrough();

const posLineSchema = z
  .object({
    itemCode: z.string().trim().min(1).max(60).optional(),
    itemId: z.number().int().positive().optional(),
    description: z.string().trim().max(200).optional(),
    quantity: z.union([z.string().trim().min(1), z.number().positive()]),
    unitPrice: z.union([z.string().trim().min(1), z.number().nonnegative()]),
  })
  .passthrough()
  .refine((l) => Boolean((l.description && l.description.length > 0) || l.itemCode || l.itemId), {
    message: 'Cada línea debe informar descripción o código/ID de artículo.',
  });

export const posInvoiceWithPaymentBodySchema = z
  .object({
    requireOpenPosSession: z.boolean().optional(),
    operatorToken: z.string().trim().max(500).nullable().optional(),
    invoice: z
      .object({
        bpId: z.number().int().positive().optional(),
        bpCode: z.string().trim().max(40).optional(),
        buyerName: z.string().trim().max(200).nullable().optional(),
        buyerTaxId: z.string().trim().max(40).nullable().optional(),
        customerName: z.string().trim().max(200).nullable().optional(),
        customerDoc: z.string().trim().max(40).nullable().optional(),
        postingDate: z.string().trim().min(8).max(20),
        currencyCode: z.string().trim().max(8).optional(),
        lines: z.array(posLineSchema).min(1, 'Debés incluir al menos un ítem en la venta.'),
      })
      .passthrough(),
    payment: z
      .object({
        posSessionId: z.number().int().positive().nullable().optional(),
      })
      .passthrough(),
  })
  .passthrough();

export const createQuickLeadBodySchema = z
  .object({
    contactOrCompanyName: z.string().trim().max(160).optional(),
    fullName: z.string().trim().max(160).optional(),
    companyName: z.string().trim().max(160).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    email: z.string().trim().max(180).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    departmentCode: z.number().int().nullable().optional(),
    estimatedAmount: z.union([z.number(), z.string()]).nullable().optional(),
    currencyCode: z.enum(['PYG', 'USD']).optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    opportunityName: z.string().trim().max(160).nullable().optional(),
    createOpportunity: z.boolean().optional(),
    taxId: z.string().trim().max(40).nullable().optional(),
    infoSourceId: z.number().int().positive().nullable().optional(),
    salespersonId: z.number().int().positive().nullable().optional(),
    allowDuplicate: z.boolean().optional(),
  })
  .passthrough()
  .refine(
    (v) =>
      Boolean(
        (v.contactOrCompanyName && v.contactOrCompanyName.trim().length >= 2) ||
          (v.fullName && v.fullName.trim().length >= 2)
      ),
    {
      message: 'El nombre del contacto o empresa es obligatorio (mín. 2 caracteres).',
      path: ['contactOrCompanyName'],
    }
  );

export const cronOutboxQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
