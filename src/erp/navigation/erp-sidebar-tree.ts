// ============================================================================
// SITTO ERP — ÁRBOL EXACTO DE NAVEGACIÓN DE 16 MÓDULOS (PARIDAD PROTOCOLO 18)
// Cero módulos comprimidos, cero ítems de Workspaces/Wallet.
// ============================================================================

export type ErpIconKey =
  | 'Settings'
  | 'BookOpen'
  | 'Users'
  | 'Target'
  | 'ShoppingBag'
  | 'ShoppingCart'
  | 'Contact'
  | 'Landmark'
  | 'Boxes'
  | 'Wrench'
  | 'Factory'
  | 'Cpu'
  | 'LifeBuoy'
  | 'IdCard'
  | 'FolderKanban'
  | 'BarChart3';

export type ErpScreenCategory =
  | 'ADMIN_CONFIG'
  | 'MASTER_DATA'
  | 'MARKETING_DOCUMENT'
  | 'JOURNAL_POSTING'
  | 'WIZARD_PROCESS'
  | 'INVENTORY_OPERATION'
  | 'REPORT_BI';

export interface ErpSidebarNode {
  id: string;
  label: string;
  path: string;
  moduleCode: string;
  targetSprint: string;
  screenCategory: ErpScreenCategory;
  objType?: number;
  iconKey?: ErpIconKey;
  children?: readonly ErpSidebarNode[];
}

export interface ErpModuleRoot extends ErpSidebarNode {
  iconKey: ErpIconKey;
  summary: string;
  children: readonly ErpSidebarNode[];
}

export interface ErpResolvedRoute {
  module: ErpModuleRoot;
  submodule: ErpSidebarNode;
  parentFolder?: ErpSidebarNode;
  isModuleIndex: boolean;
}

