import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import type {
  ErpDataScope,
  ErpMembershipStatus,
  ErpRoleCode,
} from './erp-rbac-domain';
import type {
  PyDocTypeCode,
  PyLegalEntityType,
  PyTaxRegime,
  PyTimbradoType,
  TimbradoHealthStatus,
} from '@/lib/paraguay-catalog-2026';

export type ExchangeRateDisplayMode = 'DIRECT' | 'INDIRECT';
export type PeriodStatus =
  | 'UNLOCKED'
  | 'UNLOCKED_EXCEPT_SALES'
  | 'CLOSING_PERIOD'
  | 'LOCKED';
export type ValuationMethod =
  | 'MOVING_AVERAGE'
  | 'FIFO'
  | 'STANDARD'
  | 'SERIAL_BATCH';
export type GlDeterminationMode = 'CLASSIC' | 'ADVANCED';
export type NegativeStockMode = 'BLOCK' | 'WARN' | 'ALLOW';
export type EffectivePriceMode =
  | 'HIERARCHY_FIRST'
  | 'LOWEST_PRICE'
  | 'HIGHEST_PRICE';
export type DataOwnershipMode =
  | 'BY_DOCUMENT_ONLY'
  | 'BY_BP_ONLY'
  | 'BY_BP_AND_DOCUMENT';
export type DataOwnershipPermission = 'FULL' | 'READ_ONLY' | 'NONE';
export type PermissionLevel = 'FULL' | 'READ_ONLY' | 'NONE';
export type OpeningBalanceCategory =
  | 'GL_ACCOUNT'
  | 'BUSINESS_PARTNER'
  | 'INVENTORY';
export type LicenseType =
  | 'PROFESSIONAL'
  | 'LIMITED_LOGISTICS'
  | 'LIMITED_CRM'
  | 'LIMITED_FINANCIALS'
  | 'INDIRECT_ACCESS'
  | 'B1I_INTEGRATION';

export class Mod01ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'Mod01ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface FxConversionInput {
  amount: string | number | bigint | ErpDecimal;
  rate: string | number | bigint | ErpDecimal;
  displayMode: ExchangeRateDisplayMode;
  decimals?: number;
}

export interface FxConversionResult {
  localAmount: string;
  exactAmount: string;
  mode: ExchangeRateDisplayMode;
}

/**
 * Convierte un monto extranjero a moneda local usando ErpDecimal (cero IEEE-754).
 * DIRECT: foreign * rate. INDIRECT: foreign / rate.
 */
export function convertCurrencyDirectIndirect(
  input: FxConversionInput
): FxConversionResult {
  const decimals = input.decimals ?? 4;
  const amountDec = ErpDecimal.from(input.amount, 8);
  const rateDec = ErpDecimal.from(input.rate, 8);
  if (rateDec.lte(0)) {
    throw new Mod01ApiError(
      400,
      'ADM_INVALID_EXCHANGE_RATE',
      'La tasa de cambio debe ser estrictamente positiva.'
    );
  }

  const exact =
    input.displayMode === 'DIRECT'
      ? amountDec.mul(rateDec, 8, 'HALF_UP')
      : amountDec.div(rateDec, 8, 'HALF_UP');

  return {
    localAmount: exact.round(decimals, 'HALF_UP').toFixed(decimals),
    exactAmount: exact.toFixed(8),
    mode: input.displayMode,
  };
}

export interface TriangulationInput {
  amount: string | number | bigint | ErpDecimal;
  foreignToSystemRate: string | number | bigint | ErpDecimal;
  systemToLocalRate: string | number | bigint | ErpDecimal;
  foreignToSystemMode: ExchangeRateDisplayMode;
  systemToLocalMode: ExchangeRateDisplayMode;
  decimals?: number;
}

/**
 * Triangula moneda extranjera -> moneda del sistema -> moneda local sin redondeo prematuro.
 */
