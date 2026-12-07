import type {
  QueryParamDef,
  SemanticFieldDef,
  SemanticMeasureDef,
} from './reporting-shared';

export interface SeedQuerySpec {
  queryCode: string;
  categoryName: string;
  name: string;
  description: string;
  queryType: 'SYSTEM' | 'USER_SQL' | 'VISUAL_BUILDER' | 'SEMANTIC_MODEL';
  sqlText: string;
  parametersSchema: QueryParamDef[];
}

export interface SemanticModelSeedSpec {
  modelCode: string;
  name: string;
  moduleCode: string;
  dbViewName: string;
  requiredPermission: string;
  dimensions: SemanticFieldDef[];
  measures: SemanticMeasureDef[];
}

export interface StandardReportMeta {
  reportCode: string;
  moduleArea:
    | 'Finanzas'
    | 'Ventas'
    | 'Socios y Bancos'
    | 'Inventario y Costos'
    | 'Auditoría'
    | 'Paraguay 2026';
  name: string;
  description: string;
  supportsDateRange: boolean;
}

export const STANDARD_REPORTS_CATALOG: StandardReportMeta[] = [
  {
    reportCode: 'FIN_BALANCE_SHEET',
    moduleArea: 'Finanzas',
    name: 'Balance General (Activo = Pasivo + Patrimonio)',
    description:
      'Roll-up jerárquico con inclusión de Resultado del Ejercicio en Curso y validación automática de cuadre.',
    supportsDateRange: true,
  },
  {
    reportCode: 'FIN_PROFIT_AND_LOSS',
    moduleArea: 'Finanzas',
    name: 'Estado de Resultados (PyG)',
    description:
      'Ingresos netos, costo de ventas, utilidad bruta y gastos operativos en PYG y USD.',
    supportsDateRange: true,
  },
  {
    reportCode: 'FIN_TRIAL_BALANCE',
    moduleArea: 'Finanzas',
    name: 'Balance de Sumas y Saldos',
    description:
      'Totales de Debe, Haber y saldo neto por cuenta imputable dentro del rango de fechas.',
    supportsDateRange: true,
  },
  {
    reportCode: 'FIN_GENERAL_LEDGER',
    moduleArea: 'Finanzas',
    name: 'Libro Mayor Detallado',
    description:
      'Movimientos por cuenta contable y asiento en moneda local y moneda de sistema.',
    supportsDateRange: true,
  },
  {
    reportCode: 'FIN_COST_CENTER_5D',
    moduleArea: 'Finanzas',
    name: 'Contabilidad de Costos por Centro y Dimensión',
    description:
      'Distribución analítica de débitos, créditos y neto por centros de costo activos.',
    supportsDateRange: true,
  },
  {
    reportCode: 'SLS_ANALYSIS',
    moduleArea: 'Ventas',
    name: 'Análisis de Ventas por Cliente y Moneda',
    description:
      'Volumen neto, impuestos IVA, ganancia bruta y margen porcentual consolidado por cliente.',
    supportsDateRange: true,
  },
  {
    reportCode: 'SLS_IVA_RG90',
    moduleArea: 'Ventas',
    name: 'Libro IVA Ventas (Formato RG 90)',
    description:
      'Discriminación de base gravada 10%, 5%, exentas, IVA débito y comprobantes emitidos.',
    supportsDateRange: true,
  },
  {
    reportCode: 'BP_AGING',
    moduleArea: 'Socios y Bancos',
    name: 'Antigüedad de Saldos de Clientes (Aging CxC)',
    description:
      'Facturas pendientes de cobro clasificadas por tramo de vencimiento y moneda.',
    supportsDateRange: false,
  },
  {
    reportCode: 'INV_VALUATION',
    moduleArea: 'Inventario y Costos',
    name: 'Valoración y Auditoría de Inventario vs. Mayor',
    description:
      'Stock físico, comprometido, disponible, costo promedio unitario y conciliación con cuenta de Mercaderías.',
    supportsDateRange: false,
  },
  {
    reportCode: 'AUD_QUERY_EXEC_LOG',
    moduleArea: 'Auditoría',
    name: 'Log de Auditoría de Consultas y BI',
    description:
      'Trazabilidad de consultas ejecutadas, intentos bloqueados por sandbox AST, tiempos y filas devueltas.',
    supportsDateRange: false,
  },
  {
    reportCode: 'PY_PNL_COMPARATIVE',
    moduleArea: 'Paraguay 2026',
    name: 'P&G Comparativo (Período Actual vs. Anterior)',
    description:
      'Ingresos, costo de ventas (CMV), margen bruto, gastos operativos y resultado neto comparado con el período previo equivalente.',
    supportsDateRange: true,
  },
  {
    reportCode: 'PY_CASHFLOW_FORECAST',
    moduleArea: 'Paraguay 2026',
    name: 'Flujo de Caja Proyectado 30/60/90 Días',
    description:
      'Disponibilidades bancarias actuales más cobros CxC, pagos CxP por vencimiento y nómina mensual + IPS patronal 16,5%.',
    supportsDateRange: false,
  },
  {
    reportCode: 'PY_GROSS_MARGIN',
    moduleArea: 'Paraguay 2026',
    name: 'Margen Bruto Real por Producto, Cliente y Sucursal',
    description:
      'Venta neta sin IVA, costo de ventas (CMV), utilidad bruta y margen porcentual real desde facturación Mod 05.',
    supportsDateRange: true,
  },
  {
    reportCode: 'PY_AR_AP_AGING',
    moduleArea: 'Paraguay 2026',
    name: 'Antigüedad Consolidada CxC y CxP (30/60/90/+90)',
    description:
      'Desglose real por tramos de vencimiento de cuentas por cobrar y cuentas por pagar en Guaraníes.',
    supportsDateRange: false,
  },
  {
    reportCode: 'PY_INVENTORY_ABC',
    moduleArea: 'Paraguay 2026',
    name: 'Rotación y Clasificación ABC de Inventario (Pareto)',
    description:
      'Stock valorizado, consumo COGS, rotación anualizada, días de inventario (DIO) y categorización Pareto A/B/C.',
    supportsDateRange: true,
  },
  {
    reportCode: 'PY_PRODUCTION_VARIANCE',
    moduleArea: 'Paraguay 2026',
    name: 'Eficiencia y Variación de Producción (WIP vs. Real)',
    description:
      'Rendimiento de cantidades producidas vs. planificadas, mermas, consumo real, WIP y varianzas por orden de fabricación.',
    supportsDateRange: true,
  },
  {
    reportCode: 'PY_FISCAL_SEMAPHORE',
    moduleArea: 'Paraguay 2026',
    name: 'Semáforo Fiscal DNIT / SIFEN / IPS',
    description:
      'Vigencia de timbrados Mod 01, vencimiento Form. 120 por terminación RUC, RG 90 sin CDC, contingencias 72h y aporte IPS.',
    supportsDateRange: false,
  },
];

