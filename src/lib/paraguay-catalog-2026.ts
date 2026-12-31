/**
 * Catálogo normativo y validadores fiscales/laborales oficiales de Paraguay
 * vigentes a noviembre de 2026 (DNIT, SIFEN v150, Ley 6.380/2019, MTESS, IPS).
 *
 * Módulo 100% portable (sin dependencias Node) para uso simultáneo en
 * servidor PostgreSQL y componentes cliente React.
 */

import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export const PARAGUAY_NORMATIVE_2026 = {
  effectiveFrom: '2026-07-01',
  legalReference: 'Decreto N.° 6.225/2026 · Res. MTESS N.° 670/2026 · Ley N.° 6.380/2019',
  minWageMonthlyPyg: 3_044_000,
  minWageDailyPyg: 117_077,
  minWageNightMonthlyPyg: 3_957_200,
  familyBonusPerChildPyg: 152_200,
  ipsEmployeePct: 9,
  ipsEmployerPct: 16.5,
  ivaGeneralPct: 10,
  ivaReducedPct: 5,
  ireGeneralRatePct: 10,
  ireSimpleMaxAnnualRevenuePyg: 2_000_000_000,
  ireResimpleMaxAnnualRevenuePyg: 80_000_000,
  iduResidentRatePct: 8,
  iduForeignRatePct: 15,
} as const;

export type PyLegalEntityType =
  | 'SA'
  | 'SRL'
  | 'EAS'
  | 'UNIPERSONAL'
  | 'COOPERATIVA'
  | 'ASOCIACION'
  | 'SOCIEDAD_SIMPLE'
  | 'ENTIDAD_PUBLICA';

export const PY_LEGAL_ENTITY_LABELS: Record<PyLegalEntityType, string> = {
  SA: 'Sociedad Anónima (S.A.)',
  SRL: 'Sociedad de Responsabilidad Limitada (S.R.L.)',
  EAS: 'Empresa por Acciones Simplificada (E.A.S.)',
  UNIPERSONAL: 'Empresa Unipersonal',
  COOPERATIVA: 'Cooperativa',
  ASOCIACION: 'Asociación / Entidad sin Fines de Lucro',
  SOCIEDAD_SIMPLE: 'Sociedad Simple',
  ENTIDAD_PUBLICA: 'Entidad Pública / Autárquica',
};

export type PyTaxRegime = 'IRE_GENERAL' | 'IRE_SIMPLE' | 'IRE_RESIMPLE' | 'EXONERADO';

export const PY_TAX_REGIME_LABELS: Record<PyTaxRegime, string> = {
  IRE_GENERAL: 'IRE General (10% · Contabilidad completa · Form. 500)',
  IRE_SIMPLE: 'IRE Simple (10% · Hasta Gs. 2.000M anuales · Form. 501)',
  IRE_RESIMPLE: 'IRE Resimple (Cuota fija · Hasta Gs. 80M anuales)',
  EXONERADO: 'Exonerado / Régimen Especial',
};

export type PyTaxDocType =
  | 'RUC'
  | 'CI'
  | 'PASSPORT'
  | 'CARNET_RESIDENCIA'
  | 'INNOMINADO';

export const PY_TAX_DOC_TYPE_LABELS: Record<PyTaxDocType, string> = {
  RUC: 'RUC Paraguay (con DV Módulo 11)',
  CI: 'Cédula de Identidad Paraguaya (CI)',
  PASSPORT: 'Pasaporte / Documento Extranjero',
  CARNET_RESIDENCIA: 'Carnet de Residencia',
  INNOMINADO: 'Innominado / Consumidor Final',
};

export type PyTaxpayerType =
  | 'CONTRIBUYENTE_IRE_IVA'
  | 'NO_CONTRIBUYENTE'
  | 'EXTRANJERO'
  | 'ENTIDAD_PUBLICA';

export const PY_TAXPAYER_TYPE_LABELS: Record<PyTaxpayerType, string> = {
  CONTRIBUYENTE_IRE_IVA: 'Contribuyente IRE / IVA',
  NO_CONTRIBUYENTE: 'No Contribuyente (Persona Física / Productor)',
  EXTRANJERO: 'Extranjero No Residente',
  ENTIDAD_PUBLICA: 'Organismo o Entidad del Estado (OEE)',
};

export type PyCreditEnforcement = 'BLOCK' | 'WARN' | 'IGNORE';

export const PY_CREDIT_ENFORCEMENT_LABELS: Record<PyCreditEnforcement, string> = {
  BLOCK: 'Bloquear operación al superar límite',
  WARN: 'Advertir sin bloquear operación',
  IGNORE: 'No validar límite automáticamente',
};

export type PyPaymentConditionCode =
  | 'CONTADO'
  | 'CREDITO_15'
  | 'CREDITO_30'
  | 'CREDITO_60'
  | 'CREDITO_90'
  | 'CUOTAS';

export const PY_PAYMENT_CONDITIONS: ReadonlyArray<{
  code: PyPaymentConditionCode;
  label: string;
  days: number;
}> = [
  { code: 'CONTADO', label: 'Contado', days: 0 },
  { code: 'CREDITO_15', label: 'Crédito 15 días', days: 15 },
  { code: 'CREDITO_30', label: 'Crédito 30 días', days: 30 },
  { code: 'CREDITO_60', label: 'Crédito 60 días', days: 60 },
  { code: 'CREDITO_90', label: 'Crédito 90 días', days: 90 },
  { code: 'CUOTAS', label: 'Crédito en Cuotas / Pagarés', days: 30 },
];

export type PyTimbradoType = 'ELECTRONICO_SIFEN' | 'PREIMPRESO' | 'AUTOIMPRESOR';

export const PY_TIMBRADO_TYPE_LABELS: Record<PyTimbradoType, string> = {
  ELECTRONICO_SIFEN: 'Electrónico (e-Kuatia SIFEN)',
  PREIMPRESO: 'Preimpreso (Imprenta autorizada)',
  AUTOIMPRESOR: 'Autoimpresor',
};

export type PyDocTypeCode = 'FE' | 'AFE' | 'NCE' | 'NDE' | 'NRE';

export const PY_DOC_TYPE_LABELS: Record<PyDocTypeCode, string> = {
  FE: '01 · Factura Electrónica / Contable',
  AFE: '04 · Autofactura Electrónica',
  NCE: '05 · Nota de Crédito Electrónica',
  NDE: '06 · Nota de Débito Electrónica',
  NRE: '07 · Nota de Remisión Electrónica',
};

export interface PyDepartmentSifen {
  code: number;
  name: string;
  principalCity: string;
  districts: readonly string[];
}

/**
 * Tabla 2 oficial DNIT/SIFEN v150 (cDepEmi / dDesDepEmi).
 */
export const PY_DEPARTMENTS_SIFEN: readonly PyDepartmentSifen[] = [
  { code: 1, name: 'Capital (Asunción)', principalCity: 'Asunción', districts: ['Asunción'] },
  { code: 2, name: 'Concepción', principalCity: 'Concepción', districts: ['Concepción', 'Horqueta', 'Loreto'] },
  { code: 3, name: 'San Pedro', principalCity: 'San Pedro de Ycuamandyyú', districts: ['San Pedro de Ycuamandyyú', 'San Estanislao', 'Santa Rosa del Aguaray'] },
  { code: 4, name: 'Cordillera', principalCity: 'Caacupé', districts: ['Caacupé', 'Tobatí', 'Altos', 'Eusebio Ayala'] },
  { code: 5, name: 'Guairá', principalCity: 'Villarrica', districts: ['Villarrica', 'Independencia', 'Mbocayaty'] },
  { code: 6, name: 'Caaguazú', principalCity: 'Coronel Oviedo', districts: ['Coronel Oviedo', 'Caaguazú', 'J. Eulogio Estigarribia'] },
  { code: 7, name: 'Caazapá', principalCity: 'Caazapá', districts: ['Caazapá', 'San Juan Nepomuceno', 'Yuty'] },
  { code: 8, name: 'Itapúa', principalCity: 'Encarnación', districts: ['Encarnación', 'Cambyretá', 'Hohenau', 'Obligado', 'Tomás Romero Pereira'] },
  { code: 9, name: 'Misiones', principalCity: 'San Juan Bautista', districts: ['San Juan Bautista', 'San Ignacio', 'Ayolas'] },
  { code: 10, name: 'Paraguarí', principalCity: 'Paraguarí', districts: ['Paraguarí', 'Carapeguá', 'Yaguarón'] },
  { code: 11, name: 'Alto Paraná', principalCity: 'Ciudad del Este', districts: ['Ciudad del Este', 'Hernandarias', 'Presidente Franco', 'Minga Guazú', 'Santa Rita'] },
  { code: 12, name: 'Central', principalCity: 'San Lorenzo', districts: ['San Lorenzo', 'Luque', 'Lambaré', 'Fernando de la Mora', 'Mariano Roque Alonso', 'Capiatá', 'Ñemby', 'Villa Elisa', 'Limpio', 'Itauguá'] },
  { code: 13, name: 'Ñeembucú', principalCity: 'Pilar', districts: ['Pilar', 'Alberdi', 'Humaitá'] },
  { code: 14, name: 'Amambay', principalCity: 'Pedro Juan Caballero', districts: ['Pedro Juan Caballero', 'Bella Vista Norte', 'Capitán Bado'] },
  { code: 15, name: 'Presidente Hayes', principalCity: 'Villa Hayes', districts: ['Villa Hayes', 'Benjamín Aceval', 'Nanawa'] },
  { code: 16, name: 'Boquerón', principalCity: 'Filadelfia', districts: ['Filadelfia', 'Loma Plata', 'Mariscal Estigarribia'] },
  { code: 17, name: 'Alto Paraguay', principalCity: 'Fuerte Olimpo', districts: ['Fuerte Olimpo', 'Bahía Negra', 'Puerto Casado'] },
  { code: 18, name: 'Canindeyú', principalCity: 'Salto del Guairá', districts: ['Salto del Guairá', 'Curuguaty', 'Katueté', 'Nueva Esperanza'] },
];

export interface PyWhtCatalogEntry {
  code: string;
  label: string;
  taxType: 'IVA' | 'IRE' | 'IDU' | 'INR';
  ratePct: number;
  presumedBasePct?: 30 | 50 | 70 | 100;
  legalNote: string;
}