export function triangulateCurrencyViaSystem(
  input: TriangulationInput
): { systemAmount: string; localAmount: string; impliedRate: string } {
  const decimals = input.decimals ?? 4;
  const step1 = convertCurrencyDirectIndirect({
    amount: input.amount,
    rate: input.foreignToSystemRate,
    displayMode: input.foreignToSystemMode,
    decimals: 8,
  });
  const step2 = convertCurrencyDirectIndirect({
    amount: step1.exactAmount,
    rate: input.systemToLocalRate,
    displayMode: input.systemToLocalMode,
    decimals,
  });

  const amountDec = ErpDecimal.from(input.amount, 8);
  const impliedRate = amountDec.isZero()
    ? '0.00000000'
    : ErpDecimal.from(step2.exactAmount, 8).div(amountDec, 8, 'HALF_UP').toFixed(8);

  return {
    systemAmount: ErpDecimal.from(step1.exactAmount, 8)
      .round(decimals, 'HALF_UP')
      .toFixed(decimals),
    localAmount: step2.localAmount,
    impliedRate,
  };
}

const FORBIDDEN_SQL_KEYWORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'TRUNCATE',
  'CREATE',
  'GRANT',
  'REVOKE',
  'EXECUTE',
  'EXEC',
  'CALL',
  'COPY',
  'DO',
  'SET',
  'RESET',
  'VACUUM',
  'LOCK',
  'MERGE',
  'REPLACE',
  'COMMENT',
  'SECURITY',
  'PG_SLEEP',
  'PG_TERMINATE_BACKEND',
  'DBLINK',
];

const FORBIDDEN_ALERT_FUNCTIONS_AND_TABLES =
  /\b(set_config|current_setting|pg_catalog|information_schema|pg_shadow|pg_authid|pg_roles|pg_user|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|pg_stat_activity|pg_settings|lo_import|lo_export|query_to_xml|(?:iam|wal|ws|sc)_[a-z0-9_]+|sitto_schema_migrations|adm_users|adm_erp_sessions|adm_erp_invites|adm_company_auth_policies|adm_company_access_invites|adm_company_invite_redemptions|adm_pii_access_log|sifen_company_config|sifen_company_configs|pos_operators|sls_pos_operators|hr_employees|hr_payroll_batches|hr_payroll_batch_lines|erp_credential_hash|pin_hash|token_hash|password_hash|mfa_secret|csc_encrypted|cert_pem_encrypted|key_pem_encrypted)\b/i;

function stripSqlCommentsAndLiterals(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n\r]*/g, ' ')
    .replace(/'([^']|'')*'/g, "''");
}

/**
 * Valida estrictamente que una consulta de Alerta de Usuario o Búsqueda Formateada
 * sea únicamente SELECT/WITH de lectura sin stacked statements ni DML/DDL.
 */
export function validateReadOnlyAlertSql(rawSql: string): string {
  const trimmed = rawSql.trim();
  if (!trimmed) {
    throw new Mod01ApiError(
      400,
      'ADM_ALERT_SQL_UNSAFE',
      'La consulta SQL de alerta no puede estar vacía.'
    );
  }

  // Permitir un único punto y coma final opcional, prohibiendo múltiples sentencias
  const withoutTrailingSemi = trimmed.endsWith(';')
    ? trimmed.slice(0, -1).trim()
    : trimmed;

  const cleaned = stripSqlCommentsAndLiterals(withoutTrailingSemi);
  if (cleaned.includes(';')) {
    throw new Mod01ApiError(
      400,
      'ADM_ALERT_SQL_UNSAFE',
      'Consulta bloqueada: no se permiten múltiples sentencias SQL encadenadas.'
    );
  }

  const normalizedUpper = cleaned.trim().toUpperCase();
  if (!normalizedUpper.startsWith('SELECT') && !normalizedUpper.startsWith('WITH')) {
    throw new Mod01ApiError(
      400,
      'ADM_ALERT_SQL_UNSAFE',
      'Consulta bloqueada: solo se permiten sentencias SELECT o CTE WITH de solo lectura.'
    );
  }

  for (const kw of FORBIDDEN_SQL_KEYWORDS) {
    const regex = new RegExp(`\\b${kw}\\b`, 'i');
    if (regex.test(cleaned)) {
      throw new Mod01ApiError(
        400,
        'ADM_ALERT_SQL_UNSAFE',
        `Consulta bloqueada por seguridad: palabra reservada prohibida (${kw}).`
      );
    }
  }

  if (/\bINTO\b/i.test(cleaned)) {
    throw new Mod01ApiError(
      400,
      'ADM_ALERT_SQL_UNSAFE',
      'Consulta bloqueada: SELECT INTO no está permitido en modo solo lectura.'
    );
  }

  if (FORBIDDEN_ALERT_FUNCTIONS_AND_TABLES.test(cleaned)) {
    throw new Mod01ApiError(
      403,
      'ADM_ALERT_SQL_FORBIDDEN_IDENTIFIER',
      'Consulta bloqueada: referencia tablas del sistema, credenciales o funciones administrativas restringidas.'
    );
  }

  return withoutTrailingSemi;
}

