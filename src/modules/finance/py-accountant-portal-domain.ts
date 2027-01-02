import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  validateParaguayPartnerIdentity,
  type PyTaxDocType,
} from '@/lib/paraguay-catalog-2026';

export type PyErpRole =
  | 'OWNER_ADMIN'
  | 'SALES_LEAD'
  | 'SALES_REP'
  | 'EXTERNAL_ACCOUNTANT'
  | 'CASHIER_POS';

export type PyErpPermission =
  | 'erp:accounting:read'
  | 'erp:accounting:close'
  | 'erp:rg90:export'
  | 'erp:sifen:emit'
  | 'erp:sifen:monitor'
  | 'erp:pos:operate'
  | 'erp:pos:close_z'
  | 'erp:bank:reconcile'
  | 'erp:settings:manage'
  | 'crm:pipeline:write';

export interface PyErpRoleDefinition {
  role: PyErpRole;
  label: string;
  shortDescription: string;
  permissions: readonly PyErpPermission[];
}

export const PY_ERP_ROLES: readonly PyErpRole[] = [
  'OWNER_ADMIN',
  'SALES_LEAD',
  'SALES_REP',
  'EXTERNAL_ACCOUNTANT',
  'CASHIER_POS',
] as const;

export const PY_ERP_PERMISSION_LABELS: Record<PyErpPermission, string> = {
  'erp:accounting:read': 'Leer asientos y libros contables',
  'erp:accounting:close': 'Ejecutar cierre fiscal mensual',
  'erp:rg90:export': 'Exportar Libro IVA RG 90 / Marangatu',
  'erp:sifen:emit': 'Emitir comprobantes electrónicos SIFEN',
  'erp:sifen:monitor': 'Monitorear CDC, XML y KuDE SIFEN',
  'erp:pos:operate': 'Operar Caja PDV y registrar cobros',
  'erp:pos:close_z': 'Ejecutar Corte Z y cierre de turno',
  'erp:bank:reconcile': 'Conciliar extractos bancarios CSV',
  'erp:settings:manage': 'Configurar empresa, roles y timbrados',
  'crm:pipeline:write': 'Gestionar leads y oportunidades en CRM',
};

export const PY_ERP_ROLE_DEFINITIONS: Record<PyErpRole, PyErpRoleDefinition> = {
  OWNER_ADMIN: {
    role: 'OWNER_ADMIN',
    label: 'Dueño / Administrador',
    shortDescription: 'Acceso total a ERP, contabilidad, fiscal, bancos, PDV y CRM.',
    permissions: [
      'erp:accounting:read',
      'erp:accounting:close',
      'erp:rg90:export',
      'erp:sifen:emit',
      'erp:sifen:monitor',
      'erp:pos:operate',
      'erp:pos:close_z',
      'erp:bank:reconcile',
      'erp:settings:manage',
      'crm:pipeline:write',
    ],
  },
  SALES_LEAD: {
    role: 'SALES_LEAD',
    label: 'Jefe Comercial',
    shortDescription: 'Supervisa CRM, emite facturas SIFEN, consulta bancos y cierres.',
    permissions: [
      'erp:accounting:read',
      'erp:sifen:emit',
      'erp:sifen:monitor',
      'erp:pos:close_z',
      'erp:bank:reconcile',
      'crm:pipeline:write',
    ],
  },
  SALES_REP: {
    role: 'SALES_REP',
    label: 'Ejecutivo Comercial',
    shortDescription: 'Opera pipeline en CRM y emite comprobantes de venta autorizados.',
    permissions: ['erp:sifen:emit', 'crm:pipeline:write'],
  },
  EXTERNAL_ACCOUNTANT: {
    role: 'EXTERNAL_ACCOUNTANT',
    label: 'Contador Externo',
    shortDescription:
      'Solo lectura contable, exportación RG 90, monitor SIFEN, conciliación y cierre fiscal. Sin PDV ni CRM.',
    permissions: [
      'erp:accounting:read',
      'erp:accounting:close',
      'erp:rg90:export',
      'erp:sifen:monitor',
      'erp:bank:reconcile',
    ],
  },
  CASHIER_POS: {
    role: 'CASHIER_POS',
    label: 'Cajero PDV',
    shortDescription: 'Opera caja rápida PDV, emite tickets/facturas contado y solicita Corte Z.',
    permissions: ['erp:pos:operate', 'erp:pos:close_z', 'erp:sifen:emit'],
  },
};

export function canErpRolePerform(role: PyErpRole, permission: PyErpPermission): boolean {
  const def = PY_ERP_ROLE_DEFINITIONS[role];
  if (!def) return false;
  return def.permissions.includes(permission);
}