export const PY_WHT_CODES: readonly PyWhtCatalogEntry[] = [
  {
    code: 'RET-IVA-30',
    label: 'Retención IVA 30% sobre IVA Facturado',
    taxType: 'IVA',
    ratePct: 30,
    legalNote: 'Régimen general agentes de retención sobre adquisiciones gravadas.',
  },
  {
    code: 'RET-IVA-70',
    label: 'Retención IVA 70% sobre IVA Servicios',
    taxType: 'IVA',
    ratePct: 70,
    legalNote: 'Aplicable a proveedores de servicios profesionales/técnicos según DNIT.',
  },
  {
    code: 'RET-IVA-100',
    label: 'Retención IVA 100% (No domiciliados / Digitales)',
    taxType: 'IVA',
    ratePct: 100,
    legalNote: 'Servicios digitales/técnicos del exterior o retención total.',
  },
  {
    code: 'RET-IRE-2',
    label: 'Retención IRE 2% sobre Neto Gravado',
    taxType: 'IRE',
    ratePct: 2,
    legalNote: 'Ley N.° 6.380/2019 — retención en fuente sobre operaciones designadas.',
  },
  {
    code: 'RET-IRE-10',
    label: 'Retención IRE (Operaciones sujetas a retención renta)',
    taxType: 'IRE',
    ratePct: 10,
    legalNote: 'Ley N.° 6.380/2019 — retención en fuente sobre renta imponible.',
  },
  {
    code: 'RET-INR-30',
    label: 'Retención INR 4,5% efectivo (Base presunta 30% × 15%)',
    taxType: 'INR',
    ratePct: 4.5,
    presumedBasePct: 30,
    legalNote: 'Decreto N.° 3.181/2019 Art. 73 — servicios digitales, seguros o transporte internacional.',
  },
  {
    code: 'RET-INR-50',
    label: 'Retención INR 7,5% efectivo (Base presunta 50% × 15%)',
    taxType: 'INR',
    ratePct: 7.5,
    presumedBasePct: 50,
    legalNote: 'Decreto N.° 3.181/2019 — cesión de uso de bienes muebles o derechos.',
  },
  {
    code: 'RET-INR-70',
    label: 'Retención INR 10,5% efectivo (Base presunta 70% × 15%)',
    taxType: 'INR',
    ratePct: 10.5,
    presumedBasePct: 70,
    legalNote: 'Decreto N.° 3.181/2019 — arrendamiento de inmuebles en Paraguay por no residentes.',
  },
  {
    code: 'RET-INR-100',
    label: 'Retención INR 15% efectivo (Base presunta 100% × 15%)',
    taxType: 'INR',
    ratePct: 15,
    presumedBasePct: 100,
    legalNote: 'Decreto N.° 3.181/2019 — honorarios, regalías, asesorías y remesas generales.',
  },
  {
    code: 'RET-IDU-8',
    label: 'Retención IDU 8% (Dividendos/Utilidades Residentes)',
    taxType: 'IDU',
    ratePct: 8,
    legalNote: 'Distribución de utilidades gravadas por IRE a socios residentes en PY.',
  },
  {
    code: 'RET-IDU-15',
    label: 'Retención IDU 15% (Dividendos/Utilidades No Residentes)',
    taxType: 'IDU',
    ratePct: 15,
    legalNote: 'Remesas de utilidades a beneficiarios domiciliados en el exterior.',
  },
];

export function formatIsoToParaguayDate(isoDateStr: string): string {
  const clean = isoDateStr.trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!m) return clean;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function computeParaguayInrWithholding(input: {
  grossAmountLc: string | number;
  presumedBasePct: 30 | 50 | 70 | 100;
}): {
  grossAmountLc: string;
  presumedBasePct: 30 | 50 | 70 | 100;
  taxableBaseLc: string;
  statutoryRatePct: string;
  effectiveRatePct: string;
  withheldAmountLc: string;
  netPayableLc: string;
} {
  const gross = ErpDecimal.from(input.grossAmountLc || 0, 0);
  const presumed = ErpDecimal.from(input.presumedBasePct, 2);
  const statutory = ErpDecimal.from('15', 2);
  const hundred = ErpDecimal.from('100', 4);
  const taxableBase = gross.mul(presumed, 4, 'HALF_UP').div(hundred, 0, 'HALF_UP');
  const effectiveRate = statutory.mul(presumed, 4, 'HALF_UP').div(hundred, 4, 'HALF_UP');
  const withheld = taxableBase.mul(statutory, 4, 'HALF_UP').div(hundred, 0, 'HALF_UP');
  const netPayable = gross.sub(withheld);
  return {
    grossAmountLc: gross.toFixed(0),
    presumedBasePct: input.presumedBasePct,
    taxableBaseLc: taxableBase.toFixed(0),
    statutoryRatePct: '15.00',
    effectiveRatePct: effectiveRate.toFixed(2),
    withheldAmountLc: withheld.toFixed(0),
    netPayableLc: netPayable.toFixed(0),
  };
}

export interface ParaguayIdentityValidation {
  valid: boolean;
  docType: PyTaxDocType;
  base: string;
  dvComputed?: number;
  formatted: string;
  error?: string;
}

/**
 * Calcula Dígito Verificador oficial DNIT/SET Paraguay (Módulo 11, base máxima 11).
 */
export function computeParaguayRucDv(rucBaseRaw: string): number {
  const normalized = rucBaseRaw.trim().toUpperCase();
  let numericStr = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    if (ch >= 48 && ch <= 57) {
      numericStr += normalized[i];
    } else if (ch >= 65 && ch <= 90) {
      numericStr += String(ch);
    }
  }
  if (numericStr.length === 0) return 0;

  let factor = 2;
  let total = 0;
  for (let i = numericStr.length - 1; i >= 0; i -= 1) {
    if (factor > 11) factor = 2;
    total += Number(numericStr[i]) * factor;
    factor += 1;
  }
  const resto = total % 11;
  return resto > 1 ? 11 - resto : 0;
}

export function validateParaguayRuc(rawRuc: string): ParaguayIdentityValidation {
  const cleaned = rawRuc.trim().toUpperCase();
  const match = /^([A-Z0-9]{5,10})-(\d)$/.exec(cleaned);
  if (!match) {
    return {
      valid: false,
      docType: 'RUC',
      base: '',
      dvComputed: 0,
      formatted: cleaned,
      error:
        'Formato de RUC paraguayo inválido. Use BASE-DV (ej. 80098765-9 o 80012345-0).',
    };
  }
  const base = match[1];
  const dvProvided = Number(match[2]);
  const dvComputed = computeParaguayRucDv(base);
  if (dvProvided !== dvComputed) {
    return {
      valid: false,
      docType: 'RUC',
      base,
      dvComputed,
      formatted: `${base}-${dvComputed}`,
      error: `Dígito verificador Módulo 11 inválido para '${base}': esperado -${dvComputed}, recibido -${dvProvided}.`,
    };
  }
  return {
    valid: true,
    docType: 'RUC',
    base,
    dvComputed,
    formatted: `${base}-${dvComputed}`,
  };
}

export function validateParaguayPartnerIdentity(
  docType: PyTaxDocType,
  rawValue: string | null | undefined
): ParaguayIdentityValidation {
  const value = (rawValue ?? '').trim();
  if (docType === 'INNOMINADO') {
    const normalized = !value || value.toUpperCase() === 'CONSUMIDOR FINAL' ? '0' : value;
    return {
      valid: true,
      docType: 'INNOMINADO',
      base: normalized,
      formatted: normalized,
    };
  }
  if (docType === 'CI') {
    const digits = value.replace(/\D/g, '');
    if (digits.length < 5 || digits.length > 9) {
      return {
        valid: false,
        docType: 'CI',
        base: digits,
        formatted: digits,
        error: 'La Cédula de Identidad (CI) debe tener entre 5 y 9 dígitos numéricos.',
      };
    }
    return {
      valid: true,
      docType: 'CI',
      base: digits,
      formatted: digits,
    };
  }
  if (
    docType === 'PASSPORT' ||
    (docType as string) === 'PASAPORTE' ||
    docType === 'CARNET_RESIDENCIA'
  ) {
    const cleaned = value.toUpperCase();
    if (!/^[A-Z0-9-]{5,20}$/.test(cleaned)) {
      return {
        valid: false,
        docType,
        base: cleaned,
        formatted: cleaned,
        error: `El documento (${docType}) debe tener entre 5 y 20 caracteres alfanuméricos o guiones.`,
      };
    }
    return {
      valid: true,
      docType,
      base: cleaned,
      formatted: cleaned,
    };
  }
  return validateParaguayRuc(value);
}

/**
 * Valida coherencia entre Tipo Societario y Régimen Tributario conforme a la Ley N.° 6.380/2019:
 * S.A., S.R.L. y E.A.S. están obligadas al régimen IRE General (o Exonerado en casos especiales)
 * y no pueden tributar bajo IRE Simple ni IRE Resimple.
 */
export function validateEntityTypeAndRegime(
  entityType: PyLegalEntityType,
  taxRegime: PyTaxRegime
): { valid: boolean; error?: string } {
  const corporateEntities: PyLegalEntityType[] = ['SA', 'SRL', 'EAS'];
  if (
    corporateEntities.includes(entityType) &&
    (taxRegime === 'IRE_SIMPLE' || taxRegime === 'IRE_RESIMPLE')
  ) {
    return {
      valid: false,
      error: `Las sociedades (${entityType}) deben tributar bajo IRE General según la Ley N.° 6.380/2019 (IRE Simple/Resimple aplica solo a unipersonales o entidades elegibles).`,
    };
  }
  if (entityType !== 'UNIPERSONAL' && taxRegime === 'IRE_RESIMPLE') {
    return {
      valid: false,
      error: 'El régimen IRE Resimple (hasta Gs. 80.000.000) está reservado exclusivamente para empresas unipersonales.',
    };
  }
  return { valid: true };
}

export function validateTimbradoNumber(raw: string): boolean {
  return /^\d{8}$/.test(raw.trim());
}

export function validateEstablishmentOrPoint(raw: string): boolean {
  return /^\d{3}$/.test(raw.trim());
}

export type TimbradoHealthStatus =
  | 'ACTIVE'
  | 'EXPIRING_SOON'
  | 'EXPIRED'
  | 'EXHAUSTED'
  | 'INACTIVE';

export interface TimbradoHealthResult {
  status: TimbradoHealthStatus;
  daysRemaining: number;
  remainingNumbers: number;
  canIssue: boolean;
  warningMessage: string | null;
}

export function evaluateTimbradoHealth(
  input: {
    validFrom: string;
    validTo: string;
    numberTo: number;
    nextNumber: number;
    isActive: boolean;
  },
  asOfDateIso: string = new Date().toISOString().slice(0, 10)
): TimbradoHealthResult {
  const remainingNumbers = Math.max(0, input.numberTo - input.nextNumber + 1);
  const asOfMs = Date.parse(`${asOfDateIso.slice(0, 10)}T00:00:00Z`);
  const validToMs = Date.parse(`${input.validTo.slice(0, 10)}T00:00:00Z`);
  const validFromMs = Date.parse(`${input.validFrom.slice(0, 10)}T00:00:00Z`);
  const daysRemaining = Number.isFinite(validToMs - asOfMs)
    ? Math.floor((validToMs - asOfMs) / 86_400_000)
    : 0;

  if (!input.isActive) {
    return {
      status: 'INACTIVE',
      daysRemaining,
      remainingNumbers,
      canIssue: false,
      warningMessage: 'Timbrado desactivado manualmente; no puede emitir comprobantes.',
    };
  }
  if (asOfMs < validFromMs) {
    return {
      status: 'INACTIVE',
      daysRemaining,
      remainingNumbers,
      canIssue: false,
      warningMessage: `Timbrado aún no vigente (inicia el ${input.validFrom.slice(0, 10)}).`,
    };
  }
  if (daysRemaining < 0) {
    return {
      status: 'EXPIRED',
      daysRemaining,
      remainingNumbers,
      canIssue: false,
      warningMessage: `Timbrado vencido el ${input.validTo.slice(0, 10)}. Emisión bloqueada.`,
    };
  }
  if (input.nextNumber > input.numberTo) {
    return {
      status: 'EXHAUSTED',
      daysRemaining,
      remainingNumbers: 0,
      canIssue: false,
      warningMessage: 'Rango de numeración agotado. Solicitá un nuevo timbrado en Marangatú.',
    };
  }
  if (daysRemaining <= 30 || remainingNumbers <= 25) {
    return {
      status: 'EXPIRING_SOON',
      daysRemaining,
      remainingNumbers,
      canIssue: true,
      warningMessage:
        daysRemaining <= 30
          ? `Timbrado próximo a vencer (${daysRemaining} días restantes).`
          : `Quedan solo ${remainingNumbers} números disponibles en este rango.`,
    };
  }
  return {
    status: 'ACTIVE',
    daysRemaining,
    remainingNumbers,
    canIssue: true,
    warningMessage: null,
  };
}