export function validateInstallmentPercentagesSum100(
  installments: Array<{ percentage: string | number }>
): void {
  if (!installments.length) {
    throw new Mod01ApiError(
      400,
      'ADM_PAYMENT_TERMS_INVALID_SUM',
      'La condición de pago debe incluir al menos una cuota.'
    );
  }
  const total = ErpDecimal.sum(
    installments.map((item) => item.percentage),
    6
  );
  if (!total.eq(100)) {
    throw new Mod01ApiError(
      400,
      'ADM_PAYMENT_TERMS_INVALID_SUM',
      `La suma de porcentajes de cuotas debe ser exactamente 100.00% (actual: ${total.toFixed(2)}%).`
    );
  }
}

export interface Mod01CompanyDto {
  companyId: number;
  companyCode: string;
  legalName: string;
  tradeName: string | null;
  taxId: string | null;
  isTaxReady?: boolean;
  additionalTaxId: string | null;
  countryCode: string;
  localizationCode: string;
  languageCode: string;
  addressStreet: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressZip: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  logoUrl: string | null;
  headerImageUrl: string | null;
  documentFooterNote: string | null;
  defaultPaperFormat: 'A4' | 'OFICIO';
  legalEntityType: PyLegalEntityType;
  taxRegime: PyTaxRegime;
  economicActivityCode: string | null;
  economicActivityDesc: string | null;
  secondaryActivityCode: string | null;
  secondaryActivityDesc: string | null;
  pyDepartmentCode: number | null;
  pyDistrictName: string | null;
  pyCityName: string | null;
  legalRepresentativeName: string | null;
  legalRepresentativeDoc: string | null;
  accountantName: string | null;
  accountantRuc: string | null;
  accountantLicense: string | null;
  isWithholdingAgentIva: boolean;
  isWithholdingAgentIre: boolean;
  isSifenObligated: boolean;
  isRg90Obligated: boolean;
  status: string;
  hasPostedTransactions: boolean;
  version: number;
}

export interface Mod01PyTimbradoDto {
  timbradoId: number;
  companyId: number;
  branchId: number | null;
  timbradoNumber: string;
  timbradoType: PyTimbradoType;
  docTypeCode: PyDocTypeCode;
  establishmentCode: string;
  emissionPointCode: string;
  validFrom: string;
  validTo: string;
  numberFrom: number;
  numberTo: number;
  nextNumber: number;
  cscId: string | null;
  isContingency: boolean;
  isActive: boolean;
  healthStatus: TimbradoHealthStatus;
  daysRemaining: number;
  remainingNumbers: number;
  canIssue: boolean;
  warningMessage: string | null;
}

