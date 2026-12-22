import crypto from 'node:crypto';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod14ApiError extends Error {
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
    this.name = 'Mod14ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type HrPermission =
  | 'HR.SETUP.MANAGE'
  | 'HR.DIRECTORY.READ'
  | 'HR.EMPLOYEE.ADMIN_READ'
  | 'HR.EMPLOYEE.ADMIN_WRITE'
  | 'HR.EMPLOYEE.PERSONAL_READ'
  | 'HR.EMPLOYEE.SALARY_READ'
  | 'HR.EMPLOYEE.WRITE'
  | 'HR.EMPLOYEE.OFFBOARD'
  | 'HR.ABSENCE.READ'
  | 'HR.ABSENCE.APPROVE'
  | 'HR.ABSENCE.ALLOW_NEGATIVE_BALANCE'
  | 'HR.TIMESHEET.READ'
  | 'HR.TIMESHEET.WRITE'
  | 'HR.TIMESHEET.APPROVE'
  | 'HR.TIMESHEET.BILL'
  | 'HR.PAYROLL.MANAGE'
  | 'HR.PAYROLL.POST'
  | 'HR.PAYROLL.EXPORT_BANK_FILE'
  | 'HR.REPORTS.VIEW';

export const ALL_HR_PERMISSIONS: readonly HrPermission[] = [
  'HR.SETUP.MANAGE',
  'HR.DIRECTORY.READ',
  'HR.EMPLOYEE.ADMIN_READ',
  'HR.EMPLOYEE.ADMIN_WRITE',
  'HR.EMPLOYEE.PERSONAL_READ',
  'HR.EMPLOYEE.SALARY_READ',
  'HR.EMPLOYEE.WRITE',
  'HR.EMPLOYEE.OFFBOARD',
  'HR.ABSENCE.READ',
  'HR.ABSENCE.APPROVE',
  'HR.ABSENCE.ALLOW_NEGATIVE_BALANCE',
  'HR.TIMESHEET.READ',
  'HR.TIMESHEET.WRITE',
  'HR.TIMESHEET.APPROVE',
  'HR.TIMESHEET.BILL',
  'HR.PAYROLL.MANAGE',
  'HR.PAYROLL.POST',
  'HR.PAYROLL.EXPORT_BANK_FILE',
  'HR.REPORTS.VIEW',
] as const;

export type DataOwnershipRelation =
  | 'SELF'
  | 'SUBORDINATE'
  | 'MANAGER'
  | 'PEER'
  | 'SAME_TEAM'
  | 'SAME_DEPARTMENT'
  | 'SAME_BRANCH'
  | 'OTHER';

export type HrSetupCatalogName =
  | 'positions'
  | 'statuses'
  | 'termination-reasons'
  | 'education-types'
  | 'roles'
  | 'teams'
  | 'absence-types'
  | 'timesheet-activities';

export type HrEmployeeSubentityName =
  | 'absences'
  | 'education'
  | 'reviews'
  | 'prev-employment';

export type HrReportKey =
  | 'employee-list'
  | 'phone-book'
  | 'absences'
  | 'timesheet-utilization'
  | 'headcount-turnover';

export type SalaryUnit =
  | 'HOURLY'
  | 'DAILY'
  | 'WEEKLY'
  | 'BIWEEKLY'
  | 'MONTHLY'
  | 'ANNUAL';

export type EmployeeCostUnit = 'HOURLY' | 'DAILY' | 'MONTHLY';
export type TeamRole = 'MEMBER' | 'LEADER';
export type AbsenceApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type TimesheetStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'POSTED';
export type PayrollType =
  | 'REGULAR'
  | 'BONUS_AGUINALDO'
  | 'SEVERANCE'
  | 'ADVANCE'
  | 'VACATION';
export type PayrollBatchStatus =
  | 'DRAFT'
  | 'VALIDATED'
  | 'PENDING_APPROVAL'
  | 'POSTED'
  | 'PAID'
  | 'CANCELLED';
export type PayrollConceptType =
  | 'EARNING'
  | 'EMPLOYER_CONTRIB'
  | 'DEDUCTION'
  | 'NET_PAYABLE';

export type WorkShiftType = 'DIURNO' | 'NOCTURNO' | 'MIXTO';
export type MtessContractType = 'INDEFINIDO' | 'PLAZO_FIJO' | 'OBRA' | 'APRENDIZ';
export type PyPayrollExportFormat = 'REI_IPS' | 'MTESS_CSV';

export interface PyPayrollEmployeeOverrideInput {
  employeeId: number;
  workedDays?: number;
  overtime50Hours?: number;
  overtime100Hours?: number;
  commissionsPyg?: number;
  otherDeductionsPyg?: number;
  applyNightSurcharge?: boolean;
  ipsMovementCode?: string;
}

export interface GeneratePyPayrollInput {
  batchCode?: string;
  periodYear: number;
  periodMonth: number;
  payrollType: 'REGULAR' | 'BONUS_AGUINALDO';
  postingDate?: string;
  includeAguinaldoProvision?: boolean;
  employeeIds?: number[];
  employeeOverrides?: PyPayrollEmployeeOverrideInput[];
}

export interface PyPayrollSlipDto {
  slipId?: number;
  employeeId: number;
  empCode: string;
  fullName: string;
  periodYyyymm: string;
  payrollType: 'REGULAR' | 'BONUS_AGUINALDO';
  salaryUnit: 'MONTHLY' | 'DAILY';
  shiftType: WorkShiftType;
  workedDays: number;
  baseSalaryPyg: number;
  nightSurchargePyg: number;
  overtime50Hours: number;
  overtime50Pyg: number;
  overtime100Hours: number;
  overtime100Pyg: number;
  commissionsPyg: number;
  familyBonusPyg: number;
  ipsTaxableBasePyg: number;
  ipsEmployee9Pyg: number;
  ipsEmployer165Pyg: number;
  aguinaldoProvisionPyg: number;
  otherDeductionsPyg: number;
  totalEarningsPyg: number;
  totalDeductionsPyg: number;
  netPayablePyg: number;
  ipsMovementCode: string;
  warnings: string[];
}

export interface PyFinalSettlementRequestInput {
  terminationDate: string;
  terminationType:
    | 'RESIGNATION'
    | 'DISMISSAL_UNJUSTIFIED'
    | 'DISMISSAL_JUSTIFIED'
    | 'MUTUAL_AGREEMENT';
  workedDaysInFinalMonth: number;
  avgLast6MonthsPyg?: number;
  unusedAccruedVacationDays?: number;
  ytdTaxableEarningsPyg?: number;
  preavisoGiven?: boolean;
  otherDeductionsPyg?: number;
  createPayrollBatch?: boolean;
  executeOffboard?: boolean;
  dryRun?: boolean;
}

export interface HrActorCapabilities {
  isSuperuser: boolean;
  permissions: Set<string>;
}

const RESTRICTED_SALARY_FIELDS = [
  'salaryamount',
  'salary_amount',
  'salarycurrency',
  'salary_currency',
  'salaryunit',
  'salary_unit',
  'employeecostamount',
  'employee_cost_amount',
  'employeecostcurrency',
  'employee_cost_currency',
  'employeecostunit',
  'employee_cost_unit',
  'bankaccount',
  'bank_account',
  'bank_account_encrypted',
  'bankiban',
  'bank_iban',
  'bank_iban_encrypted',
  'bankcode',
  'bank_code',
];

const RESTRICTED_PERSONAL_FIELDS = [
  'nationalid',
  'national_id',
  'national_id_encrypted',
  'national_id_hash',
  'passportnum',
  'passport_num',
  'passport_num_encrypted',
  'birthdate',
  'birth_date',
  'homeaddress',
  'home_address',
  'home_address_json',
  'maritalstatus',
  'marital_status',
  'personalemail',
  'personal_email',
  'personalphone',
  'personal_phone',
];

function getPiiCipherKey(): Buffer {
  const configured = (
    process.env.SITTO_PII_ENCRYPTION_KEY ??
    process.env.PII_ENCRYPTION_KEY ??
    ''
  ).trim();
  if (process.env.NODE_ENV === 'production' && process.env.VITEST !== 'true') {
    if (configured.length < 32) {
      throw new Error(
        '[INV-11] SITTO_PII_ENCRYPTION_KEY obligatoria en producción (mínimo 32 caracteres).'
      );
    }
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }
  const secret = configured || 'sitto-erp-mod14-dev-pii-aes256gcm-key-v1';
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export function encryptPiiValue(plaintext: string | null | undefined): Buffer | null {
  if (plaintext === undefined || plaintext === null) return null;
  const trimmed = String(plaintext).trim();
  if (!trimmed) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getPiiCipherKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, ciphertext]);
}

