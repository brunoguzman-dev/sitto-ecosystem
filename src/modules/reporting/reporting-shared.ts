import crypto from 'node:crypto';
import zlib from 'node:zlib';

export class ReportingApiError extends Error {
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
    this.name = 'ReportingApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface ReportingAccessRights {
  queryGroupMask: number;
  isSuperuser: boolean;
  hasConfidentialAccess: boolean;
  hasHrSalaryAccess: boolean;
  allowedObjTypes: number[] | null; // null => todos permitidos
  ownerEmployeeId: number | null; // Data ownership si no es null y no superuser
  branchId: number | null;
}

export interface QueryParamDef {
  token: string;
  name: string;
  label: string;
  type: 'STRING' | 'NUMBER' | 'DATE';
  defaultValue?: string;
  required?: boolean;
}

export interface QueryCategoryDto {
  categoryId: number;
  companyId: number;
  name: string;
  permissionGroupMask: number;
  isSystemCategory: boolean;
}

export interface SavedQueryDto {
  queryId: number;
  companyId: number;
  categoryId: number;
  categoryName?: string;
  queryCode: string;
  name: string;
  description: string | null;
  queryType: 'SYSTEM' | 'USER_SQL' | 'VISUAL_BUILDER' | 'SEMANTIC_MODEL';
  sqlText: string;
  visualSpecJson: Record<string, unknown> | null;
  parametersSchema: QueryParamDef[];
  executionTarget: 'READ_REPLICA' | 'PRIMARY';
  timeoutMs: number;
  maxRows: number;
  isAstVerified: boolean;
  isActive: boolean;
}

export interface QueryExecResultDto {
  execId?: number;
  queryId?: number;
  queryName?: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  hasMore: boolean;
  durationMs: number;
  sqlHashSha256: string;
  resolvedParameters: Record<string, unknown>;
}

export interface QueryExecutionLogDto {
  execId: number;
  userId: number;
  queryId: number | null;
  sourceChannel: string;
  sqlHashSha256: string;
  status: string;
  rowsReturned: number;
  durationMs: number;
  errorCode: string | null;
  executedAt: string;
}

export interface LayoutTemplateDto {
  layoutId: number;
  companyId: number;
  layoutCode: string;
  name: string;
  targetObjType: number;
  docSubtype: string;
  engineType: 'HTML_PDF' | 'TYPST_PDF' | 'ZPL_LABEL' | 'XLSX_TEMPLATE';
  languageCode: string;
  paperSize: string;
  orientation: 'PORTRAIT' | 'LANDSCAPE';
  templateSource: string;
  isSystemLayout: boolean;
  isActive: boolean;
}

export interface LayoutDefaultDto {
  defaultId: number;
  targetObjType: number;
  docSubtype: string;
  scopeType: 'COMPANY' | 'BRANCH' | 'USER' | 'BUSINESS_PARTNER';
  scopeEntityId: number;
  layoutId: number;
  layoutCode?: string;
  layoutName?: string;
}

export interface PrintSequenceDto {
  sequenceId: number;
  name: string;
  targetObjType: number;
  steps: Array<{ order: number; layoutId: number; copies: number }>;
  isActive: boolean;
}

export interface SemanticFieldDef {
  field: string;
  label: string;
  type: 'STRING' | 'NUMBER' | 'DATE' | 'BOOLEAN';
}

export interface SemanticMeasureDef {
  field: string;
  label: string;
  defaultAgg: 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX';
  format: 'CURRENCY' | 'PERCENT' | 'NUMBER';
  requiresCurrencyGroup?: boolean;
}

export interface SemanticModelDto {
  modelId: number;
  modelCode: string;
  name: string;
  moduleCode: string;
  dbViewName: string;
  requiredPermission: string;
  dimensions: SemanticFieldDef[];
  measures: SemanticMeasureDef[];
  refreshStrategy: string;
  isAiEnabled: boolean;
}

export interface KpiDto {
  kpiId: number;
  code: string;
  name: string;
  description: string | null;
  semanticModelId: number | null;
  savedQueryId: number | null;
  valueMeasureField: string;
  valueAggregation: 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX' | 'RAW';
  dateDimensionField: string | null;
  timeRangePreset: string;
  comparisonPreset: string | null;
  goalValue: string | null;
  goalDirection: 'HIGHER_IS_BETTER' | 'LOWER_IS_BETTER';
  thresholdWarningVal: string | null;
  thresholdCriticalVal: string | null;
  unitFormat: 'CURRENCY' | 'PERCENT' | 'NUMBER' | 'DAYS' | 'HOURS';
}