export const ERP_16_MODULES_TREE: readonly ErpModuleRoot[] = [
  {
    id: 'erp-mod-01',
    moduleCode: '01',
    label: '01. Gestión',
    path: '/erp/admin',
    targetSprint: 'S02',
    screenCategory: 'ADMIN_CONFIG',
    iconKey: 'Settings',
    summary:
      'Sociedades, inicialización del sistema, períodos contables, numeración, autorizaciones, propiedad de datos, personalización y localización SIFEN PY.',
    children: [
      {
        id: 'erp-01-companies',
        moduleCode: '01',
        label: 'Selección de sociedad',
        path: '/erp/admin/companies',
        targetSprint: 'S02',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-01-init',
        moduleCode: '01',
        label: 'Inicialización sistema',
        path: '/erp/admin/init/company-details',
        targetSprint: 'S02',
        screenCategory: 'ADMIN_CONFIG',
        children: [
          {
            id: 'erp-01-init-company-details',
            moduleCode: '01',
            label: 'Detalles de la sociedad',
            path: '/erp/admin/init/company-details',
            targetSprint: 'S02',
            screenCategory: 'ADMIN_CONFIG',
          },
          {
            id: 'erp-01-init-general-settings',
            moduleCode: '01',
            label: 'Parametrizaciones generales',
            path: '/erp/admin/init/general-settings',
            targetSprint: 'S02',
            screenCategory: 'ADMIN_CONFIG',
          },
          {
            id: 'erp-01-init-posting-periods',
            moduleCode: '01',
            label: 'Períodos contables',
            path: '/erp/admin/init/posting-periods',
            targetSprint: 'S02',
            screenCategory: 'ADMIN_CONFIG',
          },
          {
            id: 'erp-01-init-document-numbering',
            moduleCode: '01',
            label: 'Numeración de documentos',
            path: '/erp/admin/init/document-numbering',
            targetSprint: 'S02',
            screenCategory: 'ADMIN_CONFIG',
          },
          {
            id: 'erp-01-init-document-settings',
            moduleCode: '01',
            label: 'Parametrizaciones de documento',
            path: '/erp/admin/init/document-settings',
            targetSprint: 'S02',
            screenCategory: 'ADMIN_CONFIG',
          },
          {
            id: 'erp-01-init-users',
            moduleCode: '01',
            label: 'Usuarios y licencias',
            path: '/erp/admin/init/users',
            targetSprint: 'S02',
            screenCategory: 'ADMIN_CONFIG',
          },
          {
            id: 'erp-01-init-authorizations',
            moduleCode: '01',
            label: 'Autorizaciones',
            path: '/erp/admin/init/authorizations',
            targetSprint: 'S02',
            screenCategory: 'ADMIN_CONFIG',
          },
          {
            id: 'erp-01-init-data-ownership',
            moduleCode: '01',
            label: 'Propiedad de datos',
            path: '/erp/admin/init/data-ownership',
            targetSprint: 'S02',
            screenCategory: 'ADMIN_CONFIG',
          },
          {
            id: 'erp-01-init-opening-balances',
            moduleCode: '01',
            label: 'Saldos iniciales (G/L, Socios, Inventario)',
            path: '/erp/admin/init/opening-balances',
            targetSprint: 'S02',
            screenCategory: 'JOURNAL_POSTING',
          },
        ],
      },
      {
        id: 'erp-01-definitions',
        moduleCode: '01',
        label:
          'Definiciones (General, Finanzas, Oportunidades, Ventas/Compras, SN, Bancos, Inventario, Recursos, Servicio, RRHH)',
        path: '/erp/admin/definitions',
        targetSprint: 'S02',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-01-exchange-rates',
        moduleCode: '01',
        label: 'Tipos de cambio e índices',
        path: '/erp/admin/exchange-rates',
        targetSprint: 'S02',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-01-approvals',
        moduleCode: '01',
        label: 'Proceso de autorización (Etapas, Modelos, Sustitutos, Informes)',
        path: '/erp/admin/approvals',
        targetSprint: 'S02',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-01-alerts',
        moduleCode: '01',
        label: 'Gestión de alertas',
        path: '/erp/admin/alerts',
        targetSprint: 'S02',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-01-dtw',
        moduleCode: '01',
        label: 'Importación / Exportación (DTW)',
        path: '/erp/admin/dtw',
        targetSprint: 'S17',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-01-localization',
        moduleCode: '01',
        label: 'Localización & Facturación Electrónica (Certificados, Timbrados, Monitor SIFEN/EDoc)',
        path: '/erp/admin/localization',
        targetSprint: 'S15',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-01-customization',
        moduleCode: '01',
        label: 'Herramientas de personalización (UDF, UDT, UDO, Búsquedas Formateadas, Hooks)',
        path: '/erp/admin/customization',
        targetSprint: 'S02',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-01-utilities',
        moduleCode: '01',
        label: 'Utilidades e Integridad / Privacidad GDPR',
        path: '/erp/admin/utilities',
        targetSprint: 'S02',
        screenCategory: 'ADMIN_CONFIG',
      },
    ],
  },
  {
    id: 'erp-mod-02',
    moduleCode: '02',
    label: '02. Finanzas',
    path: '/erp/finance',
    targetSprint: 'S03',
    screenCategory: 'JOURNAL_POSTING',
    iconKey: 'BookOpen',
    summary:
      'Plan de cuentas jerárquico, asientos contables trimoneda, vouchers, cierre de período, costos 5D, presupuestos y activos fijos NIC 16.',
    children: [
      {
        id: 'erp-02-coa',
        moduleCode: '02',
        label: 'Plan de cuentas',
        path: '/erp/finance/chart-of-accounts',
        targetSprint: 'S03',
        screenCategory: 'MASTER_DATA',
        objType: 1,
      },
      {
        id: 'erp-02-coa-edit',
        moduleCode: '02',
        label: 'Editar plan de cuentas',
        path: '/erp/finance/chart-of-accounts/edit',
        targetSprint: 'S03',
        screenCategory: 'MASTER_DATA',
        objType: 1,
      },
      {
        id: 'erp-02-je',
        moduleCode: '02',
        label: 'Asiento contable',
        path: '/erp/finance/journal-entries',
        targetSprint: 'S03',
        screenCategory: 'JOURNAL_POSTING',
        objType: 30,
      },
      {
        id: 'erp-02-jv',
        moduleCode: '02',
        label: 'Documentos preliminares de asientos (Journal Vouchers)',
        path: '/erp/finance/journal-vouchers',
        targetSprint: 'S03',
        screenCategory: 'JOURNAL_POSTING',
        objType: 28,
      },
      {
        id: 'erp-02-posting-templates',
        moduleCode: '02',
        label: 'Modelos de contabilización',
        path: '/erp/finance/posting-templates',
        targetSprint: 'S03',
        screenCategory: 'JOURNAL_POSTING',
      },
      {
        id: 'erp-02-recurring-postings',
        moduleCode: '02',
        label: 'Contabilizaciones periódicas',
        path: '/erp/finance/recurring-postings',
        targetSprint: 'S03',
        screenCategory: 'JOURNAL_POSTING',
      },
      {
        id: 'erp-02-reverse',
        moduleCode: '02',
        label: 'Transacciones de anulación',
        path: '/erp/finance/reverse-transactions',
        targetSprint: 'S03',
        screenCategory: 'JOURNAL_POSTING',
      },
      {
        id: 'erp-02-reconciliations',
        moduleCode: '02',
        label: 'Reconciliación interna de G/L',
        path: '/erp/finance/reconciliations',
        targetSprint: 'S03',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-02-fx-diff',
        moduleCode: '02',
        label: 'Diferencias de tipo de cambio',
        path: '/erp/finance/fx-differences',
        targetSprint: 'S03',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-02-conv-diff',
        moduleCode: '02',
        label: 'Diferencias de conversión',
        path: '/erp/finance/conversion-differences',
        targetSprint: 'S03',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-02-period-closing',
        moduleCode: '02',
        label: 'Cierre de período',
        path: '/erp/finance/period-end-closing',
        targetSprint: 'S03',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-02-cost-accounting',
        moduleCode: '02',
        label: 'Contabilidad de costos (Dimensiones, Centros de costo, Normas de reparto, Informes)',
        path: '/erp/finance/cost-accounting',
        targetSprint: 'S03',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-02-budgets',
        moduleCode: '02',
        label: 'Definición de presupuestos (Escenarios, Métodos distribución, Presupuestos)',
        path: '/erp/finance/budgets',
        targetSprint: 'S03',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-02-fixed-assets',
        moduleCode: '02',
        label:
          'Activos fijos (Maestro, Capitalización, NC Capitalización, Baja, Transferencia, Amortización Manual, Revalorización, Ejecución de Amortización, Cambio Ejercicio)',
        path: '/erp/finance/fixed-assets',
        targetSprint: 'S03',
        screenCategory: 'MASTER_DATA',
      },
      {
        id: 'erp-02-report-templates',
        moduleCode: '02',
        label: 'Modelos de informes financieros',
        path: '/erp/finance/report-templates',
        targetSprint: 'S03',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-02-reports',
        moduleCode: '02',
        label: 'Informes financieros (Libro Mayor, Sumas y Saldos, Balance, Estado de Resultados, Flujo de Caja)',
        path: '/erp/finance/reports',
        targetSprint: 'S03',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-02-tax-paraguay',
        moduleCode: '02',
        label: 'Tributación Paraguay (IVA 120, IRE, RG 90, IDU)',
        path: '/erp/finance/tax-paraguay',
        targetSprint: 'S03',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-03',
    moduleCode: '03',
    label: '03. CRM',
    path: '/erp/crm',
    targetSprint: 'S04',
    screenCategory: 'MASTER_DATA',
    iconKey: 'Users',
    summary: 'Actividades comerciales, agenda, asistente de campañas, grupos objetivo y retorno CRM.',
    children: [
      {
        id: 'erp-03-activities',
        moduleCode: '03',
        label: 'Actividad',
        path: '/erp/crm/activities',
        targetSprint: 'S04',
        screenCategory: 'MASTER_DATA',
        objType: 33,
      },
      {
        id: 'erp-03-calendar',
        moduleCode: '03',
        label: 'Calendario',
        path: '/erp/crm/calendar',
        targetSprint: 'S04',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-03-campaigns-wizard',
        moduleCode: '03',
        label: 'Asistente de generación de campañas',
        path: '/erp/crm/campaigns/wizard',
        targetSprint: 'S04',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-03-campaigns',
        moduleCode: '03',
        label: 'Campañas',
        path: '/erp/crm/campaigns',
        targetSprint: 'S04',
        screenCategory: 'MASTER_DATA',
      },
      {
        id: 'erp-03-target-groups',
        moduleCode: '03',
        label: 'Grupos objetivo',
        path: '/erp/crm/target-groups',
        targetSprint: 'S04',
        screenCategory: 'MASTER_DATA',
      },
      {
        id: 'erp-03-reports',
        moduleCode: '03',
        label: 'Informes CRM (Resumen actividades, Mis actividades, Lista de campañas y ROI)',
        path: '/erp/crm/reports',
        targetSprint: 'S04',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-04',
    moduleCode: '04',
    label: '04. Oportunidades',
    path: '/erp/opportunities',
    targetSprint: 'S04',
    screenCategory: 'MASTER_DATA',
    iconKey: 'Target',
    summary: 'Gestión de oportunidades de venta y compra, embudo de etapas y previsión de cierre.',
    children: [
      {
        id: 'erp-04-manage',
        moduleCode: '04',
        label: 'Oportunidad (Ventas y Compras)',
        path: '/erp/opportunities/manage',
        targetSprint: 'S04',
        screenCategory: 'MASTER_DATA',
        objType: 97,
      },
      {
        id: 'erp-04-pipeline',
        moduleCode: '04',
        label: 'Embudo / Pipeline',
        path: '/erp/opportunities/pipeline',
        targetSprint: 'S04',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-04-reports',
        moduleCode: '04',
        label: 'Informes de oportunidades (Previsión, Análisis de etapas, Estadísticas, Ganadas/Perdidas)',
        path: '/erp/opportunities/reports',
        targetSprint: 'S04',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-05',
    moduleCode: '05',
    label: '05. Ventas - Clientes',
    path: '/erp/sales',
    targetSprint: 'S05',
    screenCategory: 'MARKETING_DOCUMENT',
    iconKey: 'ShoppingBag',
    summary: 'Ciclo O2C completo: oferta, pedido, entrega, devolución, anticipos, facturas, notas de crédito y libro IVA Ventas.',
    children: [
      {
        id: 'erp-05-quotations',
        moduleCode: '05',
        label: 'Oferta de venta',
        path: '/erp/sales/quotations',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 23,
      },
      {
        id: 'erp-05-orders',
        moduleCode: '05',
        label: 'Pedido de venta',
        path: '/erp/sales/orders',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 17,
      },
      {
        id: 'erp-05-deliveries',
        moduleCode: '05',
        label: 'Entrega',
        path: '/erp/sales/deliveries',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 15,
      },
      {
        id: 'erp-05-return-requests',
        moduleCode: '05',
        label: 'Solicitud de devolución',
        path: '/erp/sales/return-requests',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 234000031,
      },
      {
        id: 'erp-05-returns',
        moduleCode: '05',
        label: 'Devolución',
        path: '/erp/sales/returns',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 16,
      },
      {
        id: 'erp-05-down-payment-requests',
        moduleCode: '05',
        label: 'Solicitud de anticipo de clientes',
        path: '/erp/sales/down-payment-requests',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 203,
      },
      {
        id: 'erp-05-down-payment-invoices',
        moduleCode: '05',
        label: 'Factura de anticipo de clientes',
        path: '/erp/sales/down-payment-invoices',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 203,
      },
      {
        id: 'erp-05-invoices',
        moduleCode: '05',
        label: 'Factura de clientes',
        path: '/erp/sales/invoices',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 13,
      },
      {
        id: 'erp-05-invoices-with-payment',
        moduleCode: '05',
        label: 'Factura de clientes + Pago',
        path: '/erp/sales/invoices-with-payment',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 13,
      },
      {
        id: 'erp-05-reserve-invoices',
        moduleCode: '05',
        label: 'Factura de reserva de clientes',
        path: '/erp/sales/reserve-invoices',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 13,
      },
      {
        id: 'erp-05-credit-memos',
        moduleCode: '05',
        label: 'Nota de crédito de clientes',
        path: '/erp/sales/credit-memos',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 14,
      },
      {
        id: 'erp-05-debit-memos',
        moduleCode: '05',
        label: 'Nota de débito de clientes (NDE)',
        path: '/erp/sales/debit-memos',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 13,
      },
      {
        id: 'erp-05-receipts',
        moduleCode: '05',
        label: 'Cobranzas y Recibos Oficiales',
        path: '/erp/sales/receipts',
        targetSprint: 'S05',
        screenCategory: 'JOURNAL_POSTING',
      },
      {
        id: 'erp-05-doc-generation-wizard',
        moduleCode: '05',
        label: 'Asistente de generación de documentos',
        path: '/erp/sales/doc-generation-wizard',
        targetSprint: 'S05',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-05-recurring',
        moduleCode: '05',
        label: 'Transacciones periódicas',
        path: '/erp/sales/recurring',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
      },
      {
        id: 'erp-05-drafts',
        moduleCode: '05',
        label: 'Documentos preliminares de ventas',
        path: '/erp/sales/drafts',
        targetSprint: 'S05',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 112,
      },
      {
        id: 'erp-05-reports',
        moduleCode: '05',
        label: 'Informes de ventas (Análisis de ventas, Partidas abiertas, Backorder, Ganancia bruta, Libro IVA Ventas)',
        path: '/erp/sales/reports',
        targetSprint: 'S05',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-06',
    moduleCode: '06',
    label: '06. Compras - Proveedores',
    path: '/erp/purchasing',
    targetSprint: 'S06',
    screenCategory: 'MARKETING_DOCUMENT',
    iconKey: 'ShoppingCart',
    summary: 'Ciclo P2P completo: solicitud, RFQ, comparación, pedido, GRPO, factura proveedor, landed costs y retenciones.',
    children: [
      {
        id: 'erp-06-requests',
        moduleCode: '06',
        label: 'Solicitud de compra',
        path: '/erp/purchasing/requests',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 1470000113,
      },
      {
        id: 'erp-06-quotations',
        moduleCode: '06',
        label: 'Oferta de compra (RFQ)',
        path: '/erp/purchasing/quotations',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 540000006,
      },
      {
        id: 'erp-06-quotations-compare',
        moduleCode: '06',
        label: 'Asistente de generación y comparación de RFQ',
        path: '/erp/purchasing/quotations/compare',
        targetSprint: 'S06',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-06-orders',
        moduleCode: '06',
        label: 'Pedido de compra',
        path: '/erp/purchasing/orders',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 22,
      },
      {
        id: 'erp-06-goods-receipts',
        moduleCode: '06',
        label: 'Entrada de mercancías OP (GRPO)',
        path: '/erp/purchasing/goods-receipts',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 20,
      },
      {
        id: 'erp-06-return-requests',
        moduleCode: '06',
        label: 'Solicitud de devolución de mercancías',
        path: '/erp/purchasing/return-requests',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 234000032,
      },
      {
        id: 'erp-06-goods-returns',
        moduleCode: '06',
        label: 'Devolución de mercancías',
        path: '/erp/purchasing/goods-returns',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 21,
      },
      {
        id: 'erp-06-down-payment-requests',
        moduleCode: '06',
        label: 'Solicitud de anticipo de proveedores',
        path: '/erp/purchasing/down-payment-requests',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 204,
      },
      {
        id: 'erp-06-down-payment-invoices',
        moduleCode: '06',
        label: 'Factura de anticipo de proveedores',
        path: '/erp/purchasing/down-payment-invoices',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 204,
      },
      {
        id: 'erp-06-invoices',
        moduleCode: '06',
        label: 'Factura de proveedores',
        path: '/erp/purchasing/invoices',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 18,
      },
      {
        id: 'erp-06-reserve-invoices',
        moduleCode: '06',
        label: 'Factura de reserva de proveedores',
        path: '/erp/purchasing/reserve-invoices',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 18,
      },
      {
        id: 'erp-06-credit-memos',
        moduleCode: '06',
        label: 'Nota de crédito de proveedores',
        path: '/erp/purchasing/credit-memos',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 19,
      },
      {
        id: 'erp-06-autofacturas',
        moduleCode: '06',
        label: 'Autofacturas DNIT (AFE)',
        path: '/erp/purchasing/autofacturas',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 18,
      },
      {
        id: 'erp-06-landed-costs',
        moduleCode: '06',
        label: 'Precios de entrega (Landed Costs)',
        path: '/erp/purchasing/landed-costs',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 69,
      },
      {
        id: 'erp-06-recurring',
        moduleCode: '06',
        label: 'Transacciones periódicas',
        path: '/erp/purchasing/recurring',
        targetSprint: 'S06',
        screenCategory: 'MARKETING_DOCUMENT',
      },
      {
        id: 'erp-06-reports',
        moduleCode: '06',
        label: 'Informes de compras (Análisis compras, Partidas abiertas, Libro IVA Compras, Retenciones)',
        path: '/erp/purchasing/reports',
        targetSprint: 'S06',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-07',
    moduleCode: '07',
    label: '07. Socios de Negocios',
    path: '/erp/business-partners',
    targetSprint: 'S07',
    screenCategory: 'MASTER_DATA',
    iconKey: 'Contact',
    summary: 'Maestro unificado de clientes y proveedores, catálogo SN, acuerdos globales, reconciliación multi-SN y reclamaciones.',
    children: [
      {
        id: 'erp-07-master',
        moduleCode: '07',
        label: 'Datos maestros de socio de negocios',
        path: '/erp/business-partners/master',
        targetSprint: 'S07',
        screenCategory: 'MASTER_DATA',
        objType: 2,
      },
      {
        id: 'erp-07-catalog-numbers',
        moduleCode: '07',
        label: 'Catálogo de números de artículo por SN',
        path: '/erp/business-partners/catalog-numbers',
        targetSprint: 'S07',
        screenCategory: 'MASTER_DATA',
      },
      {
        id: 'erp-07-blanket-agreements',
        moduleCode: '07',
        label: 'Acuerdos globales (Blanket Agreements)',
        path: '/erp/business-partners/blanket-agreements',
        targetSprint: 'S07',
        screenCategory: 'MASTER_DATA',
        objType: 1250000025,
      },
      {
        id: 'erp-07-reconciliations',
        moduleCode: '07',
        label: 'Reconciliaciones internas (Individual y Multi-SN)',
        path: '/erp/business-partners/reconciliations',
        targetSprint: 'S07',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-07-dunning',
        moduleCode: '07',
        label: 'Asistente de reclamaciones (Dunning Wizard)',
        path: '/erp/business-partners/dunning',
        targetSprint: 'S07',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-07-reports',
        moduleCode: '07',
        label:
          'Informes de SN (Antigüedad Clientes, Antigüedad Proveedores, Extracto de cuenta, Cumplimiento Acuerdos)',
        path: '/erp/business-partners/reports',
        targetSprint: 'S07',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-08',
    moduleCode: '08',
    label: '08. Gestión de Bancos',
    path: '/erp/banking',
    targetSprint: 'S08',
    screenCategory: 'JOURNAL_POSTING',
    iconKey: 'Landmark',
    summary: 'Pagos recibidos/efectuados, depósitos, cheques, vouchers, Payment Wizard, BSP y conciliación externa.',
    children: [
      {
        id: 'erp-08-incoming-payments',
        moduleCode: '08',
        label: 'Pagos recibidos',
        path: '/erp/banking/incoming-payments',
        targetSprint: 'S08',
        screenCategory: 'JOURNAL_POSTING',
        objType: 24,
      },
      {
        id: 'erp-08-deposits',
        moduleCode: '08',
        label: 'Depósitos',
        path: '/erp/banking/deposits',
        targetSprint: 'S08',
        screenCategory: 'JOURNAL_POSTING',
        objType: 25,
      },
      {
        id: 'erp-08-outgoing-payments',
        moduleCode: '08',
        label: 'Pagos efectuados',
        path: '/erp/banking/outgoing-payments',
        targetSprint: 'S08',
        screenCategory: 'JOURNAL_POSTING',
        objType: 46,
      },
      {
        id: 'erp-08-checks',
        moduleCode: '08',
        label: 'Cheques para el pago y Registro de cheques',
        path: '/erp/banking/checks',
        targetSprint: 'S08',
        screenCategory: 'JOURNAL_POSTING',
        objType: 57,
      },
      {
        id: 'erp-08-credit-vouchers',
        moduleCode: '08',
        label: 'Gestión de vouchers de tarjeta de crédito',
        path: '/erp/banking/credit-vouchers',
        targetSprint: 'S08',
        screenCategory: 'JOURNAL_POSTING',
      },
      {
        id: 'erp-08-payment-wizard',
        moduleCode: '08',
        label: 'Asistente de pagos masivos (Payment Wizard)',
        path: '/erp/banking/payment-wizard',
        targetSprint: 'S08',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-08-statements',
        moduleCode: '08',
        label: 'Procesamiento de extractos bancarios (BSP)',
        path: '/erp/banking/statements',
        targetSprint: 'S08',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-08-external-reconciliations',
        moduleCode: '08',
        label: 'Reconciliación bancaria externa',
        path: '/erp/banking/external-reconciliations',
        targetSprint: 'S08',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-08-bills-of-exchange',
        moduleCode: '08',
        label: 'Gestión de efectos / Letras de cambio',
        path: '/erp/banking/bills-of-exchange',
        targetSprint: 'S08',
        screenCategory: 'JOURNAL_POSTING',
      },
      {
        id: 'erp-08-reports',
        moduleCode: '08',
        label: 'Informes bancarios (Previsión Flujo de Caja, Estado Flujo de Caja NIC 7, Conciliación)',
        path: '/erp/banking/reports',
        targetSprint: 'S08',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-09',
    moduleCode: '09',
    label: '09. Inventario',
    path: '/erp/inventory',
    targetSprint: 'S09',
    screenCategory: 'INVENTORY_OPERATION',
    iconKey: 'Boxes',
    summary: 'Maestro de artículos, almacenes y ubicaciones bin, lotes/series, movimientos de stock, listas de precios y Pick & Pack.',
    children: [
      {
        id: 'erp-09-items',
        moduleCode: '09',
        label: 'Datos maestros de artículo',
        path: '/erp/inventory/items',
        targetSprint: 'S09',
        screenCategory: 'MASTER_DATA',
        objType: 4,
      },
      {
        id: 'erp-09-warehouses-bins',
        moduleCode: '09',
        label: 'Almacenes y Ubicaciones (Bin Locations)',
        path: '/erp/inventory/warehouses-bins',
        targetSprint: 'S09',
        screenCategory: 'MASTER_DATA',
        objType: 64,
      },
      {
        id: 'erp-09-batches-serials',
        moduleCode: '09',
        label: 'Gestión de lotes y Números de serie + Trazabilidad Recall',
        path: '/erp/inventory/batches-serials',
        targetSprint: 'S09',
        screenCategory: 'MASTER_DATA',
      },
      {
        id: 'erp-09-stock-ops',
        moduleCode: '09',
        label: 'Operaciones de stock',
        path: '/erp/inventory/goods-receipts',
        targetSprint: 'S09',
        screenCategory: 'INVENTORY_OPERATION',
        children: [
          {
            id: 'erp-09-goods-receipts',
            moduleCode: '09',
            label: 'Entrada de mercancías',
            path: '/erp/inventory/goods-receipts',
            targetSprint: 'S09',
            screenCategory: 'INVENTORY_OPERATION',
            objType: 59,
          },
          {
            id: 'erp-09-goods-issues',
            moduleCode: '09',
            label: 'Salida de mercancías',
            path: '/erp/inventory/goods-issues',
            targetSprint: 'S09',
            screenCategory: 'INVENTORY_OPERATION',
            objType: 60,
          },
          {
            id: 'erp-09-transfer-requests',
            moduleCode: '09',
            label: 'Solicitud de traslado',
            path: '/erp/inventory/transfer-requests',
            targetSprint: 'S09',
            screenCategory: 'INVENTORY_OPERATION',
            objType: 1250000001,
          },
          {
            id: 'erp-09-stock-transfers',
            moduleCode: '09',
            label: 'Transferencia de stock',
            path: '/erp/inventory/stock-transfers',
            targetSprint: 'S09',
            screenCategory: 'INVENTORY_OPERATION',
            objType: 67,
          },
          {
            id: 'erp-09-countings',
            moduleCode: '09',
            label: 'Conteo de inventario',
            path: '/erp/inventory/countings',
            targetSprint: 'S09',
            screenCategory: 'INVENTORY_OPERATION',
            objType: 1470000065,
          },
          {
            id: 'erp-09-stock-postings',
            moduleCode: '09',
            label: 'Contabilización de stock',
            path: '/erp/inventory/stock-postings',
            targetSprint: 'S09',
            screenCategory: 'INVENTORY_OPERATION',
            objType: 10000071,
          },
          {
            id: 'erp-09-revaluations',
            moduleCode: '09',
            label: 'Revalorización de inventario',
            path: '/erp/inventory/revaluations',
            targetSprint: 'S09',
            screenCategory: 'INVENTORY_OPERATION',
            objType: 162,
          },
          {
            id: 'erp-09-remisiones',
            moduleCode: '09',
            label: 'Notas de remisión DNIT (NRE)',
            path: '/erp/inventory/remisiones',
            targetSprint: 'S09',
            screenCategory: 'INVENTORY_OPERATION',
          },
        ],
      },
      {
        id: 'erp-09-pricing',
        moduleCode: '09',
        label: 'Listas de precios (Listas, Precios especiales SN, Grupos descuento, Actualización masiva)',
        path: '/erp/inventory/pricing',
        targetSprint: 'S09',
        screenCategory: 'MASTER_DATA',
      },
      {
        id: 'erp-09-pick-pack',
        moduleCode: '09',
        label: 'Gestor de picking y embalaje (Pick & Pack)',
        path: '/erp/inventory/pick-pack',
        targetSprint: 'S09',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-09-reports',
        moduleCode: '09',
        label: 'Informes de inventario (Auditoría stock vs G/L, Simulación valoración, Kardex, Estado stock, Contenido Bins)',
        path: '/erp/inventory/reports',
        targetSprint: 'S09',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-10',
    moduleCode: '10',
    label: '10. Recursos',
    path: '/erp/resources',
    targetSprint: 'S10',
    screenCategory: 'MASTER_DATA',
    iconKey: 'Wrench',
    summary: 'Recursos productivos, capacidad diaria de planta, cuellos de botella y absorción WIP.',
    children: [
      {
        id: 'erp-10-master',
        moduleCode: '10',
        label: 'Datos maestros de recursos',
        path: '/erp/resources/master',
        targetSprint: 'S10',
        screenCategory: 'MASTER_DATA',
        objType: 290,
      },
      {
        id: 'erp-10-capacities',
        moduleCode: '10',
        label: 'Capacidad de recursos (Matriz diaria, Fijar internas, Ajustes, Ejecución única)',
        path: '/erp/resources/capacities',
        targetSprint: 'S10',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-10-reports',
        moduleCode: '10',
        label: 'Informes de recursos (Utilización, Cuellos de botella, Absorción WIP)',
        path: '/erp/resources/reports',
        targetSprint: 'S10',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-11',
    moduleCode: '11',
    label: '11. Producción',
    path: '/erp/production',
    targetSprint: 'S11',
    screenCategory: 'INVENTORY_OPERATION',
    iconKey: 'Factory',
    summary: 'Listas de materiales (BOM), órdenes de fabricación, emisión, recibo y análisis de varianzas.',
    children: [
      {
        id: 'erp-11-boms',
        moduleCode: '11',
        label: 'Lista de materiales (BOM)',
        path: '/erp/production/boms',
        targetSprint: 'S11',
        screenCategory: 'MASTER_DATA',
        objType: 66,
      },
      {
        id: 'erp-11-boms-management',
        moduleCode: '11',
        label: 'Gestión de componentes BOM y Actualización global precios',
        path: '/erp/production/boms/management',
        targetSprint: 'S11',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-11-orders',
        moduleCode: '11',
        label: 'Orden de fabricación',
        path: '/erp/production/orders',
        targetSprint: 'S11',
        screenCategory: 'MARKETING_DOCUMENT',
        objType: 202,
      },
      {
        id: 'erp-11-issue',
        moduleCode: '11',
        label: 'Emisión para producción',
        path: '/erp/production/issue',
        targetSprint: 'S11',
        screenCategory: 'INVENTORY_OPERATION',
        objType: 60,
      },
      {
        id: 'erp-11-receipt',
        moduleCode: '11',
        label: 'Recibo de producción',
        path: '/erp/production/receipt',
        targetSprint: 'S11',
        screenCategory: 'INVENTORY_OPERATION',
        objType: 59,
      },
      {
        id: 'erp-11-reports',
        moduleCode: '11',
        label: 'Informes de producción (Explosión/Implosión BOM, Partidas abiertas, Varianzas, Genealogía lotes)',
        path: '/erp/production/reports',
        targetSprint: 'S11',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-12',
    moduleCode: '12',
    label: '12. MRP',
    path: '/erp/mrp',
    targetSprint: 'S12',
    screenCategory: 'WIZARD_PROCESS',
    iconKey: 'Cpu',
    summary: 'Previsiones de demanda, asistente MRP en 6 pasos, pegging multinivel y recomendaciones de pedido.',
    children: [
      {
        id: 'erp-12-forecasts',
        moduleCode: '12',
        label: 'Previsiones de demanda (Básica e Inteligente)',
        path: '/erp/mrp/forecasts',
        targetSprint: 'S12',
        screenCategory: 'MASTER_DATA',
      },
      {
        id: 'erp-12-wizard',
        moduleCode: '12',
        label: 'Asistente MRP (Escenarios 6 pasos y Matriz Resultados + Pegging)',
        path: '/erp/mrp/wizard',
        targetSprint: 'S12',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-12-recommendations',
        moduleCode: '12',
        label: 'Recomendaciones de pedido (y Conversión masiva)',
        path: '/erp/mrp/recommendations',
        targetSprint: 'S12',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-12-reports',
        moduleCode: '12',
        label: 'Informes MRP (Excepciones, Precisión previsiones)',
        path: '/erp/mrp/reports',
        targetSprint: 'S12',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-13',
    moduleCode: '13',
    label: '13. Servicio',
    path: '/erp/service',
    targetSprint: 'S13',
    screenCategory: 'MASTER_DATA',
    iconKey: 'LifeBuoy',
    summary: 'Llamadas de servicio, tarjetas de equipo, contratos SLA, base de conocimientos y monitor SLA.',
    children: [
      {
        id: 'erp-13-calls',
        moduleCode: '13',
        label: 'Llamada de servicio (Ventas y Compras)',
        path: '/erp/service/calls',
        targetSprint: 'S13',
        screenCategory: 'MASTER_DATA',
        objType: 191,
      },
      {
        id: 'erp-13-equipment-cards',
        moduleCode: '13',
        label: 'Tarjeta de equipo',
        path: '/erp/service/equipment-cards',
        targetSprint: 'S13',
        screenCategory: 'MASTER_DATA',
        objType: 176,
      },
      {
        id: 'erp-13-contracts',
        moduleCode: '13',
        label: 'Contrato de servicio',
        path: '/erp/service/contracts',
        targetSprint: 'S13',
        screenCategory: 'MASTER_DATA',
        objType: 190,
      },
      {
        id: 'erp-13-solutions',
        moduleCode: '13',
        label: 'Base de conocimientos de soluciones',
        path: '/erp/service/solutions',
        targetSprint: 'S13',
        screenCategory: 'MASTER_DATA',
        objType: 189,
      },
      {
        id: 'erp-13-monitor',
        moduleCode: '13',
        label: 'Monitor de servicio SLA',
        path: '/erp/service/monitor',
        targetSprint: 'S13',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-13-reports',
        moduleCode: '13',
        label: 'Informes de servicio (Por cola, MTTR, Cumplimiento SLA, Rentabilidad)',
        path: '/erp/service/reports',
        targetSprint: 'S13',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-14',
    moduleCode: '14',
    label: '14. Recursos Humanos',
    path: '/erp/hr',
    targetSprint: 'S14',
    screenCategory: 'MASTER_DATA',
    iconKey: 'IdCard',
    summary: 'Maestro de empleados con protección PII, organigrama, ausencias, hojas de horas y puente de nómina.',
    children: [
      {
        id: 'erp-14-employees',
        moduleCode: '14',
        label: 'Datos maestros de empleado',
        path: '/erp/hr/employees',
        targetSprint: 'S14',
        screenCategory: 'MASTER_DATA',
        objType: 171,
      },
      {
        id: 'erp-14-org-chart',
        moduleCode: '14',
        label: 'Organigrama y Equipos',
        path: '/erp/hr/org-chart',
        targetSprint: 'S14',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-14-absences',
        moduleCode: '14',
        label: 'Ausencias y Vacaciones',
        path: '/erp/hr/absences',
        targetSprint: 'S14',
        screenCategory: 'MASTER_DATA',
      },
      {
        id: 'erp-14-timesheets',
        moduleCode: '14',
        label: 'Hoja de horas (Time Sheets)',
        path: '/erp/hr/timesheets',
        targetSprint: 'S14',
        screenCategory: 'MASTER_DATA',
      },
      {
        id: 'erp-14-payroll-bridge',
        moduleCode: '14',
        label: 'Puente de nómina externa',
        path: '/erp/hr/payroll-bridge',
        targetSprint: 'S14',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-14-reports',
        moduleCode: '14',
        label: 'Informes RRHH (Lista empleados, Directorio, Ausencias, Utilización horas, Rotación)',
        path: '/erp/hr/reports',
        targetSprint: 'S14',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-15',
    moduleCode: '15',
    label: '15. Gestión de Proyectos',
    path: '/erp/projects',
    targetSprint: 'S15',
    screenCategory: 'MASTER_DATA',
    iconKey: 'FolderKanban',
    summary: 'Proyectos financieros, estructura WBS, diagrama Gantt y ruta crítica, facturación de proyectos e ingresos NIIF 15.',
    children: [
      {
        id: 'erp-15-financial-projects',
        moduleCode: '15',
        label: 'Proyectos financieros',
        path: '/erp/projects/financial-projects',
        targetSprint: 'S15',
        screenCategory: 'MASTER_DATA',
        objType: 63,
      },
      {
        id: 'erp-15-manage',
        moduleCode: '15',
        label: 'Gestión de proyectos (WBS, Subproyectos, Etapas, Asuntos, Documentos)',
        path: '/erp/projects/manage',
        targetSprint: 'S15',
        screenCategory: 'MASTER_DATA',
        objType: 234000021,
      },
      {
        id: 'erp-15-gantt',
        moduleCode: '15',
        label: 'Diagrama de Gantt y Ruta crítica',
        path: '/erp/projects/gantt',
        targetSprint: 'S15',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-15-billing-wizard',
        moduleCode: '15',
        label: 'Asistente de facturación de proyectos',
        path: '/erp/projects/billing-wizard',
        targetSprint: 'S15',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-15-revenue-recognition',
        moduleCode: '15',
        label: 'Reconocimiento de ingresos NIIF 15',
        path: '/erp/projects/revenue-recognition',
        targetSprint: 'S15',
        screenCategory: 'WIZARD_PROCESS',
      },
      {
        id: 'erp-15-reports',
        moduleCode: '15',
        label: 'Informes de proyectos (Análisis etapas, Asuntos abiertos, Rentabilidad y EVM)',
        path: '/erp/projects/reports',
        targetSprint: 'S15',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
  {
    id: 'erp-mod-16',
    moduleCode: '16',
    label: '16. Informes, BI & IA',
    path: '/erp/reports',
    targetSprint: 'S16',
    screenCategory: 'REPORT_BI',
    iconKey: 'BarChart3',
    summary: 'Catálogo estándar, Query Manager SQL sandboxed, layouts, Pervasive Analytics KPIs, Pivot y Copiloto IA NL2SQL.',
    children: [
      {
        id: 'erp-16-catalog',
        moduleCode: '16',
        label: 'Catálogo de informes estándar',
        path: '/erp/reports/catalog',
        targetSprint: 'S16',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-16-query-manager',
        moduleCode: '16',
        label: 'Gestor y Generador de consultas (Query Manager)',
        path: '/erp/reports/query-manager',
        targetSprint: 'S16',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-16-layouts',
        moduleCode: '16',
        label: 'Gestor de layouts y Secuencias de impresión',
        path: '/erp/reports/layouts',
        targetSprint: 'S16',
        screenCategory: 'ADMIN_CONFIG',
      },
      {
        id: 'erp-16-dashboards',
        moduleCode: '16',
        label: 'Diseñador de KPIs y Dashboards (Pervasive Analytics)',
        path: '/erp/reports/dashboards',
        targetSprint: 'S16',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-16-pivot',
        moduleCode: '16',
        label: 'Análisis interactivo (Pivot / Cubos)',
        path: '/erp/reports/pivot',
        targetSprint: 'S16',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-16-schedules',
        moduleCode: '16',
        label: 'Informes programados',
        path: '/erp/reports/schedules',
        targetSprint: 'S16',
        screenCategory: 'REPORT_BI',
      },
      {
        id: 'erp-16-ai-copilot',
        moduleCode: '16',
        label: 'Copiloto IA Analítico (NL2SQL)',
        path: '/erp/reports/ai-copilot',
        targetSprint: 'S16',
        screenCategory: 'REPORT_BI',
      },
    ],
  },
];

export interface ErpSearchEntry {
  id: string;
  label: string;
  path: string;
  moduleCode: string;
  moduleLabel: string;
  breadcrumb: string;
  targetSprint: string;
  screenCategory: ErpScreenCategory;
  objType?: number;
}

export function flattenErpSearchIndex(): ErpSearchEntry[] {
  const entries: ErpSearchEntry[] = [];

  for (const mod of ERP_16_MODULES_TREE) {
    entries.push({
      id: mod.id,
      label: mod.label,
      path: mod.path,
      moduleCode: mod.moduleCode,
      moduleLabel: mod.label,
      breadcrumb: mod.label,
      targetSprint: mod.targetSprint,
      screenCategory: mod.screenCategory,
    });

    const walk = (nodes: readonly ErpSidebarNode[], trail: string[]) => {
      for (const node of nodes) {
        const nextTrail = [...trail, node.label];
        if (!node.children || node.children.length === 0) {
          entries.push({
            id: node.id,
            label: node.label,
            path: node.path,
            moduleCode: node.moduleCode,
            moduleLabel: mod.label,
            breadcrumb: nextTrail.join(' / '),
            targetSprint: node.targetSprint,
            screenCategory: node.screenCategory,
            objType: node.objType,
          });
        } else {
          walk(node.children, nextTrail);
        }
      }
    };

    walk(mod.children, [mod.label]);
  }

  return entries;
}

function normalizeErpAdminAlias(rawPathname: string): string {
  const clean = rawPathname.replace(/\/+$/, '') || '/erp';
  if (clean === '/erp/admin/users') return '/erp/admin/init/users';
  return clean;
}

export function findErpRouteNode(rawPathname: string): ErpResolvedRoute | null {
  const clean = normalizeErpAdminAlias(rawPathname);

  for (const mod of ERP_16_MODULES_TREE) {
    if (mod.path === clean) {
      return {
        module: mod,
        submodule: mod.children[0] ?? mod,
        isModuleIndex: true,
      };
    }

    for (const child of mod.children) {
      if (child.children && child.children.length > 0) {
        for (const grand of child.children) {
          if (grand.path === clean) {
            return {
              module: mod,
              submodule: grand,
              parentFolder: child,
              isModuleIndex: false,
            };
          }
        }
      } else if (child.path === clean) {
        return {
          module: mod,
          submodule: child,
          isModuleIndex: false,
        };
      }
    }
  }

  return null;
}

export function nodeContainsPath(node: ErpSidebarNode, rawPathname: string): boolean {
  const clean = normalizeErpAdminAlias(rawPathname);
  if (node.path === clean) return true;
  if (!node.children) return false;
  return node.children.some((c) => nodeContainsPath(c, clean));
}
