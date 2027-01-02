import type { PoolClient } from 'pg';
import { getMod01Pool } from './mod01-postgres.service';

export type PyTimbradoErrorCode =
  | 'TIMBRADO_INACTIVE'
  | 'TIMBRADO_EXPIRED'
  | 'TIMBRADO_EXHAUSTED';

export class PyTimbradoDomainError extends Error {
  readonly statusCode = 422;
  readonly code: PyTimbradoErrorCode;

  constructor(code: PyTimbradoErrorCode, message: string) {
    super(message);
    this.name = 'PyTimbradoDomainError';
    this.code = code;
  }
}

export type PyTimbradoAllocDocType = 'FAC' | 'NCE' | 'NDE' | 'AFE' | 'NRE';

export interface PyTimbradoAllocationResult {
  timbradoId: number;
  timbradoNumber: string;
  voucherNumber: string;
}

function isoDateOnly(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

async function lockValidateAndIncrementTimbrado(
  targetClient: PoolClient,
  companyId: number,
  input: {
    docTypeCode: PyTimbradoAllocDocType;
    asOfDate: string;
    timbradoId?: number | null;
    establishmentCode: string;
    emissionPointCode: string;
    manualVoucherNumber?: string | null;
  }
): Promise<PyTimbradoAllocationResult | null> {
  const est = input.establishmentCode.trim().padStart(3, '0');
  const pun = input.emissionPointCode.trim().padStart(3, '0');
  const docTypes =
    input.docTypeCode === 'FAC' ? ['FE', 'FAC'] : [input.docTypeCode];

  const sel = input.timbradoId
    ? await targetClient.query(
        `SELECT timbrado_id, timbrado_number, establishment_code, emission_point_code,
                valid_from, valid_to, next_number, number_to, is_active
           FROM adm_py_timbrados
          WHERE company_id = $1 AND timbrado_id = $2
          FOR UPDATE`,
        [companyId, input.timbradoId]
      )
    : await targetClient.query(
        `SELECT timbrado_id, timbrado_number, establishment_code, emission_point_code,
                valid_from, valid_to, next_number, number_to, is_active
           FROM adm_py_timbrados
          WHERE company_id = $1
            AND doc_type_code = ANY($2::text[])
            AND establishment_code = $3
            AND emission_point_code = $4
            AND is_active = TRUE
          ORDER BY valid_to DESC, timbrado_id DESC
          LIMIT 1
          FOR UPDATE`,
        [companyId, docTypes, est, pun]
      );

  if (!sel.rows.length) return null;

  const row = sel.rows[0];
  const validFrom = isoDateOnly(row.valid_from);
  const validTo = isoDateOnly(row.valid_to);
  const nextNum = Number(row.next_number);
  const numberTo = Number(row.number_to);
  const tNum = String(row.timbrado_number).trim();

  if (!Boolean(row.is_active)) {
    throw new PyTimbradoDomainError(
      'TIMBRADO_INACTIVE',
      `El timbrado ${tNum} está inactivo.`
    );
  }
  if (input.asOfDate > validTo || input.asOfDate < validFrom) {
    throw new PyTimbradoDomainError(
      'TIMBRADO_EXPIRED',
      `Timbrado ${tNum} fuera de vigencia (${validFrom} al ${validTo}) para fecha ${input.asOfDate}.`
    );
  }
  if (nextNum > numberTo) {
    throw new PyTimbradoDomainError(
      'TIMBRADO_EXHAUSTED',
      `Timbrado ${tNum} agotó su rango autorizado hasta ${numberTo}.`
    );
  }

  await targetClient.query(
    `UPDATE adm_py_timbrados
        SET next_number = next_number + 1, updated_at = NOW()
      WHERE company_id = $1 AND timbrado_id = $2`,
    [companyId, Number(row.timbrado_id)]
  );

  const formatted = `${String(row.establishment_code).trim()}-${String(
    row.emission_point_code
  ).trim()}-${String(nextNum).padStart(7, '0')}`;

  return {
    timbradoId: Number(row.timbrado_id),
    timbradoNumber: tNum,
    voucherNumber: input.manualVoucherNumber?.trim() || formatted,
  };
}

/**
 * Asigna atómicamente el siguiente número correlativo de Timbrado DNIT.
 * - Single-DB (Supabase): opera sobre el `client` transaccional del llamador,
 *   garantizando que si la factura/autofactura/remisión hace ROLLBACK, el
 *   correlativo también revierte (cero números quemados).
 * - Multi-DB (tests locales aislados): si `adm_py_timbrados` no existe o no
 *   tiene filas en el `client` actual, consulta `getMod01Pool()` por `company_code`.
 * - Nunca traga errores de infraestructura PostgreSQL.
 */
export async function allocatePyTimbradoInTx(
  client: PoolClient,
  ctx: { companyId: number },
  input: {
    docTypeCode: PyTimbradoAllocDocType;
    asOfDate: string;
    timbradoId?: number | null;
    establishmentCode: string;
    emissionPointCode: string;
    manualVoucherNumber?: string | null;
  }
): Promise<PyTimbradoAllocationResult | null> {
  // Ruta A: intentar en la misma BD / transacción del documento
  const tblRes = await client.query<{ tbl: string | null }>(
    `SELECT to_regclass('public.adm_py_timbrados')::TEXT AS tbl`
  );
  if (tblRes.rows[0]?.tbl) {
    const sameDbResult = await lockValidateAndIncrementTimbrado(
      client,
      ctx.companyId,
      input
    );
    if (sameDbResult) return sameDbResult;
  }

  // Ruta B: fallback multi-DB (cuando mod01 vive en otra instancia/BD)
  const compRes = await client.query<{ company_code: string }>(
    `SELECT company_code FROM adm_companies WHERE company_id = $1 LIMIT 1`,
    [ctx.companyId]
  );
  const companyCode = compRes.rows[0]
    ? String(compRes.rows[0].company_code)
    : null;
  if (!companyCode) return null;

  const mod01Pool = getMod01Pool();
  const mod01Client = await mod01Pool.connect();
  try {
    const cRes = await mod01Client.query<{ company_id: number | string }>(
      `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
      [companyCode]
    );
    if (!cRes.rows.length) return null;

    const mod01Cid = Number(cRes.rows[0].company_id);
    await mod01Client.query('BEGIN');
    await mod01Client.query('SET LOCAL ROLE erp_app_user');
    await mod01Client.query(
      `SELECT set_config('app.current_company_id', $1, true)`,
      [String(mod01Cid)]
    );

    const res = await lockValidateAndIncrementTimbrado(
      mod01Client,
      mod01Cid,
      input
    );
    if (!res) {
      await mod01Client.query('ROLLBACK');
      return null;
    }
    await mod01Client.query('COMMIT');
    return res;
  } catch (err) {
    await mod01Client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    mod01Client.release();
  }
}
