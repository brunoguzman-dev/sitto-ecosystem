import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod14HrPgService } from '../mod14-postgres.service';
import { Mod14ApiError } from '../mod14-shared';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let hr: Mod14HrPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  hr = new Mod14HrPgService(pool);
  await hr.ensureMod14SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedHrCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `G14-${label}-${runTag}`,
    legalName: `HR Gate 13 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 2,
    enableBudget: false,
    budgetDeviationAction: 'WARN',
    isMultiBranchEnabled: false,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: c.companyId,
    userId: c.adminUserId,
    branchId: c.mainBranchId,
  };
  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-11-19', '7550');
  await finance.setExchangeRate(ctx, 'USD', '2026-11-30', '7550');
  await hr.ensureCompanyHrBootstrapped(ctx);
  return { ...c, ctx };
}

describe('Módulo 14 — Recursos Humanos (PostgreSQL Gate 13)', () => {
  it('1. Previene ciclos indirectos en el organigrama y resuelve relaciones Data Ownership Motor 6', async () => {
    const { ctx } = await seedHrCompany('ORG');

    const director = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'DIR-01',
      firstName: 'Marta',
      lastName: 'Ríos',
      jobTitle: 'Directora General',
      startDate: '2026-01-01',
    })) as { employeeId: number };

    const manager = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'GTE-01',
      firstName: 'Luis',
      lastName: 'Méndez',
      jobTitle: 'Gerente Comercial',
      managerEmpId: director.employeeId,
      startDate: '2026-01-15',
    })) as { employeeId: number };

    const sellerA = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'VEN-A',
      firstName: 'Andrea',
      lastName: 'Silva',
      jobTitle: 'Vendedora A',
      managerEmpId: manager.employeeId,
      startDate: '2026-02-01',
    })) as { employeeId: number };

    const sellerB = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'VEN-B',
      firstName: 'Jorge',
      lastName: 'Duarte',
      jobTitle: 'Vendedor B',
      managerEmpId: manager.employeeId,
      startDate: '2026-02-01',
    })) as { employeeId: number };

    // Intento de ciclo indirecto: Director -> Gerente -> Vendedor A -> Director
    await expect(
      hr.createOrUpdateEmployee(ctx, {
        employeeId: director.employeeId,
        empCode: 'DIR-01',
        firstName: 'Marta',
        lastName: 'Ríos',
        managerEmpId: sellerA.employeeId,
        startDate: '2026-01-01',
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'HR_ORG_CHART_CYCLE_DETECTED',
    });

    const relDirToA = await hr.resolveDataOwnershipRelation(ctx, director.employeeId, sellerA.employeeId);
    expect(relDirToA.relation).toBe('SUBORDINATE');

    const relAToDir = await hr.resolveDataOwnershipRelation(ctx, sellerA.employeeId, director.employeeId);
    expect(relAToDir.relation).toBe('MANAGER');

    const relAToB = await hr.resolveDataOwnershipRelation(ctx, sellerA.employeeId, sellerB.employeeId);
    expect(relAToB.relation).toBe('PEER');

    const relSelf = await hr.resolveDataOwnershipRelation(ctx, sellerA.employeeId, sellerA.employeeId);
    expect(relSelf.relation).toBe('SELF');
  });

  it('2. Aplica Field-Level Security RBAC, bloquea inferencia OData y audita lecturas en adm_pii_access_log', async () => {
    const { ctx } = await seedHrCompany('RBAC');

    await hr.createOrUpdateEmployee(ctx, {
      empCode: 'SEC-01',
      firstName: 'Clara',
      lastName: 'Acosta',
      startDate: '2026-03-01',
      personalData: { nationalId: '5012345', birthDate: '1990-04-10' },
      financialData: {
        salaryAmount: '12500000',
        salaryCurrency: 'PYG',
        salaryUnit: 'MONTHLY',
        employeeCostAmount: '95000',
        employeeCostCurrency: 'PYG',
        employeeCostUnit: 'HOURLY',
        bankAccount: '888001122',
      },
    });

    // Crear usuario no superusuario con SOLO HR.DIRECTORY.READ
    const { dirUserId, piiUserId } = await withMod02CompanyTx(pool, ctx, async (client) => {
      const u1 = await client.query(
        `INSERT INTO adm_users (company_id, user_code, full_name, is_superuser, is_active)
         VALUES ($1, 'dir_only', 'Usuario Directorio', FALSE, TRUE) RETURNING user_id`,
        [ctx.companyId]
      );
      const id1 = Number(u1.rows[0].user_id);
      await client.query(
        `INSERT INTO sec_user_permissions (company_id, subject_type, subject_id, perm_obj_id, access_level)
         VALUES ($1, 'USER', $2, 'HR.DIRECTORY.READ', 'READ_ONLY')`,
        [ctx.companyId, id1]
      );

      const u2 = await client.query(
        `INSERT INTO adm_users (company_id, user_code, full_name, is_superuser, is_active)
         VALUES ($1, 'pii_auditor', 'Auditor Talento', FALSE, TRUE) RETURNING user_id`,
        [ctx.companyId]
      );
      const id2 = Number(u2.rows[0].user_id);
      await client.query(
        `INSERT INTO sec_user_permissions (company_id, subject_type, subject_id, perm_obj_id, access_level)
         VALUES
           ($1, 'USER', $2, 'HR.DIRECTORY.READ', 'READ_ONLY'),
           ($1, 'USER', $2, 'HR.EMPLOYEE.PERSONAL_READ', 'READ_ONLY')`,
        [ctx.companyId, id2]
      );
      return { dirUserId: id1, piiUserId: id2 };
    });

    const dirCtx: Mod02Context = { ...ctx, userId: dirUserId };
    const dirList = await hr.listEmployees(dirCtx);
    expect(dirList.length).toBeGreaterThan(0);
    for (const emp of dirList) {
      expect(emp.personalData).toBeUndefined();
      expect(emp.financialData).toBeUndefined();
    }

    // Ataque de inferencia salarial vía $filter / $orderby
    await expect(
      hr.listEmployees(dirCtx, { filter: 'salaryAmount gt 0' })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'HR_RESTRICTED_FIELD_QUERY',
    });

    await expect(
      hr.listEmployees(dirCtx, { orderby: 'salaryAmount desc' })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'HR_RESTRICTED_FIELD_QUERY',
    });

    // Lectura autorizada con PERSONAL_READ debe retornar PII descifrada y auditar en adm_pii_access_log
    const piiCtx: Mod02Context = { ...ctx, userId: piiUserId };
    const piiList = await hr.listEmployees(piiCtx, { filter: "empCode eq 'SEC-01'" });
    expect(piiList).toHaveLength(1);
    expect((piiList[0].personalData as { nationalId: string }).nationalId).toBe('5012345');
    expect(piiList[0].financialData).toBeUndefined();

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const logRes = await client.query(
        `SELECT * FROM adm_pii_access_log
         WHERE company_id = $1 AND user_id = $2 AND entity_table = 'hr_employees'`,
        [ctx.companyId, piiUserId]
      );
      expect(logRes.rows.length).toBeGreaterThan(0);
    });
  });

  it('3. Cifra PII y cuenta bancaria en reposo (AES-256-GCM) sin exponer texto plano en PostgreSQL', async () => {
    const { ctx } = await seedHrCompany('CIPHER');

    const emp = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'PII-4125',
      firstName: 'Carlos',
      lastName: 'Benítez',
      startDate: '2026-03-01',
      personalData: { nationalId: '4125890', passportNum: 'PY-998877' },
      financialData: {
        salaryAmount: '9500000',
        salaryCurrency: 'PYG',
        salaryUnit: 'MONTHLY',
        employeeCostAmount: '78500',
        employeeCostCurrency: 'PYG',
        employeeCostUnit: 'HOURLY',
        bankCode: 'ITAU',
        bankAccount: '700482910',
      },
    })) as {
      employeeId: number;
      personalData: { nationalId: string; passportNum: string };
      financialData: { bankAccount: string };
    };

    expect(emp.personalData.nationalId).toBe('4125890');
    expect(emp.personalData.passportNum).toBe('PY-998877');
    expect(emp.financialData.bankAccount).toBe('700482910');

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const raw = await client.query(
        `SELECT national_id_encrypted, passport_num_encrypted, bank_account_encrypted, national_id_hash
         FROM hr_employees WHERE company_id = $1 AND employee_id = $2`,
        [ctx.companyId, emp.employeeId]
      );
      const r = raw.rows[0];
      expect(Buffer.isBuffer(r.national_id_encrypted)).toBe(true);
      expect(Buffer.isBuffer(r.bank_account_encrypted)).toBe(true);
      expect((r.national_id_encrypted as Buffer).toString('utf8')).not.toContain('4125890');
      expect((r.passport_num_encrypted as Buffer).toString('utf8')).not.toContain('PY-998877');
      expect((r.bank_account_encrypted as Buffer).toString('utf8')).not.toContain('700482910');
      expect(String(r.national_id_hash)).toHaveLength(64);
    });
  });

  it('4. Calcula ausencias descontando feriados, rechaza solapamientos y controla saldo vacacional', async () => {
    const { ctx } = await seedHrCompany('ABS');

    const emp = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'VAC-01',
      firstName: 'Lucía',
      lastName: 'Galeano',
      startDate: '2026-01-01',
      annualVacationDaysQuota: '12',
    })) as { employeeId: number };

    // Feriado el miércoles 2026-11-25 en semana Lunes 2026-11-23 .. Viernes 2026-11-27
    await hr.upsertHoliday(ctx, {
      holidayDate: '2026-11-25',
      description: 'Feriado de Prueba',
      capacityMultiplier: '0',
    });

    const abs1 = await hr.createAbsence(ctx, {
      employeeId: emp.employeeId,
      absenceTypeCode: 'VACATION',
      fromDate: '2026-11-23',
      toDate: '2026-11-27',
      reason: 'Vacaciones noviembre',
      autoApprove: true,
    });
    expect(abs1.durationDays).toBe('4.000000');

    // Solapamiento el jueves 2026-11-26 -> 409 HR_ABSENCE_DATE_OVERLAP
    await expect(
      hr.createAbsence(ctx, {
        employeeId: emp.employeeId,
        absenceTypeCode: 'VACATION',
        fromDate: '2026-11-26',
        toDate: '2026-11-26',
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'HR_ABSENCE_DATE_OVERLAP',
    });

    // Solicitar 10 días hábiles más (2026-12-07..2026-12-18 = 10 días -> 4 + 10 = 14 > 12) -> 422
    await expect(
      hr.createAbsence(ctx, {
        employeeId: emp.employeeId,
        absenceTypeCode: 'VACATION',
        fromDate: '2026-12-07',
        toDate: '2026-12-18',
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'HR_INSUFFICIENT_VACATION_BALANCE',
    });

    const bal = await hr.getVacationBalance(ctx, emp.employeeId, 2026);
    expect(bal.approvedUsedDays).toBe('4.00');
    expect(bal.availableDays).toBe('8.00');
  });

  it('5. Calcula costo de Hoja de Horas, previene solapamiento, congela costo tras aprobar y factura sin doble cobro', async () => {
    const { ctx } = await seedHrCompany('TS');

    await withMod02CompanyTx(pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code)
         VALUES ($1, 'C-TS-001', 'Cliente Consultoría S.A.', 'CUSTOMER', 'PYG')
         ON CONFLICT (company_id, bp_code) DO NOTHING`,
        [ctx.companyId]
      );
      await client.query(
        `INSERT INTO demo_items (company_id, item_code, name, unit_measure, unit_price_pyg, tax_rate_pct)
         VALUES ($1, 'SRV-MANO-OBRA-HR', 'Hora de Ingeniería de Campo', 'HR', 250000, 10)
         ON CONFLICT (company_id, item_code) DO NOTHING`,
        [ctx.companyId]
      );
    });

    const emp = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'TS-ENG-01',
      firstName: 'Mateo',
      lastName: 'Ibarra',
      startDate: '2026-01-01',
      financialData: {
        salaryAmount: '10000000',
        salaryCurrency: 'PYG',
        salaryUnit: 'MONTHLY',
        employeeCostAmount: '100',
        employeeCostCurrency: 'PYG',
        employeeCostUnit: 'HOURLY',
      },
    })) as { employeeId: number };

    // FIELD_REPAIR tiene cost_multiplier = 1.50 -> 100 * 1.50 = 150/h; 240 min (4h) = 600.00
    const created = await hr.createOrUpdateTimesheet(ctx, {
      employeeId: emp.employeeId,
      dateFrom: '2026-11-16',
      dateTo: '2026-11-22',
      lines: [
        {
          workDate: '2026-11-19',
          startTime: '08:00:00',
          endTime: '12:00:00',
          breakMinutes: 0,
          billableMinutes: 180,
          nonBillableMinutes: 60,
          tsActTypeCode: 'FIELD_REPAIR',
          bpCode: 'C-TS-001',
          projectCode: 'PRJ-TS-2026',
          laborItemCode: 'SRV-MANO-OBRA-HR',
        },
      ],
    });

    const tsEntry = Number((created.timesheet as { ts_entry: number }).ts_entry);
    expect(Number((created.timesheet as { total_labor_cost_lc: string }).total_labor_cost_lc)).toBe(600);

    // Intento de crear segunda hoja solapada el mismo día (11:00..15:00) -> 409 HR_TIMESHEET_TIME_OVERLAP
    await expect(
      hr.createOrUpdateTimesheet(ctx, {
        employeeId: emp.employeeId,
        dateFrom: '2026-11-16',
        dateTo: '2026-11-22',
        lines: [
          {
            workDate: '2026-11-19',
            startTime: '11:00:00',
            endTime: '15:00:00',
            breakMinutes: 0,
            billableMinutes: 240,
            nonBillableMinutes: 0,
            tsActTypeCode: 'CONSULTING',
          },
        ],
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'HR_TIMESHEET_TIME_OVERLAP',
    });

    await hr.transitionTimesheet(ctx, tsEntry, 'submit');
    const approved = await hr.transitionTimesheet(ctx, tsEntry, 'approve');
    expect(approved.status).toBe('APPROVED');

    // Aumento retroactivo de employeeCostAmount NO debe alterar costo histórico aprobado (600.00)
    await hr.createOrUpdateEmployee(ctx, {
      employeeId: emp.employeeId,
      empCode: 'TS-ENG-01',
      firstName: 'Mateo',
      lastName: 'Ibarra',
      startDate: '2026-01-01',
      financialData: {
        employeeCostAmount: '500',
        employeeCostUnit: 'HOURLY',
      },
    });
    const afterRaise = await hr.listTimesheets(ctx, emp.employeeId);
    expect(Number(afterRaise[0].total_labor_cost_lc)).toBe(600);

    // Facturar al cliente -> 180 min = 3.0000 horas
    const billed1 = await hr.billTimeSheetsToInvoice(ctx, {
      tsEntry,
      postingDate: '2026-11-19',
    });
    expect(billed1.billedLinesCount).toBe(1);
    expect(billed1.totalBilledHours).toBe('3.0000');
    expect(billed1.createdInvoices).toHaveLength(1);

    // Re-ejecutar facturación NO debe duplicar facturas
    const billed2 = await hr.billTimeSheetsToInvoice(ctx, {
      tsEntry,
      postingDate: '2026-11-19',
    });
    expect(billed2.billedLinesCount).toBe(0);
    expect(billed2.createdInvoices).toHaveLength(0);
  });

  it('6. Puente de Nómina Externa: valida cuadre 5 empleados, contabiliza asiento confidencial 5D y genera ISO 20022 pain.001', async () => {
    const { ctx } = await seedHrCompany('PAY');

    const employees: Array<{ employeeId: number; fullName: string }> = [];
    for (let i = 1; i <= 5; i++) {
      const e = (await hr.createOrUpdateEmployee(ctx, {
        empCode: `PAY-0${i}`,
        firstName: `Empleado${i}`,
        lastName: `ApellidoSecreto${i}`,
        startDate: '2026-01-01',
        dim1Code: i <= 3 ? 'ADM' : 'COM',
        financialData: {
          salaryAmount: String(5000000 + i * 500000),
          salaryCurrency: 'PYG',
          salaryUnit: 'MONTHLY',
          bankCode: 'ITAU',
          bankAccount: `700100${i}`,
        },
      })) as { employeeId: number; fullName: string };
      employees.push(e);
    }

    const buildLines = (corruptFirstNet: boolean) =>
      employees.flatMap((emp, idx) => {
        const gross = 5000000 + (idx + 1) * 500000;
        const deduct = Math.round(gross * 0.09);
        const net = corruptFirstNet && idx === 0 ? gross - deduct + 1000 : gross - deduct;
        const patron = Math.round(gross * 0.165);
        const dim1 = idx < 3 ? 'ADM' : 'COM';
        return [
          {
            employeeId: emp.employeeId,
            conceptCode: 'SUELDO',
            conceptName: 'Haber Mensual',
            conceptType: 'EARNING' as const,
            glAccountCode: '5.1.02.001',
            amountLc: String(gross),
            dim1Code: dim1,
          },
          {
            employeeId: emp.employeeId,
            conceptCode: 'IPS_PATRON',
            conceptName: 'Aporte Patronal IPS',
            conceptType: 'EMPLOYER_CONTRIB' as const,
            glAccountCode: '5.1.02.002',
            contraGlAccountCode: '2.1.03.002',
            amountLc: String(patron),
            dim1Code: dim1,
          },
          {
            employeeId: emp.employeeId,
            conceptCode: 'IPS_OBRERO',
            conceptName: 'Retención IPS 9%',
            conceptType: 'DEDUCTION' as const,
            glAccountCode: '2.1.03.002',
            amountLc: String(deduct),
            dim1Code: dim1,
          },
          {
            employeeId: emp.employeeId,
            conceptCode: 'NETO',
            conceptName: 'Sueldo Neto',
            conceptType: 'NET_PAYABLE' as const,
            glAccountCode: '2.1.03.001',
            amountLc: String(net),
            dim1Code: dim1,
          },
        ];
      });

    const badBatch = (await hr.createOrUpdatePayrollBatch(ctx, {
      batchCode: `NOM-BAD-${runTag}`,
      payPeriodFrom: '2026-11-01',
      payPeriodTo: '2026-11-30',
      postingDate: '2026-11-30',
      lines: buildLines(true),
    })) as { payroll_batch_id: number };

    await expect(hr.postPayrollBatch(ctx, Number(badBatch.payroll_batch_id))).rejects.toMatchObject({
      statusCode: 422,
      code: 'HR_PAYROLL_EMPLOYEE_UNBALANCED',
    });

    const goodBatch = (await hr.createOrUpdatePayrollBatch(ctx, {
      batchCode: `NOM-OK-${runTag}`,
      payPeriodFrom: '2026-11-01',
      payPeriodTo: '2026-11-30',
      postingDate: '2026-11-30',
      isConfidentialPosting: true,
      lines: buildLines(false),
    })) as { payroll_batch_id: number };

    const posted = await hr.postPayrollBatch(ctx, Number(goodBatch.payroll_batch_id));
    expect(posted.status).toBe('POSTED');
    expect(posted.journalEntry.totalDebitLc).toBe(posted.journalEntry.totalCreditLc);
    expect(posted.journalEntry.totalDebitSc).toBe(posted.journalEntry.totalCreditSc);

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const jeLines = await client.query(
        `SELECT l.line_memo, l.dim1_code, c.is_confidential
         FROM fin_journal_entry_lines l
         JOIN fin_chart_of_accounts c ON c.account_id = l.account_id
         WHERE l.company_id = $1 AND l.trans_id = $2`,
        [ctx.companyId, posted.journalEntry.transId]
      );
      expect(jeLines.rows.length).toBeGreaterThan(0);
      const dims = new Set(jeLines.rows.map((r) => String(r.dim1_code)));
      expect(dims.has('ADM')).toBe(true);
      expect(dims.has('COM')).toBe(true);
      for (const r of jeLines.rows) {
        expect(Boolean(r.is_confidential)).toBe(true);
        const memo = String(r.line_memo);
        for (const emp of employees) {
          expect(memo).not.toContain(`ApellidoSecreto`);
          expect(memo).not.toContain(emp.fullName);
        }
      }
    });

    const bankFile = await hr.generatePayrollBankFile(ctx, Number(goodBatch.payroll_batch_id), {
      executionDate: '2026-11-30',
    });
    expect(bankFile.txCount).toBe(5);
    expect(bankFile.xml).toContain('pain.001.001.03');
    expect(bankFile.xml).toContain('<BtchBookg>true</BtchBookg>');
    expect(bankFile.xml).toContain('<NbOfTxs>5</NbOfTxs>');
  });

  it('7. Asistente de Desvinculación (offboard) desactiva usuario, reasigna subordinados, audita pendientes y anonimiza GDPR', async () => {
    const { ctx } = await seedHrCompany('OFF');

    const linkedUserId = await withMod02CompanyTx(pool, ctx, async (client) => {
      const u = await client.query(
        `INSERT INTO adm_users (company_id, user_code, full_name, is_superuser, is_active)
         VALUES ($1, 'jefe_salida', 'Jefe Saliente', FALSE, TRUE) RETURNING user_id`,
        [ctx.companyId]
      );
      return Number(u.rows[0].user_id);
    });

    const outgoingMgr = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'OFF-MGR',
      firstName: 'Esteban',
      lastName: 'Morales',
      linkedUserId,
      defaultVanWarehouseCode: 'ALM-VAN-OFF1',
      startDate: '2026-01-01',
    })) as { employeeId: number };

    const replacementMgr = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'NEW-MGR',
      firstName: 'Patricia',
      lastName: 'Núñez',
      startDate: '2026-01-01',
    })) as { employeeId: number };

    const sub1 = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'SUB-01',
      firstName: 'Raúl',
      lastName: 'Vega',
      managerEmpId: outgoingMgr.employeeId,
      startDate: '2026-02-01',
    })) as { employeeId: number };

    const sub2 = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'SUB-02',
      firstName: 'Gisela',
      lastName: 'Ortiz',
      managerEmpId: outgoingMgr.employeeId,
      startDate: '2026-02-01',
    })) as { employeeId: number };

    // Crear hoja de horas histórica para verificar preservación tras anonimización GDPR
    await hr.createOrUpdateTimesheet(ctx, {
      employeeId: outgoingMgr.employeeId,
      dateFrom: '2026-11-16',
      dateTo: '2026-11-22',
      lines: [
        {
          workDate: '2026-11-19',
          startTime: '09:00:00',
          endTime: '11:00:00',
          breakMinutes: 0,
          billableMinutes: 120,
          nonBillableMinutes: 0,
          tsActTypeCode: 'CONSULTING',
        },
      ],
    });

    const offRes = await hr.offboardEmployee(ctx, outgoingMgr.employeeId, {
      terminationDate: '2026-11-30',
      terminationReasonCode: 'VOLUNTARY_RESIGN',
      deactivateLinkedUser: true,
      reassignSubordinatesToEmpId: replacementMgr.employeeId,
    });

    expect(offRes.deactivatedUserId).toBe(linkedUserId);
    expect(offRes.reassignedSubordinatesCount).toBe(2);
    expect((offRes.employee as { isActive: boolean }).isActive).toBe(false);

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const uChk = await client.query(
        `SELECT is_active FROM adm_users WHERE company_id = $1 AND user_id = $2`,
        [ctx.companyId, linkedUserId]
      );
      expect(Boolean(uChk.rows[0].is_active)).toBe(false);

      const sChk = await client.query(
        `SELECT employee_id, manager_emp_id FROM hr_employees
         WHERE company_id = $1 AND employee_id = ANY($2::bigint[])`,
        [ctx.companyId, [sub1.employeeId, sub2.employeeId]]
      );
      for (const row of sChk.rows) {
        expect(Number(row.manager_emp_id)).toBe(replacementMgr.employeeId);
      }
    });

    // Anonimización GDPR preserva employee_id y hojas de horas históricas
    const anon = await hr.anonymizeEmployee(ctx, outgoingMgr.employeeId);
    expect(Boolean(anon.is_anonymized)).toBe(true);
    expect(String(anon.full_name)).toContain(`EX-EMPLEADO #${outgoingMgr.employeeId}`);

    const tsPreserved = await hr.listTimesheets(ctx, outgoingMgr.employeeId);
    expect(tsPreserved.length).toBeGreaterThan(0);
  });
});