// ============================================================================
// CALENDARIO PERPETUO DNIT (RG N.° 38/2020)
// ============================================================================

export const PY_DNIT_PERPETUAL_CALENDAR_DAYS: Readonly<Record<string, number>> = {
  '0': 7,
  '1': 9,
  '2': 11,
  '3': 13,
  '4': 15,
  '5': 17,
  '6': 19,
  '7': 21,
  '8': 23,
  '9': 25,
};

/**
 * Determina el día fijo de vencimiento en el Calendario Perpetuo DNIT (RG 38/2020)
 * usando el último dígito de la base del RUC (sin incluir el dígito verificador).
 */
export function getDnitPerpetualDueDay(ruc: string): number {
  const baseRaw = ruc.trim().split('-')[0] ?? '';
  const digits = baseRaw.replace(/\D/g, '');
  if (digits.length === 0) return 7;
  const lastDigit = digits[digits.length - 1];
  return PY_DNIT_PERPETUAL_CALENDAR_DAYS[lastDigit] ?? 7;
}

/**
 * Calcula la fecha efectiva de vencimiento en Marangatú (YYYY-MM-DD) para un mes y año dado,
 * trasladando sábados (+2) y domingos (+1) al lunes hábil inmediato siguiente.
 */
export function getDnitDueDateForPeriod(ruc: string, year: number, month: number): string {
  const day = getDnitPerpetualDueDay(ruc);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = dt.getUTCDay();
  if (dow === 6) {
    dt.setUTCDate(dt.getUTCDate() + 2);
  } else if (dow === 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return dt.toISOString().slice(0, 10);
}

/**
 * Fecha de vencimiento del Formulario 120 (IVA) y confirmación del Registro RG 90
 * correspondiente al período fiscal (taxYear, taxMonth): vence el mes siguiente.
 */
export function getForm120DueDate(ruc: string, taxYear: number, taxMonth: number): string {
  const nextMonth = taxMonth === 12 ? 1 : taxMonth + 1;
  const nextYear = taxMonth === 12 ? taxYear + 1 : taxYear;
  return getDnitDueDateForPeriod(ruc, nextYear, nextMonth);
}

// ============================================================================
// IRE 2026: GENERAL (FORM 500), SIMPLE (FORM 501), RESIMPLE (FORM 502) Y ANTICIPOS
// ============================================================================

export const PY_IRE_ADVANCE_EXEMPTION_THRESHOLD_PYG = 10_000_000;

export interface PyIreResimpleBracket {
  bracket: 1 | 2 | 3 | 4;
  maxAnnualRevenuePyg: number;
  monthlyFeePyg: number;
  quarterlyFeePyg: number;
  annualFeePyg: number;
  label: string;
}

export const PY_IRE_RESIMPLE_BRACKETS_2026: readonly PyIreResimpleBracket[] = [
  {
    bracket: 1,
    maxAnnualRevenuePyg: 20_000_000,
    monthlyFeePyg: 20_000,
    quarterlyFeePyg: 60_000,
    annualFeePyg: 240_000,
    label: 'Tramo 1 (Hasta Gs. 20.000.000)',
  },
  {
    bracket: 2,
    maxAnnualRevenuePyg: 40_000_000,
    monthlyFeePyg: 40_000,
    quarterlyFeePyg: 120_000,
    annualFeePyg: 480_000,
    label: 'Tramo 2 (Hasta Gs. 40.000.000)',
  },
  {
    bracket: 3,
    maxAnnualRevenuePyg: 60_000_000,
    monthlyFeePyg: 60_000,
    quarterlyFeePyg: 180_000,
    annualFeePyg: 720_000,
    label: 'Tramo 3 (Hasta Gs. 60.000.000)',
  },
  {
    bracket: 4,
    maxAnnualRevenuePyg: 80_000_000,
    monthlyFeePyg: 80_000,
    quarterlyFeePyg: 240_000,
    annualFeePyg: 960_000,
    label: 'Tramo 4 (Hasta Gs. 80.000.000)',
  },
];

export interface PyIreAdvanceInstallment {
  installmentNumber: 1 | 2 | 3 | 4;
  month: 5 | 7 | 9 | 11;
  monthLabel: string;
  dueDate: string;
  amountPyg: number;
}

export interface PyIreAdvancesCalculation {
  exempt: boolean;
  reason: string | null;
  totalAdvancesPyg: number;
  installments: PyIreAdvanceInstallment[];
}

export function calculateIreAdvances2026(
  previousYearIreTaxPyg: number,
  ruc: string,
  targetYear: number
): PyIreAdvancesCalculation {
  const baseTaxDec = ErpDecimal.from(previousYearIreTaxPyg || 0, 0);
  const baseTax = baseTaxDec.gt(0) ? Number(baseTaxDec.toFixed(0)) : 0;
  if (baseTax <= PY_IRE_ADVANCE_EXEMPTION_THRESHOLD_PYG) {
    return {
      exempt: true,
      reason:
        'Impuesto IRE liquidado del ejercicio anterior no supera Gs. 10.000.000 (Decreto N.° 3.182/2019).',
      totalAdvancesPyg: 0,
      installments: [],
    };
  }

  const hundred = ErpDecimal.from('100', 4);
  const quarterDec = ErpDecimal.from(baseTax, 0).mul(25, 4, 'HALF_UP').div(hundred, 0, 'HALF_UP');
  const fourthDec = ErpDecimal.from(baseTax, 0).sub(quarterDec.mul(3, 0, 'HALF_UP'));
  const quarter = Number(quarterDec.toFixed(0));
  const fourthQuarter = Number(fourthDec.toFixed(0));
  const schedule: ReadonlyArray<{ number: 1 | 2 | 3 | 4; month: 5 | 7 | 9 | 11; label: string; amt: number }> = [
    { number: 1, month: 5, label: 'Mayo', amt: quarter },
    { number: 2, month: 7, label: 'Julio', amt: quarter },
    { number: 3, month: 9, label: 'Septiembre', amt: quarter },
    { number: 4, month: 11, label: 'Noviembre', amt: fourthQuarter },
  ];

  return {
    exempt: false,
    reason: null,
    totalAdvancesPyg: baseTax,
    installments: schedule.map((s) => ({
      installmentNumber: s.number,
      month: s.month,
      monthLabel: s.label,
      dueDate: getDnitDueDateForPeriod(ruc, targetYear, s.month),
      amountPyg: s.amt,
    })),
  };
}

export interface PyIreSimpleResult {
  grossRevenuePyg: number;
  documentedExpensesPyg: number;
  realNetPyg: number;
  presumedNetPyg: number;
  methodUsed: 'REAL' | 'PRESUNTA_30';
  taxableBasePyg: number;
  taxRatePct: 10;
  ireTaxPyg: number;
  exceedsLimit: boolean;
  warning: string | null;
}

export function computeIreSimpleTax2026(
  grossRevenuePyg: number,
  documentedExpensesPyg: number
): PyIreSimpleResult {
  const grossDec = ErpDecimal.from(grossRevenuePyg || 0, 0);
  const grossSafe = grossDec.gt(0) ? grossDec : ErpDecimal.zero(0);
  const expDec = ErpDecimal.from(documentedExpensesPyg || 0, 0);
  const expSafe = expDec.gt(0) ? expDec : ErpDecimal.zero(0);
  const realNetRaw = grossSafe.sub(expSafe);
  const realNetDec = realNetRaw.gt(0) ? realNetRaw : ErpDecimal.zero(0);
  const hundred = ErpDecimal.from('100', 4);
  const presumedNetDec = grossSafe.mul(30, 4, 'HALF_UP').div(hundred, 0, 'HALF_UP');
  const methodUsed: 'REAL' | 'PRESUNTA_30' =
    realNetDec.lte(presumedNetDec) ? 'REAL' : 'PRESUNTA_30';
  const taxableBaseDec = realNetDec.lte(presumedNetDec) ? realNetDec : presumedNetDec;
  const ireTaxDec = taxableBaseDec.mul(10, 4, 'HALF_UP').div(hundred, 0, 'HALF_UP');
  const grossNum = Number(grossSafe.toFixed(0));
  const exceedsLimit = grossNum > PARAGUAY_NORMATIVE_2026.ireSimpleMaxAnnualRevenuePyg;

  return {
    grossRevenuePyg: grossNum,
    documentedExpensesPyg: Number(expSafe.toFixed(0)),
    realNetPyg: Number(realNetDec.toFixed(0)),
    presumedNetPyg: Number(presumedNetDec.toFixed(0)),
    methodUsed,
    taxableBasePyg: Number(taxableBaseDec.toFixed(0)),
    taxRatePct: 10,
    ireTaxPyg: Number(ireTaxDec.toFixed(0)),
    exceedsLimit,
    warning: exceedsLimit
      ? 'Ingresos brutos anuales superan el tope de Gs. 2.000.000.000 para IRE Simple (Ley N.° 6.380/2019).'
      : null,
  };
}

export interface PyIreResimpleResult {
  annualGrossRevenuePyg: number;
  bracket: 1 | 2 | 3 | 4;
  monthlyFeePyg: number;
  quarterlyFeePyg: number;
  annualFeePyg: number;
  exceedsLimit: boolean;
  warning: string | null;
}

export function computeIreResimpleTax2026(annualGrossRevenuePyg: number): PyIreResimpleResult {
  const grossDec = ErpDecimal.from(annualGrossRevenuePyg || 0, 0);
  const gross = grossDec.gt(0) ? Number(grossDec.toFixed(0)) : 0;
  const exceedsLimit = gross > PARAGUAY_NORMATIVE_2026.ireResimpleMaxAnnualRevenuePyg;
  const matched =
    PY_IRE_RESIMPLE_BRACKETS_2026.find((b) => gross <= b.maxAnnualRevenuePyg) ??
    PY_IRE_RESIMPLE_BRACKETS_2026[PY_IRE_RESIMPLE_BRACKETS_2026.length - 1];

  return {
    annualGrossRevenuePyg: gross,
    bracket: matched.bracket,
    monthlyFeePyg: matched.monthlyFeePyg,
    quarterlyFeePyg: matched.quarterlyFeePyg,
    annualFeePyg: matched.annualFeePyg,
    exceedsLimit,
    warning: exceedsLimit
      ? 'Ingresos brutos anuales superan el tope de Gs. 80.000.000 para IRE Resimple; corresponde recategorizar a IRE Simple o General.'
      : null,
  };
}

// ============================================================================
// ACTIVOS FIJOS PARAGUAY (DECRETO 3.182/2019 ART. 31, DECRETO 6.105/2021, RG 77/2020)
// ============================================================================

export const PY_MAX_FISCAL_SALVAGE_PCT = 20;

export interface PyFixedAssetDepreciationClass {
  code: string;
  name: string;
  usefulLifeYears: number;
  usefulLifeMonths: number;
  salvageValuePct: number;
  method: 'STRAIGHT_LINE' | 'NO_DEPRECIATION';
  legalNote: string;
}

export const PY_FIXED_ASSET_DEPRECIATION_TABLE: readonly PyFixedAssetDepreciationClass[] = [
  {
    code: 'TERRENOS',
    name: 'Terrenos (No Depreciable)',
    usefulLifeYears: 0,
    usefulLifeMonths: 0,
    salvageValuePct: 100,
    method: 'NO_DEPRECIATION',
    legalNote: 'Los terrenos urbanos y rurales no son depreciables fiscalmente.',
  },
  {
    code: 'INMUEBLES_URB',
    name: 'Edificios y Construcciones Urbanas',
    usefulLifeYears: 40,
    usefulLifeMonths: 480,
    salvageValuePct: 20,
    method: 'STRAIGHT_LINE',
    legalNote: 'Art. 31 Decreto N.° 3.182/2019 · Edificaciones urbanas (40 años, VR 20%).',
  },
  {
    code: 'MEJORAS_INM',
    name: 'Mejoras en Inmuebles Propios',
    usefulLifeYears: 10,
    usefulLifeMonths: 120,
    salvageValuePct: 20,
    method: 'STRAIGHT_LINE',
    legalNote: 'Mejoras de inmuebles propios (10 años, VR 20%).',
  },
  {
    code: 'CONSTR_TERCEROS',
    name: 'Construcciones en Predio Ajeno',
    usefulLifeYears: 10,
    usefulLifeMonths: 120,
    salvageValuePct: 0,
    method: 'STRAIGHT_LINE',
    legalNote: 'Construcciones en inmuebles de terceros (10 años o plazo de contrato, VR 0%).',
  },
  {
    code: 'MAQUINARIAS',
    name: 'Maquinarias y Equipos Industriales',
    usefulLifeYears: 10,
    usefulLifeMonths: 120,
    salvageValuePct: 20,
    method: 'STRAIGHT_LINE',
    legalNote: 'Maquinarias industriales y de planta (10 años, VR 20%).',
  },
  {
    code: 'RODADOS',
    name: 'Vehículos y Rodados',
    usefulLifeYears: 5,
    usefulLifeMonths: 60,
    salvageValuePct: 20,
    method: 'STRAIGHT_LINE',
    legalNote: 'Automóviles, camionetas y camiones (5 años, VR 20%).',
  },
  {
    code: 'MUEBLES_UTILES',
    name: 'Muebles, Útiles y Enseres de Oficina',
    usefulLifeYears: 5,
    usefulLifeMonths: 60,
    salvageValuePct: 10,
    method: 'STRAIGHT_LINE',
    legalNote: 'Mobiliario de oficina y administración (5 años, VR 10%).',
  },
  {
    code: 'HERRAMIENTAS',
    name: 'Herramientas e Instalaciones',
    usefulLifeYears: 5,
    usefulLifeMonths: 60,
    salvageValuePct: 10,
    method: 'STRAIGHT_LINE',
    legalNote: 'Herramientas y equipamiento técnico (5 años, VR 10%).',
  },
  {
    code: 'EQUIPOS_INF',
    name: 'Equipos Informáticos y Hardware',
    usefulLifeYears: 2,
    usefulLifeMonths: 24,
    salvageValuePct: 10,
    method: 'STRAIGHT_LINE',
    legalNote: 'Computadoras, servidores y periféricos (2 años, VR 10%).',
  },
];

export function validatePyFiscalSalvagePct(
  pct: number,
  depreciable = true
): { valid: boolean; error?: string } {
  if (!Number.isFinite(pct) || pct < 0) {
    return { valid: false, error: 'El porcentaje de valor residual no puede ser negativo.' };
  }
  if (depreciable && pct > PY_MAX_FISCAL_SALVAGE_PCT) {
    return {
      valid: false,
      error: `El valor residual fiscal (${pct}%) supera el límite máximo del ${PY_MAX_FISCAL_SALVAGE_PCT}% establecido por la Ley N.° 6.380/2019.`,
    };
  }
  return { valid: true };
}

// ============================================================================
// BANCOS PARAGUAY (BCP / SIPAP / SPI 2026) Y VALIDACIÓN LEGAL DE CHEQUES
// ============================================================================

export interface PyBankCatalogEntry {
  bankCode: string;
  sipapCode: string;
  name: string;
  bicSwift: string;
  supportsSpi: boolean;
}

export const PY_BANKS_CATALOG_2026: readonly PyBankCatalogEntry[] = [
  { bankCode: 'ITAU-PY', sipapCode: '017', name: 'Banco Itaú Paraguay S.A.', bicSwift: 'UBBRPYPX', supportsSpi: true },
  { bankCode: 'CONT-PY', sipapCode: '008', name: 'Banco Continental S.A.E.C.A.', bicSwift: 'BCNAPYPX', supportsSpi: true },
  { bankCode: 'BNF-PY', sipapCode: '001', name: 'Banco Nacional de Fomento (BNF)', bicSwift: 'BNFAPYPX', supportsSpi: true },
  { bankCode: 'SUDAMERIS-PY', sipapCode: '005', name: 'Sudameris Bank S.A.E.C.A.', bicSwift: 'BSUDPYPX', supportsSpi: true },
  { bankCode: 'UENO-PY', sipapCode: '053', name: 'ueno bank S.A.', bicSwift: 'UENOPYPX', supportsSpi: true },
  { bankCode: 'FAMILIAR-PY', sipapCode: '029', name: 'Banco Familiar S.A.E.C.A.', bicSwift: 'BFAOPYPX', supportsSpi: true },
  { bankCode: 'GNB-PY', sipapCode: '011', name: 'Banco GNB Paraguay S.A.', bicSwift: 'GNBPPYPX', supportsSpi: true },
  { bankCode: 'BASA-PY', sipapCode: '022', name: 'Banco Basa S.A.', bicSwift: 'AMAMBYPX', supportsSpi: true },
  { bankCode: 'BANCOP-PY', sipapCode: '031', name: 'Bancop S.A.', bicSwift: 'BCOPPYPX', supportsSpi: true },
  { bankCode: 'ATLAS-PY', sipapCode: '024', name: 'Banco Atlas S.A.', bicSwift: 'ATLAPYPX', supportsSpi: true },
  { bankCode: 'RIO-PY', sipapCode: '027', name: 'Banco Río S.A.E.C.A.', bicSwift: 'BRIOPYPX', supportsSpi: true },
  { bankCode: 'SOLAR-PY', sipapCode: '033', name: 'Solar Banco S.A.E.', bicSwift: 'SOLAPYPX', supportsSpi: true },
  { bankCode: 'ZETA-PY', sipapCode: '035', name: 'Zeta Banco S.A.E.C.A.', bicSwift: 'ZETAPYPX', supportsSpi: true },
  { bankCode: 'INTERFISA-PY', sipapCode: '026', name: 'Interfisa Banco S.A.E.C.A.', bicSwift: 'INTEPYPX', supportsSpi: true },
];

export type PyCheckLegalStatus =
  | 'DIFERIDO_PENDIENTE'
  | 'VIGENTE'
  | 'POR_VENCER'
  | 'VENCIDO_30D';

export interface PyCheckDateValidationResult {
  valid: boolean;
  issueDate: string;
  dueDate: string;
  defermentDays: number;
  isPostdated: boolean;
  presentationDeadline: string;
  daysToPresentationDeadline: number;
  legalStatus: PyCheckLegalStatus;
  warning: string | null;
  error?: string;
}

/**
 * Valida plazos legales de cheques comunes y de pago diferido en Paraguay
 * conforme a la Ley N.° 805/96 y su modificatoria Ley N.° 3.711/09:
 * - Diferimiento máximo permitido: 360 días desde la fecha de emisión.
 * - Plazo legal de presentación al cobro: 30 días corridos desde la fecha de pago.
 */
export function validateParaguayCheckDates(
  issueDateIso: string,
  dueDateIso: string,
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): PyCheckDateValidationResult {
  const issueClean = issueDateIso.slice(0, 10);
  const dueClean = dueDateIso.slice(0, 10);
  const refClean = referenceDateIso.slice(0, 10);

  const issueMs = Date.parse(`${issueClean}T00:00:00Z`);
  const dueMs = Date.parse(`${dueClean}T00:00:00Z`);
  const refMs = Date.parse(`${refClean}T00:00:00Z`);

  if (!Number.isFinite(issueMs) || !Number.isFinite(dueMs) || !Number.isFinite(refMs)) {
    return {
      valid: false,
      issueDate: issueClean,
      dueDate: dueClean,
      defermentDays: 0,
      isPostdated: false,
      presentationDeadline: dueClean,
      daysToPresentationDeadline: 0,
      legalStatus: 'VENCIDO_30D',
      warning: null,
      error: 'Fecha de emisión o fecha de pago del cheque inválida.',
    };
  }

  const defermentDays = Math.round((dueMs - issueMs) / 86_400_000);
  const isPostdated = defermentDays > 0;
  const deadlineDt = new Date(dueMs + 30 * 86_400_000);
  const presentationDeadline = deadlineDt.toISOString().slice(0, 10);
  const daysToPresentationDeadline = Math.round((deadlineDt.getTime() - refMs) / 86_400_000);

  let legalStatus: PyCheckLegalStatus = 'VIGENTE';
  if (refMs < dueMs) {
    legalStatus = 'DIFERIDO_PENDIENTE';
  } else if (daysToPresentationDeadline < 0) {
    legalStatus = 'VENCIDO_30D';
  } else if (daysToPresentationDeadline <= 5) {
    legalStatus = 'POR_VENCER';
  }

  if (defermentDays < 0) {
    return {
      valid: false,
      issueDate: issueClean,
      dueDate: dueClean,
      defermentDays,
      isPostdated: false,
      presentationDeadline,
      daysToPresentationDeadline,
      legalStatus,
      warning: null,
      error: 'La fecha de pago del cheque no puede ser anterior a la fecha de emisión.',
    };
  }

  if (defermentDays > 360) {
    return {
      valid: false,
      issueDate: issueClean,
      dueDate: dueClean,
      defermentDays,
      isPostdated: true,
      presentationDeadline,
      daysToPresentationDeadline,
      legalStatus,
      warning: null,
      error: `El diferimiento del cheque (${defermentDays} días) supera el tope legal máximo de 360 días (Ley N.° 805/96 y Ley N.° 3.711/09).`,
    };
  }

  const warning =
    defermentDays > 180
      ? 'Cheque diferido superior a 180 días (plazo extendido bajo Ley N.° 3.711/09; verificar políticas bancarias de depósito).'
      : null;

  return {
    valid: true,
    issueDate: issueClean,
    dueDate: dueClean,
    defermentDays,
    isPostdated,
    presentationDeadline,
    daysToPresentationDeadline,
    legalStatus,
    warning,
  };
}

// ============================================================================
// COMPRAS, IMPORTACIONES SOFIA/DNA, NCM, SIFEN UoM Y REMISIONES PARAGUAY 2026
// ============================================================================

export interface PySifenUnitEntry {
  sifenCode: string;
  erpCode: string;
  name: string;
  symbol: string;
}

/**
 * Tabla 13 oficial SIFEN v150 (cUniMed / dDesUniMed).
 */
export const PY_SIFEN_UNITS_2026: readonly PySifenUnitEntry[] = [
  { sifenCode: '77', erpCode: 'UN', name: 'Unidad', symbol: 'UNI' },
  { sifenCode: '83', erpCode: 'KG', name: 'Kilogramo', symbol: 'kg' },
  { sifenCode: '86', erpCode: 'M', name: 'Metro', symbol: 'm' },
  { sifenCode: '87', erpCode: 'M2', name: 'Metro cuadrado', symbol: 'm²' },
  { sifenCode: '88', erpCode: 'M3', name: 'Metro cúbico', symbol: 'm³' },
  { sifenCode: '89', erpCode: 'CAJA12', name: 'Caja / Conjunto', symbol: 'CJA' },
  { sifenCode: '95', erpCode: 'LT', name: 'Litro', symbol: 'L' },
  { sifenCode: '99', erpCode: 'SER', name: 'Hora / Servicio', symbol: 'SER' },
  { sifenCode: '106', erpCode: 'TON', name: 'Tonelada', symbol: 't' },
];

export function resolveSifenUomCode(uomCodeRaw: string | null | undefined): string {
  const clean = (uomCodeRaw ?? '').trim().toUpperCase();
  if (/^\d{2,4}$/.test(clean) && PY_SIFEN_UNITS_2026.some((u) => u.sifenCode === clean)) {
    return clean;
  }
  if (clean.startsWith('KG') || clean === 'KILO') return '83';
  if (clean.startsWith('LT') || clean === 'L' || clean === 'LITRO') return '95';
  if (clean === 'M' || clean === 'MT' || clean === 'METRO') return '86';
  if (clean === 'M2') return '87';
  if (clean === 'M3') return '88';
  if (clean.startsWith('CAJA') || clean === 'CJA' || clean === 'PACK') return '89';
  if (clean === 'TON' || clean === 'TN') return '106';
  if (clean === 'SER' || clean === 'SRV' || clean === 'HR') return '99';
  return '77';
}

export function validateParaguayNcmCode(raw: string): {
  valid: boolean;
  digits: string;
  formatted: string;
  error?: string;
} {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 8) {
    return {
      valid: false,
      digits,
      formatted: raw.trim(),
      error: 'La Partida Arancelaria NCM Mercosur debe tener exactamente 8 dígitos (ej. 8413.70.90).',
    };
  }
  const formatted = `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6, 8)}`;
  return { valid: true, digits, formatted };
}