export function decryptPiiValue(blob: Buffer | Uint8Array | null | undefined): string | null {
  if (!blob) return null;
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  if (buf.length < 29) return null;
  const iv = buf.subarray(0, 12);
  const authTag = buf.subarray(12, 28);
  const ciphertext = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', getPiiCipherKey(), iv);
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plain.toString('utf8');
}

export function hashNationalId(companyId: number, nationalId: string | null | undefined): string | null {
  if (!nationalId) return null;
  const normalized = nationalId.replace(/\s+/g, '').toUpperCase();
  if (!normalized) return null;
  return crypto.createHash('sha256').update(`${companyId}:${normalized}`, 'utf8').digest('hex');
}

export function hasHrPerm(caps: HrActorCapabilities, perm: HrPermission): boolean {
  return caps.isSuperuser || caps.permissions.has(perm);
}

/**
 * Validación anti-inferencia para parámetros OData ($filter y $orderby).
 * Rechaza de raíz con 403 HR_RESTRICTED_FIELD_QUERY cualquier intento de filtrar
 * u ordenar por salario/banco/PII cuando el actor no posee los permisos RBAC.
 */
export function validateODataEmployeeQueryAntiInference(
  filterExpr: string | null | undefined,
  orderbyExpr: string | null | undefined,
  caps: HrActorCapabilities
): void {
  const combined = `${filterExpr ?? ''} ${orderbyExpr ?? ''}`.toLowerCase();
  if (!combined.trim()) return;

  if (!hasHrPerm(caps, 'HR.EMPLOYEE.SALARY_READ')) {
    for (const token of RESTRICTED_SALARY_FIELDS) {
      const re = new RegExp(`\\b${token}\\b`, 'i');
      if (re.test(combined)) {
        throw new Mod14ApiError(
          403,
          'HR_RESTRICTED_FIELD_QUERY',
          `Acceso denegado: no tiene permiso HR.EMPLOYEE.SALARY_READ para consultar o ordenar por '${token}'.`
        );
      }
    }
  }

  if (!hasHrPerm(caps, 'HR.EMPLOYEE.PERSONAL_READ')) {
    for (const token of RESTRICTED_PERSONAL_FIELDS) {
      const re = new RegExp(`\\b${token}\\b`, 'i');
      if (re.test(combined)) {
        throw new Mod14ApiError(
          403,
          'HR_RESTRICTED_FIELD_QUERY',
          `Acceso denegado: no tiene permiso HR.EMPLOYEE.PERSONAL_READ para consultar o ordenar por '${token}'.`
        );
      }
    }
  }
}