export const SEMANTIC_MODELS_CATALOG: SemanticModelSeedSpec[] = [
  {
    modelCode: 'SEM_SALES_ANALYSIS',
    name: 'Análisis Comercial y Rentabilidad O2C',
    moduleCode: '05',
    dbViewName: 'analytics.sem_sales_analysis',
    requiredPermission: 'RPT.ANALYTICS.VIEW',
    dimensions: [
      { field: 'bp_name', label: 'Cliente', type: 'STRING' },
      { field: 'bp_code', label: 'Código Cliente', type: 'STRING' },
      { field: 'current_stage', label: 'Etapa Flujo', type: 'STRING' },
      { field: 'currency_code', label: 'Moneda', type: 'STRING' },
      { field: 'fiscal_year', label: 'Año Fiscal', type: 'NUMBER' },
      { field: 'fiscal_quarter', label: 'Trimestre', type: 'NUMBER' },
      { field: 'fiscal_month', label: 'Mes', type: 'NUMBER' },
    ],
    measures: [
      { field: 'net_amount_lc', label: 'Ventas Netas (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'tax_amount_lc', label: 'IVA Total (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'total_lc', label: 'Total Facturado (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'total_sc', label: 'Total (USD)', defaultAgg: 'SUM', format: 'CURRENCY' },
      {
        field: 'total_doc',
        label: 'Total Moneda Documento',
        defaultAgg: 'SUM',
        format: 'CURRENCY',
        requiresCurrencyGroup: true,
      },
      { field: 'cogs_lc', label: 'Costo de Ventas (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'gross_profit_lc', label: 'Ganancia Bruta (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'gross_profit_sc', label: 'Ganancia Bruta (USD)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'gross_margin_pct', label: 'Margen Bruto %', defaultAgg: 'AVG', format: 'PERCENT' },
      { field: 'paid_amount_lc', label: 'Cobrado (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'open_amount_lc', label: 'Saldo Pendiente (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
    ],
  },
  {
    modelCode: 'SEM_GL_BALANCES',
    name: 'Saldos Contables y Dimensiones 5D',
    moduleCode: '02',
    dbViewName: 'analytics.sem_gl_balances',
    requiredPermission: 'RPT.ANALYTICS.VIEW',
    dimensions: [
      { field: 'drawer_code', label: 'Cajón Contable', type: 'STRING' },
      { field: 'account_type', label: 'Tipo Cuenta', type: 'STRING' },
      { field: 'account_code', label: 'Cuenta', type: 'STRING' },
      { field: 'account_name', label: 'Nombre Cuenta', type: 'STRING' },
      { field: 'dim1_code', label: 'Centro Costo D1', type: 'STRING' },
      { field: 'fiscal_year', label: 'Año', type: 'NUMBER' },
      { field: 'fiscal_month', label: 'Mes', type: 'NUMBER' },
    ],
    measures: [
      { field: 'debit_lc', label: 'Debe (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'credit_lc', label: 'Haber (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'net_lc', label: 'Neto (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'net_sc', label: 'Neto (USD)', defaultAgg: 'SUM', format: 'CURRENCY' },
    ],
  },
  {
    modelCode: 'SEM_INVENTORY_STATUS',
    name: 'Inventario, Comprometido y Valoración',
    moduleCode: '09',
    dbViewName: 'analytics.sem_inventory_status',
    requiredPermission: 'RPT.ANALYTICS.VIEW',
    dimensions: [
      { field: 'item_code', label: 'Código Artículo', type: 'STRING' },
      { field: 'item_name', label: 'Descripción', type: 'STRING' },
      { field: 'tax_code', label: 'Impuesto', type: 'STRING' },
      { field: 'dim1_code', label: 'Área / Dim1', type: 'STRING' },
    ],
    measures: [
      { field: 'qty_on_hand', label: 'En Stock', defaultAgg: 'SUM', format: 'NUMBER' },
      { field: 'qty_committed', label: 'Comprometido', defaultAgg: 'SUM', format: 'NUMBER' },
      { field: 'qty_available', label: 'Disponible', defaultAgg: 'SUM', format: 'NUMBER' },
      { field: 'inventory_value_lc', label: 'Valor Inventario (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'potential_revenue_lc', label: 'Valor Venta (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
    ],
  },
  {
    modelCode: 'SEM_BP_RECEIVABLES',
    name: 'Socios de Negocio y Cuentas por Cobrar',
    moduleCode: '07',
    dbViewName: 'analytics.sem_bp_receivables',
    requiredPermission: 'RPT.ANALYTICS.VIEW',
    dimensions: [
      { field: 'bp_code', label: 'Código Socio', type: 'STRING' },
      { field: 'bp_name', label: 'Razón Social', type: 'STRING' },
      { field: 'bp_type', label: 'Tipo', type: 'STRING' },
      { field: 'currency_code', label: 'Moneda', type: 'STRING' },
    ],
    measures: [
      { field: 'balance_lc', label: 'Saldo Contable (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'total_invoiced_lc', label: 'Total Facturado (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'total_paid_lc', label: 'Total Cobrado (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'open_receivables_lc', label: 'Saldo Abierto (Gs.)', defaultAgg: 'SUM', format: 'CURRENCY' },
      { field: 'open_invoices_count', label: 'Facturas Abiertas', defaultAgg: 'SUM', format: 'NUMBER' },
    ],
  },
];

export const SYSTEM_SAVED_QUERIES: SeedQuerySpec[] = [
  {
    queryCode: 'Q_SALES_BY_CUSTOMER',
    categoryName: 'Ventas y Rentabilidad',
    name: 'Ranking de Ventas y Margen por Cliente',
    description:
      'Agrupa ventas netas, ganancia bruta y margen porcentual filtrando desde fecha [%0] hasta [%1].',
    queryType: 'SYSTEM',
    sqlText: `SELECT bp_code, bp_name, currency_code, COUNT(*) AS operaciones, SUM(net_amount_lc) AS ventas_netas_lc, SUM(cogs_lc) AS costo_lc, SUM(gross_profit_lc) AS ganancia_bruta_lc, ROUND(AVG(gross_margin_pct), 2) AS margen_pct FROM analytics.sem_sales_analysis WHERE posting_date BETWEEN [%0]::DATE AND [%1]::DATE GROUP BY bp_code, bp_name, currency_code ORDER BY ventas_netas_lc DESC`,
    parametersSchema: [
      { token: '[%0]', name: 'dateFrom', label: 'Fecha desde', type: 'DATE', defaultValue: '2026-01-01', required: true },
      { token: '[%1]', name: 'dateTo', label: 'Fecha hasta', type: 'DATE', defaultValue: '2026-12-31', required: true },
    ],
  },
  {
    queryCode: 'Q_OPEN_RECEIVABLES',
    categoryName: 'Ventas y Rentabilidad',
    name: 'Facturas Pendientes de Cobro (CxC)',
    description: 'Lista documentos comerciales facturados aún no cobrados totalmente.',
    queryType: 'SYSTEM',
    sqlText: `SELECT flow_code, invoice_number, bp_code, bp_name, currency_code, total_lc, total_sc, paid_amount_lc, open_amount_lc FROM analytics.sem_sales_analysis WHERE open_amount_lc > 0 ORDER BY open_amount_lc DESC`,
    parametersSchema: [],
  },
  {
    queryCode: 'Q_INV_VALUATION',
    categoryName: 'Inventario y Costos',
    name: 'Estado y Valoración de Stock Actual',
    description: 'Consulta stock físico, comprometido, disponible y valorización en moneda local.',
    queryType: 'SYSTEM',
    sqlText: `SELECT item_code, item_name, unit_measure, tax_code, qty_on_hand, qty_committed, qty_available, avg_cost_pyg, inventory_value_lc FROM analytics.sem_inventory_status ORDER BY inventory_value_lc DESC`,
    parametersSchema: [],
  },
  {
    queryCode: 'Q_GL_JOURNAL_LINES',
    categoryName: 'Finanzas y Contabilidad',
    name: 'Movimientos de Mayor por Cajón Contable',
    description: 'Lista saldo de movimientos contables acumulados agrupados por cuenta y centro de costo.',
    queryType: 'SYSTEM',
    sqlText: `SELECT coa.account_code, coa.name, coa.drawer_code, SUM(jel.debit_lc) AS debe_lc, SUM(jel.credit_lc) AS haber_lc, SUM(jel.debit_lc - jel.credit_lc) AS neto_lc FROM fin_journal_entry_lines jel JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id GROUP BY coa.account_code, coa.name, coa.drawer_code ORDER BY coa.account_code ASC`,
    parametersSchema: [],
  },
  {
    queryCode: 'Q_EXEC_AUDIT_SUMMARY',
    categoryName: 'Gerencia y Auditoría',
    name: 'Auditoría de Consultas BI Ejecutadas',
    description: 'Muestra las últimas ejecuciones en el Query Manager y Copiloto IA con estado AST.',
    queryType: 'SYSTEM',
    sqlText: `SELECT exec_id, source_channel, status, rows_returned, duration_ms, error_code, executed_at FROM rpt_query_execution_logs ORDER BY exec_id DESC LIMIT 50`,
    parametersSchema: [],
  },
];

export interface DeterministicNl2SqlPlan {
  intent: 'NL2SQL_QUERY' | 'VARIANCE_EXPLANATION' | 'ANOMALY_SCAN' | 'FORECAST_SUMMARY';
  modelsUsed: string[];
  sqlText: string;
  chartType: 'BAR_CHART' | 'LINE_CHART' | 'PIE_DONUT' | 'DATA_GRID';
  xAxis: string;
  yAxis: string;
  explanationPrefix: string;
}

export function buildDeterministicNl2SqlPlan(prompt: string): DeterministicNl2SqlPlan {
  const p = prompt.toLowerCase();

  if (/(margen|ganancia bruta|rentab|cliente|ventas|factur)/.test(p)) {
    const wantsTop3 = /\b3\b|top\s*3|tres/.test(p);
    const lim = wantsTop3 ? 3 : 10;
    return {
      intent: /(variaci|compar|bajo|subio)/.test(p) ? 'VARIANCE_EXPLANATION' : 'NL2SQL_QUERY',
      modelsUsed: ['SEM_SALES_ANALYSIS'],
      sqlText: `SELECT bp_code, bp_name, currency_code, SUM(net_amount_lc)::NUMERIC(19,0) AS ventas_netas_lc, SUM(gross_profit_lc)::NUMERIC(19,0) AS ganancia_bruta_lc, SUM(gross_profit_sc)::NUMERIC(19,2) AS ganancia_bruta_usd, ROUND(AVG(gross_margin_pct), 2) AS margen_pct FROM analytics.sem_sales_analysis GROUP BY bp_code, bp_name, currency_code ORDER BY ganancia_bruta_lc DESC LIMIT ${lim}`,
      chartType: 'BAR_CHART',
      xAxis: 'bp_name',
      yAxis: 'ganancia_bruta_lc',
      explanationPrefix: 'Análisis determinístico de ventas y ganancia bruta por cliente',
    };
  }

  if (/(stock|inventar|art[ií]culo|mercader|comprometido|disponible)/.test(p)) {
    return {
      intent: 'NL2SQL_QUERY',
      modelsUsed: ['SEM_INVENTORY_STATUS'],
      sqlText: `SELECT item_code, item_name, qty_on_hand, qty_committed, qty_available, inventory_value_lc::NUMERIC(19,0) AS valor_inventario_lc FROM analytics.sem_inventory_status ORDER BY inventory_value_lc DESC LIMIT 20`,
      chartType: 'BAR_CHART',
      xAxis: 'item_code',
      yAxis: 'valor_inventario_lc',
      explanationPrefix: 'Estado actual de existencias y valorización de inventario',
    };
  }

  if (/(cobrar|mora|saldo|deuda|pendiente|cartera)/.test(p)) {
    return {
      intent: 'NL2SQL_QUERY',
      modelsUsed: ['SEM_BP_RECEIVABLES'],
      sqlText: `SELECT bp_code, bp_name, open_invoices_count, total_invoiced_lc::NUMERIC(19,0) AS facturado_lc, total_paid_lc::NUMERIC(19,0) AS cobrado_lc, open_receivables_lc::NUMERIC(19,0) AS pendiente_cobro_lc FROM analytics.sem_bp_receivables ORDER BY pendiente_cobro_lc DESC LIMIT 20`,
      chartType: 'BAR_CHART',
      xAxis: 'bp_name',
      yAxis: 'pendiente_cobro_lc',
      explanationPrefix: 'Resumen de cartera y cuentas por cobrar abiertas',
    };
  }

  return {
    intent: 'NL2SQL_QUERY',
    modelsUsed: ['SEM_GL_BALANCES'],
    sqlText: `SELECT drawer_code, SUM(debit_lc)::NUMERIC(19,0) AS debe_lc, SUM(credit_lc)::NUMERIC(19,0) AS haber_lc, SUM(net_lc)::NUMERIC(19,0) AS neto_lc FROM analytics.sem_gl_balances GROUP BY drawer_code ORDER BY drawer_code ASC`,
    chartType: 'BAR_CHART',
    xAxis: 'drawer_code',
    yAxis: 'debe_lc',
    explanationPrefix: 'Resumen contable agregado por cajón del Plan de Cuentas',
  };
}