export function validateParaguayVoucherNumber(raw: string): {
  valid: boolean;
  formatted: string;
  error?: string;
} {
  const cleaned = raw.trim();
  const match = /^(\d{3})-(\d{3})-(\d{7})$/.exec(cleaned);
  if (!match) {
    return {
      valid: false,
      formatted: cleaned,
      error: 'El número de comprobante debe respetar el formato DNIT EEE-PPP-NNNNNNN (ej. 001-001-0000125).',
    };
  }
  return {
    valid: true,
    formatted: `${match[1]}-${match[2]}-${match[3]}`,
  };
}

export type PyAutofacturaRegime = 'PEQUENO_PRODUCTOR_3' | 'REGIMEN_GENERAL_4_5';

export const PY_AUTOFACTURA_REGIMES: Readonly<
  Record<
    PyAutofacturaRegime,
    {
      code: PyAutofacturaRegime;
      label: string;
      presumedNetPct: number;
      ireWithholdingRatePct: number;
      whtCode: string;
      legalNote: string;
    }
  >
> = {
  PEQUENO_PRODUCTOR_3: {
    code: 'PEQUENO_PRODUCTOR_3',
    label: 'Retención IRE 3,0% — Pequeño Productor Agropecuario / Constructor',
    presumedNetPct: 30,
    ireWithholdingRatePct: 3,
    whtCode: 'RET-IRE-3-AF',
    legalNote: 'Ley N.° 6.380/2019 y Decreto N.° 3.182/2019: renta presunta 30% × 10% IRE = 3% retenido.',
  },
  REGIMEN_GENERAL_4_5: {
    code: 'REGIMEN_GENERAL_4_5',
    label: 'Retención IRE 4,5% — Régimen Especial Autofactura / Acopio',
    presumedNetPct: 45,
    ireWithholdingRatePct: 4.5,
    whtCode: 'RET-IRE-45-AF',
    legalNote: 'Ley N.° 6.380/2019 y Decreto N.° 3.182/2019: retención directa 4,5% sobre operación documentada con AFE.',
  },
};