export interface JournalEntryBalanceLine {
  accountCode: string;
  debit: string | number;
  credit: string | number;
}

export interface JournalEntryBalanceResult {
  balanced: boolean;
  totalDebit: string;
  totalCredit: string;
  diff: string;
  lineCount: number;
  issues: string[];
}

function toDec(val: string | number | undefined, scale = 6): ErpDecimal {
  const raw = String(val ?? '0').trim();
  if (!raw || !/^-?\d+(?:\.\d+)?$/.test(raw)) {
    return ErpDecimal.zero(scale);
  }
  return ErpDecimal.from(raw, scale);
}

export function verifyJournalEntryBalance(
  lines: JournalEntryBalanceLine[],
  decimals = 2
): JournalEntryBalanceResult {
  const issues: string[] = [];
  if (lines.length < 2) {
    issues.push('Todo asiento contable debe tener al menos 2 líneas (partida doble).');
  }

  let totalDebit = ErpDecimal.zero(decimals);
  let totalCredit = ErpDecimal.zero(decimals);
  const zero = ErpDecimal.zero(decimals);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const d = toDec(line.debit, decimals);
    const c = toDec(line.credit, decimals);
    if (!line.accountCode?.trim()) {
      issues.push(`Línea ${i + 1}: falta código de cuenta contable.`);
    }
    if (d.lt(zero) || c.lt(zero)) {
      issues.push(`Línea ${i + 1}: los importes de Debe/Haber no pueden ser negativos.`);
    }
    if (d.gt(zero) && c.gt(zero)) {
      issues.push(`Línea ${i + 1}: una misma línea no puede imputar Debe y Haber simultáneamente.`);
    }
    totalDebit = totalDebit.add(d).round(decimals);
    totalCredit = totalCredit.add(c).round(decimals);
  }

  const diff = totalDebit.sub(totalCredit).round(decimals);
  const balanced = issues.length === 0 && diff.isZero();

  if (!diff.isZero()) {
    issues.push(
      `Asiento descuadrado: Debe=${totalDebit.toFixed(decimals)} vs Haber=${totalCredit.toFixed(decimals)} (diferencia=${diff.toFixed(decimals)}).`
    );
  }

  return {
    balanced,
    totalDebit: totalDebit.toFixed(decimals),
    totalCredit: totalCredit.toFixed(decimals),
    diff: diff.toFixed(decimals),
    lineCount: lines.length,
    issues,
  };
}

export interface Rg90LedgerRowInput {
  id: string;
  bookType: 'VENTAS' | 'COMPRAS';
  docType: PyTaxDocType;
  taxId: string;
  partnerName: string;
  voucherType: 'FACTURA' | 'NOTA_CREDITO' | 'NOTA_DEBITO' | 'AUTOFACTURA' | 'EXTERIOR';
  issueDate: string; // YYYY-MM-DD
  timbradoNumber: string;
  voucherNumber: string;
  exemptAmount: string | number;
  taxable5Amount: string | number;
  iva5Amount: string | number;
  taxable10Amount: string | number;
  iva10Amount: string | number;
  condition: 'CONTADO' | 'CREDITO';
  cdc44?: string | null;
  currencyCode?: string;
}

export interface Rg90BookTotals {
  count: number;
  exempt: string;
  taxable5: string;
  iva5: string;
  taxable10: string;
  iva10: string;
  total: string;
}

export interface Rg90PeriodSummary {
  sales: Rg90BookTotals;
  purchases: Rg90BookTotals;
  ivaDebitTotal: string;
  ivaCreditTotal: string;
  netIvaPayable: string;
  netPosition: 'PAYABLE' | 'CREDIT_CARRYFORWARD' | 'EVEN';
}

function emptyAccumulator() {
  return {
    count: 0,
    exempt: ErpDecimal.zero(0),
    taxable5: ErpDecimal.zero(0),
    iva5: ErpDecimal.zero(0),
    taxable10: ErpDecimal.zero(0),
    iva10: ErpDecimal.zero(0),
  };
}

function finalizeBookTotals(acc: ReturnType<typeof emptyAccumulator>): Rg90BookTotals {
  const total = acc.exempt
    .add(acc.taxable5)
    .add(acc.iva5)
    .add(acc.taxable10)
    .add(acc.iva10)
    .round(0);
  return {
    count: acc.count,
    exempt: acc.exempt.toFixed(0),
    taxable5: acc.taxable5.toFixed(0),
    iva5: acc.iva5.toFixed(0),
    taxable10: acc.taxable10.toFixed(0),
    iva10: acc.iva10.toFixed(0),
    total: total.toFixed(0),
  };
}