export interface Mod01CompanySettingsDto {
  companyId: number;
  localCurrency: string;
  systemCurrency: string;
  defaultAccountCurrency: 'LOCAL' | 'ALL_CURRENCIES';
  exchangeRateDisplayMode: ExchangeRateDisplayMode;
  usePerpetualInventory: boolean;
  manageCostPerWarehouse: boolean;
  defaultValuationMethod: ValuationMethod;
  glDeterminationMode: GlDeterminationMode;
  useSegmentationAccounts: boolean;
  isMultiBranchEnabled: boolean;
  enableFixedAssets: boolean;
  enableExtendedTaxReporting: boolean;
  enableSeparateNetGrossPrice: boolean;
  decimalsAmounts: number;
  decimalsPrices: number;
  decimalsRates: number;
  decimalsQuantities: number;
  decimalsPercentages: number;
  roundingMethod: 'BY_CURRENCY' | 'BY_DOCUMENT';
  roundingTieBreaker: 'HALF_UP' | 'HALF_EVEN';
  dateFormat: string;
  thousandSeparator: string;
  decimalSeparator: string;
  checkCreditLimit: boolean;
  checkCommitmentLimit: boolean;
  creditLimitTriggerDocs: string[];
  enableDunning: boolean;
  allowNegativeStock: NegativeStockMode;
  blockNegStockByWarehouse: boolean;
  manageBatchSerialMode: 'ON_EVERY_TRANS' | 'ON_RELEASE_ONLY';
  effectivePriceMode: EffectivePriceMode;
  autoAddWarehousesToItems: boolean;
  enableCostAccounting: boolean;
  activeCostDimensions: number;
  enableBudget: boolean;
  budgetDeviationAction: 'BLOCK' | 'WARN' | 'IGNORE';
  cashFlowAssignmentMode: 'MANDATORY' | 'WARNING' | 'OPTIONAL' | 'IGNORE';
  maxDaysForCancellingDocs: number;
  enableApprovalProcess: boolean;
  enableApprovalInDiApi: boolean;
  enableDataOwnership: boolean;
  dataOwnershipMode: DataOwnershipMode;
  enablePersonalDataProtection: boolean;
  blockPostingIfRateMissing: boolean;
  attachmentsStorageBucket: string | null;
  maxAttachmentSizeMb: number;
  version: number;
}

export interface Mod01BranchDto {
  branchId: number;
  companyId: number;
  branchCode: string;
  name: string;
  isMainBranch: boolean;
  isActive: boolean;
  taxIdOverride: string | null;
  addressCity: string | null;
  addressCountry: string | null;
  version: number;
}

export interface Mod01PostingPeriodDto {
  periodId: number;
  companyId: number;
  periodCode: string;
  periodName: string;
  fiscalYear: number;
  periodCategory: string;
  subperiodType: 'YEAR' | 'QUARTER' | 'MONTH' | 'DAYS';
  subperiodNum: number;
  periodIndId: number;
  postingDateFrom: string;
  postingDateTo: string;
  dueDateFrom: string;
  dueDateTo: string;
  taxDateFrom: string;
  taxDateTo: string;
  periodStatus: PeriodStatus;
  autoLockDaysAfter: number | null;
  version: number;
}

export interface Mod01DocumentSeriesDto {
  seriesId: number;
  companyId: number;
  objType: number;
  docSubtype: string;
  seriesName: string;
  prefix: string;
  suffix: string;
  initialNum: number;
  nextNum: number;
  lastNum: number | null;
  branchId: number | null;
  periodIndId: number;
  isManual: boolean;
  isLocked: boolean;
  isDigital: boolean;
  version: number;
}