export interface PyAutofacturaComputation {
  regime: PyAutofacturaRegime;
  grossAmountPyg: number;
  presumedNetBasePyg: number;
  ireWithholdingRatePct: number;
  ireWithholdingPyg: number;
  netPayableToSellerPyg: number;
  rg90VoucherTypeCode: '101';
  whtCode: string;
}

export function computeParaguayAutofactura2026(input: {
  grossAmountPyg: number;
  regime: PyAutofacturaRegime;
}): PyAutofacturaComputation {
  const safeRaw = Number.isFinite(Number(input.grossAmountPyg)) ? Math.max(0, Number(input.grossAmountPyg)) : 0;
  const grossDec = ErpDecimal.from(String(safeRaw), 4).round(0);
  const cfg = PY_AUTOFACTURA_REGIMES[input.regime];
  const presumedNetDec = grossDec
    .mul(ErpDecimal.from(String(cfg.presumedNetPct), 4), 4)
    .div(ErpDecimal.from('100', 4), 4)
    .round(0);
  const ireWithholdingDec = grossDec
    .mul(ErpDecimal.from(String(cfg.ireWithholdingRatePct), 4), 4)
    .div(ErpDecimal.from('100', 4), 4)
    .round(0);
  const netPayableDec = grossDec.sub(ireWithholdingDec);
  const safeNet = netPayableDec.lt(0) ? ErpDecimal.zero(0) : netPayableDec;
  return {
    regime: input.regime,
    grossAmountPyg: Number(grossDec.toFixed(0)),
    presumedNetBasePyg: Number(presumedNetDec.toFixed(0)),
    ireWithholdingRatePct: cfg.ireWithholdingRatePct,
    ireWithholdingPyg: Number(ireWithholdingDec.toFixed(0)),
    netPayableToSellerPyg: Number(safeNet.toFixed(0)),
    rg90VoucherTypeCode: '101',
    whtCode: cfg.whtCode,
  };
}

export function validateSofiaDispatchNumber(raw: string): {
  valid: boolean;
  formatted: string;
  error?: string;
} {
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9-]{8,25}$/.test(cleaned)) {
    return {
      valid: false,
      formatted: cleaned,
      error: 'El número de Despacho SOFIA/DNA debe tener entre 8 y 25 caracteres alfanuméricos (ej. 26001IC04000125A).',
    };
  }
  return { valid: true, formatted: cleaned };
}

export interface PyImportClearanceInput {
  fobUsd: number;
  freightUsd: number;
  insuranceUsd: number;
  customsExchangeRatePyg: number;
  tariffRatePct: number;
  valuationFeePct?: number;
  consularFeeUsd?: number;
  indiRateOnConsularPct?: number;
  localBrokerAndPortPyg?: number;
  vatRatePct?: 10 | 5 | 0;
  applyIreAdvance?: boolean;
}

export interface PyImportClearanceResult {
  fobUsd: number;
  freightUsd: number;
  insuranceUsd: number;
  cifUsd: number;
  customsExchangeRatePyg: number;
  fobPyg: number;
  freightPyg: number;
  insurancePyg: number;
  cifPyg: number;
  customsDutyPyg: number;
  valuationFeePyg: number;
  consularFeePyg: number;
  indiFeePyg: number;
  localBrokerAndPortPyg: number;
  addedLandedCostPyg: number;
  totalCapitalizableLandedPyg: number;
  vatTaxableBasePyg: number;
  vatRatePct: 10 | 5 | 0;
  importVatPyg: number;
  ireAdvancePyg: number;
  totalCustomsTaxesPayablePyg: number;
}

export function computeParaguayImportClearance2026(
  input: PyImportClearanceInput
): PyImportClearanceResult {
  const toNonNegDec = (v: unknown, scale = 4) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) && n > 0 ? ErpDecimal.from(String(n), scale) : ErpDecimal.zero(scale);
  };
  const fobUsdDec = toNonNegDec(input.fobUsd, 4);
  const freightUsdDec = toNonNegDec(input.freightUsd, 4);
  const insuranceUsdDec = toNonNegDec(input.insuranceUsd, 4);
  const rawTc = Number(input.customsExchangeRatePyg);
  const tcDec = Number.isFinite(rawTc) && rawTc > 1
    ? ErpDecimal.from(String(rawTc), 4)
    : ErpDecimal.from('1', 4);
  const tariffRateDec = toNonNegDec(input.tariffRatePct, 4);
  const valuationFeeDec = toNonNegDec(
    input.valuationFeePct !== undefined ? input.valuationFeePct : 0.5,
    4
  );
  const consularUsdDec = toNonNegDec(input.consularFeeUsd ?? 0, 4);
  const indiRateDec = toNonNegDec(
    input.indiRateOnConsularPct !== undefined ? input.indiRateOnConsularPct : 7,
    4
  );
  const localBrokerDec = toNonNegDec(input.localBrokerAndPortPyg ?? 0, 4).round(0);
  const vatRatePct: 10 | 5 | 0 = input.vatRatePct === 5 || input.vatRatePct === 0 ? input.vatRatePct : 10;
  const applyIreAdvance = input.applyIreAdvance !== false;

  const cifUsdDec = fobUsdDec.add(freightUsdDec).add(insuranceUsdDec).round(2);
  const fobPygDec = fobUsdDec.mul(tcDec, 4).round(0);
  const freightPygDec = freightUsdDec.mul(tcDec, 4).round(0);
  const insurancePygDec = insuranceUsdDec.mul(tcDec, 4).round(0);
  const cifPygDec = fobPygDec.add(freightPygDec).add(insurancePygDec);

  const customsDutyDec = cifPygDec.mul(tariffRateDec, 4).div(ErpDecimal.from('100', 4), 4).round(0);
  const valuationFeePygDec = cifPygDec.mul(valuationFeeDec, 4).div(ErpDecimal.from('100', 4), 4).round(0);
  const consularFeePygDec = consularUsdDec.mul(tcDec, 4).round(0);
  const indiFeePygDec = consularFeePygDec.mul(indiRateDec, 4).div(ErpDecimal.from('100', 4), 4).round(0);

  const addedLandedDec = freightPygDec
    .add(insurancePygDec)
    .add(customsDutyDec)
    .add(valuationFeePygDec)
    .add(consularFeePygDec)
    .add(indiFeePygDec)
    .add(localBrokerDec);
  const totalCapitalizableDec = fobPygDec.add(addedLandedDec);

  const vatTaxableBaseDec = cifPygDec
    .add(customsDutyDec)
    .add(valuationFeePygDec)
    .add(consularFeePygDec)
    .add(indiFeePygDec);
  const importVatDec = vatTaxableBaseDec
    .mul(ErpDecimal.from(String(vatRatePct), 4), 4)
    .div(ErpDecimal.from('100', 4), 4)
    .round(0);
  const ireAdvanceDec = applyIreAdvance
    ? vatTaxableBaseDec.mul(ErpDecimal.from('0.004', 4), 4).round(0)
    : ErpDecimal.zero(0);
  const totalTaxesDec = customsDutyDec
    .add(valuationFeePygDec)
    .add(consularFeePygDec)
    .add(indiFeePygDec)
    .add(importVatDec)
    .add(ireAdvanceDec);

  return {
    fobUsd: Number(fobUsdDec.toFixed(4)),
    freightUsd: Number(freightUsdDec.toFixed(4)),
    insuranceUsd: Number(insuranceUsdDec.toFixed(4)),
    cifUsd: Number(cifUsdDec.toFixed(2)),
    customsExchangeRatePyg: Number(tcDec.toFixed(4)),
    fobPyg: Number(fobPygDec.toFixed(0)),
    freightPyg: Number(freightPygDec.toFixed(0)),
    insurancePyg: Number(insurancePygDec.toFixed(0)),
    cifPyg: Number(cifPygDec.toFixed(0)),
    customsDutyPyg: Number(customsDutyDec.toFixed(0)),
    valuationFeePyg: Number(valuationFeePygDec.toFixed(0)),
    consularFeePyg: Number(consularFeePygDec.toFixed(0)),
    indiFeePyg: Number(indiFeePygDec.toFixed(0)),
    localBrokerAndPortPyg: Number(localBrokerDec.toFixed(0)),
    addedLandedCostPyg: Number(addedLandedDec.toFixed(0)),
    totalCapitalizableLandedPyg: Number(totalCapitalizableDec.toFixed(0)),
    vatTaxableBasePyg: Number(vatTaxableBaseDec.toFixed(0)),
    vatRatePct,
    importVatPyg: Number(importVatDec.toFixed(0)),
    ireAdvancePyg: Number(ireAdvanceDec.toFixed(0)),
    totalCustomsTaxesPayablePyg: Number(totalTaxesDec.toFixed(0)),
  };
}