export interface KpiEvalDto {
  kpiId: number;
  code: string;
  name: string;
  currentValue: string;
  comparisonValue: string | null;
  deltaPct: string | null;
  statusLight: 'GREEN' | 'YELLOW' | 'RED' | 'NEUTRAL';
  unitFormat: string;
  goalValue: string | null;
  evaluatedPeriod: { from: string; to: string };
}

export interface DashboardWidgetDto {
  widgetId: number;
  dashboardId: number;
  title: string;
  widgetType: string;
  kpiId: number | null;
  semanticModelId: number | null;
  savedQueryId: number | null;
  chartConfig: Record<string, unknown>;
  gridPosition: { x: number; y: number; w: number; h: number };
}

export interface DashboardDto {
  dashboardId: number;
  code: string;
  name: string;
  description: string | null;
  visibility: string;
  isDefaultCockpit: boolean;
  widgets: DashboardWidgetDto[];
}

export interface DashboardRenderWidgetResult {
  widgetId: number;
  title: string;
  widgetType: string;
  kpiEval?: KpiEvalDto;
  rows?: Array<Record<string, unknown>>;
  columns?: string[];
  chartConfig: Record<string, unknown>;
  gridPosition: { x: number; y: number; w: number; h: number };
}

export interface ScheduleDto {
  scheduleId: number;
  name: string;
  reportSourceType: 'STANDARD_REPORT' | 'SAVED_QUERY' | 'LAYOUT_REPORT';
  reportCode: string | null;
  savedQueryId: number | null;
  layoutId: number | null;
  outputFormat: 'PDF' | 'XLSX' | 'CSV';
  parameters: Record<string, unknown>;
  cronExpression: string;
  timezoneIana: string;
  recipientEmails: string[];
  sendIfEmpty: boolean;
  isActive: boolean;
  lastRunAt: string | null;
  nextRunAt: string;
}

export interface ScheduleRunDto {
  runId: number;
  scheduleId: number;
  status: string;
  rowsCount: number;
  artifactStorageKey: string | null;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface SearchResultDto {
  objType: number;
  entityKey: string;
  displayCode: string;
  displayTitle: string;
  subtitle: string | null;
  branchId: number | null;
  ownerEmployeeId: number | null;
  isConfidential: boolean;
  score: number;
  metadata: Record<string, unknown>;
  href: string;
}

export interface AiInteractionDto {
  interactionId: number;
  sessionId: string;
  userPrompt: string;
  detectedIntent: string;
  semanticModelsUsed: string[];
  generatedSql: string | null;
  astValidationPassed: boolean;
  rowsReturned: number;
  deterministicData: Array<Record<string, unknown>> | null;
  assistantResponseMd: string;
  chartSuggestion: Record<string, unknown> | null;
  executionTimeMs: number;
  createdAt: string;
}

export interface AnomalyItemDto {
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  category: 'FINANCE_JOURNAL' | 'SALES_MARGIN' | 'INVENTORY_STOCK' | 'AR_OVERDUE';
  title: string;
  detail: string;
  referenceCode: string;
  metricValue: string;
}

// ============================================================================
// 1. SANDBOX SQL VALIDATOR (7 BARRERAS DETERMINÍSTICAS)
// ============================================================================

const MUTATION_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|COPY|GRANT|REVOKE|CALL|DO|EXECUTE|MERGE|REPLACE|VACUUM|ANALYZE|REINDEX|CLUSTER|LOCK|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|PREPARE|DEALLOCATE|EXPLAIN)\b/i;

const FOR_LOCK_CLAUSE = /\bFOR\s+(?:UPDATE|NO\s+KEY\s+UPDATE|SHARE|KEY\s+SHARE)\b/i;

const FORBIDDEN_FUNCTIONS =
  /\b(pg_sleep|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|dblink|dblink_exec|lo_import|lo_export|lo_create|lo_unlink|set_config|current_setting|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|query_to_xml)\b/i;

const FORBIDDEN_SYSTEM_OR_PII =
  /\b(pg_catalog|information_schema|pg_shadow|pg_authid|pg_roles|pg_user|pg_stat_activity|pg_settings|password_hash|mfa_secret|mfa_totp|mfa_recovery_hashes|(?:iam|wal|ws|sc)_[a-z0-9_]+|sitto_schema_migrations|adm_erp_sessions|adm_users|adm_erp_invites|adm_company_access_invites|adm_company_invite_redemptions|adm_company_auth_policies|adm_pii_access_log|erp_credential_hash|token_hash|pin_hash|pos_operators|sls_pos_operators|sifen_company_config|sifen_company_configs|sifen_transmission_logs|csc_encrypted|cert_pem_encrypted|key_pem_encrypted|hr_payroll_batch_lines)\b/i;