export interface Mod01UserDto {
  userId: number;
  companyId: number;
  userCode: string;
  fullName: string;
  email: string;
  mobilePhone: string | null;
  isSuperuser: boolean;
  isLocked: boolean;
  isActive: boolean;
  licenseType: LicenseType;
  departmentId: number | null;
  managerUserId: number | null;
  defaultBranchId: number | null;
  maxDiscountSalesPct: string | null;
  maxDiscountPurchPct: string | null;
  maxCashAmtLc: string | null;
  roleCode?: ErpRoleCode;
  isPrimaryOwner?: boolean;
  dataScope?: ErpDataScope;
  allowedBranchIds?: number[];
  allowedPosRegisters?: string[];
  sessionEpoch?: number;
  membershipStatus?: ErpMembershipStatus;
  sittoAccountId?: string | null;
  sittoHandleCached?: string | null;
  version: number;
}

export interface Mod01ExchangeRateDto {
  companyId: number;
  currencyCode: string;
  rateDate: string;
  rate: string;
  source: 'MANUAL' | 'CENTRAL_BANK_API' | 'IMPORT';
}

export interface Mod01CurrencyDto {
  companyId: number;
  currencyCode: string;
  currencyName: string;
  isoCodeNumeric: string | null;
  decimals: number;
  maxIncomingAmtDiff: string;
  maxOutgoingAmtDiff: string;
  maxIncomingPctDiff: string;
  isActive: boolean;
}

export interface Mod01IntegrityAuditReport {
  companyId: number;
  checkedAt: string;
  healthy: boolean;
  checks: Array<{
    code:
      | 'JE_BALANCE'
      | 'COA_RECONCILIATION'
      | 'BP_RECONCILIATION'
      | 'INVENTORY_RECONCILIATION';
    label: string;
    passed: boolean;
    discrepancyCount: number;
    details: Array<Record<string, unknown>>;
  }>;
}

export const MOD01_DOCUMENT_TYPES = [
  { objType: 13, code: 'INV', label: 'Factura de Deudores (A/R Invoice)' },
  { objType: 14, code: 'RIN', label: 'Nota de Crédito Deudores (A/R Credit Memo)' },
  { objType: 15, code: 'DLN', label: 'Entrega / Remisión (Delivery)' },
  { objType: 17, code: 'RDR', label: 'Pedido de Cliente (Sales Order)' },
  { objType: 18, code: 'PCH', label: 'Factura de Acreedores (A/P Invoice)' },
  { objType: 20, code: 'PDN', label: 'Entrada de Mercancías OP (GRPO)' },
  { objType: 22, code: 'POR', label: 'Pedido de Compra (Purchase Order)' },
  { objType: 24, code: 'RCT', label: 'Pago Recibido (Incoming Payment)' },
  { objType: 30, code: 'JDT', label: 'Asiento Contable (Journal Entry)' },
  { objType: 46, code: 'VPM', label: 'Pago Efectuado (Outgoing Payment)' },
  { objType: 59, code: 'IGN', label: 'Entrada de Mercancías (Goods Receipt)' },
  { objType: 60, code: 'IGE', label: 'Salida de Mercancías (Goods Issue)' },
  { objType: 67, code: 'WTR', label: 'Transferencia de Stock' },
  { objType: 203, code: 'DPI', label: 'Anticipo de Clientes (A/R Down Payment)' },
] as const;

export const DEFAULT_SYSTEM_ALERTS = [
  {
    systemCode: 'SYS_DEV_DISCOUNT',
    name: 'Desviación de Descuento por Encima del Límite',
    priority: 'HIGH' as const,
  },
  {
    systemCode: 'SYS_DEV_CREDIT_LIMIT',
    name: 'Superación de Límite de Crédito / Compromiso',
    priority: 'HIGH' as const,
  },
  {
    systemCode: 'SYS_MIN_STOCK',
    name: 'Stock por Debajo del Mínimo por Almacén',
    priority: 'NORMAL' as const,
  },
  {
    systemCode: 'SYS_LOW_GP_MARGIN',
    name: 'Desviación de Ganancia Bruta < Umbral',
    priority: 'NORMAL' as const,
  },
  {
    systemCode: 'SYS_BUDGET_DEVIATION',
    name: 'Desviación Presupuestaria',
    priority: 'HIGH' as const,
  },
];