export function computeRg90PeriodSummary(entries: Rg90LedgerRowInput[]): Rg90PeriodSummary {
  const salesAcc = emptyAccumulator();
  const purchAcc = emptyAccumulator();

  for (const row of entries) {
    const target = row.bookType === 'VENTAS' ? salesAcc : purchAcc;
    target.count += 1;
    const isCreditNote = row.voucherType === 'NOTA_CREDITO';
    const apply = (accVal: ErpDecimal, deltaRaw: string | number): ErpDecimal => {
      const d = toDec(deltaRaw, 0);
      return (isCreditNote ? accVal.sub(d) : accVal.add(d)).round(0);
    };
    target.exempt = apply(target.exempt, row.exemptAmount);
    target.taxable5 = apply(target.taxable5, row.taxable5Amount);
    target.iva5 = apply(target.iva5, row.iva5Amount);
    target.taxable10 = apply(target.taxable10, row.taxable10Amount);
    target.iva10 = apply(target.iva10, row.iva10Amount);
  }

  const sales = finalizeBookTotals(salesAcc);
  const purchases = finalizeBookTotals(purchAcc);

  const ivaDebit = salesAcc.iva5.add(salesAcc.iva10).round(0);
  const ivaCredit = purchAcc.iva5.add(purchAcc.iva10).round(0);
  const net = ivaDebit.sub(ivaCredit).round(0);

  let netPosition: Rg90PeriodSummary['netPosition'] = 'EVEN';
  if (net.gt(ErpDecimal.zero(0))) netPosition = 'PAYABLE';
  else if (net.lt(ErpDecimal.zero(0))) netPosition = 'CREDIT_CARRYFORWARD';

  return {
    sales,
    purchases,
    ivaDebitTotal: ivaDebit.toFixed(0),
    ivaCreditTotal: ivaCredit.toFixed(0),
    netIvaPayable: net.toFixed(0),
    netPosition,
  };
}

export type ChecklistItemStatus = 'OK' | 'WARNING' | 'BLOCKER';

export interface PreMarangatuChecklistItem {
  id: 'ruc_mod11' | 'timbrados' | 'journal_balance' | 'unposted_purchases';
  label: string;
  status: ChecklistItemStatus;
  detail: string;
  count: number;
  issueCount: number;
}

export interface PreMarangatuChecklistInput {
  period: string; // YYYY-MM
  entries: Rg90LedgerRowInput[];
  timbrados: Array<{ timbradoNumber: string; validFrom: string; validTo: string; active: boolean }>;
  journalEntries: Array<{ entryCode: string; lines: JournalEntryBalanceLine[] }>;
  unpostedPurchasesCount: number;
}

export interface PreMarangatuChecklistResult {
  period: string;
  readyForMarangatu: boolean;
  blockersCount: number;
  warningsCount: number;
  items: PreMarangatuChecklistItem[];
  invalidTaxIds: string[];
  expiredTimbrados: string[];
  unbalancedJournals: string[];
}