const HR_SALARY_IDENTIFIERS =
  /\b(hr_employees|hr_payroll_batches|salary_amount|base_salary|net_pay|gross_pay|ips_worker_amount)\b/i;

const ERP_ADHOC_ALLOWED_TABLES = new Set([
  'adm_branches',
  'adm_companies',
  'adm_cost_centers',
  'adm_exchange_rates',
  'adm_fiscal_periods',
  'adm_timbrados',
  'bp_master',
  'bp_addresses',
  'bp_contacts',
  'bp_groups',
  'bnk_house_bank_accounts',
  'bnk_payments',
  'bnk_bank_statements',
  'bnk_bank_statement_lines',
  'bnk_deposits',
  'crm_opportunities',
  'crm_activities',
  'crm_stages',
  'crm_campaigns',
  'fin_chart_of_accounts',
  'fin_journal_entries',
  'fin_journal_entry_lines',
  'fin_py_rg90_ledger',
  'fin_py_wht_certificates',
  'fin_fixed_assets',
  'inv_items',
  'inv_warehouses',
  'inv_item_warehouse_stock',
  'inv_inventory_movements',
  'inv_batch_stock',
  'inv_stock_transfers',
  'prc_item_prices',
  'pur_orders',
  'pur_order_lines',
  'pur_goods_receipts',
  'pur_invoices',
  'pur_invoice_lines',
  'pur_credit_memos',
  'sls_quotations',
  'sls_orders',
  'sls_deliveries',
  'sls_invoices',
  'sls_invoice_lines',
  'sls_credit_memos',
  'sls_pos_sessions',
  'sls_pos_cash_movements',
  'prod_orders',
  'prod_boms',
  'prj_projects',
  'svc_service_calls',
  'sifen_documents',
  'sifen_batches',
  'sifen_inbox_documents',
  'rpt_query_execution_logs',
  'rpt_saved_queries',
  'rpt_kpis',
  'rpt_dashboards',
  'rpt_semantic_models',
  'rpt_layout_templates',
  'demo_items',
  'demo_o2c_flows',
]);

const ERP_ADHOC_HR_TABLES = new Set([
  'hr_employees',
  'hr_payroll_batches',
  'hr_payroll_batch_lines',
  'hr_py_payroll_slips',
]);