export type PyRemisionReasonCode =
  | 'TRASLADO_ENTRE_LOCALES'
  | 'VENTA'
  | 'COMPRA'
  | 'DEVOLUCION'
  | 'IMPORTACION'
  | 'EXPORTACION'
  | 'CONSIGNACION'
  | 'REPARACION';

export const PY_REMISION_REASONS_2026: ReadonlyArray<{
  code: PyRemisionReasonCode;
  sifenMotivoCode: number;
  label: string;
}> = [
  { code: 'TRASLADO_ENTRE_LOCALES', sifenMotivoCode: 5, label: '5 · Traslado entre locales de la empresa' },
  { code: 'VENTA', sifenMotivoCode: 1, label: '1 · Traslado por ventas' },
  { code: 'COMPRA', sifenMotivoCode: 3, label: '3 · Traslado por compras' },
  { code: 'DEVOLUCION', sifenMotivoCode: 6, label: '6 · Traslado de bienes por transformación / devolución' },
  { code: 'IMPORTACION', sifenMotivoCode: 8, label: '8 · Traslado por importación' },
  { code: 'EXPORTACION', sifenMotivoCode: 9, label: '9 · Traslado por exportación' },
  { code: 'CONSIGNACION', sifenMotivoCode: 2, label: '2 · Traslado por consignación' },
  { code: 'REPARACION', sifenMotivoCode: 7, label: '7 · Traslado por reparación / soporte técnico' },
];

export function validateParaguayRemisionInput(input: {
  reasonCode: string;
  originDepartmentCode: number;
  originAddress: string;
  destDepartmentCode: number;
  destAddress: string;
  driverName: string;
  driverDocNumber: string;
  vehiclePlate: string;
  transferStartDate: string;
  transferEndDate: string;
}): { valid: boolean; error?: string } {
  if (!PY_REMISION_REASONS_2026.some((r) => r.code === input.reasonCode)) {
    return { valid: false, error: 'Motivo de traslado inválido según catálogo DNIT.' };
  }
  if (
    !PY_DEPARTMENTS_SIFEN.some((d) => d.code === Number(input.originDepartmentCode)) ||
    !PY_DEPARTMENTS_SIFEN.some((d) => d.code === Number(input.destDepartmentCode))
  ) {
    return { valid: false, error: 'Código de departamento SIFEN (1..18) inválido para origen o destino.' };
  }
  if (input.originAddress.trim().length < 4 || input.destAddress.trim().length < 4) {
    return { valid: false, error: 'Debe indicar dirección completa de partida y punto de llegada.' };
  }
  if (input.driverName.trim().length < 3) {
    return { valid: false, error: 'Debe indicar el nombre completo del chofer.' };
  }
  const driverDoc = input.driverDocNumber.replace(/\D/g, '');
  if (driverDoc.length < 5 || driverDoc.length > 10) {
    return { valid: false, error: 'La Cédula de Identidad del chofer debe tener entre 5 y 10 dígitos.' };
  }
  const plateClean = input.vehiclePlate.trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,12}$/.test(plateClean)) {
    return { valid: false, error: 'La chapa del vehículo debe tener entre 4 y 12 caracteres válidos (ej. AABC-123).' };
  }
  if (input.transferEndDate.slice(0, 10) < input.transferStartDate.slice(0, 10)) {
    return { valid: false, error: 'La fecha de fin de traslado no puede ser anterior al inicio.' };
  }
  return { valid: true };
}

// ============================================================================
// VENTAS, POS MOSTRADOR, COBRANZAS, RETENCIONES SUFRIDAS Y NDE PARAGUAY 2026
// ============================================================================

export type PyPosPaymentMethodCode =
  | 'CASH_PYG'
  | 'CASH_USD'
  | 'SIPAP_TRANSFER'
  | 'CARD'
  | 'CHECK'
  | 'WHT_SUFFERED';

export const PY_POS_PAYMENT_METHODS_2026: ReadonlyArray<{
  code: PyPosPaymentMethodCode;
  label: string;
  currency: 'PYG' | 'USD';
}> = [
  { code: 'CASH_PYG', label: 'Efectivo Guaraníes (PYG)', currency: 'PYG' },
  { code: 'CASH_USD', label: 'Efectivo Dólares (USD)', currency: 'USD' },
  { code: 'SIPAP_TRANSFER', label: 'Transferencia SIPAP / SPI', currency: 'PYG' },
  { code: 'CARD', label: 'Tarjeta Débito / Crédito POS', currency: 'PYG' },
  { code: 'CHECK', label: 'Cheque Recibido (Ley 805/96)', currency: 'PYG' },
  { code: 'WHT_SUFFERED', label: 'Retención IVA / IRE Sufrida', currency: 'PYG' },
];

export interface PyPosSettlementComputation {
  valid: boolean;
  invoiceTotalPyg: number;
  cashPygTendered: number;
  cashUsdTendered: number;
  cashUsdEquivalentPyg: number;
  totalCashTenderedPyg: number;
  nonCashTotalPyg: number;
  appliedCashPyg: number;
  changeGivenPyg: number;
  totalAppliedPyg: number;
  remainingOpenPyg: number;
  error?: string;
}

export function computeParaguayPosSettlement2026(input: {
  invoiceTotalPyg: number;
  tenderedCashPyg?: number;
  cashUsd?: number;
  usdExchangeRate?: number;
  transferPyg?: number;
  cardPyg?: number;
  checkPyg?: number;
  whtSufferedPyg?: number;
}): PyPosSettlementComputation {
  const invoiceTotalPyg = Math.max(0, Math.round(Number(input.invoiceTotalPyg || 0)));
  const cashPygTendered = Math.max(0, Math.round(Number(input.tenderedCashPyg || 0)));
  const cashUsdTendered = Math.max(0, Number(input.cashUsd || 0));
  const fx = Math.max(1, Number(input.usdExchangeRate || 7550));
  const cashUsdEquivalentPyg = Math.round(cashUsdTendered * fx);
  const totalCashTenderedPyg = cashPygTendered + cashUsdEquivalentPyg;

  const transferPyg = Math.max(0, Math.round(Number(input.transferPyg || 0)));
  const cardPyg = Math.max(0, Math.round(Number(input.cardPyg || 0)));
  const checkPyg = Math.max(0, Math.round(Number(input.checkPyg || 0)));
  const whtSufferedPyg = Math.max(0, Math.round(Number(input.whtSufferedPyg || 0)));
  const nonCashTotalPyg = transferPyg + cardPyg + checkPyg + whtSufferedPyg;

  if (nonCashTotalPyg > invoiceTotalPyg) {
    return {
      valid: false,
      invoiceTotalPyg,
      cashPygTendered,
      cashUsdTendered,
      cashUsdEquivalentPyg,
      totalCashTenderedPyg,
      nonCashTotalPyg,
      appliedCashPyg: 0,
      changeGivenPyg: 0,
      totalAppliedPyg: nonCashTotalPyg,
      remainingOpenPyg: 0,
      error: `Los medios no efectivo (${nonCashTotalPyg.toLocaleString('es-PY')} Gs.) superan el saldo de la factura (${invoiceTotalPyg.toLocaleString('es-PY')} Gs.).`,
    };
  }

  const remainingForCash = Math.max(0, invoiceTotalPyg - nonCashTotalPyg);
  const appliedCashPyg = Math.min(totalCashTenderedPyg, remainingForCash);
  const changeGivenPyg = Math.max(0, totalCashTenderedPyg - appliedCashPyg);
  const totalAppliedPyg = nonCashTotalPyg + appliedCashPyg;
  const remainingOpenPyg = Math.max(0, invoiceTotalPyg - totalAppliedPyg);

  return {
    valid: true,
    invoiceTotalPyg,
    cashPygTendered,
    cashUsdTendered,
    cashUsdEquivalentPyg,
    totalCashTenderedPyg,
    nonCashTotalPyg,
    appliedCashPyg,
    changeGivenPyg,
    totalAppliedPyg,
    remainingOpenPyg,
  };
}

export function computeParaguayDebitMemoInterest2026(input: {
  principalPyg: number;
  monthlyInterestRatePct: number;
  daysLate: number;
  vatRatePct?: 10 | 5 | 0;
}): {
  principalPyg: number;
  monthlyInterestRatePct: number;
  daysLate: number;
  vatRatePct: 10 | 5 | 0;
  interestNetPyg: number;
  vatAmountPyg: number;
  totalDebitMemoPyg: number;
} {
  const principalPyg = Math.max(0, Math.round(Number(input.principalPyg || 0)));
  const monthlyInterestRatePct = Math.max(0, Number(input.monthlyInterestRatePct || 0));
  const daysLate = Math.max(0, Math.round(Number(input.daysLate || 0)));
  const vatRatePct: 10 | 5 | 0 = input.vatRatePct ?? 10;

  const interestNetPyg = Math.round(
    principalPyg * (monthlyInterestRatePct / 100) * (daysLate / 30)
  );
  const vatAmountPyg = Math.round((interestNetPyg * vatRatePct) / 100);
  return {
    principalPyg,
    monthlyInterestRatePct,
    daysLate,
    vatRatePct,
    interestNetPyg,
    vatAmountPyg,
    totalDebitMemoPyg: interestNetPyg + vatAmountPyg,
  };
}

