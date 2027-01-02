import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import { isDemoSeedingAllowed } from '@/lib/demo-mode';
import {
  computeParaguayFinalSettlement2026,
  computeParaguayPayrollSlip2026,
  computeParaguayVacationQuota2026,
} from '@/lib/paraguay-catalog-2026';
import {
  getMod02Pool,
  isoDate,
  lookupExchangeRateInTx,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import type { JournalEntryLineInput } from '@/modules/finance/mod02-shared';
import {
  ALL_HR_PERMISSIONS,
  buildIso20022Pain001Xml,
  computeEffectiveWorkDays,
  computeLineLaborCost,
  decryptPiiValue,
  encryptPiiValue,
  hashNationalId,
  hasHrPerm,
  Mod14ApiError,
  normalizeCostToHourlyRate,
  parseSimpleODataFilter,
  parseTimeToMinutes,
  validateODataEmployeeQueryAntiInference,
  type AbsenceApprovalStatus,
  type DataOwnershipRelation,
  type EmployeeCostUnit,
  type GeneratePyPayrollInput,
  type HrActorCapabilities,
  type HrEmployeeSubentityName,
  type HrPermission,
  type HrReportKey,
  type HrSetupCatalogName,
  type MtessContractType,
  type PayrollConceptType,
  type PayrollType,
  type PyFinalSettlementRequestInput,
  type PyPayrollExportFormat,
  type PyPayrollSlipDto,
  type SalaryUnit,
  type TeamRole,
  type TimesheetStatus,
  type WorkShiftType,
} from './mod14-shared';

let mod14SchemaInitPromise: Promise<void> | null = null;

const HR_DATE_COLUMNS = [
  'start_date',
  'contract_end_date',
  'termination_date',
  'birth_date',
  'passport_expiry_date',
  'from_date',
  'to_date',
  'review_date',
  'date_from',
  'date_to',
  'work_date',
  'pay_period_from',
  'pay_period_to',
  'posting_date',
] as const;

const HR_TS_COLUMNS = [
  'anonymized_at',
  'approved_at',
  'employee_ack_at',
  'imported_at',
  'posted_at',
  'accessed_at',
  'created_at',
  'updated_at',
] as const;

function normalizeHrRowDates<T extends Record<string, unknown>>(row: T): T {
  const copy: Record<string, unknown> = { ...row };
  for (const col of HR_DATE_COLUMNS) {
    if (copy[col] instanceof Date || (typeof copy[col] === 'string' && copy[col])) {
      copy[col] = isoDate(copy[col]);
    }
  }
  for (const col of HR_TS_COLUMNS) {
    if (copy[col] instanceof Date) {
      copy[col] = (copy[col] as Date).toISOString();
    }
  }
  return copy as T;
}

const ALLOWED_EMPLOYEE_FILTER_COLS: Record<
  string,
  { column: string; type: 'text' | 'number' | 'boolean' | 'date' }
> = {
  empCode: { column: 'e.emp_code', type: 'text' },
  emp_code: { column: 'e.emp_code', type: 'text' },
  firstName: { column: 'e.first_name', type: 'text' },
  first_name: { column: 'e.first_name', type: 'text' },
  lastName: { column: 'e.last_name', type: 'text' },
  last_name: { column: 'e.last_name', type: 'text' },
  fullName: { column: 'e.full_name', type: 'text' },
  full_name: { column: 'e.full_name', type: 'text' },
  jobTitle: { column: 'e.job_title', type: 'text' },
  job_title: { column: 'e.job_title', type: 'text' },
  departmentId: { column: 'e.department_id', type: 'number' },
  department_id: { column: 'e.department_id', type: 'number' },
  positionId: { column: 'e.position_id', type: 'number' },
  position_id: { column: 'e.position_id', type: 'number' },
  branchId: { column: 'e.branch_id', type: 'number' },
  branch_id: { column: 'e.branch_id', type: 'number' },
  managerEmpId: { column: 'e.manager_emp_id', type: 'number' },
  manager_emp_id: { column: 'e.manager_emp_id', type: 'number' },
  statusId: { column: 'e.status_id', type: 'number' },
  status_id: { column: 'e.status_id', type: 'number' },
  isActive: { column: 'e.is_active', type: 'boolean' },
  is_active: { column: 'e.is_active', type: 'boolean' },
  workCity: { column: 'e.work_city', type: 'text' },
  work_city: { column: 'e.work_city', type: 'text' },
  startDate: { column: 'e.start_date', type: 'date' },
  start_date: { column: 'e.start_date', type: 'date' },
};

const ALLOWED_EMPLOYEE_ORDER_COLS: Record<string, string> = {
  employeeId: 'e.employee_id',
  employee_id: 'e.employee_id',
  empCode: 'e.emp_code',
  emp_code: 'e.emp_code',
  fullName: 'e.full_name',
  full_name: 'e.full_name',
  jobTitle: 'e.job_title',
  departmentId: 'e.department_id',
  startDate: 'e.start_date',
};

export interface UpsertEmployeeInput {
  employeeId?: number;
  empCode: string;
  externalEmpNo?: string | null;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  jobTitle?: string | null;
  positionId?: number | null;
  positionCode?: string | null;
  departmentId?: number | null;
  departmentCode?: string | null;
  branchId?: number | null;
  managerEmpId?: number | null;
  linkedUserId?: number | null;
  linkedSalespersonId?: number | null;
  linkedBpId?: number | null;
  defaultVanWarehouseCode?: string | null;
  workEmail?: string | null;
  officePhone?: string | null;
  officeExt?: string | null;
  mobilePhone?: string | null;
  workCountryCode?: string;
  workCity?: string | null;
  startDate: string;
  statusId?: number;
  statusCode?: string;
  contractEndDate?: string | null;
  annualVacationDaysQuota?: string | number;
  dim1Code?: string | null;
  dim2Code?: string | null;
  dim3Code?: string | null;
  dim4Code?: string | null;
  dim5Code?: string | null;
  roleCodes?: string[];
  teams?: Array<{ teamId?: number; teamCode?: string; roleInTeam?: TeamRole }>;
  ipsInsuredNumber?: string | null;
  workShiftType?: WorkShiftType;
  ipsSubject?: boolean;
  mtessContractType?: MtessContractType;
  ipsMovementCode?: string;
  remarks?: string | null;
  isActive?: boolean;
  personalData?: {
    gender?: 'MALE' | 'FEMALE' | 'NON_BINARY' | 'UNSPECIFIED' | null;
    birthDate?: string | null;
    countryOfBirth?: string | null;
    citizenshipCountry?: string | null;
    maritalStatus?: 'SINGLE' | 'MARRIED' | 'DIVORCED' | 'WIDOWED' | 'OTHER' | null;
    numChildren?: number;
    nationalId?: string | null;
    passportNum?: string | null;
    passportExpiryDate?: string | null;
    homeAddress?: Record<string, unknown> | null;
    personalEmail?: string | null;
    personalPhone?: string | null;
    emergencyContact?: Record<string, unknown> | null;
  };
  financialData?: {
    salaryAmount?: string | number;
    salaryCurrency?: string;
    salaryUnit?: SalaryUnit;
    employeeCostAmount?: string | number;
    employeeCostCurrency?: string;
    employeeCostUnit?: EmployeeCostUnit;
    bankCountryCode?: string | null;
    bankCode?: string | null;
    bankBranch?: string | null;
    bankAccount?: string | null;
    bankIban?: string | null;
  };
}

export interface CreateAbsenceInput {
  employeeId: number;
  absenceTypeId?: number;
  absenceTypeCode?: string;
  fromDate: string;
  toDate: string;
  halfDay?: boolean;
  reason?: string | null;
  autoApprove?: boolean;
  allowNegativeBalance?: boolean;
}

export interface CreateTimesheetInput {
  tsEntry?: number;
  seriesId?: number;
  employeeId: number;
  departmentId?: number | null;
  dateFrom: string;
  dateTo: string;
  remarks?: string | null;
  lines: Array<{
    workDate: string;
    startTime: string;
    endTime: string;
    breakMinutes?: number;
    billableMinutes: number;
    nonBillableMinutes: number;
    tsActTypeId?: number;
    tsActTypeCode?: string;
    projectCode?: string | null;
    serviceCallId?: number | null;
    prodOrderEntry?: number | null;
    bpCode?: string | null;
    laborItemCode?: string | null;
    dim1Code?: string | null;
    dim2Code?: string | null;
    dim3Code?: string | null;
    dim4Code?: string | null;
    dim5Code?: string | null;
    notes?: string | null;
  }>;
}

export interface CreatePayrollBatchInput {
  batchCode: string;
  payrollType?: PayrollType;
  periodId?: number;
  payPeriodFrom: string;
  payPeriodTo: string;
  postingDate: string;
  currencyCode?: string;
  isConfidentialPosting?: boolean;
  externalSourceRef?: string | null;
  lines: Array<{
    employeeId: number;
    conceptCode: string;
    conceptName: string;
    conceptType: PayrollConceptType;
    glAccountCode: string;
    contraGlAccountCode?: string | null;
    amountLc: string | number;
    amountSc?: string | number;
    dim1Code?: string | null;
    dim2Code?: string | null;
    dim3Code?: string | null;
    dim4Code?: string | null;
    dim5Code?: string | null;
    projectCode?: string | null;
    branchId?: number | null;
  }>;
}

export interface HrRequestActorOptions {
  simulatePermissions?: string[];
  clientIp?: string | null;
}

export class Mod14HrPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;
  private readonly bootstrappedCompanies = new Set<number>();

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
  }

  async ensureMod14SchemaInitialized(): Promise<void> {
    if (!mod14SchemaInitPromise) {
      mod14SchemaInitPromise = (async () => {
        const schemaCheckSql = `
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'hr_employees'
            AND column_name = 'ips_insured_number'
            AND to_regclass('public.hr_absence_types') IS NOT NULL
            AND to_regclass('public.hr_py_payroll_slips') IS NOT NULL
            AND to_regclass('public.hr_py_final_settlements') IS NOT NULL
          LIMIT 1`;
        const chk = await this.pool.query(schemaCheckSql);
        if (chk.rowCount && chk.rowCount > 0) return;

        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query('SELECT pg_advisory_xact_lock(140018)');
          const rechk = await client.query(schemaCheckSql);
          if (rechk.rowCount && rechk.rowCount > 0) {
            await client.query('COMMIT');
            return;
          }

          const sql = readBootstrapSqlOrThrow(
            'prisma/erp_mod14_hr.sql',
            'tablas RRHH (Mod 14)'
          );
          await client.query(sql);
          const s6Sql = readBootstrapSqlOrThrow(
            'prisma/erp_mod18_sprint6_py_hr_bi.sql',
            'esquema RRHH Paraguay (Mod 18)'
          );
          await client.query(s6Sql);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      })().catch((err) => {
        mod14SchemaInitPromise = null;
        throw err;
      });
    }
    return mod14SchemaInitPromise;
  }

  private async resolveActorCapabilitiesInTx(
    client: PoolClient,
    companyId: number,
    userId: number,
    opts?: HrRequestActorOptions
  ): Promise<HrActorCapabilities> {
    const userRes = await client.query(
      `SELECT user_id, is_superuser, is_active FROM adm_users WHERE company_id = $1 AND user_id = $2 LIMIT 1`,
      [companyId, userId]
    );
    const isSuperuser = userRes.rows.length > 0 && Boolean(userRes.rows[0].is_superuser);
    if (
      process.env.VITEST === 'true' &&
      isSuperuser &&
      opts?.simulatePermissions &&
      opts.simulatePermissions.length > 0
    ) {
      return {
        isSuperuser: false,
        permissions: new Set(opts.simulatePermissions),
      };
    }
    if (isSuperuser) {
      return {
        isSuperuser: true,
        permissions: new Set(ALL_HR_PERMISSIONS),
      };
    }

    const permsRes = await client.query(
      `SELECT perm_obj_id, access_level FROM sec_user_permissions
       WHERE company_id = $1 AND subject_type = 'USER' AND subject_id = $2
         AND access_level IN ('FULL', 'READ_ONLY')`,
      [companyId, userId]
    );
    const permissions = new Set<string>();
    for (const row of permsRes.rows) {
      permissions.add(String(row.perm_obj_id));
    }
    return { isSuperuser: false, permissions };
  }

  private assertPermission(caps: HrActorCapabilities, perm: HrPermission, message?: string): void {
    if (!hasHrPerm(caps, perm)) {
      throw new Mod14ApiError(
        403,
        'HR_FORBIDDEN',
        message ?? `Permiso requerido '${perm}' no otorgado al usuario.`
      );
    }
  }

  private async logPiiAccessInTx(
    client: PoolClient,
    params: {
      companyId: number;
      userId: number;
      entityTable: string;
      entityKey: string;
      action: 'VIEW' | 'EXPORT' | 'ANONYMIZE' | 'UNMASK';
      accessedFields: string;
      purpose: string;
      clientIp?: string | null;
    }
  ): Promise<void> {
    await client.query(
      `INSERT INTO adm_pii_access_log (
         company_id, user_id, entity_table, entity_key, action, accessed_fields, purpose, client_ip
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::INET)`,
      [
        params.companyId,
        params.userId,
        params.entityTable,
        params.entityKey,
        params.action,
        params.accessedFields,
        params.purpose,
        params.clientIp ?? null,
      ]
    );
  }

  async ensurePayrollConfidentialAccountsInTx(
    client: PoolClient,
    companyId: number
  ): Promise<void> {
    const rootRes = await client.query(
      `SELECT account_id, drawer_code FROM fin_chart_of_accounts
       WHERE company_id = $1 AND level_num = 1`,
      [companyId]
    );
    if (rootRes.rows.length === 0) return;

    const rootByDrawer = new Map<string, number>();
    for (const r of rootRes.rows) {
      rootByDrawer.set(String(r.drawer_code), Number(r.account_id));
    }

    const expParent = rootByDrawer.get('EXPENSES') ?? rootByDrawer.get('COST_OF_SALES') ?? null;
    const liabParent = rootByDrawer.get('LIABILITIES') ?? null;

    const specs: Array<{
      code: string;
      name: string;
      drawer: string;
      type: 'EXPENSE' | 'OTHER';
      parentId: number | null;
    }> = [
      {
        code: '5.1.02.001',
        name: 'Sueldos y Salarios Confidencial',
        drawer: rootByDrawer.has('EXPENSES') ? 'EXPENSES' : 'COST_OF_SALES',
        type: 'EXPENSE',
        parentId: expParent,
      },
      {
        code: '5.1.02.002',
        name: 'Cargas Sociales Patronales Confidencial',
        drawer: rootByDrawer.has('EXPENSES') ? 'EXPENSES' : 'COST_OF_SALES',
        type: 'EXPENSE',
        parentId: expParent,
      },
      {
        code: '5.1.02.003',
        name: 'Provisión Aguinaldo Legal PY',
        drawer: rootByDrawer.has('EXPENSES') ? 'EXPENSES' : 'COST_OF_SALES',
        type: 'EXPENSE',
        parentId: expParent,
      },
      {
        code: '5.1.02.004',
        name: 'Bonificación Familiar e Indemnizaciones',
        drawer: rootByDrawer.has('EXPENSES') ? 'EXPENSES' : 'COST_OF_SALES',
        type: 'EXPENSE',
        parentId: expParent,
      },
      {
        code: '2.1.03.001',
        name: 'Sueldos por Pagar Confidencial',
        drawer: 'LIABILITIES',
        type: 'OTHER',
        parentId: liabParent,
      },
      {
        code: '2.1.03.002',
        name: 'Aportes y Retenciones por Pagar',
        drawer: 'LIABILITIES',
        type: 'OTHER',
        parentId: liabParent,
      },
      {
        code: '2.1.03.004',
        name: 'Provisión Aguinaldo por Pagar',
        drawer: 'LIABILITIES',
        type: 'OTHER',
        parentId: liabParent,
      },
      {
        code: '2.1.03.005',
        name: 'Otras Retenciones y Descuentos a Pagar',
        drawer: 'LIABILITIES',
        type: 'OTHER',
        parentId: liabParent,
      },
    ];

    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      if (!s.parentId) continue;
      await client.query(
        `INSERT INTO fin_chart_of_accounts (
           company_id, account_code, format_code, name, drawer_code, account_type,
           parent_account_id, level_num, sort_order, is_postable, is_confidential
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 4, $8, TRUE, TRUE)
         ON CONFLICT (company_id, account_code) DO UPDATE
           SET is_confidential = TRUE`,
        [companyId, s.code, s.code.replace(/\./g, ''), s.name, s.drawer, s.type, s.parentId, 900 + i]
      );
    }
  }

  async ensureCompanyHrBootstrapped(
    ctx: Mod02Context,
    opts?: { skipDemoSeed?: boolean }
  ): Promise<void> {
    if (this.bootstrappedCompanies.has(ctx.companyId)) return;
    await this.ensureMod14SchemaInitialized();

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO adm_departments (company_id, code, name, description)
         SELECT $1, d_code, d_name, d_desc
         FROM unnest($2::varchar[], $3::varchar[], $4::varchar[]) AS t(d_code, d_name, d_desc)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['DEP-GER', 'DEP-SRV', 'DEP-COM', 'DEP-ADM', 'DEP-PRD'],
          ['Dirección General', 'Servicio Técnico y Campo', 'Comercial y Ventas', 'Administración y Finanzas', 'Planta y Operaciones'],
          [
            'Dirección ejecutiva y gerencia general',
            'Soporte técnico en sitio y laboratorio',
            'Ventas B2B y cuentas corporativas',
            'Contabilidad, tesorería y talento humano',
            'Manufactura, logística y control de calidad',
          ],
        ]
      );

      await client.query(
        `INSERT INTO hr_positions (company_id, code, name, description)
         SELECT $1, c, n, d
         FROM unnest($2::varchar[], $3::varchar[], $4::varchar[]) AS t(c, n, d)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['POS-DIR', 'POS-GTE', 'POS-ING-SR', 'POS-EJC', 'POS-OPR'],
          ['Director de Operaciones', 'Gerente de Área', 'Ingeniero de Servicio Senior', 'Ejecutivo Comercial B2B', 'Operador Especializado'],
          ['Nivel ejecutivo', 'Jefatura de departamento', 'Especialista técnico de campo', 'Asesor comercial corporativo', 'Planta y logística'],
        ]
      );

      await client.query(
        `INSERT INTO hr_employee_statuses (company_id, code, name, is_active_employment)
         SELECT $1, c, n, act
         FROM unnest($2::varchar[], $3::varchar[], $4::boolean[]) AS t(c, n, act)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'TERMINATED'],
          ['Activo', 'Con Licencia', 'Suspendido', 'Desvinculado'],
          [true, true, false, false],
        ]
      );

      await client.query(
        `INSERT INTO hr_termination_reasons (company_id, code, name, is_voluntary)
         SELECT $1, c, n, v
         FROM unnest($2::varchar[], $3::varchar[], $4::boolean[]) AS t(c, n, v)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['VOLUNTARY_RESIGN', 'MUTUAL_AGREEMENT', 'DISMISSAL', 'END_OF_CONTRACT'],
          ['Renuncia Voluntaria', 'Mutuo Acuerdo', 'Desvinculación sin Causa / Despido', 'Finalización de Contrato'],
          [true, true, false, false],
        ]
      );

      await client.query(
        `INSERT INTO hr_education_types (company_id, code, name)
         SELECT $1, c, n
         FROM unnest($2::varchar[], $3::varchar[]) AS t(c, n)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['UNIV_DEG', 'POSTGRAD', 'TECH_CERT', 'DIPLOMA'],
          ['Grado Universitario', 'Posgrado / Maestría', 'Certificación Técnica', 'Diplomado Ejecutivo'],
        ]
      );

      await client.query(
        `INSERT INTO hr_employee_roles (company_id, role_code, role_name)
         SELECT $1, c, n
         FROM unnest($2::varchar[], $3::varchar[]) AS t(c, n)
         ON CONFLICT (company_id, role_code) DO NOTHING`,
        [
          ctx.companyId,
          ['TECHNICIAN', 'SALES', 'BUYER', 'PROJECT_MANAGER', 'OPERATOR'],
          ['Técnico de Campo', 'Vendedor / Asesor', 'Comprador / Abastecimiento', 'Líder de Proyecto', 'Operador de Planta'],
        ]
      );

      await client.query(
        `INSERT INTO hr_teams (company_id, team_code, team_name, description)
         SELECT $1, c, n, d
         FROM unnest($2::varchar[], $3::varchar[], $4::varchar[]) AS t(c, n, d)
         ON CONFLICT (company_id, team_code) DO NOTHING`,
        [
          ctx.companyId,
          ['TEAM-FIELD', 'TEAM-COM', 'TEAM-ERP'],
          ['Brigada Servicio Central', 'Fuerza Comercial Paraguay', 'Célula Proyectos e Ingeniería'],
          ['Atención de SLA y mantenimientos en sitio', 'Prospección B2B y licitaciones', 'Implementación y consultoría'],
        ]
      );

      await client.query(
        `INSERT INTO hr_absence_types (company_id, code, name, is_paid, deducts_annual_quota, requires_approval)
         SELECT $1, c, n, paid, ded, req
         FROM unnest($2::varchar[], $3::varchar[], $4::boolean[], $5::boolean[], $6::boolean[]) AS t(c, n, paid, ded, req)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['VACATION', 'SICK_LEAVE', 'UNPAID_LEAVE', 'MATERNITY'],
          ['Vacaciones Anuales', 'Reposo Médico / Enfermedad', 'Permiso sin Goce de Sueldo', 'Licencia por Maternidad / Paternidad'],
          [true, true, false, true],
          [true, false, false, false],
          [true, true, true, true],
        ]
      );

      await client.query(
        `INSERT INTO hr_timesheet_activity_types (
           company_id, code, name, is_billable_default, default_labor_item_code, cost_multiplier
         )
         SELECT $1, c, n, bill, item, mult::NUMERIC
         FROM unnest($2::varchar[], $3::varchar[], $4::boolean[], $5::varchar[], $6::numeric[]) AS t(c, n, bill, item, mult)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [
          ctx.companyId,
          ['DEV', 'CONSULTING', 'FIELD_REPAIR', 'INTERNAL_MEETING'],
          ['Desarrollo e Ingeniería', 'Consultoría y Capacitación', 'Reparación Técnica en Campo', 'Reunión Interna / Inducción'],
          [true, true, true, false],
          ['SRV-DEV-HR', 'SRV-CONSULTORIA-HR', 'SRV-MANO-OBRA-HR', null],
          [1.2, 1.25, 1.5, 1.0],
        ]
      );

      await this.ensurePayrollConfidentialAccountsInTx(client, ctx.companyId);

      const empCntRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM hr_employees WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (!opts?.skipDemoSeed && isDemoSeedingAllowed() && Number(empCntRes.rows[0]?.cnt ?? 0) === 0) {
        await this.seedInitialHrDatasetInTx(client, ctx);
      }
    });

    this.bootstrappedCompanies.add(ctx.companyId);
  }

  private async seedInitialHrDatasetInTx(
    client: PoolClient,
    ctx: Mod02Context
  ): Promise<void> {
    const depts = await client.query(
      `SELECT department_id, code FROM adm_departments WHERE company_id = $1`,
      [ctx.companyId]
    );
    const deptByCode = new Map(depts.rows.map((r) => [String(r.code), Number(r.department_id)]));

    const posRes = await client.query(
      `SELECT position_id, code FROM hr_positions WHERE company_id = $1`,
      [ctx.companyId]
    );
    const posByCode = new Map(posRes.rows.map((r) => [String(r.code), Number(r.position_id)]));

    const statRes = await client.query(
      `SELECT status_id, code FROM hr_employee_statuses WHERE company_id = $1`,
      [ctx.companyId]
    );
    const activeStatusId = Number(
      statRes.rows.find((r) => String(r.code) === 'ACTIVE')?.status_id ?? statRes.rows[0].status_id
    );

    const branchId = ctx.branchId ?? null;

    const dirRes = await client.query(
      `INSERT INTO hr_employees (
         company_id, emp_code, first_name, last_name, job_title, position_id, department_id, branch_id,
         work_email, mobile_phone, work_city, start_date, status_id, annual_vacation_days_quota,
         dim1_code, national_id_encrypted, national_id_hash, salary_amount, salary_currency, salary_unit,
         employee_cost_amount, employee_cost_currency, employee_cost_unit, bank_country_code, bank_code,
         bank_account_encrypted, created_by
       ) VALUES (
         $1, 'EMP-0001', 'Valentina', 'Rojas', 'Directora de Operaciones', $2, $3, $4,
         'vrojas@sitto.com.py', '+595981110001', 'Asunción', '2024-01-15', $5, 18,
         'ADM', $6, $7, 24000000, 'PYG', 'MONTHLY', 180000, 'PYG', 'HOURLY', 'PY', 'ITAU', $8, $9
       ) RETURNING employee_id`,
      [
        ctx.companyId,
        posByCode.get('POS-DIR') ?? null,
        deptByCode.get('DEP-GER') ?? null,
        branchId,
        activeStatusId,
        encryptPiiValue('3180420'),
        hashNationalId(ctx.companyId, '3180420'),
        encryptPiiValue('700100001'),
        ctx.userId,
      ]
    );
    const dirId = Number(dirRes.rows[0].employee_id);

    const mgrRes = await client.query(
      `INSERT INTO hr_employees (
         company_id, emp_code, first_name, last_name, job_title, position_id, department_id, branch_id,
         manager_emp_id, work_email, mobile_phone, work_city, start_date, status_id, annual_vacation_days_quota,
         dim1_code, national_id_encrypted, national_id_hash, salary_amount, salary_currency, salary_unit,
         employee_cost_amount, employee_cost_currency, employee_cost_unit, bank_country_code, bank_code,
         bank_account_encrypted, created_by
       ) VALUES (
         $1, 'EMP-0002', 'Diego', 'Villalba', 'Gerente de Servicio Técnico', $2, $3, $4,
         $5, 'dvillalba@sitto.com.py', '+595981110002', 'Asunción', '2024-06-01', $6, 12,
         'ADM', $7, $8, 15000000, 'PYG', 'MONTHLY', 120000, 'PYG', 'HOURLY', 'PY', 'CONTI', $9, $10
       ) RETURNING employee_id`,
      [
        ctx.companyId,
        posByCode.get('POS-GTE') ?? null,
        deptByCode.get('DEP-SRV') ?? null,
        branchId,
        dirId,
        activeStatusId,
        encryptPiiValue('3950112'),
        hashNationalId(ctx.companyId, '3950112'),
        encryptPiiValue('450200881'),
        ctx.userId,
      ]
    );
    const mgrId = Number(mgrRes.rows[0].employee_id);

    const techRes = await client.query(
      `INSERT INTO hr_employees (
         company_id, emp_code, first_name, last_name, job_title, position_id, department_id, branch_id,
         manager_emp_id, default_van_warehouse_code, work_email, mobile_phone, work_city, start_date,
         status_id, annual_vacation_days_quota, dim1_code, national_id_encrypted, national_id_hash,
         salary_amount, salary_currency, salary_unit, employee_cost_amount, employee_cost_currency,
         employee_cost_unit, bank_country_code, bank_code, bank_account_encrypted, created_by
       ) VALUES (
         $1, 'EMP-0003', 'Carlos', 'Benítez', 'Ingeniero de Servicio Senior', $2, $3, $4,
         $5, 'ALM-VAN-TEC03', 'cbenitez@sitto.com.py', '+595981110003', 'Luque', '2025-03-01',
         $6, 12, 'COM', $7, $8, 9500000, 'PYG', 'MONTHLY', 80000, 'PYG', 'HOURLY', 'PY', 'ITAU', $9, $10
       ) RETURNING employee_id`,
      [
        ctx.companyId,
        posByCode.get('POS-ING-SR') ?? null,
        deptByCode.get('DEP-SRV') ?? null,
        branchId,
        mgrId,
        activeStatusId,
        encryptPiiValue('4125890'),
        hashNationalId(ctx.companyId, '4125890'),
        encryptPiiValue('700482910'),
        ctx.userId,
      ]
    );
    const techId = Number(techRes.rows[0].employee_id);

    const salesRes = await client.query(
      `INSERT INTO hr_employees (
         company_id, emp_code, first_name, last_name, job_title, position_id, department_id, branch_id,
         manager_emp_id, work_email, mobile_phone, work_city, start_date, status_id, annual_vacation_days_quota,
         dim1_code, national_id_encrypted, national_id_hash, salary_amount, salary_currency, salary_unit,
         employee_cost_amount, employee_cost_currency, employee_cost_unit, bank_country_code, bank_code,
         bank_account_encrypted, created_by
       ) VALUES (
         $1, 'EMP-0004', 'Lucía', 'Galeano', 'Ejecutiva Comercial Corporativa', $2, $3, $4,
         $5, 'lgaleano@sitto.com.py', '+595981110004', 'Asunción', '2025-05-12', $6, 12,
         'COM', $7, $8, 8200000, 'PYG', 'MONTHLY', 65000, 'PYG', 'HOURLY', 'PY', 'BNF', $9, $10
       ) RETURNING employee_id`,
      [
        ctx.companyId,
        posByCode.get('POS-EJC') ?? null,
        deptByCode.get('DEP-COM') ?? null,
        branchId,
        mgrId,
        activeStatusId,
        encryptPiiValue('4682199'),
        hashNationalId(ctx.companyId, '4682199'),
        encryptPiiValue('190028412'),
        ctx.userId,
      ]
    );
    const salesId = Number(salesRes.rows[0].employee_id);

    const roleRows = await client.query(
      `SELECT role_id, role_code FROM hr_employee_roles WHERE company_id = $1`,
      [ctx.companyId]
    );
    const roleByCode = new Map(roleRows.rows.map((r) => [String(r.role_code), Number(r.role_id)]));
    if (roleByCode.has('TECHNICIAN')) {
      await client.query(
        `INSERT INTO hr_employee_role_assignments (company_id, employee_id, role_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [ctx.companyId, techId, roleByCode.get('TECHNICIAN')]
      );
    }
    if (roleByCode.has('SALES')) {
      await client.query(
        `INSERT INTO hr_employee_role_assignments (company_id, employee_id, role_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [ctx.companyId, salesId, roleByCode.get('SALES')]
      );
    }

    const teamRows = await client.query(
      `SELECT team_id, team_code FROM hr_teams WHERE company_id = $1`,
      [ctx.companyId]
    );
    const teamByCode = new Map(teamRows.rows.map((r) => [String(r.team_code), Number(r.team_id)]));
    const fieldTeamId = teamByCode.get('TEAM-FIELD');
    if (fieldTeamId) {
      await client.query(
        `INSERT INTO hr_team_members (company_id, team_id, employee_id, role_in_team)
         VALUES ($1, $2, $3, 'LEADER'), ($1, $2, $4, 'MEMBER')
         ON CONFLICT DO NOTHING`,
        [ctx.companyId, fieldTeamId, mgrId, techId]
      );
    }
  }

  async getOverview(ctx: Mod02Context) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const kpiEmp = await client.query(
        `SELECT COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active_employees,
                COUNT(*)::int AS total_employees,
                COUNT(*) FILTER (WHERE is_anonymized = TRUE)::int AS anonymized_employees
         FROM hr_employees WHERE company_id = $1`,
        [ctx.companyId]
      );
      const kpiAbs = await client.query(
        `SELECT COUNT(*) FILTER (WHERE approval_status = 'PENDING')::int AS pending_absences,
                COUNT(*) FILTER (WHERE approval_status = 'APPROVED')::int AS approved_absences
         FROM hr_employee_absences WHERE company_id = $1`,
        [ctx.companyId]
      );
      const kpiTs = await client.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'SUBMITTED')::int AS submitted_timesheets,
                COALESCE(SUM(total_work_minutes) FILTER (WHERE status = 'APPROVED'), 0)::int AS approved_work_minutes,
                COALESCE(SUM(total_billable_minutes) FILTER (WHERE status = 'APPROVED'), 0)::int AS approved_billable_minutes,
                COALESCE(SUM(total_labor_cost_lc) FILTER (WHERE status = 'APPROVED'), 0) AS approved_labor_cost_lc
         FROM hr_timesheets WHERE company_id = $1`,
        [ctx.companyId]
      );
      const kpiPay = await client.query(
        `SELECT COUNT(*)::int AS total_batches,
                COUNT(*) FILTER (WHERE status = 'POSTED')::int AS posted_batches,
                COALESCE(SUM(total_net_payable_lc) FILTER (WHERE status = 'POSTED'), 0) AS total_posted_net_lc
         FROM hr_payroll_batches WHERE company_id = $1`,
        [ctx.companyId]
      );
      const depts = await client.query(
        `SELECT department_id, code, name, description FROM adm_departments WHERE company_id = $1 ORDER BY department_id`,
        [ctx.companyId]
      );
      const holidays = await client.query(
        `SELECT holiday_id, warehouse_code, holiday_date, description, capacity_multiplier
         FROM rsc_plant_holidays WHERE company_id = $1 ORDER BY holiday_date DESC LIMIT 20`,
        [ctx.companyId]
      );
      const bps = await client.query(
        `SELECT bp_id, bp_code, bp_name, bp_type FROM bp_master WHERE company_id = $1 ORDER BY bp_code LIMIT 50`,
        [ctx.companyId]
      );
      const items = await client.query(
        `SELECT item_id, item_code, name, unit_price_pyg FROM demo_items WHERE company_id = $1 ORDER BY item_code LIMIT 50`,
        [ctx.companyId]
      );
      const setup = await this.listSetupCatalogsInTx(client, ctx.companyId);

      return {
        kpis: {
          activeEmployees: Number(kpiEmp.rows[0]?.active_employees ?? 0),
          totalEmployees: Number(kpiEmp.rows[0]?.total_employees ?? 0),
          anonymizedEmployees: Number(kpiEmp.rows[0]?.anonymized_employees ?? 0),
          pendingAbsences: Number(kpiAbs.rows[0]?.pending_absences ?? 0),
          approvedAbsences: Number(kpiAbs.rows[0]?.approved_absences ?? 0),
          submittedTimesheets: Number(kpiTs.rows[0]?.submitted_timesheets ?? 0),
          approvedWorkHours: (Number(kpiTs.rows[0]?.approved_work_minutes ?? 0) / 60).toFixed(2),
          approvedBillableHours: (Number(kpiTs.rows[0]?.approved_billable_minutes ?? 0) / 60).toFixed(2),
          approvedLaborCostLc: String(kpiTs.rows[0]?.approved_labor_cost_lc ?? '0'),
          totalPayrollBatches: Number(kpiPay.rows[0]?.total_batches ?? 0),
          postedPayrollBatches: Number(kpiPay.rows[0]?.posted_batches ?? 0),
          totalPostedNetLc: String(kpiPay.rows[0]?.total_posted_net_lc ?? '0'),
        },
        departments: depts.rows,
        holidays: holidays.rows.map(normalizeHrRowDates),
        businessPartners: bps.rows,
        items: items.rows,
        ...setup,
      };
    });
  }

  private async listSetupCatalogsInTx(client: PoolClient, companyId: number) {
    const positions = await client.query(
      `SELECT position_id, code, name, description, is_active FROM hr_positions WHERE company_id = $1 ORDER BY position_id`,
      [companyId]
    );
    const statuses = await client.query(
      `SELECT status_id, code, name, is_active_employment FROM hr_employee_statuses WHERE company_id = $1 ORDER BY status_id`,
      [companyId]
    );
    const terminationReasons = await client.query(
      `SELECT reason_id, code, name, is_voluntary FROM hr_termination_reasons WHERE company_id = $1 ORDER BY reason_id`,
      [companyId]
    );
    const educationTypes = await client.query(
      `SELECT edu_type_id, code, name FROM hr_education_types WHERE company_id = $1 ORDER BY edu_type_id`,
      [companyId]
    );
    const roles = await client.query(
      `SELECT role_id, role_code, role_name FROM hr_employee_roles WHERE company_id = $1 ORDER BY role_id`,
      [companyId]
    );
    const teams = await client.query(
      `SELECT team_id, team_code, team_name, description, is_active FROM hr_teams WHERE company_id = $1 ORDER BY team_id`,
      [companyId]
    );
    const absenceTypes = await client.query(
      `SELECT absence_type_id, code, name, is_paid, deducts_annual_quota, requires_approval, is_active
       FROM hr_absence_types WHERE company_id = $1 ORDER BY absence_type_id`,
      [companyId]
    );
    const timesheetActivities = await client.query(
      `SELECT ts_act_type_id, code, name, is_billable_default, default_labor_item_code, cost_multiplier, is_active
       FROM hr_timesheet_activity_types WHERE company_id = $1 ORDER BY ts_act_type_id`,
      [companyId]
    );
    return {
      positions: positions.rows,
      statuses: statuses.rows,
      terminationReasons: terminationReasons.rows,
      educationTypes: educationTypes.rows,
      roles: roles.rows,
      teams: teams.rows,
      absenceTypes: absenceTypes.rows,
      timesheetActivities: timesheetActivities.rows,
    };
  }

  async listSetupCatalog(ctx: Mod02Context, catalog: HrSetupCatalogName) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const all = await this.listSetupCatalogsInTx(client, ctx.companyId);
      const map: Record<HrSetupCatalogName, unknown[]> = {
        positions: all.positions,
        statuses: all.statuses,
        'termination-reasons': all.terminationReasons,
        'education-types': all.educationTypes,
        roles: all.roles,
        teams: all.teams,
        'absence-types': all.absenceTypes,
        'timesheet-activities': all.timesheetActivities,
      };
      return map[catalog];
    });
  }

  async upsertSetupCatalog(
    ctx: Mod02Context,
    catalog: HrSetupCatalogName,
    payload: Record<string, unknown>
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.SETUP.MANAGE');

      const code = String(payload.code ?? payload.roleCode ?? payload.teamCode ?? '').trim();
      const name = String(payload.name ?? payload.roleName ?? payload.teamName ?? '').trim();
      if (!code || !name) {
        throw new Mod14ApiError(400, 'HR_VALIDATION_ERROR', 'Código y nombre son obligatorios.');
      }

      switch (catalog) {
        case 'positions': {
          const r = await client.query(
            `INSERT INTO hr_positions (company_id, code, name, description, is_active)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (company_id, code) DO UPDATE
               SET name = EXCLUDED.name, description = EXCLUDED.description, is_active = EXCLUDED.is_active
             RETURNING *`,
            [ctx.companyId, code, name, payload.description ?? null, payload.isActive ?? true]
          );
          return r.rows[0];
        }
        case 'statuses': {
          const r = await client.query(
            `INSERT INTO hr_employee_statuses (company_id, code, name, is_active_employment)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (company_id, code) DO UPDATE
               SET name = EXCLUDED.name, is_active_employment = EXCLUDED.is_active_employment
             RETURNING *`,
            [ctx.companyId, code, name, payload.isActiveEmployment ?? true]
          );
          return r.rows[0];
        }
        case 'termination-reasons': {
          const r = await client.query(
            `INSERT INTO hr_termination_reasons (company_id, code, name, is_voluntary)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (company_id, code) DO UPDATE
               SET name = EXCLUDED.name, is_voluntary = EXCLUDED.is_voluntary
             RETURNING *`,
            [ctx.companyId, code, name, payload.isVoluntary ?? true]
          );
          return r.rows[0];
        }
        case 'education-types': {
          const r = await client.query(
            `INSERT INTO hr_education_types (company_id, code, name)
             VALUES ($1, $2, $3)
             ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name
             RETURNING *`,
            [ctx.companyId, code, name]
          );
          return r.rows[0];
        }
        case 'roles': {
          const r = await client.query(
            `INSERT INTO hr_employee_roles (company_id, role_code, role_name)
             VALUES ($1, $2, $3)
             ON CONFLICT (company_id, role_code) DO UPDATE SET role_name = EXCLUDED.role_name
             RETURNING *`,
            [ctx.companyId, code, name]
          );
          return r.rows[0];
        }
        case 'teams': {
          const r = await client.query(
            `INSERT INTO hr_teams (company_id, team_code, team_name, description, is_active)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (company_id, team_code) DO UPDATE
               SET team_name = EXCLUDED.team_name, description = EXCLUDED.description, is_active = EXCLUDED.is_active
             RETURNING *`,
            [ctx.companyId, code, name, payload.description ?? null, payload.isActive ?? true]
          );
          return r.rows[0];
        }
        case 'absence-types': {
          const r = await client.query(
            `INSERT INTO hr_absence_types (
               company_id, code, name, is_paid, deducts_annual_quota, requires_approval, is_active
             ) VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (company_id, code) DO UPDATE
               SET name = EXCLUDED.name, is_paid = EXCLUDED.is_paid,
                   deducts_annual_quota = EXCLUDED.deducts_annual_quota,
                   requires_approval = EXCLUDED.requires_approval, is_active = EXCLUDED.is_active
             RETURNING *`,
            [
              ctx.companyId,
              code,
              name,
              payload.isPaid ?? true,
              payload.deductsAnnualQuota ?? true,
              payload.requiresApproval ?? true,
              payload.isActive ?? true,
            ]
          );
          return r.rows[0];
        }
        case 'timesheet-activities': {
          const r = await client.query(
            `INSERT INTO hr_timesheet_activity_types (
               company_id, code, name, is_billable_default, default_labor_item_code, cost_multiplier, is_active
             ) VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (company_id, code) DO UPDATE
               SET name = EXCLUDED.name, is_billable_default = EXCLUDED.is_billable_default,
                   default_labor_item_code = EXCLUDED.default_labor_item_code,
                   cost_multiplier = EXCLUDED.cost_multiplier, is_active = EXCLUDED.is_active
             RETURNING *`,
            [
              ctx.companyId,
              code,
              name,
              payload.isBillableDefault ?? true,
              payload.defaultLaborItemCode ?? null,
              String(payload.costMultiplier ?? '1.0'),
              payload.isActive ?? true,
            ]
          );
          return r.rows[0];
        }
      }
    });
  }

  private async checkNoOrgCycleInTx(
    client: PoolClient,
    companyId: number,
    employeeId: number,
    newManagerEmpId: number | null
  ): Promise<void> {
    if (!newManagerEmpId) return;
    if (newManagerEmpId === employeeId) {
      throw new Mod14ApiError(
        422,
        'HR_ORG_CHART_CYCLE_DETECTED',
        `Un empleado (#${employeeId}) no puede ser su propio jefe directo.`
      );
    }
    const cycleRes = await client.query(
      `WITH RECURSIVE org_ancestors AS (
         SELECT employee_id, manager_emp_id, 1 AS depth
         FROM hr_employees
         WHERE company_id = $1 AND employee_id = $2
         UNION ALL
         SELECT e.employee_id, e.manager_emp_id, a.depth + 1
         FROM hr_employees e
         JOIN org_ancestors a ON e.employee_id = a.manager_emp_id
         WHERE e.company_id = $1 AND a.depth < 50
       )
       SELECT 1 FROM org_ancestors WHERE employee_id = $3 OR manager_emp_id = $3 LIMIT 1`,
      [companyId, newManagerEmpId, employeeId]
    );
    if (cycleRes.rows.length > 0) {
      throw new Mod14ApiError(
        422,
        'HR_ORG_CHART_CYCLE_DETECTED',
        `Ciclo jerárquico detectado en el organigrama: asignar #${newManagerEmpId} como manager de #${employeeId} cerraría un bucle.`
      );
    }
  }

  async createOrUpdateEmployee(
    ctx: Mod02Context,
    input: UpsertEmployeeInput,
    opts?: HrRequestActorOptions
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId, opts);
      this.assertPermission(caps, 'HR.EMPLOYEE.WRITE');

      let positionId = input.positionId ?? null;
      if (!positionId && input.positionCode) {
        const pr = await client.query(
          `SELECT position_id FROM hr_positions WHERE company_id = $1 AND code = $2 LIMIT 1`,
          [ctx.companyId, input.positionCode]
        );
        if (pr.rows.length) positionId = Number(pr.rows[0].position_id);
      }

      let departmentId = input.departmentId ?? null;
      if (!departmentId && input.departmentCode) {
        const dr = await client.query(
          `SELECT department_id FROM adm_departments WHERE company_id = $1 AND code = $2 LIMIT 1`,
          [ctx.companyId, input.departmentCode]
        );
        if (dr.rows.length) departmentId = Number(dr.rows[0].department_id);
      }

      let statusId = input.statusId ?? null;
      if (!statusId) {
        const sr = await client.query(
          `SELECT status_id FROM hr_employee_statuses WHERE company_id = $1 AND code = $2 LIMIT 1`,
          [ctx.companyId, input.statusCode ?? 'ACTIVE']
        );
        if (!sr.rows.length) {
          throw new Mod14ApiError(422, 'HR_STATUS_NOT_FOUND', 'Estado de empleado inválido.');
        }
        statusId = Number(sr.rows[0].status_id);
      }

      const pd = input.personalData;
      const fd = input.financialData;
      const natEnc = pd?.nationalId !== undefined ? encryptPiiValue(pd.nationalId) : null;
      const natHash =
        pd?.nationalId !== undefined ? hashNationalId(ctx.companyId, pd.nationalId) : null;
      const passEnc = pd?.passportNum !== undefined ? encryptPiiValue(pd.passportNum) : null;
      const bankAccEnc = fd?.bankAccount !== undefined ? encryptPiiValue(fd.bankAccount) : null;
      const bankIbanEnc = fd?.bankIban !== undefined ? encryptPiiValue(fd.bankIban) : null;

      let empId = input.employeeId ?? null;

      try {
        if (empId) {
          const curRes = await client.query(
            `SELECT * FROM hr_employees WHERE company_id = $1 AND employee_id = $2 FOR UPDATE`,
            [ctx.companyId, empId]
          );
          if (!curRes.rows.length) {
            throw new Mod14ApiError(404, 'HR_EMPLOYEE_NOT_FOUND', `Empleado #${empId} no encontrado.`);
          }
          const nextMgr =
            input.managerEmpId !== undefined
              ? input.managerEmpId
              : curRes.rows[0].manager_emp_id !== null
                ? Number(curRes.rows[0].manager_emp_id)
                : null;
          await this.checkNoOrgCycleInTx(client, ctx.companyId, empId, nextMgr);

          const cur = curRes.rows[0];
          await client.query(
            `UPDATE hr_employees SET
               external_emp_no = $3, first_name = $4, middle_name = $5, last_name = $6,
               job_title = $7, position_id = $8, department_id = $9, branch_id = $10,
               manager_emp_id = $11, linked_user_id = $12, linked_salesperson_id = $13,
               linked_bp_id = $14, default_van_warehouse_code = $15, work_email = $16,
               office_phone = $17, office_ext = $18, mobile_phone = $19, work_country_code = $20,
               work_city = $21, start_date = $22::DATE, status_id = $23,
               contract_end_date = $24::DATE, annual_vacation_days_quota = $25,
               dim1_code = $26, dim2_code = $27, dim3_code = $28, dim4_code = $29, dim5_code = $30,
               gender = $31, birth_date = $32::DATE, country_of_birth = $33, citizenship_country = $34,
               marital_status = $35, num_children = $36,
               national_id_encrypted = COALESCE($37, national_id_encrypted),
               national_id_hash = COALESCE($38, national_id_hash),
               passport_num_encrypted = COALESCE($39, passport_num_encrypted),
               passport_expiry_date = $40::DATE,
               home_address_json = COALESCE($41, home_address_json),
               personal_email = COALESCE($42, personal_email),
               personal_phone = COALESCE($43, personal_phone),
               emergency_contact_json = COALESCE($44, emergency_contact_json),
               salary_amount = $45, salary_currency = $46, salary_unit = $47,
               employee_cost_amount = $48, employee_cost_currency = $49, employee_cost_unit = $50,
               bank_country_code = $51, bank_code = $52, bank_branch = $53,
               bank_account_encrypted = COALESCE($54, bank_account_encrypted),
               bank_iban_encrypted = COALESCE($55, bank_iban_encrypted),
               remarks = $56, is_active = $57,
               ips_insured_number = COALESCE($59, ips_insured_number),
               work_shift_type = $60,
               ips_subject = $61,
               mtess_contract_type = $62,
               ips_movement_code = $63,
               updated_at = NOW(), updated_by = $58, version = version + 1
             WHERE company_id = $1 AND employee_id = $2`,
            [
              ctx.companyId,
              empId,
              input.externalEmpNo !== undefined ? input.externalEmpNo : cur.external_emp_no,
              input.firstName || cur.first_name,
              input.middleName !== undefined ? input.middleName : cur.middle_name,
              input.lastName || cur.last_name,
              input.jobTitle !== undefined ? input.jobTitle : cur.job_title,
              positionId ?? cur.position_id,
              departmentId ?? cur.department_id,
              input.branchId !== undefined ? input.branchId : cur.branch_id,
              nextMgr,
              input.linkedUserId !== undefined ? input.linkedUserId : cur.linked_user_id,
              input.linkedSalespersonId !== undefined
                ? input.linkedSalespersonId
                : cur.linked_salesperson_id,
              input.linkedBpId !== undefined ? input.linkedBpId : cur.linked_bp_id,
              input.defaultVanWarehouseCode !== undefined
                ? input.defaultVanWarehouseCode
                : cur.default_van_warehouse_code,
              input.workEmail !== undefined ? input.workEmail : cur.work_email,
              input.officePhone !== undefined ? input.officePhone : cur.office_phone,
              input.officeExt !== undefined ? input.officeExt : cur.office_ext,
              input.mobilePhone !== undefined ? input.mobilePhone : cur.mobile_phone,
              input.workCountryCode ?? cur.work_country_code,
              input.workCity !== undefined ? input.workCity : cur.work_city,
              input.startDate || isoDate(cur.start_date),
              statusId,
              input.contractEndDate !== undefined
                ? input.contractEndDate
                : cur.contract_end_date
                  ? isoDate(cur.contract_end_date)
                  : null,
              input.annualVacationDaysQuota !== undefined
                ? String(input.annualVacationDaysQuota)
                : String(cur.annual_vacation_days_quota),
              input.dim1Code !== undefined ? input.dim1Code : cur.dim1_code,
              input.dim2Code !== undefined ? input.dim2Code : cur.dim2_code,
              input.dim3Code !== undefined ? input.dim3Code : cur.dim3_code,
              input.dim4Code !== undefined ? input.dim4Code : cur.dim4_code,
              input.dim5Code !== undefined ? input.dim5Code : cur.dim5_code,
              pd?.gender !== undefined ? pd.gender : cur.gender,
              pd?.birthDate !== undefined
                ? pd.birthDate
                : cur.birth_date
                  ? isoDate(cur.birth_date)
                  : null,
              pd?.countryOfBirth !== undefined ? pd.countryOfBirth : cur.country_of_birth,
              pd?.citizenshipCountry !== undefined ? pd.citizenshipCountry : cur.citizenship_country,
              pd?.maritalStatus !== undefined ? pd.maritalStatus : cur.marital_status,
              pd?.numChildren !== undefined ? pd.numChildren : Number(cur.num_children ?? 0),
              natEnc,
              natHash,
              passEnc,
              pd?.passportExpiryDate !== undefined
                ? pd.passportExpiryDate
                : cur.passport_expiry_date
                  ? isoDate(cur.passport_expiry_date)
                  : null,
              pd?.homeAddress ? JSON.stringify(pd.homeAddress) : null,
              pd?.personalEmail ?? null,
              pd?.personalPhone ?? null,
              pd?.emergencyContact ? JSON.stringify(pd.emergencyContact) : null,
              fd?.salaryAmount !== undefined ? String(fd.salaryAmount) : String(cur.salary_amount),
              fd?.salaryCurrency ?? cur.salary_currency,
              fd?.salaryUnit ?? cur.salary_unit,
              fd?.employeeCostAmount !== undefined
                ? String(fd.employeeCostAmount)
                : String(cur.employee_cost_amount),
              fd?.employeeCostCurrency ?? cur.employee_cost_currency,
              fd?.employeeCostUnit ?? cur.employee_cost_unit,
              fd?.bankCountryCode !== undefined ? fd.bankCountryCode : cur.bank_country_code,
              fd?.bankCode !== undefined ? fd.bankCode : cur.bank_code,
              fd?.bankBranch !== undefined ? fd.bankBranch : cur.bank_branch,
              bankAccEnc,
              bankIbanEnc,
              input.remarks !== undefined ? input.remarks : cur.remarks,
              input.isActive !== undefined ? input.isActive : cur.is_active,
              ctx.userId,
              input.ipsInsuredNumber !== undefined ? input.ipsInsuredNumber : cur.ips_insured_number,
              input.workShiftType ?? cur.work_shift_type ?? 'DIURNO',
              input.ipsSubject !== undefined ? input.ipsSubject : Boolean(cur.ips_subject ?? true),
              input.mtessContractType ?? cur.mtess_contract_type ?? 'INDEFINIDO',
              input.ipsMovementCode ?? cur.ips_movement_code ?? '0',
            ]
          );
        } else {
          if (input.managerEmpId) {
            const mRes = await client.query(
              `SELECT employee_id FROM hr_employees WHERE company_id = $1 AND employee_id = $2 LIMIT 1`,
              [ctx.companyId, input.managerEmpId]
            );
            if (!mRes.rows.length) {
              throw new Mod14ApiError(
                404,
                'HR_MANAGER_NOT_FOUND',
                `Manager #${input.managerEmpId} no encontrado.`
              );
            }
          }
          const autoVacQuota =
            input.annualVacationDaysQuota !== undefined
              ? String(input.annualVacationDaysQuota)
              : String(
                  computeParaguayVacationQuota2026(
                    input.startDate,
                    new Date().toISOString().slice(0, 10)
                  ).causedQuotaDays
                );
          const ins = await client.query(
            `INSERT INTO hr_employees (
               company_id, emp_code, external_emp_no, first_name, middle_name, last_name,
               job_title, position_id, department_id, branch_id, manager_emp_id,
               linked_user_id, linked_salesperson_id, linked_bp_id, default_van_warehouse_code,
               work_email, office_phone, office_ext, mobile_phone, work_country_code, work_city,
               start_date, status_id, contract_end_date, annual_vacation_days_quota,
               dim1_code, dim2_code, dim3_code, dim4_code, dim5_code,
               gender, birth_date, country_of_birth, citizenship_country, marital_status, num_children,
               national_id_encrypted, national_id_hash, passport_num_encrypted, passport_expiry_date,
               home_address_json, personal_email, personal_phone, emergency_contact_json,
               salary_amount, salary_currency, salary_unit,
               employee_cost_amount, employee_cost_currency, employee_cost_unit,
               bank_country_code, bank_code, bank_branch, bank_account_encrypted, bank_iban_encrypted,
               remarks, is_active, created_by,
               ips_insured_number, work_shift_type, ips_subject, mtess_contract_type, ips_movement_code
             ) VALUES (
               $1, $2, $3, $4, $5, $6,
               $7, $8, $9, $10, $11,
               $12, $13, $14, $15,
               $16, $17, $18, $19, $20, $21,
               $22::DATE, $23, $24::DATE, $25,
               $26, $27, $28, $29, $30,
               $31, $32::DATE, $33, $34, $35, $36,
               $37, $38, $39, $40::DATE,
               $41, $42, $43, $44,
               $45, $46, $47,
               $48, $49, $50,
               $51, $52, $53, $54, $55,
               $56, $57, $58,
               $59, $60, $61, $62, $63
             ) RETURNING employee_id`,
            [
              ctx.companyId,
              input.empCode.trim(),
              input.externalEmpNo ?? null,
              input.firstName.trim(),
              input.middleName ?? null,
              input.lastName.trim(),
              input.jobTitle ?? null,
              positionId,
              departmentId,
              input.branchId ?? ctx.branchId ?? null,
              input.managerEmpId ?? null,
              input.linkedUserId ?? null,
              input.linkedSalespersonId ?? null,
              input.linkedBpId ?? null,
              input.defaultVanWarehouseCode ?? null,
              input.workEmail ?? null,
              input.officePhone ?? null,
              input.officeExt ?? null,
              input.mobilePhone ?? null,
              input.workCountryCode ?? 'PY',
              input.workCity ?? null,
              input.startDate,
              statusId,
              input.contractEndDate ?? null,
              autoVacQuota,
              input.dim1Code ?? null,
              input.dim2Code ?? null,
              input.dim3Code ?? null,
              input.dim4Code ?? null,
              input.dim5Code ?? null,
              pd?.gender ?? null,
              pd?.birthDate ?? null,
              pd?.countryOfBirth ?? null,
              pd?.citizenshipCountry ?? null,
              pd?.maritalStatus ?? null,
              pd?.numChildren ?? 0,
              natEnc,
              natHash,
              passEnc,
              pd?.passportExpiryDate ?? null,
              pd?.homeAddress ? JSON.stringify(pd.homeAddress) : null,
              pd?.personalEmail ?? null,
              pd?.personalPhone ?? null,
              pd?.emergencyContact ? JSON.stringify(pd.emergencyContact) : null,
              String(fd?.salaryAmount ?? '0'),
              fd?.salaryCurrency ?? 'PYG',
              fd?.salaryUnit ?? 'MONTHLY',
              String(fd?.employeeCostAmount ?? '0'),
              fd?.employeeCostCurrency ?? 'PYG',
              fd?.employeeCostUnit ?? 'HOURLY',
              fd?.bankCountryCode ?? 'PY',
              fd?.bankCode ?? null,
              fd?.bankBranch ?? null,
              bankAccEnc,
              bankIbanEnc,
              input.remarks ?? null,
              input.isActive ?? true,
              ctx.userId,
              input.ipsInsuredNumber ?? null,
              input.workShiftType ?? 'DIURNO',
              input.ipsSubject ?? true,
              input.mtessContractType ?? 'INDEFINIDO',
              input.ipsMovementCode ?? '1',
            ]
          );
          empId = Number(ins.rows[0].employee_id);
        }
      } catch (err: unknown) {
        const pgErr = err as { code?: string; constraint?: string };
        if (pgErr?.code === '23505') {
          if (pgErr.constraint === 'uq_hr_emp_user' || pgErr.constraint === 'uq_hr_emp_salesperson') {
            throw new Mod14ApiError(
              409,
              'HR_DUPLICATE_ERP_LINK',
              'Este usuario ERP o vendedor ya se encuentra vinculado a otro empleado.'
            );
          }
          throw new Mod14ApiError(409, 'HR_DUPLICATE_EMP_CODE', `Ya existe el empleado '${input.empCode}'.`);
        }
        throw err;
      }

      if (input.roleCodes && empId) {
        await client.query(
          `DELETE FROM hr_employee_role_assignments WHERE company_id = $1 AND employee_id = $2`,
          [ctx.companyId, empId]
        );
        if (input.roleCodes.length > 0) {
          await client.query(
            `INSERT INTO hr_employee_role_assignments (company_id, employee_id, role_id)
             SELECT $1, $2, r.role_id
             FROM hr_employee_roles r
             WHERE r.company_id = $1 AND r.role_code = ANY($3::varchar[])
             ON CONFLICT DO NOTHING`,
            [ctx.companyId, empId, input.roleCodes]
          );
        }
      }

      if (input.teams && empId) {
        await client.query(
          `DELETE FROM hr_team_members WHERE company_id = $1 AND employee_id = $2`,
          [ctx.companyId, empId]
        );
        for (const tm of input.teams) {
          let tid = tm.teamId ?? null;
          if (!tid && tm.teamCode) {
            const tr = await client.query(
              `SELECT team_id FROM hr_teams WHERE company_id = $1 AND team_code = $2 LIMIT 1`,
              [ctx.companyId, tm.teamCode]
            );
            if (tr.rows.length) tid = Number(tr.rows[0].team_id);
          }
          if (tid) {
            await client.query(
              `INSERT INTO hr_team_members (company_id, team_id, employee_id, role_in_team)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (company_id, team_id, employee_id) DO UPDATE SET role_in_team = EXCLUDED.role_in_team`,
              [ctx.companyId, tid, empId, tm.roleInTeam ?? 'MEMBER']
            );
          }
        }
      }

      return this.getEmployeeByIdInTx(client, ctx.companyId, empId!, caps, ctx.userId, opts, false);
    });
  }

  private projectEmployeeRow(
    raw: Record<string, unknown>,
    caps: HrActorCapabilities,
    roles: string[],
    teams: Array<{ teamId: number; teamCode: string; teamName: string; roleInTeam: string }>
  ) {
    const r = normalizeHrRowDates(raw);
    const out: Record<string, unknown> = {
      employeeId: Number(r.employee_id),
      companyId: Number(r.company_id),
      empCode: String(r.emp_code),
      externalEmpNo: r.external_emp_no ?? null,
      firstName: String(r.first_name),
      middleName: r.middle_name ?? null,
      lastName: String(r.last_name),
      fullName: String(r.full_name),
      jobTitle: r.job_title ?? null,
      positionId: r.position_id !== null ? Number(r.position_id) : null,
      positionName: r.position_name ?? null,
      departmentId: r.department_id !== null ? Number(r.department_id) : null,
      departmentName: r.department_name ?? null,
      branchId: r.branch_id !== null ? Number(r.branch_id) : null,
      managerEmpId: r.manager_emp_id !== null ? Number(r.manager_emp_id) : null,
      linkedUserId: r.linked_user_id !== null ? Number(r.linked_user_id) : null,
      linkedSalespersonId: r.linked_salesperson_id !== null ? Number(r.linked_salesperson_id) : null,
      defaultVanWarehouseCode: r.default_van_warehouse_code ?? null,
      workEmail: r.work_email ?? null,
      officePhone: r.office_phone ?? null,
      officeExt: r.office_ext ?? null,
      mobilePhone: r.mobile_phone ?? null,
      workCountryCode: r.work_country_code ?? 'PY',
      workCity: r.work_city ?? null,
      isActive: Boolean(r.is_active),
      isAnonymized: Boolean(r.is_anonymized),
      roles,
      teams,
    };

    if (hasHrPerm(caps, 'HR.EMPLOYEE.ADMIN_READ')) {
      out.startDate = r.start_date;
      out.statusId = Number(r.status_id);
      out.statusCode = r.status_code ?? null;
      out.statusName = r.status_name ?? null;
      out.contractEndDate = r.contract_end_date ?? null;
      out.terminationDate = r.termination_date ?? null;
      out.terminationReasonId =
        r.termination_reason_id !== null ? Number(r.termination_reason_id) : null;
      out.annualVacationDaysQuota = String(r.annual_vacation_days_quota ?? '12');
      out.dim1Code = r.dim1_code ?? null;
      out.dim2Code = r.dim2_code ?? null;
      out.dim3Code = r.dim3_code ?? null;
      out.dim4Code = r.dim4_code ?? null;
      out.dim5Code = r.dim5_code ?? null;
      out.ipsInsuredNumber = r.ips_insured_number ?? null;
      out.workShiftType = r.work_shift_type ?? 'DIURNO';
      out.ipsSubject = Boolean(r.ips_subject ?? true);
      out.mtessContractType = r.mtess_contract_type ?? 'INDEFINIDO';
      out.ipsMovementCode = r.ips_movement_code ?? '0';
      out.remarks = r.remarks ?? null;
    }

    if (hasHrPerm(caps, 'HR.EMPLOYEE.PERSONAL_READ')) {
      out.personalData = {
        gender: r.gender ?? null,
        birthDate: r.birth_date ?? null,
        countryOfBirth: r.country_of_birth ?? null,
        citizenshipCountry: r.citizenship_country ?? null,
        maritalStatus: r.marital_status ?? null,
        numChildren: Number(r.num_children ?? 0),
        nationalId: decryptPiiValue(r.national_id_encrypted as Buffer | null),
        passportNum: decryptPiiValue(r.passport_num_encrypted as Buffer | null),
        passportExpiryDate: r.passport_expiry_date ?? null,
        homeAddress: r.home_address_json ?? null,
        personalEmail: r.personal_email ?? null,
        personalPhone: r.personal_phone ?? null,
        emergencyContact: r.emergency_contact_json ?? null,
      };
    }

    if (hasHrPerm(caps, 'HR.EMPLOYEE.SALARY_READ')) {
      out.financialData = {
        salaryAmount: String(r.salary_amount ?? '0'),
        salaryCurrency: String(r.salary_currency ?? 'PYG').trim(),
        salaryUnit: String(r.salary_unit ?? 'MONTHLY'),
        employeeCostAmount: String(r.employee_cost_amount ?? '0'),
        employeeCostCurrency: String(r.employee_cost_currency ?? 'PYG').trim(),
        employeeCostUnit: String(r.employee_cost_unit ?? 'HOURLY'),
        bankCountryCode: r.bank_country_code ?? null,
        bankCode: r.bank_code ?? null,
        bankBranch: r.bank_branch ?? null,
        bankAccount: decryptPiiValue(r.bank_account_encrypted as Buffer | null),
        bankIban: decryptPiiValue(r.bank_iban_encrypted as Buffer | null),
      };
    }

    return out;
  }

  private async getEmployeeByIdInTx(
    client: PoolClient,
    companyId: number,
    employeeId: number,
    caps: HrActorCapabilities,
    actorUserId: number,
    opts?: HrRequestActorOptions,
    writeAudit = true
  ) {
    const res = await client.query(
      `SELECT e.*, p.name AS position_name, d.name AS department_name,
              s.code AS status_code, s.name AS status_name
       FROM hr_employees e
       LEFT JOIN hr_positions p ON p.position_id = e.position_id
       LEFT JOIN adm_departments d ON d.department_id = e.department_id
       LEFT JOIN hr_employee_statuses s ON s.status_id = e.status_id
       WHERE e.company_id = $1 AND e.employee_id = $2
       LIMIT 1`,
      [companyId, employeeId]
    );
    if (!res.rows.length) {
      throw new Mod14ApiError(404, 'HR_EMPLOYEE_NOT_FOUND', `Empleado #${employeeId} no encontrado.`);
    }

    const rRes = await client.query(
      `SELECT r.role_code
       FROM hr_employee_role_assignments a
       JOIN hr_employee_roles r ON r.role_id = a.role_id
       WHERE a.company_id = $1 AND a.employee_id = $2`,
      [companyId, employeeId]
    );
    const tRes = await client.query(
      `SELECT m.team_id, t.team_code, t.team_name, m.role_in_team
       FROM hr_team_members m
       JOIN hr_teams t ON t.team_id = m.team_id
       WHERE m.company_id = $1 AND m.employee_id = $2`,
      [companyId, employeeId]
    );

    if (
      writeAudit &&
      (hasHrPerm(caps, 'HR.EMPLOYEE.PERSONAL_READ') || hasHrPerm(caps, 'HR.EMPLOYEE.SALARY_READ'))
    ) {
      const fields: string[] = [];
      if (hasHrPerm(caps, 'HR.EMPLOYEE.PERSONAL_READ')) fields.push('national_id,passport_num,birth_date');
      if (hasHrPerm(caps, 'HR.EMPLOYEE.SALARY_READ')) fields.push('salary_amount,bank_account');
      await this.logPiiAccessInTx(client, {
        companyId,
        userId: actorUserId,
        entityTable: 'hr_employees',
        entityKey: String(employeeId),
        action: 'VIEW',
        accessedFields: fields.join(','),
        purpose: 'EMPLOYEE_DETAIL_READ',
        clientIp: opts?.clientIp,
      });
    }

    return this.projectEmployeeRow(
      res.rows[0],
      caps,
      rRes.rows.map((x) => String(x.role_code)),
      tRes.rows.map((x) => ({
        teamId: Number(x.team_id),
        teamCode: String(x.team_code),
        teamName: String(x.team_name),
        roleInTeam: String(x.role_in_team),
      }))
    );
  }

  async listEmployees(
    ctx: Mod02Context,
    odata?: {
      filter?: string | null;
      orderby?: string | null;
      top?: number;
      skip?: number;
    },
    opts?: HrRequestActorOptions
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId, opts);
      this.assertPermission(caps, 'HR.DIRECTORY.READ');
      validateODataEmployeeQueryAntiInference(odata?.filter, odata?.orderby, caps);

      const conditions = parseSimpleODataFilter(odata?.filter);
      const whereParts: string[] = ['e.company_id = $1'];
      const params: unknown[] = [ctx.companyId];

      for (const cond of conditions) {
        const meta = ALLOWED_EMPLOYEE_FILTER_COLS[cond.field];
        if (!meta) {
          throw new Mod14ApiError(
            400,
            'HR_UNSUPPORTED_FILTER_FIELD',
            `Campo no soportado en $filter: '${cond.field}'.`
          );
        }
        const opSql: Record<string, string> = {
          eq: '=',
          ne: '<>',
          gt: '>',
          ge: '>=',
          lt: '<',
          le: '<=',
        };

        if (cond.op === 'contains') {
          params.push(`%${cond.value}%`);
          whereParts.push(`${meta.column} ILIKE $${params.length}`);
        } else {
          const cast =
            meta.type === 'number'
              ? Number(cond.value)
              : meta.type === 'boolean'
                ? cond.value.toLowerCase() === 'true'
                : cond.value;
          params.push(cast);
          const dateCast = meta.type === 'date' ? '::DATE' : '';
          whereParts.push(`${meta.column} ${opSql[cond.op]} $${params.length}${dateCast}`);
        }
      }

      let orderSql = 'ORDER BY e.employee_id ASC';
      if (odata?.orderby && odata.orderby.trim()) {
        const segs = odata.orderby.trim().split(/\s+/);
        const colKey = segs[0];
        const dir = segs[1]?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
        const sqlCol = ALLOWED_EMPLOYEE_ORDER_COLS[colKey];
        if (!sqlCol) {
          throw new Mod14ApiError(
            400,
            'HR_UNSUPPORTED_ORDERBY_FIELD',
            `Campo no soportado en $orderby: '${colKey}'.`
          );
        }
        orderSql = `ORDER BY ${sqlCol} ${dir}`;
      }

      const limit = Math.min(Math.max(odata?.top ?? 100, 1), 500);
      const offset = Math.max(odata?.skip ?? 0, 0);
      params.push(limit, offset);

      const empRes = await client.query(
        `SELECT e.*, p.name AS position_name, d.name AS department_name,
                s.code AS status_code, s.name AS status_name
         FROM hr_employees e
         LEFT JOIN hr_positions p ON p.position_id = e.position_id
         LEFT JOIN adm_departments d ON d.department_id = e.department_id
         LEFT JOIN hr_employee_statuses s ON s.status_id = e.status_id
         WHERE ${whereParts.join(' AND ')}
         ${orderSql}
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
      );

      const empIds = empRes.rows.map((r) => Number(r.employee_id));
      const rolesByEmp = new Map<number, string[]>();
      const teamsByEmp = new Map<
        number,
        Array<{ teamId: number; teamCode: string; teamName: string; roleInTeam: string }>
      >();

      if (empIds.length > 0) {
        const rRes = await client.query(
          `SELECT a.employee_id, r.role_code
           FROM hr_employee_role_assignments a
           JOIN hr_employee_roles r ON r.role_id = a.role_id
           WHERE a.company_id = $1 AND a.employee_id = ANY($2::bigint[])`,
          [ctx.companyId, empIds]
        );
        for (const rr of rRes.rows) {
          const eid = Number(rr.employee_id);
          const list = rolesByEmp.get(eid) ?? [];
          list.push(String(rr.role_code));
          rolesByEmp.set(eid, list);
        }

        const tRes = await client.query(
          `SELECT m.employee_id, m.team_id, t.team_code, t.team_name, m.role_in_team
           FROM hr_team_members m
           JOIN hr_teams t ON t.team_id = m.team_id
           WHERE m.company_id = $1 AND m.employee_id = ANY($2::bigint[])`,
          [ctx.companyId, empIds]
        );
        for (const tr of tRes.rows) {
          const eid = Number(tr.employee_id);
          const list = teamsByEmp.get(eid) ?? [];
          list.push({
            teamId: Number(tr.team_id),
            teamCode: String(tr.team_code),
            teamName: String(tr.team_name),
            roleInTeam: String(tr.role_in_team),
          });
          teamsByEmp.set(eid, list);
        }

        if (hasHrPerm(caps, 'HR.EMPLOYEE.PERSONAL_READ') || hasHrPerm(caps, 'HR.EMPLOYEE.SALARY_READ')) {
          const fields: string[] = [];
          if (hasHrPerm(caps, 'HR.EMPLOYEE.PERSONAL_READ')) fields.push('national_id,passport_num,birth_date');
          if (hasHrPerm(caps, 'HR.EMPLOYEE.SALARY_READ')) fields.push('salary_amount,bank_account');
          await this.logPiiAccessInTx(client, {
            companyId: ctx.companyId,
            userId: ctx.userId,
            entityTable: 'hr_employees',
            entityKey: `LIST(${empIds.length})`,
            action: 'VIEW',
            accessedFields: fields.join(','),
            purpose: 'EMPLOYEE_LIST_READ',
            clientIp: opts?.clientIp,
          });
        }
      }

      return empRes.rows.map((row) =>
        this.projectEmployeeRow(
          row,
          caps,
          rolesByEmp.get(Number(row.employee_id)) ?? [],
          teamsByEmp.get(Number(row.employee_id)) ?? []
        )
      );
    });
  }

  async getOrgChart(ctx: Mod02Context, rootEmployeeId?: number | null) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.DIRECTORY.READ');

      const empRes = await client.query(
        `SELECT e.employee_id, e.emp_code, e.full_name, e.job_title, e.department_id,
                d.name AS department_name, e.branch_id, e.manager_emp_id, e.is_active
         FROM hr_employees e
         LEFT JOIN adm_departments d ON d.department_id = e.department_id
         WHERE e.company_id = $1
         ORDER BY e.employee_id ASC`,
        [ctx.companyId]
      );

      const teamRes = await client.query(
        `SELECT t.team_id, t.team_code, t.team_name, t.description,
                m.employee_id, m.role_in_team, e.full_name AS employee_name
         FROM hr_teams t
         LEFT JOIN hr_team_members m ON m.team_id = t.team_id AND m.company_id = t.company_id
         LEFT JOIN hr_employees e ON e.employee_id = m.employee_id
         WHERE t.company_id = $1
         ORDER BY t.team_id, m.role_in_team, m.employee_id`,
        [ctx.companyId]
      );

      type OrgNode = {
        employeeId: number;
        empCode: string;
        fullName: string;
        jobTitle: string | null;
        departmentId: number | null;
        departmentName: string | null;
        branchId: number | null;
        managerEmpId: number | null;
        isActive: boolean;
        subordinates: OrgNode[];
      };

      const nodesById = new Map<number, OrgNode>();
      for (const r of empRes.rows) {
        const eid = Number(r.employee_id);
        nodesById.set(eid, {
          employeeId: eid,
          empCode: String(r.emp_code),
          fullName: String(r.full_name),
          jobTitle: r.job_title ? String(r.job_title) : null,
          departmentId: r.department_id !== null ? Number(r.department_id) : null,
          departmentName: r.department_name ? String(r.department_name) : null,
          branchId: r.branch_id !== null ? Number(r.branch_id) : null,
          managerEmpId: r.manager_emp_id !== null ? Number(r.manager_emp_id) : null,
          isActive: Boolean(r.is_active),
          subordinates: [],
        });
      }

      const roots: OrgNode[] = [];
      for (const node of Array.from(nodesById.values())) {
        if (node.managerEmpId && nodesById.has(node.managerEmpId)) {
          nodesById.get(node.managerEmpId)!.subordinates.push(node);
        } else {
          roots.push(node);
        }
      }

      const selectedRoots =
        rootEmployeeId && nodesById.has(rootEmployeeId) ? [nodesById.get(rootEmployeeId)!] : roots;

      const teamsMap = new Map<
        number,
        {
          teamId: number;
          teamCode: string;
          teamName: string;
          description: string | null;
          members: Array<{ employeeId: number; fullName: string; roleInTeam: string }>;
        }
      >();
      for (const tr of teamRes.rows) {
        const tid = Number(tr.team_id);
        if (!teamsMap.has(tid)) {
          teamsMap.set(tid, {
            teamId: tid,
            teamCode: String(tr.team_code),
            teamName: String(tr.team_name),
            description: tr.description ? String(tr.description) : null,
            members: [],
          });
        }
        if (tr.employee_id !== null) {
          teamsMap.get(tid)!.members.push({
            employeeId: Number(tr.employee_id),
            fullName: String(tr.employee_name ?? ''),
            roleInTeam: String(tr.role_in_team),
          });
        }
      }

      return {
        tree: selectedRoots,
        nodes: Array.from(nodesById.values()),
        teams: Array.from(teamsMap.values()),
      };
    });
  }

  async resolveDataOwnershipRelation(
    ctx: Mod02Context,
    viewerEmpId: number,
    ownerEmpId: number
  ): Promise<{
    relation: DataOwnershipRelation;
    allActiveRelations: DataOwnershipRelation[];
    viewerEmpId: number;
    ownerEmpId: number;
  }> {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (viewerEmpId === ownerEmpId) {
        return {
          relation: 'SELF',
          allActiveRelations: ['SELF'],
          viewerEmpId,
          ownerEmpId,
        };
      }

      const empRes = await client.query(
        `SELECT employee_id, manager_emp_id, department_id, branch_id
         FROM hr_employees WHERE company_id = $1 AND employee_id = ANY($2::bigint[])`,
        [ctx.companyId, [viewerEmpId, ownerEmpId]]
      );
      const viewer = empRes.rows.find((r) => Number(r.employee_id) === viewerEmpId);
      const owner = empRes.rows.find((r) => Number(r.employee_id) === ownerEmpId);
      if (!viewer || !owner) {
        return {
          relation: 'OTHER',
          allActiveRelations: ['OTHER'],
          viewerEmpId,
          ownerEmpId,
        };
      }

      const active: DataOwnershipRelation[] = [];

      // ¿owner está en el subárbol de descendientes de viewer? -> SUBORDINATE
      const subRes = await client.query(
        `WITH RECURSIVE tree AS (
           SELECT employee_id, 1 AS depth FROM hr_employees
           WHERE company_id = $1 AND manager_emp_id = $2
           UNION ALL
           SELECT e.employee_id, t.depth + 1 FROM hr_employees e
           JOIN tree t ON e.manager_emp_id = t.employee_id
           WHERE e.company_id = $1 AND t.depth < 50
         )
         SELECT 1 FROM tree WHERE employee_id = $3 LIMIT 1`,
        [ctx.companyId, viewerEmpId, ownerEmpId]
      );
      if (subRes.rows.length > 0) active.push('SUBORDINATE');

      // ¿viewer está en el subárbol de descendientes de owner? -> MANAGER
      const mgrRes = await client.query(
        `WITH RECURSIVE tree AS (
           SELECT employee_id, 1 AS depth FROM hr_employees
           WHERE company_id = $1 AND manager_emp_id = $2
           UNION ALL
           SELECT e.employee_id, t.depth + 1 FROM hr_employees e
           JOIN tree t ON e.manager_emp_id = t.employee_id
           WHERE e.company_id = $1 AND t.depth < 50
         )
         SELECT 1 FROM tree WHERE employee_id = $3 LIMIT 1`,
        [ctx.companyId, ownerEmpId, viewerEmpId]
      );
      if (mgrRes.rows.length > 0) active.push('MANAGER');

      if (
        viewer.manager_emp_id !== null &&
        owner.manager_emp_id !== null &&
        Number(viewer.manager_emp_id) === Number(owner.manager_emp_id)
      ) {
        active.push('PEER');
      }

      const teamShared = await client.query(
        `SELECT 1 FROM hr_team_members a
         JOIN hr_team_members b ON a.company_id = b.company_id AND a.team_id = b.team_id
         WHERE a.company_id = $1 AND a.employee_id = $2 AND b.employee_id = $3 LIMIT 1`,
        [ctx.companyId, viewerEmpId, ownerEmpId]
      );
      if (teamShared.rows.length > 0) active.push('SAME_TEAM');

      if (
        viewer.department_id !== null &&
        owner.department_id !== null &&
        Number(viewer.department_id) === Number(owner.department_id)
      ) {
        active.push('SAME_DEPARTMENT');
      }

      if (
        viewer.branch_id !== null &&
        owner.branch_id !== null &&
        Number(viewer.branch_id) === Number(owner.branch_id)
      ) {
        active.push('SAME_BRANCH');
      }

      if (active.length === 0) active.push('OTHER');

      return {
        relation: active[0],
        allActiveRelations: active,
        viewerEmpId,
        ownerEmpId,
      };
    });
  }

  async createAbsence(ctx: Mod02Context, input: CreateAbsenceInput) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      if (!hasHrPerm(caps, 'HR.EMPLOYEE.ADMIN_WRITE') && !hasHrPerm(caps, 'HR.ABSENCE.READ')) {
        this.assertPermission(caps, 'HR.EMPLOYEE.ADMIN_WRITE');
      }

      const empRes = await client.query(
        `SELECT employee_id, annual_vacation_days_quota FROM hr_employees
         WHERE company_id = $1 AND employee_id = $2 LIMIT 1`,
        [ctx.companyId, input.employeeId]
      );
      if (!empRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_EMPLOYEE_NOT_FOUND', `Empleado #${input.employeeId} no encontrado.`);
      }

      let typeRow: Record<string, unknown> | undefined;
      if (input.absenceTypeId) {
        const tr = await client.query(
          `SELECT * FROM hr_absence_types WHERE company_id = $1 AND absence_type_id = $2 LIMIT 1`,
          [ctx.companyId, input.absenceTypeId]
        );
        typeRow = tr.rows[0];
      } else {
        const tr = await client.query(
          `SELECT * FROM hr_absence_types WHERE company_id = $1 AND code = $2 LIMIT 1`,
          [ctx.companyId, input.absenceTypeCode ?? 'VACATION']
        );
        typeRow = tr.rows[0];
      }
      if (!typeRow) {
        throw new Mod14ApiError(404, 'HR_ABSENCE_TYPE_NOT_FOUND', 'Tipo de ausencia no encontrado.');
      }

      // Bloqueo FOR UPDATE sobre ausencias activas del empleado
      const overlapRes = await client.query(
        `SELECT absence_id, from_date, to_date FROM hr_employee_absences
         WHERE company_id = $1 AND employee_id = $2
           AND approval_status IN ('PENDING', 'APPROVED')
         FOR UPDATE`,
        [ctx.companyId, input.employeeId]
      );

      for (const ex of overlapRes.rows) {
        const exFrom = isoDate(ex.from_date);
        const exTo = isoDate(ex.to_date);
        if (exFrom <= input.toDate && exTo >= input.fromDate) {
          throw new Mod14ApiError(
            409,
            'HR_ABSENCE_DATE_OVERLAP',
            `Existe solapamiento con la ausencia #${ex.absence_id} (${exFrom} .. ${exTo}).`
          );
        }
      }

      const holRes = await client.query(
        `SELECT holiday_date FROM rsc_plant_holidays
         WHERE company_id = $1 AND holiday_date BETWEEN $2::DATE AND $3::DATE
           AND capacity_multiplier = 0`,
        [ctx.companyId, input.fromDate, input.toDate]
      );
      const holidaySet = new Set(holRes.rows.map((h) => isoDate(h.holiday_date)));
      const duration = computeEffectiveWorkDays(
        input.fromDate,
        input.toDate,
        holidaySet,
        input.halfDay
      );
      if (duration.lte(0)) {
        throw new Mod14ApiError(
          422,
          'HR_ZERO_EFFECTIVE_ABSENCE_DAYS',
          'El rango seleccionado contiene 0 días hábiles efectivos.'
        );
      }

      const deductsQuota = Boolean(typeRow.deducts_annual_quota);
      const quota = ErpDecimal.from(String(empRes.rows[0].annual_vacation_days_quota ?? '12'), 6);
      const targetYear = Number(input.fromDate.slice(0, 4));
      if (deductsQuota) {
        const usedRes = await client.query(
          `SELECT COALESCE(SUM(a.duration_days), 0) AS used_days
           FROM hr_employee_absences a
           JOIN hr_absence_types t ON t.absence_type_id = a.absence_type_id
           WHERE a.company_id = $1 AND a.employee_id = $2
             AND a.approval_status = 'APPROVED'
             AND t.deducts_annual_quota = TRUE
             AND EXTRACT(YEAR FROM a.from_date)::int = $3`,
          [ctx.companyId, input.employeeId, targetYear]
        );
        const used = ErpDecimal.from(String(usedRes.rows[0]?.used_days ?? '0'), 6);
        const projected = used.add(duration);
        if (projected.gt(quota)) {
          const canOverride =
            Boolean(input.allowNegativeBalance) &&
            hasHrPerm(caps, 'HR.ABSENCE.ALLOW_NEGATIVE_BALANCE');
          if (!canOverride) {
            throw new Mod14ApiError(
              422,
              'HR_INSUFFICIENT_VACATION_BALANCE',
              `Saldo insuficiente de vacaciones: disponible ${quota.sub(used).toFixed(2)} días, solicitado ${duration.toFixed(2)}.`
            );
          }
        }
      }

      const shouldAutoApprove =
        Boolean(input.autoApprove) &&
        (hasHrPerm(caps, 'HR.ABSENCE.APPROVE') || !Boolean(typeRow.requires_approval));

      const ins = await client.query(
        `INSERT INTO hr_employee_absences (
           company_id, employee_id, absence_type_id, from_date, to_date, duration_days,
           reason, approval_status, approved_at, created_by
         ) VALUES ($1, $2, $3, $4::DATE, $5::DATE, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          ctx.companyId,
          input.employeeId,
          Number(typeRow.absence_type_id),
          input.fromDate,
          input.toDate,
          duration.toFixed(6),
          input.reason ?? null,
          shouldAutoApprove ? 'APPROVED' : 'PENDING',
          shouldAutoApprove ? new Date() : null,
          ctx.userId,
        ]
      );

      return {
        absence: normalizeHrRowDates(ins.rows[0]),
        durationDays: duration.toFixed(6),
        holidaysExcluded: Array.from(holidaySet),
      };
    });
  }

  async decideAbsence(
    ctx: Mod02Context,
    absenceId: number,
    decision: 'APPROVE' | 'REJECT',
    approverEmpId?: number | null
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.ABSENCE.APPROVE');

      const absRes = await client.query(
        `SELECT a.*, t.deducts_annual_quota, e.annual_vacation_days_quota, e.linked_user_id
         FROM hr_employee_absences a
         JOIN hr_absence_types t ON t.absence_type_id = a.absence_type_id
         JOIN hr_employees e ON e.employee_id = a.employee_id
         WHERE a.company_id = $1 AND a.absence_id = $2
         FOR UPDATE OF a`,
        [ctx.companyId, absenceId]
      );
      if (!absRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_ABSENCE_NOT_FOUND', `Ausencia #${absenceId} no encontrada.`);
      }
      const absRow = absRes.rows[0];
      if (String(absRow.approval_status) !== 'PENDING') {
        throw new Mod14ApiError(
          422,
          'HR_ABSENCE_INVALID_STATE',
          `La ausencia #${absenceId} ya está en estado '${absRow.approval_status}'.`
        );
      }

      const nextStatus: AbsenceApprovalStatus = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const empId = Number(absRow.employee_id);
      const fromDate = isoDate(absRow.from_date);
      const toDate = isoDate(absRow.to_date);
      const duration = ErpDecimal.from(String(absRow.duration_days), 6);

      if (decision === 'APPROVE' && Boolean(absRow.deducts_annual_quota)) {
        const quota = ErpDecimal.from(String(absRow.annual_vacation_days_quota ?? '12'), 6);
        const year = Number(fromDate.slice(0, 4));
        const usedRes = await client.query(
          `SELECT COALESCE(SUM(a.duration_days), 0) AS used_days
           FROM hr_employee_absences a
           JOIN hr_absence_types t ON t.absence_type_id = a.absence_type_id
           WHERE a.company_id = $1 AND a.employee_id = $2
             AND a.approval_status = 'APPROVED'
             AND t.deducts_annual_quota = TRUE
             AND EXTRACT(YEAR FROM a.from_date)::int = $3`,
          [ctx.companyId, empId, year]
        );
        const used = ErpDecimal.from(String(usedRes.rows[0]?.used_days ?? '0'), 6);
        if (used.add(duration).gt(quota) && !hasHrPerm(caps, 'HR.ABSENCE.ALLOW_NEGATIVE_BALANCE')) {
          throw new Mod14ApiError(
            422,
            'HR_INSUFFICIENT_VACATION_BALANCE',
            `Saldo insuficiente de vacaciones al aprobar (${used.toFixed(2)} + ${duration.toFixed(2)} > ${quota.toFixed(2)}).`
          );
        }
      }

      const upd = await client.query(
        `UPDATE hr_employee_absences
         SET approval_status = $3, approved_by_emp_id = $4, approved_at = NOW()
         WHERE company_id = $1 AND absence_id = $2
         RETURNING *`,
        [ctx.companyId, absenceId, nextStatus, approverEmpId ?? null]
      );

      const impactWarnings: string[] = [];
      if (decision === 'APPROVE') {
        const svcChk = await client.query(
          `SELECT to_regclass('public.svc_call_schedules') AS tbl`
        );
        if (svcChk.rows[0]?.tbl) {
          const clash = await client.query(
            `SELECT COUNT(*)::int AS cnt FROM svc_call_schedules
             WHERE company_id = $1 AND technician_emp_id = $2
               AND scheduled_start::DATE <= $4::DATE AND scheduled_end::DATE >= $3::DATE`,
            [ctx.companyId, empId, fromDate, toDate]
          );
          const cnt = Number(clash.rows[0]?.cnt ?? 0);
          if (cnt > 0) {
            impactWarnings.push(
              `El empleado tiene ${cnt} visita(s) técnicas de Servicio programadas entre ${fromDate} y ${toDate}.`
            );
          }
        }

        const rscChk = await client.query(`SELECT to_regclass('public.rsc_linked_employees') AS tbl`);
        if (rscChk.rows[0]?.tbl) {
          const linkedRsc = await client.query(
            `SELECT COUNT(*)::int AS cnt FROM rsc_linked_employees WHERE company_id = $1 AND employee_id = $2`,
            [ctx.companyId, empId]
          );
          if (Number(linkedRsc.rows[0]?.cnt ?? 0) > 0) {
            impactWarnings.push(
              `Empleado vinculado a Recursos de Planta: revisar disponibilidad de mano de obra en ${fromDate}..${toDate}.`
            );
          }
        }

        const obChk = await client.query(`SELECT to_regclass('public.demo_outbox_events') AS tbl`);
        if (obChk.rows[0]?.tbl) {
          await client.query(
            `INSERT INTO demo_outbox_events (
               company_id, flow_id, topic, target_role, kanban_column, payload_json, status
             ) VALUES ($1, $2, 'hr.absence.approved', 'RRHH', 'APROBADO', $3::JSONB, 'DELIVERED')`,
            [
              ctx.companyId,
              absenceId,
              JSON.stringify({ employeeId: empId, absenceId, fromDate, toDate, impactWarnings }),
            ]
          );
        }
      }

      return {
        absence: normalizeHrRowDates(upd.rows[0]),
        impactWarnings,
      };
    });
  }

  async getVacationBalance(ctx: Mod02Context, employeeId: number, year?: number) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const targetYear = year ?? new Date().getUTCFullYear();
      const empRes = await client.query(
        `SELECT employee_id, emp_code, full_name, start_date, annual_vacation_days_quota
         FROM hr_employees WHERE company_id = $1 AND employee_id = $2 LIMIT 1`,
        [ctx.companyId, employeeId]
      );
      if (!empRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_EMPLOYEE_NOT_FOUND', `Empleado #${employeeId} no encontrado.`);
      }
      const emp = empRes.rows[0];
      const usedRes = await client.query(
        `SELECT COALESCE(SUM(a.duration_days) FILTER (WHERE a.approval_status = 'APPROVED'), 0) AS approved_days,
                COALESCE(SUM(a.duration_days) FILTER (WHERE a.approval_status = 'PENDING'), 0) AS pending_days
         FROM hr_employee_absences a
         JOIN hr_absence_types t ON t.absence_type_id = a.absence_type_id
         WHERE a.company_id = $1 AND a.employee_id = $2
           AND t.deducts_annual_quota = TRUE
           AND EXTRACT(YEAR FROM a.from_date)::int = $3`,
        [ctx.companyId, employeeId, targetYear]
      );
      const art218 = computeParaguayVacationQuota2026(
        isoDate(emp.start_date),
        `${targetYear}-12-31`
      );
      const quota = ErpDecimal.from(String(emp.annual_vacation_days_quota ?? '12'), 6);
      const approved = ErpDecimal.from(String(usedRes.rows[0]?.approved_days ?? '0'), 6);
      const pending = ErpDecimal.from(String(usedRes.rows[0]?.pending_days ?? '0'), 6);
      const available = quota.sub(approved);

      return {
        employeeId: Number(emp.employee_id),
        empCode: String(emp.emp_code),
        fullName: String(emp.full_name),
        year: targetYear,
        annualQuotaDays: quota.toFixed(2),
        approvedUsedDays: approved.toFixed(2),
        pendingRequestedDays: pending.toFixed(2),
        availableDays: available.toFixed(2),
        yearsOfService: art218.yearsOfService,
        legalQuotaArt218Days: art218.causedQuotaDays.toFixed(2),
        proportionalDays: art218.proportionalDays.toFixed(2),
        tierLabel: art218.tierLabel,
      };
    });
  }

  async listAbsences(ctx: Mod02Context, employeeId?: number) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const params: unknown[] = [ctx.companyId];
      let where = 'a.company_id = $1';
      if (employeeId) {
        params.push(employeeId);
        where += ` AND a.employee_id = $${params.length}`;
      }
      const res = await client.query(
        `SELECT a.*, t.code AS absence_type_code, t.name AS absence_type_name,
                t.deducts_annual_quota, e.emp_code, e.full_name
         FROM hr_employee_absences a
         JOIN hr_absence_types t ON t.absence_type_id = a.absence_type_id
         JOIN hr_employees e ON e.employee_id = a.employee_id
         WHERE ${where}
         ORDER BY a.from_date DESC, a.absence_id DESC`,
        params
      );
      return res.rows.map(normalizeHrRowDates);
    });
  }

  async listEmployeeSubentity(
    ctx: Mod02Context,
    employeeId: number,
    subentity: HrEmployeeSubentityName
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    if (subentity === 'absences') {
      return this.listAbsences(ctx, employeeId);
    }
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.EMPLOYEE.ADMIN_READ');

      if (subentity === 'education') {
        const res = await client.query(
          `SELECT ed.*, et.code AS edu_type_code, et.name AS edu_type_name
           FROM hr_employee_education ed
           JOIN hr_education_types et ON et.edu_type_id = ed.edu_type_id
           WHERE ed.company_id = $1 AND ed.employee_id = $2 ORDER BY ed.from_date DESC`,
          [ctx.companyId, employeeId]
        );
        return res.rows.map(normalizeHrRowDates);
      }
      if (subentity === 'reviews') {
        const res = await client.query(
          `SELECT rv.*, rve.full_name AS reviewer_name
           FROM hr_employee_reviews rv
           JOIN hr_employees rve ON rve.employee_id = rv.reviewer_emp_id
           WHERE rv.company_id = $1 AND rv.employee_id = $2 ORDER BY rv.review_date DESC`,
          [ctx.companyId, employeeId]
        );
        return res.rows.map(normalizeHrRowDates);
      }
      const res = await client.query(
        `SELECT * FROM hr_employee_prev_employment
         WHERE company_id = $1 AND employee_id = $2 ORDER BY from_date DESC`,
        [ctx.companyId, employeeId]
      );
      return res.rows.map(normalizeHrRowDates);
    });
  }

  async createEmployeeSubentity(
    ctx: Mod02Context,
    employeeId: number,
    subentity: HrEmployeeSubentityName,
    payload: Record<string, unknown>
  ) {
    if (subentity === 'absences') {
      return this.createAbsence(ctx, {
        employeeId,
        absenceTypeId: payload.absenceTypeId ? Number(payload.absenceTypeId) : undefined,
        absenceTypeCode: payload.absenceTypeCode ? String(payload.absenceTypeCode) : undefined,
        fromDate: String(payload.fromDate),
        toDate: String(payload.toDate),
        halfDay: Boolean(payload.halfDay),
        reason: payload.reason ? String(payload.reason) : null,
        autoApprove: Boolean(payload.autoApprove),
        allowNegativeBalance: Boolean(payload.allowNegativeBalance),
      });
    }

    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.EMPLOYEE.ADMIN_WRITE');

      if (subentity === 'education') {
        let eduTypeId = payload.eduTypeId ? Number(payload.eduTypeId) : null;
        if (!eduTypeId) {
          const etRes = await client.query(
            `SELECT edu_type_id FROM hr_education_types WHERE company_id = $1 ORDER BY edu_type_id LIMIT 1`,
            [ctx.companyId]
          );
          eduTypeId = Number(etRes.rows[0].edu_type_id);
        }
        const ins = await client.query(
          `INSERT INTO hr_employee_education (
             company_id, employee_id, edu_type_id, institution, major_subject, from_date, to_date, diploma_obtained
           ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $7::DATE, $8) RETURNING *`,
          [
            ctx.companyId,
            employeeId,
            eduTypeId,
            String(payload.institution ?? ''),
            payload.majorSubject ? String(payload.majorSubject) : null,
            String(payload.fromDate),
            payload.toDate ? String(payload.toDate) : null,
            payload.diplomaObtained ? String(payload.diplomaObtained) : null,
          ]
        );
        return normalizeHrRowDates(ins.rows[0]);
      }

      if (subentity === 'reviews') {
        const ins = await client.query(
          `INSERT INTO hr_employee_reviews (
             company_id, employee_id, review_date, reviewer_emp_id, score_num, grade_code, strengths_notes, improvement_plan
           ) VALUES ($1, $2, $3::DATE, $4, $5, $6, $7, $8) RETURNING *`,
          [
            ctx.companyId,
            employeeId,
            String(payload.reviewDate),
            Number(payload.reviewerEmpId),
            String(payload.scoreNum ?? '0'),
            payload.gradeCode ? String(payload.gradeCode) : null,
            payload.strengthsNotes ? String(payload.strengthsNotes) : null,
            payload.improvementPlan ? String(payload.improvementPlan) : null,
          ]
        );
        return normalizeHrRowDates(ins.rows[0]);
      }

      const ins = await client.query(
        `INSERT INTO hr_employee_prev_employment (
           company_id, employee_id, employer_name, position_held, from_date, to_date, remarks
         ) VALUES ($1, $2, $3, $4, $5::DATE, $6::DATE, $7) RETURNING *`,
        [
          ctx.companyId,
          employeeId,
          String(payload.employerName ?? ''),
          payload.positionHeld ? String(payload.positionHeld) : null,
          String(payload.fromDate),
          String(payload.toDate),
          payload.remarks ? String(payload.remarks) : null,
        ]
      );
      return normalizeHrRowDates(ins.rows[0]);
    });
  }

  async createOrUpdateTimesheet(ctx: Mod02Context, input: CreateTimesheetInput) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.TIMESHEET.WRITE');

      const empRes = await client.query(
        `SELECT employee_id, department_id, employee_cost_amount, employee_cost_unit,
                dim1_code, dim2_code, dim3_code, dim4_code, dim5_code
         FROM hr_employees WHERE company_id = $1 AND employee_id = $2 LIMIT 1`,
        [ctx.companyId, input.employeeId]
      );
      if (!empRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_EMPLOYEE_NOT_FOUND', `Empleado #${input.employeeId} no encontrado.`);
      }
      const emp = empRes.rows[0];

      const setRes = await client.query(
        `SELECT standard_monthly_hours, decimals_amounts FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const stdMonthlyHours = String(setRes.rows[0]?.standard_monthly_hours ?? '160');
      const amtDecimals = Number(setRes.rows[0]?.decimals_amounts ?? 2);

      const actRes = await client.query(
        `SELECT * FROM hr_timesheet_activity_types WHERE company_id = $1`,
        [ctx.companyId]
      );
      const actById = new Map<number, Record<string, unknown>>();
      const actByCode = new Map<string, Record<string, unknown>>();
      for (const a of actRes.rows) {
        actById.set(Number(a.ts_act_type_id), a);
        actByCode.set(String(a.code), a);
      }

      if (!input.lines || input.lines.length === 0) {
        throw new Mod14ApiError(400, 'HR_EMPTY_TIMESHEET', 'La hoja de horas debe contener al menos una línea.');
      }

      const existingTsId = input.tsEntry ?? null;
      if (existingTsId) {
        const curTs = await client.query(
          `SELECT status FROM hr_timesheets WHERE company_id = $1 AND ts_entry = $2 FOR UPDATE`,
          [ctx.companyId, existingTsId]
        );
        if (!curTs.rows.length) {
          throw new Mod14ApiError(404, 'HR_TIMESHEET_NOT_FOUND', `Hoja de horas #${existingTsId} no encontrada.`);
        }
        if (String(curTs.rows[0].status) !== 'DRAFT') {
          throw new Mod14ApiError(
            422,
            'HR_TIMESHEET_IMMUTABLE',
            `La hoja de horas #${existingTsId} en estado '${curTs.rows[0].status}' no puede modificarse.`
          );
        }
      }

      const payloadIntervalsByDate = new Map<string, Array<{ s: number; e: number }>>();
      const workDates = new Set<string>();
      const preparedLines: Array<{
        lineNum: number;
        workDate: string;
        startTime: string;
        endTime: string;
        breakMinutes: number;
        effectiveMinutes: number;
        billableMinutes: number;
        nonBillableMinutes: number;
        tsActTypeId: number;
        projectCode: string | null;
        serviceCallId: number | null;
        prodOrderEntry: number | null;
        bpCode: string | null;
        laborItemCode: string | null;
        hourlyCostRateLc: string;
        lineLaborCostLc: string;
        dim1Code: string | null;
        dim2Code: string | null;
        dim3Code: string | null;
        dim4Code: string | null;
        dim5Code: string | null;
        notes: string | null;
      }> = [];

      let totalWorkMin = 0;
      let totalBillMin = 0;
      let totalLaborCost = ErpDecimal.zero(amtDecimals);

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        if (l.workDate < input.dateFrom || l.workDate > input.dateTo) {
          throw new Mod14ApiError(
            422,
            'HR_TIMESHEET_DATE_OUT_OF_RANGE',
            `Fecha ${l.workDate} fuera del período [${input.dateFrom}..${input.dateTo}].`
          );
        }

        const startMin = parseTimeToMinutes(l.startTime);
        const endMin = parseTimeToMinutes(l.endTime);
        const breakMin = Number(l.breakMinutes ?? 0);
        const effectiveMin = endMin - startMin - breakMin;
        if (effectiveMin <= 0 || l.billableMinutes + l.nonBillableMinutes !== effectiveMin) {
          throw new Mod14ApiError(
            422,
            'HR_TIMESHEET_INVALID_MINUTES',
            `Minutos inválidos en línea ${i + 1}: efectivos=${effectiveMin}, facturables+noFact=${l.billableMinutes + l.nonBillableMinutes}.`
          );
        }

        const daySlots = payloadIntervalsByDate.get(l.workDate) ?? [];
        for (const slot of daySlots) {
          if (startMin < slot.e && endMin > slot.s) {
            throw new Mod14ApiError(
              409,
              'HR_TIMESHEET_TIME_OVERLAP',
              `Solapamiento horario el ${l.workDate} (${l.startTime} - ${l.endTime}).`
            );
          }
        }
        daySlots.push({ s: startMin, e: endMin });
        payloadIntervalsByDate.set(l.workDate, daySlots);
        workDates.add(l.workDate);

        const act = l.tsActTypeId
          ? actById.get(l.tsActTypeId)
          : actByCode.get(l.tsActTypeCode ?? 'CONSULTING');
        if (!act) {
          throw new Mod14ApiError(404, 'HR_ACTIVITY_TYPE_NOT_FOUND', 'Tipo de actividad Time Sheet no encontrado.');
        }

        const rateInfo = normalizeCostToHourlyRate(
          String(emp.employee_cost_amount ?? '0'),
          String(emp.employee_cost_unit ?? 'HOURLY') as EmployeeCostUnit,
          stdMonthlyHours,
          String(act.cost_multiplier ?? '1'),
          amtDecimals
        );
        const lineCost = computeLineLaborCost(effectiveMin, rateInfo.effectiveHourlyRateLc, amtDecimals);

        totalWorkMin += effectiveMin;
        totalBillMin += l.billableMinutes;
        totalLaborCost = totalLaborCost.add(ErpDecimal.from(lineCost, amtDecimals));

        preparedLines.push({
          lineNum: i + 1,
          workDate: l.workDate,
          startTime: l.startTime,
          endTime: l.endTime,
          breakMinutes: breakMin,
          effectiveMinutes: effectiveMin,
          billableMinutes: l.billableMinutes,
          nonBillableMinutes: l.nonBillableMinutes,
          tsActTypeId: Number(act.ts_act_type_id),
          projectCode: l.projectCode ?? null,
          serviceCallId: l.serviceCallId ?? null,
          prodOrderEntry: l.prodOrderEntry ?? null,
          bpCode: l.bpCode ?? null,
          laborItemCode: l.laborItemCode ?? (act.default_labor_item_code ? String(act.default_labor_item_code) : null),
          hourlyCostRateLc: rateInfo.effectiveHourlyRateLc,
          lineLaborCostLc: lineCost,
          dim1Code: l.dim1Code ?? (emp.dim1_code ? String(emp.dim1_code) : null),
          dim2Code: l.dim2Code ?? (emp.dim2_code ? String(emp.dim2_code) : null),
          dim3Code: l.dim3Code ?? (emp.dim3_code ? String(emp.dim3_code) : null),
          dim4Code: l.dim4Code ?? (emp.dim4_code ? String(emp.dim4_code) : null),
          dim5Code: l.dim5Code ?? (emp.dim5_code ? String(emp.dim5_code) : null),
          notes: l.notes ?? null,
        });
      }

      // Verificar solapamiento contra TODAS las hojas no rechazadas del empleado en las fechas afectadas
      const existingLinesRes = await client.query(
        `SELECT l.ts_entry, l.work_date, l.start_time::text AS st, l.end_time::text AS et
         FROM hr_timesheet_lines l
         JOIN hr_timesheets h ON h.ts_entry = l.ts_entry
         WHERE h.company_id = $1 AND h.employee_id = $2
           AND h.status <> 'REJECTED'
           AND ($3::bigint IS NULL OR h.ts_entry <> $3::bigint)
           AND l.work_date = ANY($4::date[])`,
        [ctx.companyId, input.employeeId, existingTsId, Array.from(workDates)]
      );

      for (const ex of existingLinesRes.rows) {
        const dIso = isoDate(ex.work_date);
        const exS = parseTimeToMinutes(String(ex.st));
        const exE = parseTimeToMinutes(String(ex.et));
        const slots = payloadIntervalsByDate.get(dIso) ?? [];
        for (const s of slots) {
          if (s.s < exE && s.e > exS) {
            throw new Mod14ApiError(
              409,
              'HR_TIMESHEET_TIME_OVERLAP',
              `Solapamiento el ${dIso} con la Hoja de Horas #${ex.ts_entry} (${String(ex.st).slice(0, 5)}-${String(ex.et).slice(0, 5)}).`
            );
          }
        }
      }

      // Advertencias si hay ausencia aprobada en alguno de los días
      const absWarnRes = await client.query(
        `SELECT from_date, to_date FROM hr_employee_absences
         WHERE company_id = $1 AND employee_id = $2 AND approval_status = 'APPROVED'
           AND EXISTS (SELECT 1 FROM unnest($3::date[]) AS d(wd) WHERE d.wd BETWEEN from_date AND to_date)`,
        [ctx.companyId, input.employeeId, Array.from(workDates)]
      );
      const warnings = absWarnRes.rows.map(
        (w) => `Empleado registra ausencia aprobada entre ${isoDate(w.from_date)} y ${isoDate(w.to_date)}.`
      );

      let tsEntry = existingTsId;
      if (!tsEntry) {
        const seriesId = input.seriesId ?? 70;
        const docNum = await nextAtomicDocNumInTx(client, {
          companyId: ctx.companyId,
          scopeKey: `hr_timesheets:series_id:${seriesId}`,
          fallbackTable: 'hr_timesheets',
          fallbackFilter: { col: 'series_id', value: seriesId },
        });
        const insTs = await client.query(
          `INSERT INTO hr_timesheets (
             company_id, series_id, doc_num, employee_id, department_id, date_from, date_to,
             status, total_work_minutes, total_billable_minutes, total_labor_cost_lc, remarks, created_by
           ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $7::DATE, 'DRAFT', $8, $9, $10, $11, $12)
           RETURNING ts_entry`,
          [
            ctx.companyId,
            seriesId,
            docNum,
            input.employeeId,
            input.departmentId ?? (emp.department_id !== null ? Number(emp.department_id) : null),
            input.dateFrom,
            input.dateTo,
            totalWorkMin,
            totalBillMin,
            totalLaborCost.toFixed(amtDecimals),
            input.remarks ?? null,
            ctx.userId,
          ]
        );
        tsEntry = Number(insTs.rows[0].ts_entry);
      } else {
        await client.query(
          `UPDATE hr_timesheets SET
             date_from = $3::DATE, date_to = $4::DATE, total_work_minutes = $5,
             total_billable_minutes = $6, total_labor_cost_lc = $7, remarks = $8,
             updated_at = NOW(), updated_by = $9, version = version + 1
           WHERE company_id = $1 AND ts_entry = $2`,
          [
            ctx.companyId,
            tsEntry,
            input.dateFrom,
            input.dateTo,
            totalWorkMin,
            totalBillMin,
            totalLaborCost.toFixed(amtDecimals),
            input.remarks ?? null,
            ctx.userId,
          ]
        );
        await client.query(
          `DELETE FROM hr_timesheet_lines WHERE company_id = $1 AND ts_entry = $2`,
          [ctx.companyId, tsEntry]
        );
      }

      for (const pl of preparedLines) {
        await client.query(
          `INSERT INTO hr_timesheet_lines (
             ts_entry, line_num, company_id, work_date, start_time, end_time, break_minutes,
             effective_minutes, billable_minutes, non_billable_minutes, ts_act_type_id,
             project_code, service_call_id, prod_order_entry, bp_code, labor_item_code,
             hourly_cost_rate_lc, line_labor_cost_lc, dim1_code, dim2_code, dim3_code,
             dim4_code, dim5_code, notes
           ) VALUES (
             $1, $2, $3, $4::DATE, $5::TIME, $6::TIME, $7,
             $8, $9, $10, $11,
             $12, $13, $14, $15, $16,
             $17, $18, $19, $20, $21,
             $22, $23, $24
           )`,
          [
            tsEntry,
            pl.lineNum,
            ctx.companyId,
            pl.workDate,
            pl.startTime,
            pl.endTime,
            pl.breakMinutes,
            pl.effectiveMinutes,
            pl.billableMinutes,
            pl.nonBillableMinutes,
            pl.tsActTypeId,
            pl.projectCode,
            pl.serviceCallId,
            pl.prodOrderEntry,
            pl.bpCode,
            pl.laborItemCode,
            pl.hourlyCostRateLc,
            pl.lineLaborCostLc,
            pl.dim1Code,
            pl.dim2Code,
            pl.dim3Code,
            pl.dim4Code,
            pl.dim5Code,
            pl.notes,
          ]
        );
      }

      const full = await this.getTimesheetByIdInTx(client, ctx.companyId, tsEntry!);
      return { timesheet: full, warnings };
    });
  }

  private async getTimesheetByIdInTx(client: PoolClient, companyId: number, tsEntry: number) {
    const hRes = await client.query(
      `SELECT h.*, e.emp_code, e.full_name, d.name AS department_name
       FROM hr_timesheets h
       JOIN hr_employees e ON e.employee_id = h.employee_id
       LEFT JOIN adm_departments d ON d.department_id = h.department_id
       WHERE h.company_id = $1 AND h.ts_entry = $2 LIMIT 1`,
      [companyId, tsEntry]
    );
    if (!hRes.rows.length) {
      throw new Mod14ApiError(404, 'HR_TIMESHEET_NOT_FOUND', `Hoja de horas #${tsEntry} no encontrada.`);
    }
    const lRes = await client.query(
      `SELECT l.*, a.code AS activity_code, a.name AS activity_name
       FROM hr_timesheet_lines l
       JOIN hr_timesheet_activity_types a ON a.ts_act_type_id = l.ts_act_type_id
       WHERE l.company_id = $1 AND l.ts_entry = $2
       ORDER BY l.line_num ASC`,
      [companyId, tsEntry]
    );
    return {
      ...normalizeHrRowDates(hRes.rows[0]),
      lines: lRes.rows.map(normalizeHrRowDates),
    };
  }

  async listTimesheets(ctx: Mod02Context, employeeId?: number) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const params: unknown[] = [ctx.companyId];
      let where = 'h.company_id = $1';
      if (employeeId) {
        params.push(employeeId);
        where += ` AND h.employee_id = $${params.length}`;
      }
      const headers = await client.query(
        `SELECT h.*, e.emp_code, e.full_name, d.name AS department_name
         FROM hr_timesheets h
         JOIN hr_employees e ON e.employee_id = h.employee_id
         LEFT JOIN adm_departments d ON d.department_id = h.department_id
         WHERE ${where}
         ORDER BY h.ts_entry DESC`,
        params
      );
      if (headers.rows.length === 0) return [];
      const ids = headers.rows.map((h) => Number(h.ts_entry));
      const lines = await client.query(
        `SELECT l.*, a.code AS activity_code, a.name AS activity_name
         FROM hr_timesheet_lines l
         JOIN hr_timesheet_activity_types a ON a.ts_act_type_id = l.ts_act_type_id
         WHERE l.company_id = $1 AND l.ts_entry = ANY($2::bigint[])
         ORDER BY l.ts_entry, l.line_num`,
        [ctx.companyId, ids]
      );
      const linesByTs = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lines.rows) {
        const tid = Number(l.ts_entry);
        const list = linesByTs.get(tid) ?? [];
        list.push(normalizeHrRowDates(l));
        linesByTs.set(tid, list);
      }
      return headers.rows.map((h) => ({
        ...normalizeHrRowDates(h),
        lines: linesByTs.get(Number(h.ts_entry)) ?? [],
      }));
    });
  }

  async transitionTimesheet(
    ctx: Mod02Context,
    tsEntry: number,
    action: 'submit' | 'approve' | 'reject',
    opts?: { approverEmpId?: number | null; rejectionReason?: string | null }
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      if (action === 'submit') this.assertPermission(caps, 'HR.TIMESHEET.WRITE');
      else this.assertPermission(caps, 'HR.TIMESHEET.APPROVE');

      const tsRes = await client.query(
        `SELECT * FROM hr_timesheets WHERE company_id = $1 AND ts_entry = $2 FOR UPDATE`,
        [ctx.companyId, tsEntry]
      );
      if (!tsRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_TIMESHEET_NOT_FOUND', `Hoja de horas #${tsEntry} no encontrada.`);
      }
      const currentStatus = String(tsRes.rows[0].status) as TimesheetStatus;

      if (action === 'submit') {
        if (currentStatus !== 'DRAFT') {
          throw new Mod14ApiError(422, 'HR_TIMESHEET_INVALID_STATE', `No se puede enviar desde estado '${currentStatus}'.`);
        }
        await client.query(
          `UPDATE hr_timesheets SET status = 'SUBMITTED', updated_at = NOW(), version = version + 1
           WHERE company_id = $1 AND ts_entry = $2`,
          [ctx.companyId, tsEntry]
        );
      } else if (action === 'approve') {
        if (currentStatus !== 'DRAFT' && currentStatus !== 'SUBMITTED') {
          throw new Mod14ApiError(422, 'HR_TIMESHEET_INVALID_STATE', `No se puede aprobar desde estado '${currentStatus}'.`);
        }
        await client.query(
          `UPDATE hr_timesheets
           SET status = 'APPROVED', approved_by_emp_id = $3, approved_at = NOW(),
               updated_at = NOW(), version = version + 1
           WHERE company_id = $1 AND ts_entry = $2`,
          [ctx.companyId, tsEntry, opts?.approverEmpId ?? null]
        );
      } else {
        if (currentStatus !== 'DRAFT' && currentStatus !== 'SUBMITTED') {
          throw new Mod14ApiError(422, 'HR_TIMESHEET_INVALID_STATE', `No se puede rechazar desde estado '${currentStatus}'.`);
        }
        await client.query(
          `UPDATE hr_timesheets
           SET status = 'REJECTED', rejection_reason = $3, updated_at = NOW(), version = version + 1
           WHERE company_id = $1 AND ts_entry = $2`,
          [ctx.companyId, tsEntry, opts?.rejectionReason ?? 'Rechazado por supervisor']
        );
      }

      return this.getTimesheetByIdInTx(client, ctx.companyId, tsEntry);
    });
  }

  async billTimeSheetsToInvoice(
    ctx: Mod02Context,
    input?: {
      tsEntry?: number;
      bpCode?: string;
      employeeId?: number;
      postingDate?: string;
      hourlyBillingFallbackRateLc?: string | number;
    }
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.TIMESHEET.BILL');

      const params: unknown[] = [ctx.companyId];
      const conds = [
        `h.company_id = $1`,
        `h.status = 'APPROVED'`,
        `l.is_billed_to_customer = FALSE`,
        `l.billable_minutes > 0`,
      ];
      if (input?.tsEntry) {
        params.push(input.tsEntry);
        conds.push(`l.ts_entry = $${params.length}`);
      }
      if (input?.bpCode) {
        params.push(input.bpCode);
        conds.push(`l.bp_code = $${params.length}`);
      }
      if (input?.employeeId) {
        params.push(input.employeeId);
        conds.push(`h.employee_id = $${params.length}`);
      }

      // Bloqueo FOR UPDATE sobre líneas elegibles para evitar doble facturación concurrente
      const linesRes = await client.query(
        `SELECT l.*, h.employee_id, h.doc_num
         FROM hr_timesheet_lines l
         JOIN hr_timesheets h ON h.ts_entry = l.ts_entry
         WHERE ${conds.join(' AND ')}
         ORDER BY l.bp_code NULLS LAST, l.ts_entry, l.line_num
         FOR UPDATE OF l`,
        params
      );

      if (linesRes.rows.length === 0) {
        return {
          createdInvoices: [],
          billedLinesCount: 0,
          totalBilledHours: '0.0000',
        };
      }

      const settingsRes = await client.query(
        `SELECT local_currency, system_currency, decimals_amounts FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const localCurrency = String(settingsRes.rows[0]?.local_currency ?? 'PYG').trim();
      const sysCurrency = String(settingsRes.rows[0]?.system_currency ?? 'USD').trim();
      const dec = Number(settingsRes.rows[0]?.decimals_amounts ?? 2);
      const postDate = input?.postingDate ?? new Date().toISOString().slice(0, 10);
      let scRate = ErpDecimal.from('7550', 8);
      if (sysCurrency === localCurrency) {
        scRate = ErpDecimal.from('1', 8);
      } else {
        try {
          scRate = await lookupExchangeRateInTx(client, ctx.companyId, sysCurrency, postDate, localCurrency);
        } catch {
          // Fallback controlado solo si no existe cotización cargada para la fecha
        }
      }

      const byBp = new Map<string, Array<Record<string, unknown>>>();
      for (const r of linesRes.rows) {
        const bpKey = String(r.bp_code ?? '').trim();
        if (!bpKey) continue;
        const arr = byBp.get(bpKey) ?? [];
        arr.push(r);
        byBp.set(bpKey, arr);
      }
      if (byBp.size === 0) {
        throw new Mod14ApiError(
          422,
          'HR_TIMESHEET_NO_BP',
          'Las líneas facturables seleccionadas no tienen Socio de Negocio (bpCode) asignado.'
        );
      }

      const createdInvoices: Array<{
        invoiceId: number;
        invoiceNumber: string;
        bpCode: string;
        totalHours: string;
        totalLc: string;
        journalTransId: number | null;
      }> = [];
      let totalBilledMinutes = 0;
      let totalBilledLines = 0;

      for (const [bpCode, rows] of Array.from(byBp.entries())) {
        const bpRes = await client.query(
          `SELECT bp_id, bp_code, bp_name, tax_id FROM bp_master WHERE company_id = $1 AND bp_code = $2 LIMIT 1`,
          [ctx.companyId, bpCode]
        );
        if (!bpRes.rows.length) {
          throw new Mod14ApiError(
            404,
            'HR_BP_NOT_FOUND',
            `Socio de Negocio '${bpCode}' no encontrado para facturar horas.`
          );
        }
        const bp = bpRes.rows[0];

        const invLines: Array<{
          itemId: number | null;
          itemCode: string;
          description: string;
          qtyHours: ErpDecimal;
          unitPrice: ErpDecimal;
          taxCode: string;
          taxPct: ErpDecimal;
          lineSub: ErpDecimal;
          lineTax: ErpDecimal;
        }> = [];
        let subtotalLc = ErpDecimal.zero(dec);
        let taxLc = ErpDecimal.zero(dec);
        let bpMinutes = 0;

        for (const r of rows) {
          const billMin = Number(r.billable_minutes);
          bpMinutes += billMin;
          totalBilledMinutes += billMin;
          const qtyHours = ErpDecimal.from(String(billMin), 6).div(
            ErpDecimal.from('60', 6),
            4,
            'HALF_UP'
          );

          const itemCode = r.labor_item_code ? String(r.labor_item_code) : 'SRV-MANO-OBRA-HR';
          let itemId: number | null = null;
          let itemName = `Servicios profesionales (${itemCode})`;
          let itemPrice = ErpDecimal.from(
            String(input?.hourlyBillingFallbackRateLc ?? r.hourly_cost_rate_lc ?? '150'),
            dec
          ).mul(ErpDecimal.from('1.5', 4), dec, 'HALF_UP');
          let itemTaxCode = 'IVA10';
          let itemTaxPct = ErpDecimal.from('10', 4);

          const hasInvItemsRes = await client.query(
            `SELECT to_regclass('public.inv_items') IS NOT NULL AS has_tbl`
          );
          if (hasInvItemsRes.rows[0]?.has_tbl) {
            await client.query('SAVEPOINT sp_bill_inv_item');
            try {
              const realItemRes = await client.query(
                `SELECT i.item_id, i.item_name, i.default_tax_code,
                        COALESCE((
                          SELECT p.price FROM prc_item_prices p
                          JOIN prc_price_lists pl ON pl.price_list_id = p.price_list_id AND pl.company_id = p.company_id
                          WHERE p.company_id = i.company_id AND p.item_id = i.item_id AND p.uom_id = i.sales_uom_id AND pl.is_active = TRUE
                          ORDER BY pl.list_num ASC LIMIT 1
                        ), 0) AS list_price
                 FROM inv_items i
                 WHERE i.company_id = $1 AND i.item_code = $2
                 LIMIT 1`,
                [ctx.companyId, itemCode]
              );
              await client.query('RELEASE SAVEPOINT sp_bill_inv_item');

              if (realItemRes.rows.length > 0) {
                const ri = realItemRes.rows[0];
                itemId = Number(ri.item_id);
                itemName = String(ri.item_name ?? itemName);
                itemTaxCode = String(ri.default_tax_code ?? 'IVA10').toUpperCase();
                itemTaxPct =
                  itemTaxCode === 'IVA5'
                    ? ErpDecimal.from('5', 4)
                    : itemTaxCode === 'EXENTA' || itemTaxCode === 'EXENTO'
                      ? ErpDecimal.zero(4)
                      : ErpDecimal.from('10', 4);
                if (Number(ri.list_price || 0) > 0) {
                  itemPrice = ErpDecimal.from(String(ri.list_price), dec);
                }
              }
            } catch {
              await client.query('ROLLBACK TO SAVEPOINT sp_bill_inv_item');
              await client.query('RELEASE SAVEPOINT sp_bill_inv_item');
            }
          }

          if (itemId === null) {
            const hasDemoItemsRes = await client.query(
              `SELECT to_regclass('public.demo_items') IS NOT NULL AS has_tbl`
            );
            if (hasDemoItemsRes.rows[0]?.has_tbl) {
              await client.query('SAVEPOINT sp_bill_demo_item');
              try {
                const demoItemRes = await client.query(
                  `SELECT item_code, name, unit_price_pyg, tax_rate_pct
                   FROM demo_items WHERE company_id = $1 AND item_code = $2 LIMIT 1`,
                  [ctx.companyId, itemCode]
                );
                await client.query('RELEASE SAVEPOINT sp_bill_demo_item');
                const demoRow = demoItemRes.rows[0];
                if (demoRow) {
                  itemName = String(demoRow.name ?? itemName);
                  if (Number(demoRow.unit_price_pyg || 0) > 0) {
                    itemPrice = ErpDecimal.from(String(demoRow.unit_price_pyg), dec);
                  }
                  const pctVal = Number(demoRow.tax_rate_pct ?? 10);
                  itemTaxPct = ErpDecimal.from(String(pctVal), 4);
                  itemTaxCode = pctVal === 5 ? 'IVA5' : pctVal === 0 ? 'EXENTA' : 'IVA10';
                }
              } catch {
                await client.query('ROLLBACK TO SAVEPOINT sp_bill_demo_item');
                await client.query('RELEASE SAVEPOINT sp_bill_demo_item');
              }
            }
          }

          const lineSub = qtyHours.mul(itemPrice, dec, 'HALF_UP');
          const lineTax = lineSub.mul(
            itemTaxPct.div(ErpDecimal.from('100', 4), 6, 'HALF_UP'),
            dec,
            'HALF_UP'
          );

          subtotalLc = subtotalLc.add(lineSub);
          taxLc = taxLc.add(lineTax);

          invLines.push({
            itemId,
            itemCode,
            description: itemName,
            qtyHours,
            unitPrice: itemPrice,
            taxCode: itemTaxCode,
            taxPct: itemTaxPct,
            lineSub,
            lineTax,
          });
        }

        const totalLc = subtotalLc.add(taxLc);
        const totalSc = totalLc.div(scRate, 2, 'HALF_UP');
        const nextDocNum = await nextAtomicDocNumInTx(client, {
          companyId: ctx.companyId,
          scopeKey: 'sls_invoices',
          fallbackTable: 'sls_invoices',
        });
        const invNum = `TS-FAC-${String(nextDocNum).padStart(6, '0')}`;

        const invIns = await client.query(
          `INSERT INTO sls_invoices (
             company_id, series_id, doc_num, doc_type, doc_status, cancel_status,
             bp_id, bp_code, bp_name, bp_tax_id,
             posting_date, due_date, tax_date,
             currency_code, exchange_rate,
             subtotal_doc, tax_total_doc, doc_total_doc, doc_total_lc, doc_total_sc,
             open_amount_lc, gross_profit_total_lc, remarks, created_by
           ) VALUES (
             $1, 13, $2, 'SERVICE', 'OPEN', 'NONE',
             $3, $4, $5, $6,
             $7::DATE, $7::DATE, $7::DATE,
             $8, 1,
             $9, $10, $11, $11, $12,
             $11, $9, $13, $14
           ) RETURNING doc_entry`,
          [
            ctx.companyId,
            nextDocNum,
            Number(bp.bp_id),
            String(bp.bp_code),
            String(bp.bp_name),
            bp.tax_id ? String(bp.tax_id) : null,
            postDate,
            localCurrency,
            subtotalLc.toFixed(dec),
            taxLc.toFixed(dec),
            totalLc.toFixed(dec),
            totalSc.toFixed(2),
            `Facturación de Time Sheets ${invNum} (${invLines.length} líneas)`,
            ctx.userId,
          ]
        );
        const invoiceId = Number(invIns.rows[0].doc_entry);

        for (let li = 0; li < invLines.length; li += 1) {
          const ln = invLines[li];
          await client.query(
            `INSERT INTO sls_invoice_lines (
               doc_entry, line_num, company_id, line_status,
               item_id, item_code, description, account_code,
               quantity, open_quantity, uom_code, unit_price,
               tax_code, tax_rate_pct, line_total_doc, line_total_lc,
               tax_amount_doc, tax_amount_lc, gross_profit_lc
             ) VALUES (
               $1, $2, $3, 'OPEN',
               $4, $5, $6, '4.1.01.001',
               $7, $7, 'HR', $8,
               $9, $10, $11, $11,
               $12, $12, $11
             )`,
            [
              invoiceId,
              li,
              ctx.companyId,
              ln.itemId,
              ln.itemCode,
              ln.description.slice(0, 255),
              ln.qtyHours.toFixed(4),
              ln.unitPrice.toFixed(dec),
              ln.taxCode,
              ln.taxPct.toFixed(2),
              ln.lineSub.toFixed(dec),
              ln.lineTax.toFixed(dec),
            ]
          );
        }

        let journalTransId: number | null = null;
        if (totalLc.gt(0)) {
          const perChk = await client.query(
            `SELECT 1 FROM adm_posting_periods
             WHERE company_id = $1 AND $2::DATE BETWEEN posting_date_from AND posting_date_to
               AND period_status = 'UNLOCKED' LIMIT 1`,
            [ctx.companyId, postDate]
          );
          const coaChk = await client.query(
            `SELECT account_code FROM fin_chart_of_accounts
             WHERE company_id = $1 AND account_code IN ('1.1.02.001', '4.1.01.001', '2.1.05.001', '2.1.05.002')`,
            [ctx.companyId]
          );
          const accts = new Set(coaChk.rows.map((a) => String(a.account_code)));
          if (perChk.rows.length > 0 && accts.has('1.1.02.001') && accts.has('4.1.01.001')) {
            const hasVat10Acct = accts.has('2.1.05.001');
            const hasVat5Acct = accts.has('2.1.05.002');
            const hasAnyVatAcct = hasVat10Acct || hasVat5Acct;
            let vat10Lc = ErpDecimal.zero(dec);
            let vat5Lc = ErpDecimal.zero(dec);
            for (const il of invLines) {
              if (!il.lineTax.gt(0)) continue;
              if (il.taxCode === 'IVA5' && hasVat5Acct) {
                vat5Lc = vat5Lc.add(il.lineTax);
              } else {
                vat10Lc = vat10Lc.add(il.lineTax);
              }
            }
            const jeLines: JournalEntryLineInput[] = [
              {
                accountCode: '1.1.02.001',
                bpId: Number(bp.bp_id),
                debitLC: totalLc.toFixed(dec),
                creditLC: '0',
                debitSC: totalSc.toFixed(2),
                creditSC: '0',
                lineMemo: `CxC Facturación horas ${bp.bp_code}`,
              },
              {
                accountCode: '4.1.01.001',
                debitLC: '0',
                creditLC: (hasAnyVatAcct ? subtotalLc : totalLc).toFixed(dec),
                debitSC: '0',
                creditSC: (hasAnyVatAcct
                  ? subtotalLc.div(scRate, 2, 'HALF_UP')
                  : totalSc
                ).toFixed(2),
                lineMemo: 'Ingresos por horas facturables aprobadas',
              },
            ];
            if (hasAnyVatAcct && taxLc.gt(0)) {
              if (vat10Lc.gt(0)) {
                const vat10TargetAcct = hasVat10Acct ? '2.1.05.001' : '2.1.05.002';
                const vat10Sc = vat10Lc.div(scRate, 2, 'HALF_UP');
                jeLines.push({
                  accountCode: vat10TargetAcct,
                  debitLC: '0',
                  creditLC: vat10Lc.toFixed(dec),
                  debitSC: '0',
                  creditSC: vat10Sc.toFixed(2),
                  lineMemo: 'IVA Débito Fiscal 10% facturación Time Sheets',
                });
              }
              if (vat5Lc.gt(0)) {
                const vat5Sc = vat5Lc.div(scRate, 2, 'HALF_UP');
                jeLines.push({
                  accountCode: '2.1.05.002',
                  debitLC: '0',
                  creditLC: vat5Lc.toFixed(dec),
                  debitSC: '0',
                  creditSC: vat5Sc.toFixed(2),
                  lineMemo: 'IVA Débito Fiscal 5% facturación Time Sheets',
                });
              }
            }
            const je = await this.finance.postJournalEntryInTx(
              client,
              ctx,
              {
                transType: 13,
                postingDate: postDate,
                dueDate: postDate,
                taxDate: postDate,
                memo: `Factura Horas Time Sheets ${invNum}`,
                ref1: invNum,
                lines: jeLines,
              },
              { bypassBudgetCheck: true, sourceObjType: 13, sourceDocEntry: invoiceId }
            );
            journalTransId = je.transId;
            await client.query(
              `UPDATE sls_invoices SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
              [ctx.companyId, invoiceId, journalTransId]
            );
          }
        }

        for (const r of rows) {
          await client.query(
            `UPDATE hr_timesheet_lines
             SET is_billed_to_customer = TRUE, billed_invoice_entry = $4
             WHERE company_id = $1 AND ts_entry = $2 AND line_num = $3`,
            [ctx.companyId, Number(r.ts_entry), Number(r.line_num), invoiceId]
          );
          totalBilledLines += 1;
        }

        createdInvoices.push({
          invoiceId,
          invoiceNumber: invNum,
          bpCode,
          totalHours: ErpDecimal.from(String(bpMinutes), 6)
            .div(ErpDecimal.from('60', 6), 4, 'HALF_UP')
            .toFixed(4),
          totalLc: totalLc.toFixed(dec),
          journalTransId,
        });
      }

      return {
        createdInvoices,
        billedLinesCount: totalBilledLines,
        totalBilledHours: ErpDecimal.from(String(totalBilledMinutes), 6)
          .div(ErpDecimal.from('60', 6), 4, 'HALF_UP')
          .toFixed(4),
      };
    });
  }

  async resetBilledTimesheetLinesOnInvoiceCancel(ctx: Mod02Context, invoiceId: number) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const upd = await client.query(
        `UPDATE hr_timesheet_lines
         SET is_billed_to_customer = FALSE, billed_invoice_entry = NULL
         WHERE company_id = $1 AND billed_invoice_entry = $2
         RETURNING ts_entry, line_num`,
        [ctx.companyId, invoiceId]
      );
      return { resetCount: upd.rows.length };
    });
  }

  async createOrUpdatePayrollBatch(ctx: Mod02Context, input: CreatePayrollBatchInput) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.PAYROLL.MANAGE');
      return this.upsertPayrollBatchInTx(client, ctx, input);
    });
  }

  private async upsertPayrollBatchInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: CreatePayrollBatchInput
  ) {

      if (!input.lines || input.lines.length === 0) {
        throw new Mod14ApiError(400, 'HR_EMPTY_PAYROLL_BATCH', 'El lote de nómina requiere líneas.');
      }

      let periodId = input.periodId ?? null;
      if (!periodId) {
        const pRes = await client.query(
          `SELECT period_id FROM adm_posting_periods
           WHERE company_id = $1 AND $2::DATE BETWEEN posting_date_from AND posting_date_to
           LIMIT 1`,
          [ctx.companyId, input.postingDate]
        );
        periodId = pRes.rows.length ? Number(pRes.rows[0].period_id) : 1;
      }

      const settingsRes = await client.query(
        `SELECT local_currency, system_currency, decimals_amounts FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const dec = Number(settingsRes.rows[0]?.decimals_amounts ?? 2);
      const localCur = String(settingsRes.rows[0]?.local_currency ?? 'PYG').trim();

      let totalGross = ErpDecimal.zero(dec);
      let totalEmpContrib = ErpDecimal.zero(dec);
      let totalDed = ErpDecimal.zero(dec);
      let totalNet = ErpDecimal.zero(dec);

      for (const l of input.lines) {
        const amt = ErpDecimal.from(String(l.amountLc), dec);
        if (l.conceptType === 'EARNING') totalGross = totalGross.add(amt);
        else if (l.conceptType === 'EMPLOYER_CONTRIB') totalEmpContrib = totalEmpContrib.add(amt);
        else if (l.conceptType === 'DEDUCTION') totalDed = totalDed.add(amt);
        else if (l.conceptType === 'NET_PAYABLE') totalNet = totalNet.add(amt);
      }

      const existing = await client.query(
        `SELECT payroll_batch_id, status FROM hr_payroll_batches
         WHERE company_id = $1 AND batch_code = $2 FOR UPDATE`,
        [ctx.companyId, input.batchCode]
      );

      let batchId: number;
      if (existing.rows.length) {
        const st = String(existing.rows[0].status);
        if (st === 'POSTED' || st === 'PAID') {
          throw new Mod14ApiError(
            422,
            'HR_PAYROLL_IMMUTABLE',
            `El lote '${input.batchCode}' ya fue contabilizado (${st}).`
          );
        }
        batchId = Number(existing.rows[0].payroll_batch_id);
        await client.query(
          `UPDATE hr_payroll_batches SET
             period_id = $3, payroll_type = $4, pay_period_from = $5::DATE,
             pay_period_to = $6::DATE, posting_date = $7::DATE, currency_code = $8,
             total_gross_lc = $9, total_employer_contrib_lc = $10,
             total_deductions_lc = $11, total_net_payable_lc = $12,
             is_confidential_posting = $13, external_source_ref = $14,
             status = 'DRAFT', version = version + 1
           WHERE company_id = $1 AND payroll_batch_id = $2`,
          [
            ctx.companyId,
            batchId,
            periodId,
            input.payrollType ?? 'REGULAR',
            input.payPeriodFrom,
            input.payPeriodTo,
            input.postingDate,
            input.currencyCode ?? localCur,
            totalGross.toFixed(dec),
            totalEmpContrib.toFixed(dec),
            totalDed.toFixed(dec),
            totalNet.toFixed(dec),
            input.isConfidentialPosting ?? true,
            input.externalSourceRef ?? null,
          ]
        );
        await client.query(
          `DELETE FROM hr_payroll_batch_lines WHERE company_id = $1 AND payroll_batch_id = $2`,
          [ctx.companyId, batchId]
        );
      } else {
        const ins = await client.query(
          `INSERT INTO hr_payroll_batches (
             company_id, period_id, batch_code, payroll_type, pay_period_from, pay_period_to,
             posting_date, currency_code, total_gross_lc, total_employer_contrib_lc,
             total_deductions_lc, total_net_payable_lc, status, is_confidential_posting,
             external_source_ref, imported_by
           ) VALUES (
             $1, $2, $3, $4, $5::DATE, $6::DATE, $7::DATE, $8,
             $9, $10, $11, $12, 'DRAFT', $13, $14, $15
           ) RETURNING payroll_batch_id`,
          [
            ctx.companyId,
            periodId,
            input.batchCode,
            input.payrollType ?? 'REGULAR',
            input.payPeriodFrom,
            input.payPeriodTo,
            input.postingDate,
            input.currencyCode ?? localCur,
            totalGross.toFixed(dec),
            totalEmpContrib.toFixed(dec),
            totalDed.toFixed(dec),
            totalNet.toFixed(dec),
            input.isConfidentialPosting ?? true,
            input.externalSourceRef ?? null,
            ctx.userId,
          ]
        );
        batchId = Number(ins.rows[0].payroll_batch_id);
      }

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        await client.query(
          `INSERT INTO hr_payroll_batch_lines (
             payroll_batch_id, line_num, company_id, employee_id, concept_code, concept_name,
             concept_type, gl_account_code, contra_gl_account_code, amount_lc, amount_sc,
             dim1_code, dim2_code, dim3_code, dim4_code, dim5_code, project_code, branch_id
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
             $12, $13, $14, $15, $16, $17, $18
           )`,
          [
            batchId,
            i + 1,
            ctx.companyId,
            l.employeeId,
            l.conceptCode,
            l.conceptName,
            l.conceptType,
            l.glAccountCode,
            l.contraGlAccountCode ?? null,
            ErpDecimal.from(String(l.amountLc), dec).toFixed(dec),
            l.amountSc !== undefined ? ErpDecimal.from(String(l.amountSc), 2).toFixed(2) : '0',
            l.dim1Code ?? null,
            l.dim2Code ?? null,
            l.dim3Code ?? null,
            l.dim4Code ?? null,
            l.dim5Code ?? null,
            l.projectCode ?? null,
            l.branchId ?? null,
          ]
        );
      }

      return this.getPayrollBatchByIdInTx(client, ctx.companyId, batchId);
  }

  private async getPayrollBatchByIdInTx(client: PoolClient, companyId: number, batchId: number) {
    const hRes = await client.query(
      `SELECT * FROM hr_payroll_batches WHERE company_id = $1 AND payroll_batch_id = $2 LIMIT 1`,
      [companyId, batchId]
    );
    if (!hRes.rows.length) {
      throw new Mod14ApiError(404, 'HR_PAYROLL_BATCH_NOT_FOUND', `Lote nómina #${batchId} no encontrado.`);
    }
    const lRes = await client.query(
      `SELECT l.*, e.emp_code, e.full_name
       FROM hr_payroll_batch_lines l
       JOIN hr_employees e ON e.employee_id = l.employee_id
       WHERE l.company_id = $1 AND l.payroll_batch_id = $2
       ORDER BY l.line_num`,
      [companyId, batchId]
    );
    const sRes = await client.query(
      `SELECT s.*, e.emp_code, e.full_name
       FROM hr_py_payroll_slips s
       JOIN hr_employees e ON e.employee_id = s.employee_id
       WHERE s.company_id = $1 AND s.payroll_batch_id = $2
       ORDER BY e.emp_code`,
      [companyId, batchId]
    );
    return {
      ...normalizeHrRowDates(hRes.rows[0]),
      lines: lRes.rows,
      pySlips: sRes.rows.map((s) => this.mapPySlipRow(s)),
    };
  }

  private mapPySlipRow(s: Record<string, unknown>): PyPayrollSlipDto {
    return {
      slipId: Number(s.slip_id),
      employeeId: Number(s.employee_id),
      empCode: String(s.emp_code ?? ''),
      fullName: String(s.full_name ?? ''),
      periodYyyymm: String(s.period_yyyymm),
      payrollType: String(s.payroll_type) as 'REGULAR' | 'BONUS_AGUINALDO',
      salaryUnit: String(s.salary_unit) as 'MONTHLY' | 'DAILY',
      shiftType: String(s.shift_type) as WorkShiftType,
      workedDays: Number(s.worked_days),
      baseSalaryPyg: Number(s.base_salary_pyg),
      nightSurchargePyg: Number(s.night_surcharge_pyg),
      overtime50Hours: Number(s.overtime_50_hours),
      overtime50Pyg: Number(s.overtime_50_pyg),
      overtime100Hours: Number(s.overtime_100_hours),
      overtime100Pyg: Number(s.overtime_100_pyg),
      commissionsPyg: Number(s.commissions_pyg),
      familyBonusPyg: Number(s.family_bonus_pyg),
      ipsTaxableBasePyg: Number(s.ips_taxable_base_pyg),
      ipsEmployee9Pyg: Number(s.ips_employee_9_pyg),
      ipsEmployer165Pyg: Number(s.ips_employer_165_pyg),
      aguinaldoProvisionPyg: Number(s.aguinaldo_provision_pyg),
      otherDeductionsPyg: Number(s.other_deductions_pyg),
      totalEarningsPyg: Number(s.total_earnings_pyg),
      totalDeductionsPyg: Number(s.total_deductions_pyg),
      netPayablePyg: Number(s.net_payable_pyg),
      ipsMovementCode: String(s.ips_movement_code ?? '0'),
      warnings: Array.isArray(s.warnings_json) ? (s.warnings_json as string[]) : [],
    };
  }

  async listPayrollBatches(ctx: Mod02Context) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      if (!hasHrPerm(caps, 'HR.PAYROLL.MANAGE') && !hasHrPerm(caps, 'HR.PAYROLL.POST')) {
        this.assertPermission(caps, 'HR.PAYROLL.MANAGE');
      }
      const bRes = await client.query(
        `SELECT * FROM hr_payroll_batches WHERE company_id = $1 ORDER BY payroll_batch_id DESC`,
        [ctx.companyId]
      );
      if (bRes.rows.length === 0) return [];
      const ids = bRes.rows.map((b) => Number(b.payroll_batch_id));
      const lRes = await client.query(
        `SELECT l.*, e.emp_code, e.full_name
         FROM hr_payroll_batch_lines l
         JOIN hr_employees e ON e.employee_id = l.employee_id
         WHERE l.company_id = $1 AND l.payroll_batch_id = ANY($2::bigint[])
         ORDER BY l.payroll_batch_id, l.line_num`,
        [ctx.companyId, ids]
      );
      const sRes = await client.query(
        `SELECT s.*, e.emp_code, e.full_name
         FROM hr_py_payroll_slips s
         JOIN hr_employees e ON e.employee_id = s.employee_id
         WHERE s.company_id = $1 AND s.payroll_batch_id = ANY($2::bigint[])
         ORDER BY s.payroll_batch_id, e.emp_code`,
        [ctx.companyId, ids]
      );
      const linesByBatch = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lRes.rows) {
        const bid = Number(l.payroll_batch_id);
        const list = linesByBatch.get(bid) ?? [];
        list.push(l);
        linesByBatch.set(bid, list);
      }
      const slipsByBatch = new Map<number, PyPayrollSlipDto[]>();
      for (const s of sRes.rows) {
        const bid = Number(s.payroll_batch_id);
        const list = slipsByBatch.get(bid) ?? [];
        list.push(this.mapPySlipRow(s));
        slipsByBatch.set(bid, list);
      }
      return bRes.rows.map((b) => ({
        ...normalizeHrRowDates(b),
        lines: linesByBatch.get(Number(b.payroll_batch_id)) ?? [],
        pySlips: slipsByBatch.get(Number(b.payroll_batch_id)) ?? [],
      }));
    });
  }

  async postPayrollBatch(ctx: Mod02Context, batchId: number) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.PAYROLL.POST');

      const bRes = await client.query(
        `SELECT * FROM hr_payroll_batches WHERE company_id = $1 AND payroll_batch_id = $2 FOR UPDATE`,
        [ctx.companyId, batchId]
      );
      if (!bRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_PAYROLL_BATCH_NOT_FOUND', `Lote nómina #${batchId} no encontrado.`);
      }
      const batch = bRes.rows[0];
      if (String(batch.status) === 'POSTED' || String(batch.status) === 'PAID') {
        throw new Mod14ApiError(422, 'HR_PAYROLL_ALREADY_POSTED', `Lote '${batch.batch_code}' ya contabilizado.`);
      }

      const lRes = await client.query(
        `SELECT l.*, e.dim1_code AS emp_dim1, e.dim2_code AS emp_dim2,
                e.dim3_code AS emp_dim3, e.dim4_code AS emp_dim4, e.dim5_code AS emp_dim5
         FROM hr_payroll_batch_lines l
         JOIN hr_employees e ON e.employee_id = l.employee_id
         WHERE l.company_id = $1 AND l.payroll_batch_id = $2
         ORDER BY l.line_num`,
        [ctx.companyId, batchId]
      );
      if (lRes.rows.length === 0) {
        throw new Mod14ApiError(422, 'HR_EMPTY_PAYROLL_BATCH', 'Lote sin líneas para contabilizar.');
      }

      const setRes = await client.query(
        `SELECT local_currency, system_currency, decimals_amounts, exchange_rate_display_mode
         FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const localCur = String(setRes.rows[0]?.local_currency ?? 'PYG').trim();
      const sysCur = String(setRes.rows[0]?.system_currency ?? 'USD').trim();
      const dec = Number(setRes.rows[0]?.decimals_amounts ?? 2);
      const postDate = isoDate(batch.posting_date);

      let fxRate = ErpDecimal.from('7550', 8);
      try {
        fxRate = await lookupExchangeRateInTx(client, ctx.companyId, sysCur, postDate, localCur);
      } catch {
        // fallback 7550 si no hay tasa cargada en empresa minimal
      }

      // 1. Validación estricta de cuadre por empleado: gross - deduct == net
      const empSums = new Map<
        number,
        { gross: ErpDecimal; deduct: ErpDecimal; net: ErpDecimal }
      >();
      for (const r of lRes.rows) {
        const eid = Number(r.employee_id);
        const cur = empSums.get(eid) ?? {
          gross: ErpDecimal.zero(dec),
          deduct: ErpDecimal.zero(dec),
          net: ErpDecimal.zero(dec),
        };
        const amt = ErpDecimal.from(String(r.amount_lc), dec);
        const ctype = String(r.concept_type) as PayrollConceptType;
        if (ctype === 'EARNING') cur.gross = cur.gross.add(amt);
        else if (ctype === 'DEDUCTION') cur.deduct = cur.deduct.add(amt);
        else if (ctype === 'NET_PAYABLE') cur.net = cur.net.add(amt);
        empSums.set(eid, cur);
      }

      for (const [eid, sums] of Array.from(empSums.entries())) {
        const expectedNet = sums.gross.sub(sums.deduct);
        if (!expectedNet.eq(sums.net)) {
          throw new Mod14ApiError(
            422,
            'HR_PAYROLL_EMPLOYEE_UNBALANCED',
            `Empleado #${eid} descuadrado: haberes (${sums.gross.toFixed(dec)}) - descuentos (${sums.deduct.toFixed(dec)}) = ${expectedNet.toFixed(dec)} != neto (${sums.net.toFixed(dec)}).`
          );
        }
      }

      await this.ensurePayrollConfidentialAccountsInTx(client, ctx.companyId);

      // 2. Agrupación confidencial por (account_code, side, dim1..5, project_code, branch_id)
      // JAMÁS expone employee_id ni nombres en line_memo cuando is_confidential_posting = TRUE
      type GroupedGlLine = {
        accountCode: string;
        side: 'DR' | 'CR';
        conceptLabel: string;
        dim1Code: string | null;
        dim2Code: string | null;
        dim3Code: string | null;
        dim4Code: string | null;
        dim5Code: string | null;
        projectCode: string | null;
        branchId: number | null;
        amountLc: ErpDecimal;
      };

      const grouped = new Map<string, GroupedGlLine>();
      const pushGrouped = (entry: Omit<GroupedGlLine, 'amountLc'> & { amountLc: ErpDecimal }) => {
        if (entry.amountLc.lte(0)) return;
        const key = [
          entry.accountCode,
          entry.side,
          entry.dim1Code ?? '',
          entry.dim2Code ?? '',
          entry.dim3Code ?? '',
          entry.dim4Code ?? '',
          entry.dim5Code ?? '',
          entry.projectCode ?? '',
          entry.branchId ?? '',
        ].join('|');
        const ex = grouped.get(key);
        if (ex) {
          ex.amountLc = ex.amountLc.add(entry.amountLc);
        } else {
          grouped.set(key, { ...entry });
        }
      };

      for (const r of lRes.rows) {
        const amt = ErpDecimal.from(String(r.amount_lc), dec);
        const ctype = String(r.concept_type) as PayrollConceptType;
        const dim1 = r.dim1_code ? String(r.dim1_code) : r.emp_dim1 ? String(r.emp_dim1) : null;
        const dim2 = r.dim2_code ? String(r.dim2_code) : r.emp_dim2 ? String(r.emp_dim2) : null;
        const dim3 = r.dim3_code ? String(r.dim3_code) : r.emp_dim3 ? String(r.emp_dim3) : null;
        const dim4 = r.dim4_code ? String(r.dim4_code) : r.emp_dim4 ? String(r.emp_dim4) : null;
        const dim5 = r.dim5_code ? String(r.dim5_code) : r.emp_dim5 ? String(r.emp_dim5) : null;
        const proj = r.project_code ? String(r.project_code) : null;
        const brId = r.branch_id !== null ? Number(r.branch_id) : null;

        if (ctype === 'EARNING') {
          pushGrouped({
            accountCode: String(r.gl_account_code),
            side: 'DR',
            conceptLabel: 'Haberes / Remuneraciones',
            dim1Code: dim1,
            dim2Code: dim2,
            dim3Code: dim3,
            dim4Code: dim4,
            dim5Code: dim5,
            projectCode: proj,
            branchId: brId,
            amountLc: amt,
          });
        } else if (ctype === 'EMPLOYER_CONTRIB') {
          pushGrouped({
            accountCode: String(r.gl_account_code),
            side: 'DR',
            conceptLabel: 'Cargas Sociales Patronales',
            dim1Code: dim1,
            dim2Code: dim2,
            dim3Code: dim3,
            dim4Code: dim4,
            dim5Code: dim5,
            projectCode: proj,
            branchId: brId,
            amountLc: amt,
          });
          pushGrouped({
            accountCode: String(r.contra_gl_account_code || '2.1.03.002'),
            side: 'CR',
            conceptLabel: 'Aportes Patronales por Pagar',
            dim1Code: dim1,
            dim2Code: dim2,
            dim3Code: dim3,
            dim4Code: dim4,
            dim5Code: dim5,
            projectCode: proj,
            branchId: brId,
            amountLc: amt,
          });
        } else if (ctype === 'DEDUCTION') {
          pushGrouped({
            accountCode: String(r.gl_account_code),
            side: 'CR',
            conceptLabel: 'Retenciones y Aportes por Pagar',
            dim1Code: dim1,
            dim2Code: dim2,
            dim3Code: dim3,
            dim4Code: dim4,
            dim5Code: dim5,
            projectCode: proj,
            branchId: brId,
            amountLc: amt,
          });
        } else if (ctype === 'NET_PAYABLE') {
          pushGrouped({
            accountCode: String(r.gl_account_code),
            side: 'CR',
            conceptLabel: 'Sueldos Netos por Pagar',
            dim1Code: dim1,
            dim2Code: dim2,
            dim3Code: dim3,
            dim4Code: dim4,
            dim5Code: dim5,
            projectCode: proj,
            branchId: brId,
            amountLc: amt,
          });
        }
      }

      const rawGroups = Array.from(grouped.values());
      const drScList: ErpDecimal[] = [];
      const crScList: ErpDecimal[] = [];
      let totalDrSc = ErpDecimal.zero(2);
      let totalCrSc = ErpDecimal.zero(2);

      const jeLines: JournalEntryLineInput[] = rawGroups.map((g) => {
        const sc = g.amountLc.div(fxRate, 2, 'HALF_UP');
        if (g.side === 'DR') {
          drScList.push(sc);
          totalDrSc = totalDrSc.add(sc);
        } else {
          crScList.push(sc);
          totalCrSc = totalCrSc.add(sc);
        }
        const deptTag = g.dim1Code ? ` [${g.dim1Code}]` : '';
        return {
          accountCode: g.accountCode,
          debitLC: g.side === 'DR' ? g.amountLc.toFixed(dec) : '0',
          creditLC: g.side === 'CR' ? g.amountLc.toFixed(dec) : '0',
          debitSC: g.side === 'DR' ? sc.toFixed(2) : '0',
          creditSC: g.side === 'CR' ? sc.toFixed(2) : '0',
          dim1Code: g.dim1Code,
          dim2Code: g.dim2Code,
          dim3Code: g.dim3Code,
          dim4Code: g.dim4Code,
          dim5Code: g.dim5Code,
          projectCode: g.projectCode,
          branchId: g.branchId,
          lineMemo: `Lote ${batch.batch_code} - ${g.conceptLabel}${deptTag}`,
        };
      });

      // Ajuste de redondeo en Moneda de Sistema (SC) si difiere por centavos entre DR y CR
      const scDiff = totalDrSc.sub(totalCrSc);
      if (!scDiff.eq(0)) {
        const firstCrIdx = rawGroups.findIndex((g) => g.side === 'CR');
        if (firstCrIdx >= 0) {
          const curCr = ErpDecimal.from(jeLines[firstCrIdx].creditSC ?? '0', 2);
          jeLines[firstCrIdx].creditSC = curCr.add(scDiff).toFixed(2);
        }
      }

      // Asegurar marca is_confidential = TRUE en todas las cuentas tocadas por nómina
      const touchedAccts = Array.from(new Set(rawGroups.map((g) => g.accountCode)));
      await client.query(
        `UPDATE fin_chart_of_accounts SET is_confidential = TRUE
         WHERE company_id = $1 AND account_code = ANY($2::varchar[])`,
        [ctx.companyId, touchedAccts]
      );

      const je = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: 30,
          postingDate: postDate,
          dueDate: postDate,
          taxDate: postDate,
          memo: `Contabilización Lote Nómina ${batch.batch_code} (${batch.payroll_type})`,
          ref1: String(batch.batch_code),
          lines: jeLines,
        },
        { bypassBudgetCheck: true, sourceObjType: 17101, sourceDocEntry: batchId }
      );

      await client.query(
        `UPDATE hr_payroll_batches
         SET status = 'POSTED', journal_trans_id = $3, posted_by = $4, posted_at = NOW(), version = version + 1
         WHERE company_id = $1 AND payroll_batch_id = $2`,
        [ctx.companyId, batchId, je.transId, ctx.userId]
      );

      return {
        batchId,
        batchCode: String(batch.batch_code),
        status: 'POSTED',
        journalEntry: je,
      };
    });
  }

  async generatePayrollBankFile(
    ctx: Mod02Context,
    batchId: number,
    opts?: { debtorAccount?: string; executionDate?: string; clientIp?: string | null }
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.PAYROLL.EXPORT_BANK_FILE');

      const bRes = await client.query(
        `SELECT b.*, c.legal_name, c.tax_id
         FROM hr_payroll_batches b
         JOIN adm_companies c ON c.company_id = b.company_id
         WHERE b.company_id = $1 AND b.payroll_batch_id = $2 LIMIT 1`,
        [ctx.companyId, batchId]
      );
      if (!bRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_PAYROLL_BATCH_NOT_FOUND', `Lote nómina #${batchId} no encontrado.`);
      }
      const batch = bRes.rows[0];

      const payRes = await client.query(
        `SELECT e.employee_id, e.emp_code, e.full_name, e.bank_code,
                e.bank_account_encrypted, e.bank_iban_encrypted,
                SUM(l.amount_lc) AS net_amount
         FROM hr_payroll_batch_lines l
         JOIN hr_employees e ON e.employee_id = l.employee_id
         WHERE l.company_id = $1 AND l.payroll_batch_id = $2 AND l.concept_type = 'NET_PAYABLE'
         GROUP BY e.employee_id, e.emp_code, e.full_name, e.bank_code,
                  e.bank_account_encrypted, e.bank_iban_encrypted
         ORDER BY e.emp_code`,
        [ctx.companyId, batchId]
      );

      const payments = payRes.rows.map((r) => ({
        empCode: String(r.emp_code),
        fullName: String(r.full_name),
        bankCode: r.bank_code ? String(r.bank_code) : null,
        bankAccount: decryptPiiValue(r.bank_account_encrypted as Buffer | null),
        bankIban: decryptPiiValue(r.bank_iban_encrypted as Buffer | null),
        amount: String(r.net_amount ?? '0'),
      }));

      const generated = buildIso20022Pain001Xml({
        batchCode: String(batch.batch_code),
        companyName: String(batch.legal_name ?? 'SITTO ERP S.A.'),
        companyTaxId: String(batch.tax_id ?? '80000000-0'),
        currencyCode: String(batch.currency_code ?? 'PYG').trim(),
        requestedExecutionDate: opts?.executionDate ?? isoDate(batch.posting_date),
        debtorAccount: opts?.debtorAccount ?? '100-001-998877',
        batchBooking: true,
        payments,
      });

      await this.logPiiAccessInTx(client, {
        companyId: ctx.companyId,
        userId: ctx.userId,
        entityTable: 'hr_payroll_batches',
        entityKey: String(batchId),
        action: 'EXPORT',
        accessedFields: 'bank_account,bank_iban,net_payable',
        purpose: 'ISO_20022_PAIN_001_SALARY_EXPORT',
        clientIp: opts?.clientIp,
      });

      return {
        batchId,
        batchCode: String(batch.batch_code),
        format: 'ISO_20022_PAIN_001',
        batchBooking: true,
        ...generated,
      };
    });
  }

  async offboardEmployee(
    ctx: Mod02Context,
    employeeId: number,
    input: {
      terminationDate: string;
      terminationReasonCode?: string;
      terminationReasonId?: number | null;
      deactivateLinkedUser?: boolean;
      reassignSubordinatesToEmpId?: number | null;
      closeVanWarehouse?: boolean;
    }
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.EMPLOYEE.OFFBOARD');

      const empRes = await client.query(
        `SELECT * FROM hr_employees WHERE company_id = $1 AND employee_id = $2 FOR UPDATE`,
        [ctx.companyId, employeeId]
      );
      if (!empRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_EMPLOYEE_NOT_FOUND', `Empleado #${employeeId} no encontrado.`);
      }
      const emp = empRes.rows[0];

      const termStatusRes = await client.query(
        `SELECT status_id FROM hr_employee_statuses WHERE company_id = $1 AND code = 'TERMINATED' LIMIT 1`,
        [ctx.companyId]
      );
      const termStatusId = Number(termStatusRes.rows[0].status_id);

      let reasonId = input.terminationReasonId ?? null;
      if (!reasonId && input.terminationReasonCode) {
        const rr = await client.query(
          `SELECT reason_id FROM hr_termination_reasons WHERE company_id = $1 AND code = $2 LIMIT 1`,
          [ctx.companyId, input.terminationReasonCode]
        );
        if (rr.rows.length) reasonId = Number(rr.rows[0].reason_id);
      }

      // 1. Subordinados directos
      const subRes = await client.query(
        `SELECT employee_id, emp_code, full_name FROM hr_employees
         WHERE company_id = $1 AND manager_emp_id = $2 AND is_active = TRUE`,
        [ctx.companyId, employeeId]
      );
      let reassignedSubordinatesCount = 0;
      if (subRes.rows.length > 0 && input.reassignSubordinatesToEmpId) {
        await this.checkNoOrgCycleInTx(
          client,
          ctx.companyId,
          input.reassignSubordinatesToEmpId,
          null
        );
        if (input.reassignSubordinatesToEmpId === employeeId) {
          throw new Mod14ApiError(422, 'HR_INVALID_REASSIGNMENT', 'No se pueden reasignar subordinados al empleado desvinculado.');
        }
        const updSub = await client.query(
          `UPDATE hr_employees
           SET manager_emp_id = $3, updated_at = NOW(), version = version + 1
           WHERE company_id = $1 AND manager_emp_id = $2
           RETURNING employee_id`,
          [ctx.companyId, employeeId, input.reassignSubordinatesToEmpId]
        );
        reassignedSubordinatesCount = updSub.rows.length;
      }

      // 2. Desactivar usuario vinculado
      let deactivatedUserId: number | null = null;
      if (input.deactivateLinkedUser && emp.linked_user_id !== null) {
        await client.query(
          `UPDATE adm_users SET is_active = FALSE WHERE company_id = $1 AND user_id = $2`,
          [ctx.companyId, Number(emp.linked_user_id)]
        );
        deactivatedUserId = Number(emp.linked_user_id);
      }

      // 3. Auditar dependencias abiertas (Oportunidades CRM, Llamadas de Servicio, Stock en Furgoneta)
      const openOpportunities: Array<Record<string, unknown>> = [];
      const oppTbl = await client.query(`SELECT to_regclass('public.crm_opportunities') AS tbl`);
      if (oppTbl.rows[0]?.tbl) {
        const oppRes = await client.query(
          `SELECT opp_id, opp_num, name, status FROM crm_opportunities
           WHERE company_id = $1 AND status = 'OPEN'
             AND (owner_employee_id = $2 OR ($3::bigint IS NOT NULL AND salesperson_id = $3::bigint))`,
          [
            ctx.companyId,
            employeeId,
            emp.linked_salesperson_id !== null ? Number(emp.linked_salesperson_id) : null,
          ]
        );
        openOpportunities.push(...oppRes.rows);
      }

      const openServiceCalls: Array<Record<string, unknown>> = [];
      const svcTbl = await client.query(`SELECT to_regclass('public.svc_calls') AS tbl`);
      if (svcTbl.rows[0]?.tbl) {
        const scRes = await client.query(
          `SELECT c.call_id, c.call_num, c.subject, st.status_code
           FROM svc_calls c
           JOIN svc_call_statuses st ON st.status_id = c.status_id
           WHERE c.company_id = $1
             AND (
               c.technician_emp_id = $2
               OR c.owner_employee_id = $2
               OR ($3::bigint IS NOT NULL AND c.assignee_user_id = $3::bigint)
             )
             AND COALESCE(st.is_closed_status, FALSE) = FALSE`,
          [ctx.companyId, employeeId, emp.linked_user_id !== null ? Number(emp.linked_user_id) : null]
        );
        openServiceCalls.push(...scRes.rows);
      }

      const vanStock: Array<Record<string, unknown>> = [];
      const whCode = emp.default_van_warehouse_code ? String(emp.default_van_warehouse_code) : null;
      if (whCode) {
        const mrpStockTbl = await client.query(
          `SELECT to_regclass('public.mrp_item_warehouse_stock') AS tbl`
        );
        if (mrpStockTbl.rows[0]?.tbl) {
          const vsRes = await client.query(
            `SELECT s.item_id, COALESCE(d.item_code, s.item_id::text) AS item_code,
                    s.in_stock_qty, s.warehouse_code
             FROM mrp_item_warehouse_stock s
             LEFT JOIN demo_items d ON d.company_id = s.company_id AND d.item_id = s.item_id
             WHERE s.company_id = $1 AND s.warehouse_code = $2 AND s.in_stock_qty > 0`,
            [ctx.companyId, whCode]
          );
          vanStock.push(...vsRes.rows);
        }
      }

      if (input.closeVanWarehouse && vanStock.length > 0) {
        throw new Mod14ApiError(
          422,
          'HR_VAN_WAREHOUSE_NOT_EMPTY',
          `El almacén móvil '${whCode}' aún posee ${vanStock.length} artículo(s) en existencia; transfiera el stock antes de cerrarlo.`
        );
      }

      await client.query(
        `UPDATE hr_employees
         SET status_id = $3, termination_date = $4::DATE, termination_reason_id = $5,
             is_active = FALSE, updated_at = NOW(), updated_by = $6, version = version + 1
         WHERE company_id = $1 AND employee_id = $2`,
        [ctx.companyId, employeeId, termStatusId, input.terminationDate, reasonId, ctx.userId]
      );

      const empDto = await this.getEmployeeByIdInTx(
        client,
        ctx.companyId,
        employeeId,
        caps,
        ctx.userId,
        undefined,
        false
      );

      return {
        employee: empDto,
        deactivatedUserId,
        reassignedSubordinatesCount,
        openDependencies: {
          unassignedSubordinates: reassignedSubordinatesCount > 0 ? [] : subRes.rows,
          openOpportunities,
          openServiceCalls,
          vanWarehouseCode: whCode,
          vanStock,
        },
      };
    });
  }

  async anonymizeEmployee(ctx: Mod02Context, employeeId: number) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId);
      this.assertPermission(caps, 'HR.EMPLOYEE.OFFBOARD');

      const upd = await client.query(
        `UPDATE hr_employees SET
           first_name = 'EX-EMPLEADO',
           middle_name = NULL,
           last_name = '#' || employee_id::text,
           work_email = NULL,
           office_phone = NULL,
           mobile_phone = NULL,
           birth_date = NULL,
           national_id_encrypted = NULL,
           national_id_hash = NULL,
           passport_num_encrypted = NULL,
           home_address_json = NULL,
           personal_email = NULL,
           personal_phone = NULL,
           emergency_contact_json = NULL,
           bank_account_encrypted = NULL,
           bank_iban_encrypted = NULL,
           photo_attachment_id = NULL,
           is_anonymized = TRUE,
           anonymized_at = NOW(),
           updated_at = NOW(),
           version = version + 1
         WHERE company_id = $1 AND employee_id = $2
         RETURNING employee_id, full_name, department_id, is_anonymized`,
        [ctx.companyId, employeeId]
      );
      if (!upd.rows.length) {
        throw new Mod14ApiError(404, 'HR_EMPLOYEE_NOT_FOUND', `Empleado #${employeeId} no encontrado.`);
      }

      await this.logPiiAccessInTx(client, {
        companyId: ctx.companyId,
        userId: ctx.userId,
        entityTable: 'hr_employees',
        entityKey: String(employeeId),
        action: 'ANONYMIZE',
        accessedFields: 'ALL_PII',
        purpose: 'GDPR_LGPD_DATA_SUBJECT_ANONYMIZATION',
      });

      return upd.rows[0];
    });
  }

  async getHrReport(
    ctx: Mod02Context,
    reportKey: HrReportKey,
    opts?: HrRequestActorOptions
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId, opts);
      this.assertPermission(caps, 'HR.REPORTS.VIEW');

      if (reportKey === 'employee-list') {
        const res = await client.query(
          `SELECT e.*, p.name AS position_name, d.name AS department_name, s.code AS status_code, s.name AS status_name
           FROM hr_employees e
           LEFT JOIN hr_positions p ON p.position_id = e.position_id
           LEFT JOIN adm_departments d ON d.department_id = e.department_id
           LEFT JOIN hr_employee_statuses s ON s.status_id = e.status_id
           WHERE e.company_id = $1 ORDER BY e.emp_code`,
          [ctx.companyId]
        );
        return {
          reportKey,
          rows: res.rows.map((r) => this.projectEmployeeRow(r, caps, [], [])),
        };
      }

      if (reportKey === 'phone-book') {
        const res = await client.query(
          `SELECT e.employee_id, e.emp_code, e.full_name, e.job_title, d.name AS department_name,
                  e.work_email, e.office_phone, e.office_ext, e.mobile_phone, e.work_city
           FROM hr_employees e
           LEFT JOIN adm_departments d ON d.department_id = e.department_id
           WHERE e.company_id = $1 AND e.is_active = TRUE
           ORDER BY e.full_name`,
          [ctx.companyId]
        );
        return { reportKey, rows: res.rows };
      }

      if (reportKey === 'absences') {
        const res = await client.query(
          `SELECT e.employee_id, e.emp_code, e.full_name, e.annual_vacation_days_quota,
                  a.absence_id, t.code AS absence_type_code, t.name AS absence_type_name,
                  a.from_date, a.to_date, a.duration_days, a.approval_status
           FROM hr_employee_absences a
           JOIN hr_employees e ON e.employee_id = a.employee_id
           JOIN hr_absence_types t ON t.absence_type_id = a.absence_type_id
           WHERE a.company_id = $1
           ORDER BY a.from_date DESC`,
          [ctx.companyId]
        );
        return { reportKey, rows: res.rows.map(normalizeHrRowDates) };
      }

      if (reportKey === 'timesheet-utilization') {
        const res = await client.query(
          `SELECT e.employee_id, e.emp_code, e.full_name, d.name AS department_name,
                  COUNT(DISTINCT h.ts_entry)::int AS timesheets_count,
                  COALESCE(SUM(l.effective_minutes), 0)::int AS total_effective_minutes,
                  COALESCE(SUM(l.billable_minutes), 0)::int AS total_billable_minutes,
                  COALESCE(SUM(l.non_billable_minutes), 0)::int AS total_non_billable_minutes,
                  COALESCE(SUM(l.line_labor_cost_lc), 0) AS total_labor_cost_lc
           FROM hr_employees e
           LEFT JOIN adm_departments d ON d.department_id = e.department_id
           LEFT JOIN hr_timesheets h ON h.company_id = e.company_id AND h.employee_id = e.employee_id
             AND h.status IN ('APPROVED', 'POSTED')
           LEFT JOIN hr_timesheet_lines l ON l.ts_entry = h.ts_entry
           WHERE e.company_id = $1
           GROUP BY e.employee_id, e.emp_code, e.full_name, d.name
           ORDER BY total_effective_minutes DESC, e.emp_code`,
          [ctx.companyId]
        );
        return {
          reportKey,
          rows: res.rows.map((r) => {
            const eff = Number(r.total_effective_minutes ?? 0);
            const bill = Number(r.total_billable_minutes ?? 0);
            return {
              ...r,
              utilizationPct: eff > 0 ? ((bill / eff) * 100).toFixed(2) : '0.00',
            };
          }),
        };
      }

      // headcount-turnover
      const hcRes = await client.query(
        `SELECT d.name AS department_name,
                COUNT(*) FILTER (WHERE e.is_active = TRUE)::int AS active_headcount,
                COUNT(*) FILTER (WHERE e.termination_date IS NOT NULL)::int AS terminated_count,
                COUNT(*)::int AS total_records
         FROM hr_employees e
         LEFT JOIN adm_departments d ON d.department_id = e.department_id
         WHERE e.company_id = $1
         GROUP BY d.name
         ORDER BY d.name`,
        [ctx.companyId]
      );
      return {
        reportKey,
        rows: hcRes.rows.map((r) => {
          const total = Number(r.total_records ?? 0);
          const term = Number(r.terminated_count ?? 0);
          return {
            ...r,
            turnoverRatePct: total > 0 ? ((term / total) * 100).toFixed(2) : '0.00',
          };
        }),
      };
    });
  }

  async upsertHoliday(
    ctx: Mod02Context,
    input: { holidayDate: string; description: string; warehouseCode?: string; capacityMultiplier?: string }
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO rsc_plant_holidays (
           company_id, warehouse_code, holiday_date, description, capacity_multiplier
         ) VALUES ($1, $2, $3::DATE, $4, $5)
         ON CONFLICT (company_id, warehouse_code, holiday_date) DO UPDATE
           SET description = EXCLUDED.description, capacity_multiplier = EXCLUDED.capacity_multiplier
         RETURNING *`,
        [
          ctx.companyId,
          input.warehouseCode ?? 'ALL',
          input.holidayDate,
          input.description,
          input.capacityMultiplier ?? '0',
        ]
      );
      return normalizeHrRowDates(res.rows[0]);
    });
  }

  // --------------------------------------------------------------------------
  // 7. MOTOR DE NÓMINA PARAGUAY 2026 (IPS / MTESS / BONIF. FAMILIAR / FINIQUITO)
  // --------------------------------------------------------------------------

  async generatePy2026PayrollBatch(
    ctx: Mod02Context,
    input: GeneratePyPayrollInput,
    opts?: HrRequestActorOptions
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId, opts);
      this.assertPermission(caps, 'HR.PAYROLL.MANAGE');

      const year = Math.trunc(Number(input.periodYear));
      const month = Math.trunc(Number(input.periodMonth));
      if (!Number.isFinite(year) || year < 2000 || month < 1 || month > 12) {
        throw new Mod14ApiError(400, 'HR_INVALID_PAYROLL_PERIOD', 'Período de nómina inválido (año/mes).');
      }

      const monthPad = String(month).padStart(2, '0');
      const periodYyyymm = `${year}${monthPad}`;
      const payPeriodFrom = `${year}-${monthPad}-01`;
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const payPeriodTo = `${year}-${monthPad}-${String(lastDay).padStart(2, '0')}`;
      const postingDate = input.postingDate?.slice(0, 10) || payPeriodTo;
      const batchCode =
        input.batchCode?.trim() ||
        `${input.payrollType === 'BONUS_AGUINALDO' ? 'AGUI' : 'NOM-PY'}-${year}-${monthPad}`;

      const empRes =
        input.employeeIds && input.employeeIds.length > 0
          ? await client.query(
              `SELECT * FROM hr_employees
               WHERE company_id = $1 AND is_active = TRUE AND employee_id = ANY($2::bigint[])
               ORDER BY emp_code`,
              [ctx.companyId, input.employeeIds]
            )
          : await client.query(
              `SELECT * FROM hr_employees
               WHERE company_id = $1 AND is_active = TRUE
               ORDER BY emp_code`,
              [ctx.companyId]
            );

      if (!empRes.rows.length) {
        throw new Mod14ApiError(
          422,
          'HR_NO_ACTIVE_EMPLOYEES',
          'No existen empleados activos en la sociedad para liquidar nómina.'
        );
      }

      const ovMap = new Map(
        (input.employeeOverrides ?? []).map((o) => [Number(o.employeeId), o])
      );

      const batchLines: CreatePayrollBatchInput['lines'] = [];
      const computedSlips: PyPayrollSlipDto[] = [];
      const allWarnings: string[] = [];
      const includeAguinaldoProv =
        input.payrollType === 'REGULAR' && input.includeAguinaldoProvision !== false;

      let totalTaxableDec = ErpDecimal.zero(0);
      let totalIpsEmp9Dec = ErpDecimal.zero(0);
      let totalIpsPat165Dec = ErpDecimal.zero(0);
      let totalFamilyBonusDec = ErpDecimal.zero(0);
      let totalAguinaldoProvDec = ErpDecimal.zero(0);
      let totalGrossDec = ErpDecimal.zero(0);
      let totalNetDec = ErpDecimal.zero(0);

      for (const emp of empRes.rows) {
        const eid = Number(emp.employee_id);
        const ov = ovMap.get(eid);
        const salaryAmt = Number(emp.salary_amount ?? 0);
        const salaryUnit = String(emp.salary_unit ?? 'MONTHLY') === 'DAILY' ? 'DAILY' : 'MONTHLY';
        const shiftType = (String(emp.work_shift_type ?? 'DIURNO') || 'DIURNO') as WorkShiftType;
        const ipsSubject = Boolean(emp.ips_subject ?? true);
        const childrenCount = Number(emp.num_children ?? 0);
        const dim1 = emp.dim1_code ? String(emp.dim1_code) : null;
        const branchId = emp.branch_id !== null ? Number(emp.branch_id) : null;

        let ytdTaxable = 0;
        if (input.payrollType === 'BONUS_AGUINALDO') {
          const ytdRes = await client.query(
            `SELECT COALESCE(SUM(s.ips_taxable_base_pyg), 0)::NUMERIC(19,0) AS ytd_base
             FROM hr_py_payroll_slips s
             JOIN hr_payroll_batches b ON b.payroll_batch_id = s.payroll_batch_id
             WHERE s.company_id = $1 AND s.employee_id = $2
               AND s.payroll_type = 'REGULAR'
               AND LEFT(s.period_yyyymm, 4) = $3
               AND b.status <> 'CANCELLED'`,
            [ctx.companyId, eid, String(year)]
          );
          ytdTaxable = Number(ErpDecimal.from(String(ytdRes.rows[0]?.ytd_base ?? '0'), 0).toFixed(0));
          if (ytdTaxable <= 0) {
            const start = isoDate(emp.start_date);
            const startYear = Number(start.slice(0, 4));
            const startMonth = Number(start.slice(5, 7));
            const monthsActive =
              startYear < year ? month : startYear === year ? Math.max(1, month - startMonth + 1) : 1;
            const eqMonthlyDec =
              salaryUnit === 'DAILY'
                ? ErpDecimal.from(String(salaryAmt), 2).mul('26', 2).round(0)
                : ErpDecimal.from(String(salaryAmt), 2).round(0);
            ytdTaxable = Number(eqMonthlyDec.mul(String(monthsActive), 0).toFixed(0));
          }
        }

        const calc = computeParaguayPayrollSlip2026({
          baseMonthlySalaryPyg: salaryAmt,
          salaryUnit,
          workedDays: ov?.workedDays,
          shiftType,
          applyNightSurcharge: ov?.applyNightSurcharge,
          overtime50Hours: ov?.overtime50Hours,
          overtime100Hours: ov?.overtime100Hours,
          commissionsPyg: ov?.commissionsPyg,
          childrenCount,
          ipsSubject,
          otherDeductionsPyg: ov?.otherDeductionsPyg,
          payrollType: input.payrollType,
          ytdTaxableEarningsPyg: ytdTaxable,
        });

        for (const w of calc.warnings) {
          allWarnings.push(`${String(emp.emp_code)} (${String(emp.full_name)}): ${w}`);
        }

        const ipsMov = ov?.ipsMovementCode ?? String(emp.ips_movement_code ?? '0');

        if (calc.otherDeductionsPyg + calc.ipsEmployee9Pyg > calc.totalEarningsPyg) {
          throw new Mod14ApiError(
            422,
            'HR_PAYROLL_DEDUCTIONS_EXCEED_EARNINGS',
            `Descuentos (${calc.otherDeductionsPyg + calc.ipsEmployee9Pyg} Gs.) superan los haberes (${calc.totalEarningsPyg} Gs.) para ${String(emp.emp_code)}.`
          );
        }

        if (input.payrollType === 'BONUS_AGUINALDO') {
          if (calc.totalEarningsPyg > 0) {
            batchLines.push({
              employeeId: eid,
              conceptCode: 'AGUINALDO_LEGAL',
              conceptName: 'Aguinaldo Legal Paraguay (Art. 243 CT)',
              conceptType: 'EARNING',
              glAccountCode: '2.1.03.004',
              amountLc: calc.totalEarningsPyg,
              dim1Code: dim1,
              branchId,
            });
          }
        } else {
          if (calc.ipsTaxableBasePyg > 0) {
            batchLines.push({
              employeeId: eid,
              conceptCode: 'SUELDO_HABERES_IPS',
              conceptName: 'Sueldos, Turnos, Horas Extra y Comisiones',
              conceptType: 'EARNING',
              glAccountCode: '5.1.02.001',
              amountLc: calc.ipsTaxableBasePyg,
              dim1Code: dim1,
              branchId,
            });
          }
          if (calc.familyBonusPyg > 0) {
            batchLines.push({
              employeeId: eid,
              conceptCode: 'BONIF_FAMILIAR',
              conceptName: 'Bonificación Familiar 5% SML (Art. 261 CT)',
              conceptType: 'EARNING',
              glAccountCode: '5.1.02.004',
              amountLc: calc.familyBonusPyg,
              dim1Code: dim1,
              branchId,
            });
          }
          if (calc.ipsEmployer165Pyg > 0) {
            batchLines.push({
              employeeId: eid,
              conceptCode: 'IPS_PATRONAL_165',
              conceptName: 'Aporte Patronal IPS 16,5%',
              conceptType: 'EMPLOYER_CONTRIB',
              glAccountCode: '5.1.02.002',
              contraGlAccountCode: '2.1.03.002',
              amountLc: calc.ipsEmployer165Pyg,
              dim1Code: dim1,
              branchId,
            });
          }
          if (includeAguinaldoProv && calc.aguinaldoProvisionPyg > 0) {
            batchLines.push({
              employeeId: eid,
              conceptCode: 'PROV_AGUINALDO_1_12',
              conceptName: 'Provisión Aguinaldo Legal 1/12',
              conceptType: 'EMPLOYER_CONTRIB',
              glAccountCode: '5.1.02.003',
              contraGlAccountCode: '2.1.03.004',
              amountLc: calc.aguinaldoProvisionPyg,
              dim1Code: dim1,
              branchId,
            });
          }
          if (calc.ipsEmployee9Pyg > 0) {
            batchLines.push({
              employeeId: eid,
              conceptCode: 'IPS_OBRERO_9',
              conceptName: 'Retención IPS Obrero 9%',
              conceptType: 'DEDUCTION',
              glAccountCode: '2.1.03.002',
              amountLc: calc.ipsEmployee9Pyg,
              dim1Code: dim1,
              branchId,
            });
          }
        }

        if (calc.otherDeductionsPyg > 0) {
          batchLines.push({
            employeeId: eid,
            conceptCode: 'OTROS_DESCUENTOS',
            conceptName: 'Anticipos y Otros Descuentos',
            conceptType: 'DEDUCTION',
            glAccountCode: '2.1.03.005',
            amountLc: calc.otherDeductionsPyg,
            dim1Code: dim1,
            branchId,
          });
        }

        if (calc.netPayablePyg > 0) {
          batchLines.push({
            employeeId: eid,
            conceptCode: 'NETO_PAGAR',
            conceptName: 'Haberes Netos a Acreditar',
            conceptType: 'NET_PAYABLE',
            glAccountCode: '2.1.03.001',
            amountLc: calc.netPayablePyg,
            dim1Code: dim1,
            branchId,
          });
        }

        totalTaxableDec = totalTaxableDec.add(ErpDecimal.from(String(calc.ipsTaxableBasePyg), 0));
        totalIpsEmp9Dec = totalIpsEmp9Dec.add(ErpDecimal.from(String(calc.ipsEmployee9Pyg), 0));
        totalIpsPat165Dec = totalIpsPat165Dec.add(ErpDecimal.from(String(calc.ipsEmployer165Pyg), 0));
        totalFamilyBonusDec = totalFamilyBonusDec.add(ErpDecimal.from(String(calc.familyBonusPyg), 0));
        totalAguinaldoProvDec = totalAguinaldoProvDec.add(
          ErpDecimal.from(String(includeAguinaldoProv ? calc.aguinaldoProvisionPyg : 0), 0)
        );
        totalGrossDec = totalGrossDec.add(ErpDecimal.from(String(calc.totalEarningsPyg), 0));
        totalNetDec = totalNetDec.add(ErpDecimal.from(String(calc.netPayablePyg), 0));

        computedSlips.push({
          employeeId: eid,
          empCode: String(emp.emp_code),
          fullName: String(emp.full_name),
          periodYyyymm,
          payrollType: input.payrollType,
          salaryUnit,
          shiftType,
          workedDays: calc.workedDays,
          baseSalaryPyg: calc.proportionalSalaryPyg,
          nightSurchargePyg: calc.nightSurchargePyg,
          overtime50Hours: calc.overtime50Hours,
          overtime50Pyg: calc.overtime50Pyg,
          overtime100Hours: calc.overtime100Hours,
          overtime100Pyg: calc.overtime100Pyg,
          commissionsPyg: calc.commissionsPyg,
          familyBonusPyg: calc.familyBonusPyg,
          ipsTaxableBasePyg: calc.ipsTaxableBasePyg,
          ipsEmployee9Pyg: calc.ipsEmployee9Pyg,
          ipsEmployer165Pyg: calc.ipsEmployer165Pyg,
          aguinaldoProvisionPyg: includeAguinaldoProv ? calc.aguinaldoProvisionPyg : 0,
          otherDeductionsPyg: calc.otherDeductionsPyg,
          totalEarningsPyg: calc.totalEarningsPyg,
          totalDeductionsPyg: calc.totalDeductionsPyg,
          netPayablePyg: calc.netPayablePyg,
          ipsMovementCode: ipsMov,
          warnings: calc.warnings,
        });
      }

      if (!batchLines.length) {
        throw new Mod14ApiError(
          422,
          'HR_PY_ZERO_PAYROLL_AMOUNT',
          'Los empleados seleccionados tienen salario base 0 y no generaron importes a liquidar.'
        );
      }

      const savedBatch = (await this.upsertPayrollBatchInTx(client, ctx, {
        batchCode,
        payrollType: input.payrollType,
        payPeriodFrom,
        payPeriodTo,
        postingDate,
        currencyCode: 'PYG',
        isConfidentialPosting: true,
        externalSourceRef: `SITTO-PY${input.periodYear}-${periodYyyymm}`,
        lines: batchLines,
      })) as Record<string, unknown>;

      const batchId = Number(savedBatch.payroll_batch_id);
      await client.query(
        `DELETE FROM hr_py_payroll_slips WHERE company_id = $1 AND payroll_batch_id = $2`,
        [ctx.companyId, batchId]
      );

      for (const s of computedSlips) {
        await client.query(
          `INSERT INTO hr_py_payroll_slips (
             company_id, payroll_batch_id, employee_id, period_yyyymm, payroll_type,
             salary_unit, shift_type, worked_days, base_salary_pyg, night_surcharge_pyg,
             overtime_50_hours, overtime_50_pyg, overtime_100_hours, overtime_100_pyg,
             commissions_pyg, family_bonus_pyg, ips_taxable_base_pyg, ips_employee_9_pyg,
             ips_employer_165_pyg, aguinaldo_provision_pyg, other_deductions_pyg,
             total_earnings_pyg, total_deductions_pyg, net_payable_pyg, ips_movement_code, warnings_json
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8, $9, $10,
             $11, $12, $13, $14,
             $15, $16, $17, $18,
             $19, $20, $21,
             $22, $23, $24, $25, $26::JSONB
           )`,
          [
            ctx.companyId,
            batchId,
            s.employeeId,
            s.periodYyyymm,
            s.payrollType,
            s.salaryUnit,
            s.shiftType,
            s.workedDays,
            s.baseSalaryPyg,
            s.nightSurchargePyg,
            s.overtime50Hours,
            s.overtime50Pyg,
            s.overtime100Hours,
            s.overtime100Pyg,
            s.commissionsPyg,
            s.familyBonusPyg,
            s.ipsTaxableBasePyg,
            s.ipsEmployee9Pyg,
            s.ipsEmployer165Pyg,
            s.aguinaldoProvisionPyg,
            s.otherDeductionsPyg,
            s.totalEarningsPyg,
            s.totalDeductionsPyg,
            s.netPayablePyg,
            s.ipsMovementCode,
            JSON.stringify(s.warnings),
          ]
        );
      }

      const totalTaxablePyg = Number(totalTaxableDec.toFixed(0));
      const totalIpsEmp9Pyg = Number(totalIpsEmp9Dec.toFixed(0));
      const totalIpsPat165Pyg = Number(totalIpsPat165Dec.toFixed(0));
      const totalFamilyBonusPyg = Number(totalFamilyBonusDec.toFixed(0));
      const totalAguinaldoProvPyg = Number(totalAguinaldoProvDec.toFixed(0));
      const totalGrossPyg = Number(totalGrossDec.toFixed(0));
      const totalNetPyg = Number(totalNetDec.toFixed(0));
      const fullBatch = await this.getPayrollBatchByIdInTx(client, ctx.companyId, batchId);
      return {
        batch: fullBatch,
        slips: (fullBatch.pySlips ?? []) as PyPayrollSlipDto[],
        totals: {
          periodYyyymm,
          employeesCount: computedSlips.length,
          totalTaxablePyg,
          totalIpsEmployee9Pyg: totalIpsEmp9Pyg,
          totalIpsEmployer165Pyg: totalIpsPat165Pyg,
          totalIpsCombined255Pyg: Number(totalIpsEmp9Dec.add(totalIpsPat165Dec).toFixed(0)),
          totalFamilyBonusPyg,
          totalAguinaldoProvisionPyg: totalAguinaldoProvPyg,
          totalGrossPyg,
          totalNetPayablePyg: totalNetPyg,
        },
        warnings: allWarnings,
      };
    });
  }

  async exportPyPayrollRegulatoryFile(
    ctx: Mod02Context,
    batchId: number,
    format: PyPayrollExportFormat,
    opts?: HrRequestActorOptions
  ): Promise<{
    format: PyPayrollExportFormat;
    filename: string;
    mimeType: string;
    content: string;
    rowsCount: number;
    totalTaxableBasePyg: number;
    totalIps255Pyg: number;
  }> {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId, opts);
      if (!hasHrPerm(caps, 'HR.PAYROLL.MANAGE') && !hasHrPerm(caps, 'HR.PAYROLL.EXPORT_BANK_FILE')) {
        this.assertPermission(caps, 'HR.PAYROLL.EXPORT_BANK_FILE');
      }

      const bRes = await client.query(
        `SELECT * FROM hr_payroll_batches WHERE company_id = $1 AND payroll_batch_id = $2 LIMIT 1`,
        [ctx.companyId, batchId]
      );
      if (!bRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_PAYROLL_BATCH_NOT_FOUND', `Lote nómina #${batchId} no encontrado.`);
      }
      const batch = bRes.rows[0];
      const setRes = await client.query(
        `SELECT py_ips_employer_number, py_mtess_employer_number FROM adm_company_settings WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      const ipsPatronal = String(setRes.rows[0]?.py_ips_employer_number || '000000000');

      const sRes = await client.query(
        `SELECT s.*, e.emp_code, e.first_name, e.last_name, e.full_name, e.job_title,
                e.start_date, e.gender, e.citizenship_country, e.num_children,
                e.ips_insured_number, e.mtess_contract_type, e.national_id_encrypted
         FROM hr_py_payroll_slips s
         JOIN hr_employees e ON e.employee_id = s.employee_id
         WHERE s.company_id = $1 AND s.payroll_batch_id = $2
         ORDER BY e.emp_code`,
        [ctx.companyId, batchId]
      );
      if (!sRes.rows.length) {
        throw new Mod14ApiError(
          422,
          'HR_NO_PY_SLIPS_FOR_BATCH',
          'El lote no posee recibos calculados bajo normativa Paraguay 2026 para exportar a IPS/MTESS.'
        );
      }

      await this.logPiiAccessInTx(client, {
        companyId: ctx.companyId,
        userId: ctx.userId,
        entityTable: 'hr_py_payroll_slips',
        entityKey: String(batchId),
        action: 'EXPORT',
        accessedFields: 'national_id,ips_insured_number,salary_amount',
        purpose: `PY_REGULATORY_${format}`,
        clientIp: opts?.clientIp,
      });

      let totalBase = 0;
      let totalIps255 = 0;

      if (format === 'REI_IPS') {
        const lines: string[] = [
          'NRO_PATRONAL;DOCUMENTO;NRO_ASEGURADO;APELLIDOS_NOMBRES;DIAS_TRABAJADOS;SALARIO_IMPONIBLE;IPS_OBRERO_9;IPS_PATRONAL_16_5;TOTAL_IPS_25_5;COD_MOVIMIENTO;PERIODO_AAAAMM',
        ];
        for (const r of sRes.rows) {
          const ci = decryptPiiValue(r.national_id_encrypted as Buffer | null) ?? String(r.emp_code);
          const nroAseg = String(r.ips_insured_number || ci);
          const base = Number(r.ips_taxable_base_pyg ?? 0);
          const ips9 = Number(r.ips_employee_9_pyg ?? 0);
          const ips165 = Number(r.ips_employer_165_pyg ?? 0);
          const ipsTotal = ips9 + ips165;
          totalBase += base;
          totalIps255 += ipsTotal;
          const apeNom = `${String(r.last_name).toUpperCase()}, ${String(r.first_name).toUpperCase()}`;
          lines.push(
            [
              ipsPatronal,
              ci.replace(/;/g, ''),
              nroAseg.replace(/;/g, ''),
              apeNom.replace(/;/g, ' '),
              Math.round(Number(r.worked_days ?? 30)),
              base,
              ips9,
              ips165,
              ipsTotal,
              String(r.ips_movement_code ?? '0'),
              String(r.period_yyyymm),
            ].join(';')
          );
        }
        const periodTag = String(sRes.rows[0].period_yyyymm);
        return {
          format: 'REI_IPS',
          filename: `REI_IPS_${periodTag}_${String(batch.batch_code).replace(/[^A-Za-z0-9_-]/g, '_')}.txt`,
          mimeType: 'text/plain; charset=utf-8',
          content: lines.join('\n'),
          rowsCount: sRes.rows.length,
          totalTaxableBasePyg: totalBase,
          totalIps255Pyg: totalIps255,
        };
      }

      // MTESS_CSV (Planilla Anual / Mensual de Sueldos y Jornales)
      const header =
        'ORDEN;NRO_DOCUMENTO;APELLIDOS_NOMBRES;SEXO;NACIONALIDAD;HIJOS;CARGO;CONTRATO_MTESS;TURNO;FECHA_INGRESO;SALARIO_BASICO;HORAS_EXTRA_50;HORAS_EXTRA_100;BONIF_FAMILIAR;TOTAL_HABERES;DESCUENTO_IPS_9;NETO_PERCIBIDO';
      const rows = sRes.rows.map((r, idx) => {
        const ci = decryptPiiValue(r.national_id_encrypted as Buffer | null) ?? String(r.emp_code);
        const base = Number(r.ips_taxable_base_pyg ?? 0);
        const ips9 = Number(r.ips_employee_9_pyg ?? 0);
        const ips165 = Number(r.ips_employer_165_pyg ?? 0);
        totalBase += base;
        totalIps255 += ips9 + ips165;
        return [
          idx + 1,
          ci.replace(/;/g, ''),
          `${String(r.last_name)}, ${String(r.first_name)}`.replace(/;/g, ' '),
          String(r.gender ?? 'U'),
          String(r.citizenship_country ?? 'PY'),
          Number(r.num_children ?? 0),
          String(r.job_title ?? 'OPERATIVO').replace(/;/g, ' '),
          String(r.mtess_contract_type ?? 'INDEFINIDO'),
          String(r.shift_type ?? 'DIURNO'),
          isoDate(r.start_date),
          Number(r.base_salary_pyg ?? 0),
          Number(r.overtime_50_pyg ?? 0),
          Number(r.overtime_100_pyg ?? 0),
          Number(r.family_bonus_pyg ?? 0),
          Number(r.total_earnings_pyg ?? 0),
          ips9,
          Number(r.net_payable_pyg ?? 0),
        ].join(';');
      });
      const periodTag = String(sRes.rows[0].period_yyyymm);
      return {
        format: 'MTESS_CSV',
        filename: `MTESS_SUELDOS_${periodTag}_${String(batch.batch_code).replace(/[^A-Za-z0-9_-]/g, '_')}.csv`,
        mimeType: 'text/csv; charset=utf-8',
        content: `\uFEFF${[header, ...rows].join('\n')}`,
        rowsCount: sRes.rows.length,
        totalTaxableBasePyg: totalBase,
        totalIps255Pyg: totalIps255,
      };
    });
  }

  async listEmployeeFinalSettlements(ctx: Mod02Context, employeeId: number, opts?: HrRequestActorOptions) {
    await this.ensureCompanyHrBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId, opts);
      this.assertPermission(caps, 'HR.PAYROLL.MANAGE');
      const res = await client.query(
        `SELECT * FROM hr_py_final_settlements
         WHERE company_id = $1 AND employee_id = $2
         ORDER BY settlement_id DESC`,
        [ctx.companyId, employeeId]
      );
      return res.rows.map((r) => ({
        ...r,
        termination_date: isoDate(r.termination_date),
      }));
    });
  }

  async calculateAndSaveFinalSettlement(
    ctx: Mod02Context,
    employeeId: number,
    input: PyFinalSettlementRequestInput,
    opts?: HrRequestActorOptions
  ) {
    await this.ensureCompanyHrBootstrapped(ctx);
    const result = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const caps = await this.resolveActorCapabilitiesInTx(client, ctx.companyId, ctx.userId, opts);
      this.assertPermission(caps, 'HR.PAYROLL.MANAGE');

      const empRes = await client.query(
        `SELECT * FROM hr_employees WHERE company_id = $1 AND employee_id = $2 LIMIT 1`,
        [ctx.companyId, employeeId]
      );
      if (!empRes.rows.length) {
        throw new Mod14ApiError(404, 'HR_EMPLOYEE_NOT_FOUND', `Empleado #${employeeId} no encontrado.`);
      }
      const emp = empRes.rows[0];
      const monthlySalary =
        String(emp.salary_unit ?? 'MONTHLY') === 'DAILY'
          ? Math.round(Number(emp.salary_amount ?? 0) * 26)
          : Math.round(Number(emp.salary_amount ?? 0));

      const termYear = Number(input.terminationDate.slice(0, 4));
      let ytdBase = input.ytdTaxableEarningsPyg ?? 0;
      if (input.ytdTaxableEarningsPyg === undefined) {
        const yRes = await client.query(
          `SELECT COALESCE(SUM(s.ips_taxable_base_pyg), 0)::NUMERIC(19,0) AS ytd
           FROM hr_py_payroll_slips s
           JOIN hr_payroll_batches b ON b.payroll_batch_id = s.payroll_batch_id
           WHERE s.company_id = $1 AND s.employee_id = $2
             AND LEFT(s.period_yyyymm, 4) = $3 AND b.status <> 'CANCELLED'`,
          [ctx.companyId, employeeId, String(termYear)]
        );
        ytdBase = Number(yRes.rows[0]?.ytd ?? 0);
      }

      const calc = computeParaguayFinalSettlement2026({
        startDate: isoDate(emp.start_date),
        terminationDate: input.terminationDate.slice(0, 10),
        terminationType: input.terminationType,
        monthlySalaryPyg: monthlySalary,
        avgLast6MonthsPyg: input.avgLast6MonthsPyg,
        workedDaysInFinalMonth: input.workedDaysInFinalMonth,
        unusedAccruedVacationDays: input.unusedAccruedVacationDays ?? 0,
        ytdTaxableEarningsPyg: ytdBase,
        preavisoGiven: input.preavisoGiven,
        ipsSubject: Boolean(emp.ips_subject ?? true),
        otherDeductionsPyg: input.otherDeductionsPyg ?? 0,
      });

      if (input.dryRun) {
        return {
          saved: false,
          settlementId: null,
          employeeId,
          empCode: String(emp.emp_code),
          fullName: String(emp.full_name),
          calculation: calc,
          payrollBatch: null,
        };
      }

      let batchId: number | null = null;
      let payrollBatch: Record<string, unknown> | null = null;

      if (input.createPayrollBatch && calc.grossSettlementPyg > 0) {
        const dim1 = emp.dim1_code ? String(emp.dim1_code) : null;
        const brId = emp.branch_id !== null ? Number(emp.branch_id) : null;
        const sevLines: CreatePayrollBatchInput['lines'] = [];
        if (calc.finalMonthSalaryPyg > 0) {
          sevLines.push({
            employeeId,
            conceptCode: 'LIQ_SALARIO_FINAL',
            conceptName: 'Días Trabajados Mes de Desvinculación',
            conceptType: 'EARNING',
            glAccountCode: '5.1.02.001',
            amountLc: calc.finalMonthSalaryPyg,
            dim1Code: dim1,
            branchId: brId,
          });
        }
        const vacIndemTotal =
          calc.vacationsCausedPyg +
          calc.vacationsProportionalPyg +
          calc.preavisoPyg +
          calc.indemnizacionPyg;
        if (vacIndemTotal > 0) {
          sevLines.push({
            employeeId,
            conceptCode: 'LIQ_INDEM_PREAV_VAC',
            conceptName: 'Preaviso, Indemnización y Vacaciones (Código Laboral PY)',
            conceptType: 'EARNING',
            glAccountCode: '5.1.02.004',
            amountLc: vacIndemTotal,
            dim1Code: dim1,
            branchId: brId,
          });
        }
        if (calc.aguinaldoProportionalPyg > 0) {
          sevLines.push({
            employeeId,
            conceptCode: 'LIQ_AGUI_PROP',
            conceptName: 'Aguinaldo Proporcional (Art. 245 CT)',
            conceptType: 'EARNING',
            glAccountCode: '5.1.02.003',
            amountLc: calc.aguinaldoProportionalPyg,
            dim1Code: dim1,
            branchId: brId,
          });
        }
        const employerIps =
          Boolean(emp.ips_subject ?? true) && calc.finalMonthSalaryPyg > 0
            ? Math.round(calc.finalMonthSalaryPyg * 0.165)
            : 0;
        if (employerIps > 0) {
          sevLines.push({
            employeeId,
            conceptCode: 'LIQ_IPS_PATRONAL',
            conceptName: 'IPS Patronal s/ Días Finales 16,5%',
            conceptType: 'EMPLOYER_CONTRIB',
            glAccountCode: '5.1.02.002',
            contraGlAccountCode: '2.1.03.002',
            amountLc: employerIps,
            dim1Code: dim1,
            branchId: brId,
          });
        }
        if (calc.ipsDeductionPyg > 0) {
          sevLines.push({
            employeeId,
            conceptCode: 'LIQ_IPS_OBRERO',
            conceptName: 'Retención IPS 9% s/ Días Trabajados',
            conceptType: 'DEDUCTION',
            glAccountCode: '2.1.03.002',
            amountLc: calc.ipsDeductionPyg,
            dim1Code: dim1,
            branchId: brId,
          });
        }
        if (calc.otherDeductionsPyg > 0) {
          sevLines.push({
            employeeId,
            conceptCode: 'LIQ_OTROS_DESC',
            conceptName: 'Otros Descuentos en Finiquito',
            conceptType: 'DEDUCTION',
            glAccountCode: '2.1.03.005',
            amountLc: calc.otherDeductionsPyg,
            dim1Code: dim1,
            branchId: brId,
          });
        }
        if (calc.netSettlementPyg > 0) {
          sevLines.push({
            employeeId,
            conceptCode: 'LIQ_NETO_PAGAR',
            conceptName: 'Neto Liquidación Final a Pagar',
            conceptType: 'NET_PAYABLE',
            glAccountCode: '2.1.03.001',
            amountLc: calc.netSettlementPyg,
            dim1Code: dim1,
            branchId: brId,
          });
        }

        const termDateClean = input.terminationDate.slice(0, 10);
        const batch = (await this.upsertPayrollBatchInTx(client, ctx, {
          batchCode: `LIQ-${String(emp.emp_code)}-${termDateClean.replace(/-/g, '')}`,
          payrollType: 'SEVERANCE',
          payPeriodFrom: `${termDateClean.slice(0, 8)}01`,
          payPeriodTo: termDateClean,
          postingDate: termDateClean,
          currencyCode: 'PYG',
          isConfidentialPosting: true,
          externalSourceRef: `SITTO-FINIQUITO-${employeeId}`,
          lines: sevLines,
        })) as Record<string, unknown>;
        batchId = Number(batch.payroll_batch_id);
        payrollBatch = batch;
      }

      const ins = await client.query(
        `INSERT INTO hr_py_final_settlements (
           company_id, employee_id, termination_date, termination_type, years_of_service,
           final_month_salary_pyg, vacations_caused_pyg, vacations_prop_pyg, aguinaldo_prop_pyg,
           preaviso_days, preaviso_pyg, indemnizacion_days, indemnizacion_pyg,
           ips_deduction_pyg, net_settlement_pyg, breakdown_json, payroll_batch_id, created_by
         ) VALUES (
           $1, $2, $3::DATE, $4, $5,
           $6, $7, $8, $9,
           $10, $11, $12, $13,
           $14, $15, $16::JSONB, $17, $18
         ) RETURNING settlement_id`,
        [
          ctx.companyId,
          employeeId,
          input.terminationDate.slice(0, 10),
          input.terminationType,
          calc.yearsOfService,
          calc.finalMonthSalaryPyg,
          calc.vacationsCausedPyg,
          calc.vacationsProportionalPyg,
          calc.aguinaldoProportionalPyg,
          calc.preavisoDays,
          calc.preavisoPyg,
          calc.indemnizacionDays,
          calc.indemnizacionPyg,
          calc.ipsDeductionPyg,
          calc.netSettlementPyg,
          JSON.stringify(calc),
          batchId,
          ctx.userId,
        ]
      );

      return {
        saved: true,
        settlementId: Number(ins.rows[0].settlement_id),
        employeeId,
        empCode: String(emp.emp_code),
        fullName: String(emp.full_name),
        calculation: calc,
        payrollBatch,
      };
    });

    if (!input.dryRun && input.executeOffboard) {
      const reasonCode =
        input.terminationType === 'DISMISSAL_UNJUSTIFIED' ||
        input.terminationType === 'DISMISSAL_JUSTIFIED'
          ? 'DISMISSAL'
          : input.terminationType === 'MUTUAL_AGREEMENT'
            ? 'MUTUAL_AGREEMENT'
            : 'VOLUNTARY_RESIGN';
      await this.offboardEmployee(ctx, employeeId, {
        terminationDate: input.terminationDate.slice(0, 10),
        terminationReasonCode: reasonCode,
        deactivateLinkedUser: true,
      });
    }

    return result;
  }
}