function periodEndDate(period: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period.trim());
  if (!m) return period;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`;
}

export function evaluatePreMarangatuChecklist(
  input: PreMarangatuChecklistInput
): PreMarangatuChecklistResult {
  const invalidTaxIds: string[] = [];
  for (const row of input.entries) {
    const check = validateParaguayPartnerIdentity(row.docType, row.taxId);
    if (!check.valid) {
      invalidTaxIds.push(`${row.voucherNumber}: ${row.taxId || 'VACIO'}`);
    }
  }

  const endOfPeriod = periodEndDate(input.period);
  const expiredTimbrados: string[] = [];
  for (const t of input.timbrados) {
    if (!t.active) continue;
    if (t.validTo.slice(0, 10) < endOfPeriod) {
      expiredTimbrados.push(`${t.timbradoNumber} (vence ${t.validTo.slice(0, 10)})`);
    }
  }

  const unbalancedJournals: string[] = [];
  for (const je of input.journalEntries) {
    const res = verifyJournalEntryBalance(je.lines);
    if (!res.balanced) {
      unbalancedJournals.push(`${je.entryCode} (diff=${res.diff})`);
    }
  }

  const items: PreMarangatuChecklistItem[] = [
    {
      id: 'ruc_mod11',
      label: 'RUCs validados (Módulo 11)',
      status: invalidTaxIds.length === 0 ? 'OK' : 'BLOCKER',
      count: input.entries.length,
      issueCount: invalidTaxIds.length,
      detail:
        invalidTaxIds.length === 0
          ? `${input.entries.length} comprobantes con identidad fiscal válida.`
          : `${invalidTaxIds.length} comprobante(s) con RUC/CI inválido: ${invalidTaxIds.slice(0, 2).join(', ')}.`,
    },
    {
      id: 'timbrados',
      label: 'Timbrados vigentes en período',
      status:
        input.timbrados.filter((t) => t.active).length === 0
          ? 'WARNING'
          : expiredTimbrados.length === 0
            ? 'OK'
            : 'BLOCKER',
      count: input.timbrados.filter((t) => t.active).length,
      issueCount: expiredTimbrados.length,
      detail:
        expiredTimbrados.length > 0
          ? `Timbrado(s) vencido(s): ${expiredTimbrados.join(', ')}.`
          : input.timbrados.filter((t) => t.active).length === 0
            ? 'Sin timbrados activos registrados.'
            : `${input.timbrados.filter((t) => t.active).length} timbrado(s) vigentes al ${endOfPeriod}.`,
    },
    {
      id: 'journal_balance',
      label: 'Cuadre contable (Partida Doble)',
      status: unbalancedJournals.length === 0 ? 'OK' : 'BLOCKER',
      count: input.journalEntries.length,
      issueCount: unbalancedJournals.length,
      detail:
        unbalancedJournals.length === 0
          ? `${input.journalEntries.length} asiento(s) verificados con diferencia exacta 0.`
          : `${unbalancedJournals.length} asiento(s) descuadrado(s): ${unbalancedJournals.slice(0, 2).join(', ')}.`,
    },
    {
      id: 'unposted_purchases',
      label: 'Compras sin imputar',
      status: input.unpostedPurchasesCount === 0 ? 'OK' : 'WARNING',
      count: input.unpostedPurchasesCount,
      issueCount: input.unpostedPurchasesCount,
      detail:
        input.unpostedPurchasesCount === 0
          ? 'Todas las facturas de compra están imputadas al libro diario.'
          : `${input.unpostedPurchasesCount} factura(s) de compra pendientes de imputación contable.`,
    },
  ];

  const blockersCount = items.filter((i) => i.status === 'BLOCKER').length;
  const warningsCount = items.filter((i) => i.status === 'WARNING').length;

  return {
    period: input.period,
    readyForMarangatu: blockersCount === 0,
    blockersCount,
    warningsCount,
    items,
    invalidTaxIds,
    expiredTimbrados,
    unbalancedJournals,
  };
}

function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ').replace(/;/g, ',').trim();
  if (/^[=+\-@\t\r]/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

const RG90_TIPO_ID_MAP: Record<PyTaxDocType, string> = {
  RUC: '11',
  CI: '12',
  PASSPORT: '13',
  CARNET_RESIDENCIA: '14',
  INNOMINADO: '15',
};

const RG90_TIPO_COMPROBANTE_MAP: Record<Rg90LedgerRowInput['voucherType'], string> = {
  FACTURA: '109',
  NOTA_CREDITO: '110',
  NOTA_DEBITO: '111',
  AUTOFACTURA: '101',
  EXTERIOR: '207',
};

export function buildRg90MarangatuCsv(
  entries: Rg90LedgerRowInput[],
  bookType: 'VENTAS' | 'COMPRAS' | 'ALL' = 'ALL'
): string {
  const header = [
    'TIPO_REGISTRO',
    'TIPO_ID',
    'RUC_O_DOC',
    'RAZON_SOCIAL',
    'TIPO_COMPROBANTE',
    'FECHA_EMISION',
    'TIMBRADO',
    'NUMERO_COMPROBANTE',
    'GRAVADO_10',
    'IVA_10',
    'GRAVADO_5',
    'IVA_5',
    'EXENTO',
    'TOTAL',
    'CONDICION',
    'CDC',
  ].join(';');

  const filtered =
    bookType === 'ALL' ? entries : entries.filter((row) => row.bookType === bookType);

  const lines = filtered.map((row) => {
    const exempt = toDec(row.exemptAmount, 0);
    const t5 = toDec(row.taxable5Amount, 0);
    const i5 = toDec(row.iva5Amount, 0);
    const t10 = toDec(row.taxable10Amount, 0);
    const i10 = toDec(row.iva10Amount, 0);
    const total = exempt.add(t5).add(i5).add(t10).add(i10).round(0);

    return [
      row.bookType === 'VENTAS' ? '1' : '2',
      RG90_TIPO_ID_MAP[row.docType] ?? '15',
      sanitizeCsvCell(row.taxId),
      sanitizeCsvCell(row.partnerName),
      RG90_TIPO_COMPROBANTE_MAP[row.voucherType] ?? '109',
      sanitizeCsvCell(row.issueDate.slice(0, 10)),
      sanitizeCsvCell(row.timbradoNumber),
      sanitizeCsvCell(row.voucherNumber),
      t10.toFixed(0),
      i10.toFixed(0),
      t5.toFixed(0),
      i5.toFixed(0),
      exempt.toFixed(0),
      total.toFixed(0),
      row.condition === 'CREDITO' ? '2' : '1',
      sanitizeCsvCell(row.cdc44 ?? ''),
    ].join(';');
  });

  return [header, ...lines].join('\n');
}

export function mapApiRg90RowToPortalInput(
  raw: Record<string, unknown>
): Rg90LedgerRowInput {
  const idTypeCode = String(raw.idTypeCode ?? '').trim();
  const docTypeFromCode: PyTaxDocType =
    idTypeCode === '12'
      ? 'CI'
      : idTypeCode === '13'
        ? 'PASSPORT'
        : idTypeCode === '14'
          ? 'CARNET_RESIDENCIA'
          : idTypeCode === '15' || idTypeCode === '16'
            ? 'INNOMINADO'
            : 'RUC';
  const rawDocType = String(raw.docType ?? '').trim().toUpperCase();
  const docType: PyTaxDocType =
    rawDocType === 'RUC' ||
    rawDocType === 'CI' ||
    rawDocType === 'PASSPORT' ||
    rawDocType === 'CARNET_RESIDENCIA' ||
    rawDocType === 'INNOMINADO'
      ? (rawDocType as PyTaxDocType)
      : rawDocType === 'PASAPORTE'
        ? 'PASSPORT'
        : docTypeFromCode;

  const voucherTypeCode = String(raw.voucherTypeCode ?? '').trim();
  const voucherFromCode: Rg90LedgerRowInput['voucherType'] =
    voucherTypeCode === '110'
      ? 'NOTA_CREDITO'
      : voucherTypeCode === '111'
        ? 'NOTA_DEBITO'
        : voucherTypeCode === '101'
          ? 'AUTOFACTURA'
          : voucherTypeCode === '207'
            ? 'EXTERIOR'
            : 'FACTURA';
  const rawVoucherType = String(raw.voucherType ?? '').trim().toUpperCase();
  const voucherType: Rg90LedgerRowInput['voucherType'] =
    rawVoucherType === 'FACTURA' ||
    rawVoucherType === 'NOTA_CREDITO' ||
    rawVoucherType === 'NOTA_DEBITO' ||
    rawVoucherType === 'AUTOFACTURA' ||
    rawVoucherType === 'EXTERIOR'
      ? (rawVoucherType as Rg90LedgerRowInput['voucherType'])
      : voucherFromCode;

  const rawBook = String(raw.bookType ?? 'VENTAS').trim().toUpperCase();
  const bookType: 'VENTAS' | 'COMPRAS' =
    rawBook === 'COMPRAS' || rawBook === 'EGRESOS' ? 'COMPRAS' : 'VENTAS';

  const rawCond = String(raw.condition ?? raw.saleCondition ?? 'CONTADO')
    .trim()
    .toUpperCase();
  const condition: 'CONTADO' | 'CREDITO' =
    rawCond === 'CREDITO' || rawCond === '2' ? 'CREDITO' : 'CONTADO';

  return {
    id: String(raw.id ?? raw.rg90Id ?? ''),
    bookType,
    docType,
    taxId: String(raw.taxId ?? raw.counterpartyTaxId ?? ''),
    partnerName: String(raw.partnerName ?? raw.counterpartyName ?? ''),
    voucherType,
    issueDate: String(raw.issueDate ?? ''),
    timbradoNumber: String(raw.timbradoNumber ?? ''),
    voucherNumber: String(raw.voucherNumber ?? ''),
    exemptAmount: (raw.exemptAmount ?? raw.exentoLc ?? 0) as string | number,
    taxable5Amount: (raw.taxable5Amount ?? raw.gravado5Lc ?? 0) as string | number,
    iva5Amount: (raw.iva5Amount ?? raw.iva5Lc ?? 0) as string | number,
    taxable10Amount: (raw.taxable10Amount ?? raw.gravado10Lc ?? 0) as string | number,
    iva10Amount: (raw.iva10Amount ?? raw.iva10Lc ?? 0) as string | number,
    condition,
    cdc44: raw.cdc44 ? String(raw.cdc44) : null,
    currencyCode: raw.currencyCode ? String(raw.currencyCode) : undefined,
  };
}