export function computeParaguayCustomerWht2026(input: {
  invoiceVatPyg: number;
  withholdingRatePct: 30 | 70 | 100 | number;
}): {
  invoiceVatPyg: number;
  withholdingRatePct: number;
  retainedVatPyg: number;
  whtCode: 'RET-IVA-30' | 'RET-IVA-70' | 'RET-IVA-100';
} {
  const invoiceVatPyg = Math.max(0, Math.round(Number(input.invoiceVatPyg || 0)));
  const rate = Math.max(0, Number(input.withholdingRatePct || 30));
  const retainedVatPyg = Math.round((invoiceVatPyg * rate) / 100);
  const whtCode: 'RET-IVA-30' | 'RET-IVA-70' | 'RET-IVA-100' =
    rate >= 100 ? 'RET-IVA-100' : rate >= 70 ? 'RET-IVA-70' : 'RET-IVA-30';
  return {
    invoiceVatPyg,
    withholdingRatePct: rate,
    retainedVatPyg,
    whtCode,
  };
}

// ============================================================================
// MOTOR NORMATIVO LABORAL PARAGUAY NOVIEMBRE 2026 (IPS / MTESS / CÓDIGO LABORAL)
// ============================================================================

export type PyWorkShiftType = 'DIURNO' | 'NOCTURNO' | 'MIXTO';
export type PyPayrollType = 'REGULAR' | 'BONUS_AGUINALDO';
export type PyTerminationSettlementType =
  | 'RESIGNATION'
  | 'DISMISSAL_UNJUSTIFIED'
  | 'DISMISSAL_JUSTIFIED'
  | 'MUTUAL_AGREEMENT';

export interface PyVacationQuotaResult {
  yearsOfService: number;
  monthsRemainder: number;
  causedQuotaDays: number;
  tierQuotaDays: number;
  proportionalDays: number;
  tierLabel: string;
}

function parseUtcYmd(iso: string): Date {
  const clean = (iso ?? '').slice(0, 10);
  const [y, m, d] = clean.split('-').map((n) => Number(n));
  if (!y || !m || !d) return new Date(Date.UTC(2026, 0, 1));
  return new Date(Date.UTC(y, m - 1, d));
}

/**
 * Escala de vacaciones anuales causadas y proporcionales según Art. 218 y 221 del Código del Trabajo (Paraguay).
 */
export function computeParaguayVacationQuota2026(
  startDateIso: string,
  asOfDateIso: string
): PyVacationQuotaResult {
  const start = parseUtcYmd(startDateIso);
  const asOf = parseUtcYmd(asOfDateIso);

  if (asOf.getTime() < start.getTime()) {
    return {
      yearsOfService: 0,
      monthsRemainder: 0,
      causedQuotaDays: 0,
      tierQuotaDays: 12,
      proportionalDays: 0,
      tierLabel: 'Sin antigüedad cumplida (< 1 año)',
    };
  }

  let years = asOf.getUTCFullYear() - start.getUTCFullYear();
  const monthDiff = asOf.getUTCMonth() - start.getUTCMonth();
  const dayDiff = asOf.getUTCDate() - start.getUTCDate();
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
    years -= 1;
  }
  years = Math.max(0, years);

  let totalMonths =
    (asOf.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (asOf.getUTCMonth() - start.getUTCMonth());
  if (asOf.getUTCDate() < start.getUTCDate()) {
    totalMonths -= 1;
  }
  totalMonths = Math.max(0, totalMonths);
  const monthsRemainder = totalMonths - years * 12;

  let tierQuotaDays = 12;
  let tierLabel = 'De 1 a 5 años (12 días hábiles · Art. 218 inc. a)';
  if (years > 10) {
    tierQuotaDays = 30;
    tierLabel = 'Más de 10 años (30 días hábiles · Art. 218 inc. c)';
  } else if (years > 5) {
    tierQuotaDays = 18;
    tierLabel = 'Más de 5 a 10 años (18 días hábiles · Art. 218 inc. b)';
  } else if (years === 0) {
    tierQuotaDays = 12;
    tierLabel = 'Menor a 1 año (0 causados; proporcional Art. 221)';
  }

  const causedQuotaDays = years >= 1 ? tierQuotaDays : 0;
  const proportionalDays = Number(((tierQuotaDays * monthsRemainder) / 12).toFixed(2));

  return {
    yearsOfService: years,
    monthsRemainder,
    causedQuotaDays,
    tierQuotaDays,
    proportionalDays,
    tierLabel,
  };
}

export interface PyPayrollSlipInput {
  baseMonthlySalaryPyg: number;
  salaryUnit?: 'MONTHLY' | 'DAILY';
  workedDays?: number;
  shiftType?: PyWorkShiftType;
  applyNightSurcharge?: boolean;
  overtime50Hours?: number;
  overtime100Hours?: number;
  commissionsPyg?: number;
  childrenCount?: number;
  ipsSubject?: boolean;
  otherDeductionsPyg?: number;
  payrollType?: PyPayrollType;
  ytdTaxableEarningsPyg?: number;
}

export interface PyPayrollSlipComputation {
  payrollType: PyPayrollType;
  salaryUnit: 'MONTHLY' | 'DAILY';
  shiftType: PyWorkShiftType;
  workedDays: number;
  baseSalaryPyg: number;
  proportionalSalaryPyg: number;
  nightSurchargePyg: number;
  hourlyRatePyg: number;
  overtime50Hours: number;
  overtime50Pyg: number;
  overtime100Hours: number;
  overtime100Pyg: number;
  commissionsPyg: number;
  familyBonusPyg: number;
  ipsTaxableBasePyg: number;
  ipsEmployee9Pyg: number;
  ipsEmployer165Pyg: number;
  ipsEmployerBreakdown: {
    ipsPrevision14Pyg: number;
    mspbs15Pyg: number;
    snppSinafocal1Pyg: number;
  };
  aguinaldoProvisionPyg: number;
  otherDeductionsPyg: number;
  totalEarningsPyg: number;
  totalDeductionsPyg: number;
  netPayablePyg: number;
  warnings: string[];
}

/**
 * Liquidador de haberes, IPS (9% / 16,5%), horas extra (50% / 100%),
 * bonificación familiar 5% SML (Art. 261 CT) y aguinaldo 1/12 vigente a nov. 2026.
 */