export interface ParsedODataCondition {
  field: string;
  op: 'eq' | 'ne' | 'gt' | 'ge' | 'lt' | 'le' | 'contains';
  value: string;
}

export function parseSimpleODataFilter(filterExpr: string | null | undefined): ParsedODataCondition[] {
  if (!filterExpr || !filterExpr.trim()) return [];
  const parts = filterExpr.split(/\s+and\s+/i).map((p) => p.trim()).filter(Boolean);
  const results: ParsedODataCondition[] = [];

  for (const part of parts) {
    const containsMatch = /^contains\(\s*([a-zA-Z0-9_]+)\s*,\s*'([^']*)'\s*\)$/i.exec(part);
    if (containsMatch) {
      results.push({
        field: containsMatch[1],
        op: 'contains',
        value: containsMatch[2],
      });
      continue;
    }

    const binMatch = /^([a-zA-Z0-9_]+)\s+(eq|ne|gt|ge|lt|le)\s+(.+)$/i.exec(part);
    if (binMatch) {
      const rawVal = binMatch[3].trim();
      const unquoted =
        rawVal.startsWith("'") && rawVal.endsWith("'")
          ? rawVal.slice(1, -1)
          : rawVal;
      results.push({
        field: binMatch[1],
        op: binMatch[2].toLowerCase() as ParsedODataCondition['op'],
        value: unquoted,
      });
      continue;
    }

    throw new Mod14ApiError(
      400,
      'HR_INVALID_ODATA_FILTER',
      `Expresión $filter OData no soportada: '${part}'.`
    );
  }

  return results;
}