function extractCteNames(strippedSql: string): Set<string> {
  const ctes = new Set<string>();
  const cteRegex = /(?:^|\bWITH(?:\s+RECURSIVE)?|,)\s*("?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*(?:\([^)]*\))?\s+AS\s*\(/gi;
  let m: RegExpExecArray | null;
  while ((m = cteRegex.exec(strippedSql)) !== null) {
    const clean = m[1].replace(/"/g, '').toLowerCase();
    if (clean !== 'select' && clean !== 'with') {
      ctes.add(clean);
    }
  }
  return ctes;
}

function neutralizeExpressionFromKeywords(sql: string): string {
  // Reemplaza únicamente el token `FROM` en nivel de paréntesis 1 de EXTRACT/TRIM/SUBSTRING/OVERLAY,
  // preservando cualquier `FROM` dentro de subconsultas anidadas (profundidad >= 2).
  let result = '';
  let i = 0;
  const fnRe = /^(EXTRACT|TRIM|SUBSTRING|OVERLAY)\b/i;
  while (i < sql.length) {
    const prevCh = i > 0 ? sql[i - 1] : ' ';
    const slice = sql.slice(i);
    const m = !/[a-zA-Z0-9_$]/.test(prevCh) ? fnRe.exec(slice) : null;
    if (m) {
      let j = i + m[0].length;
      while (j < sql.length && /\s/.test(sql[j])) j++;
      if (sql[j] === '(') {
        result += sql.slice(i, j + 1);
        j += 1;
        let depth = 1;
        while (j < sql.length && depth > 0) {
          const ch = sql[j];
          if (ch === '(') {
            depth += 1;
            result += ch;
            j += 1;
            continue;
          }
          if (ch === ')') {
            depth -= 1;
            result += ch;
            j += 1;
            continue;
          }
          if (
            depth === 1 &&
            (j === 0 || !/[a-zA-Z0-9_$]/.test(sql[j - 1])) &&
            /^FROM\b/i.test(sql.slice(j))
          ) {
            result += '__EXPR_FROM__';
            j += 4;
            continue;
          }
          result += ch;
          j += 1;
        }
        i = j;
        continue;
      }
    }
    result += sql[i];
    i += 1;
  }
  return result;
}

function assertAllowedRelationToken(
  rawToken: string,
  ctes: Set<string>,
  hasHrSalaryAccess: boolean
): void {
  const clean = rawToken.replace(/"/g, '').toLowerCase();
  if (!clean || ctes.has(clean)) return;

  if (clean.includes('.')) {
    const [schema, table] = clean.split('.', 2);
    if (schema === 'analytics' && /^(?:sem|sec)_[a-z0-9_]+$/.test(table ?? '')) {
      return;
    }
    if (
      schema === 'public' &&
      (ERP_ADHOC_ALLOWED_TABLES.has(table ?? '') ||
        (hasHrSalaryAccess && ERP_ADHOC_HR_TABLES.has(table ?? '')))
    ) {
      return;
    }
    throw new ReportingApiError(
      403,
      'RPT_TABLE_NOT_ALLOWED',
      `Consulta rechazada: la relación '${clean}' no pertenece a la lista blanca analítica del ERP.`
    );
  }

  if (
    ERP_ADHOC_ALLOWED_TABLES.has(clean) ||
    (hasHrSalaryAccess && ERP_ADHOC_HR_TABLES.has(clean))
  ) {
    return;
  }

  throw new ReportingApiError(
    403,
    'RPT_TABLE_NOT_ALLOWED',
    `Consulta rechazada: la relación '${clean}' no pertenece a la lista blanca analítica del ERP.`
  );
}

const FROM_CLAUSE_STOP_KEYWORDS = new Set([
  'WHERE',
  'GROUP',
  'HAVING',
  'WINDOW',
  'ORDER',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'UNION',
  'INTERSECT',
  'EXCEPT',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'NATURAL',
  'ON',
  'USING',
  'FOR',
]);

function scanCommaJoinedRelationsAfterFrom(
  scanSql: string,
  startPos: number,
  ctes: Set<string>,
  hasHrSalaryAccess: boolean
): void {
  let pos = startPos;
  let depth = 0;
  while (pos < scanSql.length) {
    const ch = scanSql[pos];
    if (ch === '(') {
      depth += 1;
      pos += 1;
      continue;
    }
    if (ch === ')') {
      depth -= 1;
      if (depth < 0) return;
      pos += 1;
      continue;
    }
    if (depth === 0) {
      if (ch === ';') return;
      if (ch === ',') {
        const rest = scanSql.slice(pos + 1);
        const commaMatch = /^\s*(?:LATERAL\s+)?(?:ONLY\s+)?([^\s,();]+)/i.exec(rest);
        if (commaMatch) {
          const tok = commaMatch[1];
          const afterTok = rest.slice(commaMatch[0].length);
          if (tok && tok !== '(' && !/^\s*\(/.test(afterTok)) {
            assertAllowedRelationToken(tok, ctes, hasHrSalaryAccess);
          }
          pos += 1 + commaMatch[0].length;
          continue;
        }
      }
      if (
        /[a-zA-Z_]/.test(ch) &&
        (pos === 0 || !/[a-zA-Z0-9_$]/.test(scanSql[pos - 1]))
      ) {
        const wordMatch = /^[a-zA-Z_][a-zA-Z0-9_$]*/.exec(scanSql.slice(pos));
        if (wordMatch) {
          if (FROM_CLAUSE_STOP_KEYWORDS.has(wordMatch[0].toUpperCase())) {
            return;
          }
          pos += wordMatch[0].length;
          continue;
        }
      }
    }
    pos += 1;
  }
}

function assertOnlyAllowlistedRelations(
  strippedSql: string,
  hasHrSalaryAccess: boolean
): void {
  const ctes = extractCteNames(strippedSql);
  const scanSql = neutralizeExpressionFromKeywords(strippedSql);
  // Extraer toda relación referenciada en FROM / JOIN (incluyendo comma-joins en FROM a, b)
  const relRegex = /\b(FROM|JOIN)\s+(?:LATERAL\s+)?(?:ONLY\s+)?([^\s,();]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = relRegex.exec(scanSql)) !== null) {
    const keyword = m[1].toUpperCase();
    const token = m[2];
    if (token && token !== '(') {
      const afterMatch = scanSql.slice(relRegex.lastIndex);
      if (!/^\s*\(/.test(afterMatch)) {
        assertAllowedRelationToken(token, ctes, hasHrSalaryAccess);
      }
    }
    if (keyword === 'FROM') {
      scanCommaJoinedRelationsAfterFrom(
        scanSql,
        relRegex.lastIndex,
        ctes,
        hasHrSalaryAccess
      );
    }
  }
}

function stripSqlStringLiterals(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'/g, "''");
}

function replaceOutsideStringLiterals(
  sql: string,
  pattern: RegExp,
  replacement: string
): string {
  const parts = sql.split(/('(?:[^']|'')*')/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : part.replace(pattern, replacement)))
    .join('');
}

export interface PreparedSandboxSql {
  preparedSql: string;
  bindValues: unknown[];
  sqlHashSha256: string;
  resolvedParameters: Record<string, unknown>;
}

export function validateAndPrepareSandboxedSql(params: {
  rawSql: string;
  parametersSchema?: QueryParamDef[];
  parameterValues?: Record<string, unknown>;
  hasConfidentialAccess: boolean;
  hasHrSalaryAccess: boolean;
}): PreparedSandboxSql {
  const raw = params.rawSql.trim().replace(/;+\s*$/, '');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');

  if (!raw) {
    throw new ReportingApiError(400, 'RPT_SQL_EMPTY', 'La consulta SQL no puede estar vacía.');
  }

  const stripped = stripSqlStringLiterals(raw);

  // Barrera 2a: Sin múltiples sentencias ni comentarios SQL obfuscadores
  if (/;|--|\/\*|\*\//.test(stripped)) {
    throw new ReportingApiError(
      403,
      'RPT_SQL_MUTATION_FORBIDDEN',
      'Consulta rechazada por sandbox AST: no se permiten múltiples sentencias ni comentarios.'
    );
  }

  // Barrera 2b: Raíz obligatoria SELECT o CTE (WITH ... SELECT)
  if (!/^(SELECT|WITH)\b/i.test(stripped)) {
    throw new ReportingApiError(
      403,
      'RPT_SQL_MUTATION_FORBIDDEN',
      'Consulta rechazada por sandbox AST: solo se permiten sentencias SELECT de lectura.'
    );
  }

  // Barrera 2c: Bloqueo de mutaciones DML/DDL en raíz, subconsultas o CTEs
  if (MUTATION_KEYWORDS.test(stripped) || FOR_LOCK_CLAUSE.test(stripped)) {
    throw new ReportingApiError(
      403,
      'RPT_SQL_MUTATION_FORBIDDEN',
      'Consulta rechazada por sandbox AST: sentencias de escritura, DDL o bloqueo prohibidas.'
    );
  }

  // Barrera 2d: Bloqueo de funciones peligrosas
  if (FORBIDDEN_FUNCTIONS.test(stripped)) {
    throw new ReportingApiError(
      403,
      'RPT_SQL_MUTATION_FORBIDDEN',
      'Consulta rechazada por sandbox AST: invocación a función administrativa prohibida.'
    );
  }

  // Barrera 3a: Lista negra de catálogos del sistema y credenciales
  if (FORBIDDEN_SYSTEM_OR_PII.test(stripped)) {
    throw new ReportingApiError(
      403,
      'RPT_CONFIDENTIAL_DATA_DENIED',
      'Acceso denegado a catálogos del sistema o columnas protegidas.'
    );
  }

  // Barrera 3b: Bloqueo estricto de salarios y PII de RRHH sin permiso
  if (!params.hasHrSalaryAccess && HR_SALARY_IDENTIFIERS.test(stripped)) {
    throw new ReportingApiError(
      403,
      'RPT_CONFIDENTIAL_DATA_DENIED',
      'RPT_CONFIDENTIAL_DATA_DENIED: Permiso HR.EMPLOYEE.SALARY_READ requerido para consultar salarios o legajos.'
    );
  }

  // Barrera 3a-bis: Allowlist estricta de relaciones en FROM / JOIN
  assertOnlyAllowlistedRelations(stripped, params.hasHrSalaryAccess);

  // Barrera 3c: Reescritura determinística hacia vistas seguras si no tiene permiso confidencial
  let rewritten = raw;
  if (!params.hasConfidentialAccess) {
    rewritten = replaceOutsideStringLiterals(
      rewritten,
      /\bfin_chart_of_accounts\b/gi,
      'analytics.sec_chart_of_accounts'
    );
    rewritten = replaceOutsideStringLiterals(
      rewritten,
      /\bfin_journal_entry_lines\b/gi,
      'analytics.sec_journal_entry_lines'
    );
  }

  // Barrera 4: Sustitución segura de tokens [%0]..[%n] -> $1..$k como bind parameters nativos
  const bindValues: unknown[] = [];
  const tokenToBind = new Map<string, string>();
  const resolvedParameters: Record<string, unknown> = {};
  const inputParams = params.parameterValues ?? {};
  const schemaByToken = new Map<string, QueryParamDef>();
  for (const def of params.parametersSchema ?? []) {
    schemaByToken.set(def.token, def);
  }

  const finalSql = rewritten.replace(/('\[%(\d+)\]'|\[%(\d+)\])/g, (_m, _all, quotedIdx, unquotedIdx) => {
    const fullToken = `[%${quotedIdx ?? unquotedIdx}]`;
    const existing = tokenToBind.get(fullToken);
    if (existing) return existing;

    const schemaDef = schemaByToken.get(fullToken);
    const rawVal =
      inputParams[fullToken] ??
      (schemaDef ? inputParams[schemaDef.name] : undefined) ??
      schemaDef?.defaultValue;

    if (rawVal === undefined || rawVal === null || rawVal === '') {
      if (schemaDef?.required !== false) {
        throw new ReportingApiError(
          400,
          'RPT_MISSING_PARAM',
          `Falta el parámetro requerido ${fullToken}${schemaDef ? ` (${schemaDef.label})` : ''}.`
        );
      }
    }

    let typedVal: unknown = rawVal ?? null;
    if (typeof typedVal === 'string') {
      typedVal = resolveDateMacro(typedVal);
    }
    if (schemaDef?.type === 'NUMBER' && typedVal !== null) {
      const num = Number(typedVal);
      if (!Number.isFinite(num)) {
        throw new ReportingApiError(
          400,
          'RPT_INVALID_PARAM',
          `El parámetro ${fullToken} debe ser numérico.`
        );
      }
      typedVal = num;
    }

    bindValues.push(typedVal);
    const placeholder = `$${bindValues.length}`;
    tokenToBind.set(fullToken, placeholder);
    resolvedParameters[fullToken] = typedVal;
    return placeholder;
  });

  return {
    preparedSql: finalSql,
    bindValues,
    sqlHashSha256: hash,
    resolvedParameters,
  };
}

// ============================================================================
// 2. MACROS DE CALENDARIO PURO (YESTERDAY, PREVIOUS_MONTH_START/END, BISIESTO)
// ============================================================================

function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIso(year: number, month1To12: number, day: number): string {
  return `${year}-${pad2(month1To12)}-${pad2(day)}`;
}

export function resolveDateMacro(
  rawValue: string,
  referenceDateIso?: string
): string {
  const trimmed = rawValue.trim();
  const baseStr =
    referenceDateIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateIso)
      ? referenceDateIso
      : new Date().toISOString().slice(0, 10);

  const [yStr, mStr, dStr] = baseStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);

  switch (trimmed) {
    case '$TODAY':
    case 'TODAY':
      return baseStr;
    case '$YESTERDAY':
    case 'YESTERDAY': {
      const dt = new Date(Date.UTC(year, month - 1, day - 1));
      return dt.toISOString().slice(0, 10);
    }
    case '$CURRENT_MONTH_START':
      return formatIso(year, month, 1);
    case '$CURRENT_MONTH_END':
      return formatIso(year, month, daysInMonth(year, month));
    case '$PREVIOUS_MONTH_START': {
      const prevYear = month === 1 ? year - 1 : year;
      const prevMonth = month === 1 ? 12 : month - 1;
      return formatIso(prevYear, prevMonth, 1);
    }
    case '$PREVIOUS_MONTH_END': {
      const prevYear = month === 1 ? year - 1 : year;
      const prevMonth = month === 1 ? 12 : month - 1;
      return formatIso(prevYear, prevMonth, daysInMonth(prevYear, prevMonth));
    }
    case '$YTD_START':
      return formatIso(year, 1, 1);
    default:
      return rawValue;
  }
}

export function resolveObjectDateMacros(
  params: Record<string, unknown>,
  referenceDateIso?: string
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    out[k] = typeof v === 'string' ? resolveDateMacro(v, referenceDateIso) : v;
  }
  return out;
}

// ============================================================================
// 3. PROTECCIÓN ANTI-SSRF EN PLANTILLAS Y GENERADORES DETERMINÍSTICOS
// ============================================================================

const SSRF_FORBIDDEN_PATTERNS = [
  /<script\b/i,
  /\bon[a-z]+\s*=/i,
  /javascript\s*:/i,
  /@import\b/i,
  /https?:\/\//i,
  /(?:src|href)\s*=\s*["']\s*\/\//i,
  /169\.254\.169\.254/,
  /file:\/\//i,
];

export function validateLayoutTemplateNoSsrf(templateSource: string): void {
  for (const pat of SSRF_FORBIDDEN_PATTERNS) {
    if (pat.test(templateSource)) {
      throw new ReportingApiError(
        422,
        'RPT_LAYOUT_SSRF_BLOCKED',
        'La plantilla contiene referencias de red externas, scripts o atributos inseguros bloqueados por anti-SSRF.'
      );
    }
  }
}

function escapePdfText(input: string): string {
  const ascii = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildSimplePdfBuffer(
  title: string,
  subtitle: string,
  lines: string[]
): Buffer {
  const contentLines = [title, subtitle, '------------------------------------------------------------', ...lines.slice(0, 48)];
  const streamCommands: string[] = ['BT', '/F1 11 Tf', '48 760 Td', '14 TL'];
  contentLines.forEach((line, idx) => {
    const cmd = idx === 0 ? `(${escapePdfText(line)}) Tj` : `T* (${escapePdfText(line)}) Tj`;
    streamCommands.push(cmd);
  });
  streamCommands.push('ET');
  const streamBody = streamCommands.join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

export function buildZplLabel(params: {
  title: string;
  code: string;
  subline: string;
}): string {
  const safeTitle = params.title.replace(/[\^~]/g, '');
  const safeCode = params.code.replace(/[\^~]/g, '');
  const safeSub = params.subline.replace(/[\^~]/g, '');
  return [
    '^XA',
    '^CI28',
    `^FO36,28^A0N,28,28^FD${safeTitle}^FS`,
    `^FO36,68^A0N,22,22^FD${safeSub}^FS`,
    `^FO36,108^BY2,3,68^BCN,68,Y,N,N^FD${safeCode}^FS`,
    '^XZ',
  ].join('\n');
}

export function buildCsvBuffer(
  columns: string[],
  rows: Array<Record<string, unknown>>
): Buffer {
  const escapeCell = (val: unknown) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const headerLine = columns.map(escapeCell).join(',');
  const dataLines = rows.map((row) => columns.map((col) => escapeCell(row[col])).join(','));
  const csv = `\uFEFF${[headerLine, ...dataLines].join('\r\n')}\r\n`;
  return Buffer.from(csv, 'utf8');
}

function escapeXmlCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colIndexToLetters(idx: number): string {
  let n = idx + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipArchive(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compressed = zlib.deflateRawSync(entry.data);
    const crc = crc32(entry.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // Deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

export function buildOpenXmlXlsxBuffer(
  sheetName: string,
  columns: string[],
  rows: Array<Record<string, unknown>>
): Buffer {
  const safeSheet = escapeXmlCell(sheetName.replace(/[\\/*?:\[\]]/g, '_').slice(0, 31) || 'Reporte');
  const buildRowXml = (rowIdx: number, cells: unknown[]) => {
    const cellsXml = cells
      .map((val, cIdx) => {
        const ref = `${colIndexToLetters(cIdx)}${rowIdx}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}"><v>${val}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t>${escapeXmlCell(val)}</t></is></c>`;
      })
      .join('');
    return `<row r="${rowIdx}">${cellsXml}</row>`;
  };

  const sheetRowsXml = [
    buildRowXml(1, columns),
    ...rows.map((r, i) => buildRowXml(i + 2, columns.map((c) => r[c]))),
  ].join('');

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRowsXml}</sheetData></worksheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets></workbook>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;

  return buildZipArchive([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRelsXml, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(wbRelsXml, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheetXml, 'utf8') },
  ]);
}

export type StandardReportCode =
  | 'FIN_BALANCE_SHEET'
  | 'FIN_PROFIT_AND_LOSS'
  | 'FIN_TRIAL_BALANCE'
  | 'FIN_GENERAL_LEDGER'
  | 'FIN_COST_CENTER_5D'
  | 'SLS_ANALYSIS'
  | 'SLS_IVA_RG90'
  | 'BP_AGING'
  | 'INV_VALUATION'
  | 'AUD_QUERY_EXEC_LOG'
  | 'PY_PNL_COMPARATIVE'
  | 'PY_CASHFLOW_FORECAST'
  | 'PY_GROSS_MARGIN'
  | 'PY_AR_AP_AGING'
  | 'PY_INVENTORY_ABC'
  | 'PY_PRODUCTION_VARIANCE'
  | 'PY_FISCAL_SEMAPHORE';

export interface PyExecutiveAnalyticsSuite {
  fromDate: string;
  toDate: string;
  asOfDate: string;
  pnlComparative: {
    previousFromDate: string;
    previousToDate: string;
    rows: Array<{
      lineCode: string;
      label: string;
      currentLc: number;
      previousLc: number;
      varianceLc: number;
      variancePct: number;
    }>;
    summary: {
      revenueCurrentLc: number;
      revenuePreviousLc: number;
      cogsCurrentLc: number;
      grossProfitCurrentLc: number;
      grossMarginPct: number;
      expensesCurrentLc: number;
      netIncomeCurrentLc: number;
      netIncomePreviousLc: number;
      netMarginPct: number;
    };
  };
  cashflowForecast: {
    openingCashBalanceLc: number;
    monthlyPayrollOutflowLc: number;
    buckets: Array<{
      bucketCode: string;
      label: string;
      arInflowLc: number;
      apOutflowLc: number;
      payrollOutflowLc: number;
      netCashflowLc: number;
      projectedClosingCashLc: number;
    }>;
    summary: {
      totalInflowsLc: number;
      totalOutflowsLc: number;
      projectedEndCash90dLc: number;
    };
  };
  grossMargin: {
    byProduct: Array<{
      itemCode: string;
      description: string;
      qtySold: number;
      netSalesLc: number;
      cogsLc: number;
      grossProfitLc: number;
      marginPct: number;
    }>;
    byCustomer: Array<{
      bpCode: string;
      bpName: string;
      docsCount: number;
      netSalesLc: number;
      cogsLc: number;
      grossProfitLc: number;
      marginPct: number;
    }>;
    byBranch: Array<{
      branchId: number | null;
      branchName: string;
      docsCount: number;
      netSalesLc: number;
      cogsLc: number;
      grossProfitLc: number;
      marginPct: number;
    }>;
    summary: {
      netSalesLc: number;
      cogsLc: number;
      grossProfitLc: number;
      marginPct: number;
    };
  };
  aging: {
    receivables: Array<{
      bpCode: string;
      bpName: string;
      currentLc: number;
      d1To30Lc: number;
      d31To60Lc: number;
      d61To90Lc: number;
      d90PlusLc: number;
      totalOpenLc: number;
    }>;
    payables: Array<{
      bpCode: string;
      bpName: string;
      currentLc: number;
      d1To30Lc: number;
      d31To60Lc: number;
      d61To90Lc: number;
      d90PlusLc: number;
      totalOpenLc: number;
    }>;
    summary: {
      totalReceivablesLc: number;
      overdueReceivablesLc: number;
      totalPayablesLc: number;
      overduePayablesLc: number;
      netPositionLc: number;
    };
  };
  inventoryAbc: {
    rows: Array<{
      itemId: number;
      itemCode: string;
      itemName: string;
      stockQty: number;
      stockValueLc: number;
      outQty: number;
      cogsOutLc: number;
      turnoverRatio: number;
      dioDays: number;
      sharePct: number;
      cumulativePct: number;
      abcClass: 'A' | 'B' | 'C';
    }>;
    summary: {
      totalStockValueLc: number;
      totalCogsOutLc: number;
      classACount: number;
      classBCount: number;
      classCCount: number;
    };
  };
  productionVariance: {
    rows: Array<{
      docEntry: number;
      docNumFormatted: string;
      parentItemCode: string;
      parentItemName: string;
      status: string;
      postingDate: string;
      plannedQty: number;
      completedQty: number;
      rejectedQty: number;
      yieldPct: number;
      inputCostLc: number;
      outputProductCostLc: number;
      wipBalanceLc: number;
      totalVarianceLc: number;
    }>;
    summary: {
      ordersCount: number;
      avgYieldPct: number;
      totalInputCostLc: number;
      totalWipBalanceLc: number;
      totalVarianceLc: number;
    };
  };
  fiscalSemaphore: {
    overallStatus: 'VERDE' | 'AMARILLO' | 'ROJO';
    ruc: string | null;
    taxYear: number;
    taxMonth: number;
    nextForm120DueDate: string;
    ipsDueDate: string;
    metrics: {
      timbradosTotal: number;
      timbradosExpired: number;
      timbradosExpiringSoon: number;
      sifenPendingBatchCount: number;
      sifenContingencyCount: number;
      sifenValidationFailedCount: number;
      rg90VentasCount: number;
      rg90MissingCdcCount: number;
      form120Status: string | null;
      ipsPayrollPostedThisMonth: boolean;
    };
    alerts: Array<{
      severity: 'VERDE' | 'AMARILLO' | 'ROJO';
      area: 'TIMBRADO' | 'SIFEN' | 'RG90' | 'FORM120' | 'IPS';
      message: string;
    }>;
  };
}