export function computeParaguayPayrollSlip2026(
  input: PyPayrollSlipInput
): PyPayrollSlipComputation {
  const payrollType: PyPayrollType = input.payrollType ?? 'REGULAR';
  const salaryUnit: 'MONTHLY' | 'DAILY' = input.salaryUnit ?? 'MONTHLY';
  const shiftType: PyWorkShiftType = input.shiftType ?? 'DIURNO';
  const defaultDays = salaryUnit === 'DAILY' ? 26 : 30;
  const rawWorkedDays = Number(input.workedDays ?? defaultDays);
  const workedDays = Number.isFinite(rawWorkedDays) && rawWorkedDays > 0 ? rawWorkedDays : 0;
  const baseSalaryDec = Number.isFinite(Number(input.baseMonthlySalaryPyg)) && Number(input.baseMonthlySalaryPyg) > 0
    ? ErpDecimal.from(String(Number(input.baseMonthlySalaryPyg)), 4).round(0)
    : ErpDecimal.zero(0);
  const ot50Hours = Number.isFinite(Number(input.overtime50Hours ?? 0)) && Number(input.overtime50Hours ?? 0) > 0
    ? Number(input.overtime50Hours ?? 0)
    : 0;
  const ot100Hours = Number.isFinite(Number(input.overtime100Hours ?? 0)) && Number(input.overtime100Hours ?? 0) > 0
    ? Number(input.overtime100Hours ?? 0)
    : 0;
  const commissionsDec = Number.isFinite(Number(input.commissionsPyg ?? 0)) && Number(input.commissionsPyg ?? 0) > 0
    ? ErpDecimal.from(String(Number(input.commissionsPyg ?? 0)), 4).round(0)
    : ErpDecimal.zero(0);
  const childrenCount = Math.max(0, Math.trunc(Number(input.childrenCount ?? 0)));
  const ipsSubject = input.ipsSubject !== false;
  const otherDedDec = Number.isFinite(Number(input.otherDeductionsPyg ?? 0)) && Number(input.otherDeductionsPyg ?? 0) > 0
    ? ErpDecimal.from(String(Number(input.otherDeductionsPyg ?? 0)), 4).round(0)
    : ErpDecimal.zero(0);
  const baseSalaryPyg = Number(baseSalaryDec.toFixed(0));
  const otherDeductionsPyg = Number(otherDedDec.toFixed(0));
  const warnings: string[] = [];

  if (payrollType === 'BONUS_AGUINALDO') {
    const ytdDec = Number.isFinite(Number(input.ytdTaxableEarningsPyg ?? 0)) && Number(input.ytdTaxableEarningsPyg ?? 0) > 0
      ? ErpDecimal.from(String(Number(input.ytdTaxableEarningsPyg ?? 0)), 4).round(0)
      : ErpDecimal.zero(0);
    const aguinaldoDec = ytdDec.div('12', 4).round(0);
    const netDec = aguinaldoDec.sub(otherDedDec);
    const safeNet = netDec.lt(0) ? ErpDecimal.zero(0) : netDec;
    const aguinaldoPyg = Number(aguinaldoDec.toFixed(0));
    return {
      payrollType,
      salaryUnit,
      shiftType,
      workedDays,
      baseSalaryPyg,
      proportionalSalaryPyg: aguinaldoPyg,
      nightSurchargePyg: 0,
      hourlyRatePyg: 0,
      overtime50Hours: 0,
      overtime50Pyg: 0,
      overtime100Hours: 0,
      overtime100Pyg: 0,
      commissionsPyg: 0,
      familyBonusPyg: 0,
      ipsTaxableBasePyg: 0,
      ipsEmployee9Pyg: 0,
      ipsEmployer165Pyg: 0,
      ipsEmployerBreakdown: {
        ipsPrevision14Pyg: 0,
        mspbs15Pyg: 0,
        snppSinafocal1Pyg: 0,
      },
      aguinaldoProvisionPyg: 0,
      otherDeductionsPyg,
      totalEarningsPyg: aguinaldoPyg,
      totalDeductionsPyg: otherDeductionsPyg,
      netPayablePyg: Number(safeNet.toFixed(0)),
      warnings,
    };
  }

  const proportionalSalaryDec =
    salaryUnit === 'DAILY'
      ? baseSalaryDec.mul(ErpDecimal.from(String(workedDays), 4), 4).round(0)
      : workedDays === 30
        ? baseSalaryDec
        : baseSalaryDec
            .mul(ErpDecimal.from(String(workedDays), 4), 4)
            .div(ErpDecimal.from('30', 4), 4)
            .round(0);

  const nightSurchargeDec =
    shiftType === 'NOCTURNO' && input.applyNightSurcharge
      ? proportionalSalaryDec.mul(ErpDecimal.from('0.3', 4), 4).round(0)
      : ErpDecimal.zero(0);

  const equivalentFullMonthDec =
    salaryUnit === 'DAILY' ? baseSalaryDec.mul(ErpDecimal.from('26', 4), 4).round(0) : baseSalaryDec;
  const effectiveMonthlyWithNightDec =
    shiftType === 'NOCTURNO' && input.applyNightSurcharge
      ? equivalentFullMonthDec.add(equivalentFullMonthDec.mul(ErpDecimal.from('0.3', 4), 4).round(0))
      : equivalentFullMonthDec;

  const equivalentFullMonthPyg = Number(equivalentFullMonthDec.toFixed(0));
  const effectiveMonthlyWithNightPyg = Number(effectiveMonthlyWithNightDec.toFixed(0));

  const requiredMinMonthly =
    shiftType === 'NOCTURNO'
      ? PARAGUAY_NORMATIVE_2026.minWageNightMonthlyPyg
      : PARAGUAY_NORMATIVE_2026.minWageMonthlyPyg;

  if (effectiveMonthlyWithNightPyg > 0 && effectiveMonthlyWithNightPyg < requiredMinMonthly) {
    warnings.push(
      `Remuneración inferior al Salario Mínimo Legal vigente (${requiredMinMonthly.toLocaleString('es-PY')} Gs. para turno ${shiftType}).`
    );
  }

  const hourlyRateDec =
    salaryUnit === 'DAILY'
      ? baseSalaryDec.div(ErpDecimal.from('8', 4), 4).round(0)
      : baseSalaryDec.div(ErpDecimal.from('240', 4), 4).round(0);
  const overtime50Dec = hourlyRateDec
    .mul(ErpDecimal.from(String(ot50Hours), 4), 4)
    .mul(ErpDecimal.from('1.5', 4), 4)
    .round(0);
  const overtime100Dec = hourlyRateDec
    .mul(ErpDecimal.from(String(ot100Hours), 4), 4)
    .mul(ErpDecimal.from('2', 4), 4)
    .round(0);

  // Art. 261 CT: Bonificación Familiar 5% del SML por hijo hasta 200% del SML (Gs. 6.088.000)
  const familyBonusThreshold = PARAGUAY_NORMATIVE_2026.minWageMonthlyPyg * 2;
  const familyBonusDec =
    childrenCount > 0 && equivalentFullMonthPyg <= familyBonusThreshold
      ? ErpDecimal.from(String(PARAGUAY_NORMATIVE_2026.familyBonusPerChildPyg), 0).mul(
          ErpDecimal.from(String(childrenCount), 0),
          0
        )
      : ErpDecimal.zero(0);

  if (childrenCount > 0 && equivalentFullMonthPyg > familyBonusThreshold) {
    warnings.push(
      `Salario superior a 2x SML (Gs. ${familyBonusThreshold.toLocaleString('es-PY')}): sin derecho legal a Bonificación Familiar (Art. 261 CT).`
    );
  }

  const ipsTaxableBaseDec = proportionalSalaryDec
    .add(nightSurchargeDec)
    .add(overtime50Dec)
    .add(overtime100Dec)
    .add(commissionsDec);

  const ipsEmployee9Dec = ipsSubject
    ? ipsTaxableBaseDec
        .mul(ErpDecimal.from(String(PARAGUAY_NORMATIVE_2026.ipsEmployeePct), 4), 4)
        .div(ErpDecimal.from('100', 4), 4)
        .round(0)
    : ErpDecimal.zero(0);
  const ipsEmployer165Dec = ipsSubject
    ? ipsTaxableBaseDec
        .mul(ErpDecimal.from(String(PARAGUAY_NORMATIVE_2026.ipsEmployerPct), 4), 4)
        .div(ErpDecimal.from('100', 4), 4)
        .round(0)
    : ErpDecimal.zero(0);

  const ipsPrevision14Dec = ipsSubject
    ? ipsTaxableBaseDec.mul(ErpDecimal.from('0.14', 4), 4).round(0)
    : ErpDecimal.zero(0);
  const mspbs15Dec = ipsSubject
    ? ipsTaxableBaseDec.mul(ErpDecimal.from('0.015', 4), 4).round(0)
    : ErpDecimal.zero(0);
  const rawSnpp = ipsEmployer165Dec.sub(ipsPrevision14Dec).sub(mspbs15Dec);
  const snppSinafocal1Dec = rawSnpp.lt(0) ? ErpDecimal.zero(0) : rawSnpp;

  const aguinaldoProvisionDec = ipsTaxableBaseDec
    .div(ErpDecimal.from('12', 4), 4)
    .round(0);
  const totalEarningsDec = ipsTaxableBaseDec.add(familyBonusDec);
  const totalDeductionsDec = ipsEmployee9Dec.add(otherDedDec);
  const netPayableDec = totalEarningsDec.sub(totalDeductionsDec);

  return {
    payrollType,
    salaryUnit,
    shiftType,
    workedDays,
    baseSalaryPyg,
    proportionalSalaryPyg: Number(proportionalSalaryDec.toFixed(0)),
    nightSurchargePyg: Number(nightSurchargeDec.toFixed(0)),
    hourlyRatePyg: Number(hourlyRateDec.toFixed(0)),
    overtime50Hours: ot50Hours,
    overtime50Pyg: Number(overtime50Dec.toFixed(0)),
    overtime100Hours: ot100Hours,
    overtime100Pyg: Number(overtime100Dec.toFixed(0)),
    commissionsPyg: Number(commissionsDec.toFixed(0)),
    familyBonusPyg: Number(familyBonusDec.toFixed(0)),
    ipsTaxableBasePyg: Number(ipsTaxableBaseDec.toFixed(0)),
    ipsEmployee9Pyg: Number(ipsEmployee9Dec.toFixed(0)),
    ipsEmployer165Pyg: Number(ipsEmployer165Dec.toFixed(0)),
    ipsEmployerBreakdown: {
      ipsPrevision14Pyg: Number(ipsPrevision14Dec.toFixed(0)),
      mspbs15Pyg: Number(mspbs15Dec.toFixed(0)),
      snppSinafocal1Pyg: Number(snppSinafocal1Dec.toFixed(0)),
    },
    aguinaldoProvisionPyg: Number(aguinaldoProvisionDec.toFixed(0)),
    otherDeductionsPyg,
    totalEarningsPyg: Number(totalEarningsDec.toFixed(0)),
    totalDeductionsPyg: Number(totalDeductionsDec.toFixed(0)),
    netPayablePyg: Number(netPayableDec.toFixed(0)),
    warnings,
  };
}

export interface PyFinalSettlementInput {
  startDate: string;
  terminationDate: string;
  terminationType: PyTerminationSettlementType;
  monthlySalaryPyg: number;
  avgLast6MonthsPyg?: number;
  workedDaysInFinalMonth: number;
  unusedAccruedVacationDays?: number;
  ytdTaxableEarningsPyg: number;
  preavisoGiven?: boolean;
  ipsSubject?: boolean;
  otherDeductionsPyg?: number;
}

export interface PyFinalSettlementResult {
  terminationType: PyTerminationSettlementType;
  yearsOfService: number;
  monthsRemainder: number;
  dailySalaryPyg: number;
  finalMonthSalaryPyg: number;
  vacationsCausedDays: number;
  vacationsCausedPyg: number;
  vacationsProportionalDays: number;
  vacationsProportionalPyg: number;
  aguinaldoProportionalPyg: number;
  preavisoDays: number;
  preavisoPyg: number;
  indemnizacionDays: number;
  indemnizacionPyg: number;
  ipsTaxableBasePyg: number;
  ipsDeductionPyg: number;
  otherDeductionsPyg: number;
  grossSettlementPyg: number;
  netSettlementPyg: number;
}

/**
 * Liquidación final de haberes según Código del Trabajo de Paraguay
 * (Preaviso Art. 87, Indemnización Art. 91/94, Vacaciones Art. 218/221, Aguinaldo Art. 243).
 */
export function computeParaguayFinalSettlement2026(
  input: PyFinalSettlementInput
): PyFinalSettlementResult {
  const tenure = computeParaguayVacationQuota2026(input.startDate, input.terminationDate);
  const monthlySalaryPyg = Math.max(0, Math.round(Number(input.monthlySalaryPyg || 0)));
  const avgLast6 = Math.max(
    monthlySalaryPyg,
    Math.round(Number(input.avgLast6MonthsPyg ?? monthlySalaryPyg))
  );
  const dailySalaryPyg = Math.round(avgLast6 / 30);
  const workedDaysFinal = Math.max(0, Math.min(31, Number(input.workedDaysInFinalMonth || 0)));
  const finalMonthSalaryPyg = Math.round((monthlySalaryPyg / 30) * workedDaysFinal);

  const vacationsCausedDays = Math.max(0, Number(input.unusedAccruedVacationDays ?? 0));
  const vacationsCausedPyg = Math.round(vacationsCausedDays * dailySalaryPyg);
  const vacationsProportionalDays = tenure.proportionalDays;
  const vacationsProportionalPyg = Math.round(vacationsProportionalDays * dailySalaryPyg);

  const ytd = Math.max(0, Math.round(Number(input.ytdTaxableEarningsPyg || 0)));
  const aguinaldoProportionalPyg = Math.round((ytd + finalMonthSalaryPyg) / 12);

  let preavisoDays = 0;
  let indemnizacionDays = 0;

  if (input.terminationType === 'DISMISSAL_UNJUSTIFIED') {
    if (!input.preavisoGiven) {
      if (tenure.yearsOfService < 1) preavisoDays = 30;
      else if (tenure.yearsOfService <= 5) preavisoDays = 45;
      else if (tenure.yearsOfService <= 10) preavisoDays = 60;
      else preavisoDays = 90;
    }
    const computableYears = tenure.yearsOfService + (tenure.monthsRemainder > 6 ? 1 : 0);
    const daysPerYear = tenure.yearsOfService >= 10 ? 30 : 15; // Art. 91 y Art. 94 Estabilidad 10 años
    indemnizacionDays = computableYears * daysPerYear;
  }

  const preavisoPyg = Math.round(preavisoDays * dailySalaryPyg);
  const indemnizacionPyg = Math.round(indemnizacionDays * dailySalaryPyg);

  const ipsTaxableBasePyg = finalMonthSalaryPyg;
  const ipsDeductionPyg =
    input.ipsSubject !== false
      ? Math.round(ipsTaxableBasePyg * (PARAGUAY_NORMATIVE_2026.ipsEmployeePct / 100))
      : 0;
  const otherDeductionsPyg = Math.max(0, Math.round(Number(input.otherDeductionsPyg ?? 0)));

  const grossSettlementPyg =
    finalMonthSalaryPyg +
    vacationsCausedPyg +
    vacationsProportionalPyg +
    aguinaldoProportionalPyg +
    preavisoPyg +
    indemnizacionPyg;

  const netSettlementPyg = Math.max(0, grossSettlementPyg - ipsDeductionPyg - otherDeductionsPyg);

  return {
    terminationType: input.terminationType,
    yearsOfService: tenure.yearsOfService,
    monthsRemainder: tenure.monthsRemainder,
    dailySalaryPyg,
    finalMonthSalaryPyg,
    vacationsCausedDays,
    vacationsCausedPyg,
    vacationsProportionalDays,
    vacationsProportionalPyg,
    aguinaldoProportionalPyg,
    preavisoDays,
    preavisoPyg,
    indemnizacionDays,
    indemnizacionPyg,
    ipsTaxableBasePyg,
    ipsDeductionPyg,
    otherDeductionsPyg,
    grossSettlementPyg,
    netSettlementPyg,
  };
}