export function parseTimeToMinutes(timeStr: string): number {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr.trim());
  if (!m) {
    throw new Mod14ApiError(400, 'HR_INVALID_TIME', `Formato horario inválido: '${timeStr}'`);
  }
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const ss = Number(m[3] ?? '0');
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) {
    throw new Mod14ApiError(400, 'HR_INVALID_TIME', `Hora fuera de rango: '${timeStr}'`);
  }
  return hh * 60 + mm;
}

export function computeEffectiveWorkDays(
  fromIso: string,
  toIso: string,
  holidayIsoDates: Set<string>,
  halfDayOverride?: boolean
): ErpDecimal {
  const fromDate = new Date(`${fromIso}T00:00:00Z`);
  const toDate = new Date(`${toIso}T00:00:00Z`);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime()) || toDate < fromDate) {
    throw new Mod14ApiError(
      400,
      'HR_INVALID_DATE_RANGE',
      `Rango de fechas inválido: ${fromIso} .. ${toIso}`
    );
  }

  if (halfDayOverride) {
    return ErpDecimal.from('0.500000', 6);
  }

  let count = 0;
  const cursor = new Date(fromDate.getTime());
  while (cursor <= toDate) {
    const dow = cursor.getUTCDay(); // 0=Sun, 6=Sat
    const iso = cursor.toISOString().slice(0, 10);
    if (dow !== 0 && dow !== 6 && !holidayIsoDates.has(iso)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return ErpDecimal.from(String(count), 6);
}

export function normalizeCostToHourlyRate(
  costAmount: string | number,
  costUnit: EmployeeCostUnit,
  standardMonthlyHours: string | number,
  costMultiplier: string | number,
  priceDecimals = 2
): { baseHourlyLc: string; effectiveHourlyRateLc: string } {
  const amt = ErpDecimal.from(String(costAmount || 0), 6);
  const stdHours = ErpDecimal.from(String(standardMonthlyHours || 160), 6);
  const mult = ErpDecimal.from(String(costMultiplier || 1), 8);

  let baseHourly: ErpDecimal;
  if (costUnit === 'HOURLY') {
    baseHourly = amt;
  } else if (costUnit === 'DAILY') {
    baseHourly = amt.div(ErpDecimal.from('8', 6), 6, 'HALF_UP');
  } else {
    baseHourly = amt.div(stdHours, 6, 'HALF_UP');
  }

  const effectiveHourly = baseHourly.mul(mult, priceDecimals, 'HALF_UP');
  return {
    baseHourlyLc: baseHourly.toFixed(6),
    effectiveHourlyRateLc: effectiveHourly.toFixed(priceDecimals),
  };
}

export function computeLineLaborCost(
  effectiveMinutes: number,
  hourlyRateLc: string,
  amountDecimals = 2
): string {
  const hours = ErpDecimal.from(String(effectiveMinutes), 6).div(
    ErpDecimal.from('60', 6),
    8,
    'HALF_UP'
  );
  const rate = ErpDecimal.from(hourlyRateLc, 6);
  return hours.mul(rate, amountDecimals, 'HALF_UP').toFixed(amountDecimals);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface Pain001EmployeePayment {
  empCode: string;
  fullName: string;
  bankCode: string | null;
  bankAccount: string | null;
  bankIban: string | null;
  amount: string;
}

export function buildIso20022Pain001Xml(params: {
  batchCode: string;
  companyName: string;
  companyTaxId: string;
  currencyCode: string;
  requestedExecutionDate: string;
  debtorAccount: string;
  batchBooking?: boolean;
  payments: Pain001EmployeePayment[];
}): { xml: string; csv: string; totalControlSum: string; txCount: number } {
  const msgId = `SITTO-HR-${params.batchCode.replace(/[^A-Za-z0-9_-]/g, '')}-${Date.now()}`;
  const creDtTm = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const btchBookg = params.batchBooking === false ? 'false' : 'true';
  let controlSum = ErpDecimal.from('0', 2);

  for (const p of params.payments) {
    controlSum = controlSum.add(ErpDecimal.from(p.amount, 2));
  }
  const ctrlSumStr = controlSum.toFixed(2);
  const txCount = params.payments.length;

  const txBlocks = params.payments
    .map((p, idx) => {
      const endToEndId = `${params.batchCode}-${String(idx + 1).padStart(4, '0')}`;
      const acctTag = p.bankIban
        ? `<IBAN>${escapeXml(p.bankIban)}</IBAN>`
        : `<Othr><Id>${escapeXml(p.bankAccount || 'N/A')}</Id></Othr>`;
      const bicOrBank = escapeXml(p.bankCode || 'BANKPYXX');
      return [
        '      <CdtTrfTxInf>',
        `        <PmtId><EndToEndId>${escapeXml(endToEndId)}</EndToEndId></PmtId>`,
        `        <Amt><InstdAmt Ccy="${escapeXml(params.currencyCode)}">${escapeXml(ErpDecimal.from(p.amount, 2).toFixed(2))}</InstdAmt></Amt>`,
        `        <CdtrAgt><FinInstnId><ClrSysMmbId><MmbId>${bicOrBank}</MmbId></ClrSysMmbId></FinInstnId></CdtrAgt>`,
        `        <Cdtr><Nm>${escapeXml(p.fullName)}</Nm></Cdtr>`,
        `        <CdtrAcct><Id>${acctTag}</Id></CdtrAcct>`,
        `        <RmtInf><Ustrd>Acreditacion haberes ${escapeXml(params.batchCode)}</Ustrd></RmtInf>`,
        '      </CdtTrfTxInf>',
      ].join('\n');
    })
    .join('\n');

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03">',
    '  <CstmrCdtTrfInitn>',
    '    <GrpHdr>',
    `      <MsgId>${escapeXml(msgId)}</MsgId>`,
    `      <CreDtTm>${creDtTm}</CreDtTm>`,
    `      <NbOfTxs>${txCount}</NbOfTxs>`,
    `      <CtrlSum>${ctrlSumStr}</CtrlSum>`,
    `      <InitgPty><Nm>${escapeXml(params.companyName)}</Nm></InitgPty>`,
    '    </GrpHdr>',
    '    <PmtInf>',
    `      <PmtInfId>SAL-${escapeXml(params.batchCode)}</PmtInfId>`,
    '      <PmtMtd>TRF</PmtMtd>',
    `      <BtchBookg>${btchBookg}</BtchBookg>`,
    `      <NbOfTxs>${txCount}</NbOfTxs>`,
    `      <CtrlSum>${ctrlSumStr}</CtrlSum>`,
    '      <PmtTpInf><CtgyPurp><Cd>SALA</Cd></CtgyPurp></PmtTpInf>',
    `      <ReqdExctnDt>${escapeXml(params.requestedExecutionDate)}</ReqdExctnDt>`,
    `      <Dbtr><Nm>${escapeXml(params.companyName)}</Nm></Dbtr>`,
    `      <DbtrAcct><Id><Othr><Id>${escapeXml(params.debtorAccount)}</Id></Othr></Id></DbtrAcct>`,
    '      <DbtrAgt><FinInstnId><Othr><Id>SITTO-CORP-BANK</Id></Othr></FinInstnId></DbtrAgt>',
    txBlocks,
    '    </PmtInf>',
    '  </CstmrCdtTrfInitn>',
    '</Document>',
  ].join('\n');

  const csvRows = [
    'emp_code,full_name,bank_code,account_or_iban,currency,amount',
    ...params.payments.map((p) =>
      [
        p.empCode,
        `"${p.fullName.replace(/"/g, '""')}"`,
        p.bankCode || '',
        p.bankIban || p.bankAccount || '',
        params.currencyCode,
        ErpDecimal.from(p.amount, 2).toFixed(2),
      ].join(',')
    ),
  ];

  return {
    xml,
    csv: csvRows.join('\n'),
    totalControlSum: ctrlSumStr,
    txCount,
  };
}
