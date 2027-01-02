import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseParaguayBankStatementCsv } from '@/modules/banking/py-bank-csv-domain';
import { normalizeParaguayPhoneToWaMe } from '@/modules/crm/crm-standalone-domain';
import { createQuickLeadBodySchema } from '@/lib/sitto-validation';
import {
  buildDefaultCompanyModules,
  ERP_ADVANCED_BETA_MODULE_CODES,
  ERP_CORE_MODULE_CODES,
} from '@/modules/administration/erp-tenant-modules-pg.service';
import { ERP_MODULE_CATALOG } from '@/erp/kernel/feature-flags';
import { ERP_INPUT } from '@/components/erp/ErpUiPrimitives';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Sprint 7 — CRM Equipo, Cockpit /erp, Mod 14/16, Bancos y UX Mobile 375px', () => {
  it('parsea extractos bancarios paraguayos multi-banco con encabezados previos y delimitadores diversos', () => {
    const itauCsv = [
      '\uFEFFBANCO ITAU PARAGUAY S.A.',
      'Cuenta: 700123456 - PYG',
      'Fecha;Nro. Comprobante;Concepto;Debito;Credito',
      '20/11/2026;TRX-001;COBRO QR CLIENTE;0;1.450.000',
      '21/11/2026;COM-002;COMISION MANTENIMIENTO;(250.000);0',
      '22/11/2026;DEB-003;DEBITO AUTOMATICO;250.000-;0',
    ].join('\n');

    const parsedItau = parseParaguayBankStatementCsv(itauCsv);
    expect(parsedItau).toHaveLength(3);
    expect(parsedItau[0]).toMatchObject({
      date: '2026-11-20',
      reference: 'TRX-001',
      debit: 0,
      credit: 1_450_000,
    });
    expect(parsedItau[1]).toMatchObject({
      date: '2026-11-21',
      reference: 'COM-002',
      debit: 250_000,
      credit: 0,
    });
    expect(parsedItau[2]).toMatchObject({
      date: '2026-11-22',
      reference: 'DEB-003',
      debit: 250_000,
      credit: 0,
    });

    const tsvCommaMoney = [
      'UENO BANK S.A.',
      'Fecha Movimiento\tReferencia\tDescripcion\tImporte',
      '2026-11-25\tSPI-998\tACREDITACION SPI\t1,450,000',
      '2026-11-26\tFEE-101\tARANCEL SPI\t-15,500',
    ].join('\n');

    const parsedTsv = parseParaguayBankStatementCsv(tsvCommaMoney);
    expect(parsedTsv).toHaveLength(2);
    expect(parsedTsv[0].credit).toBe(1_450_000);
    expect(parsedTsv[1].debit).toBe(15_500);

    const decimalFooterAndInvalidDate = [
      'Fecha;Referencia;Concepto;Debito;Credito',
      '27/11/2026;FX-001;DIFERENCIA CAMBIO;0;0.500',
      '05/28/2026;BAD-002;FECHA INVALIDA MM/DD;0;100.000',
      ';;TOTAL GENERAL;0;100.500',
    ].join('\n');

    const parsedEdge = parseParaguayBankStatementCsv(decimalFooterAndInvalidDate, '2026-11-30');
    expect(parsedEdge).toHaveLength(1);
    expect(parsedEdge[0]).toMatchObject({
      date: '2026-11-27',
      reference: 'FX-001',
      debit: 0,
      credit: 0.5,
    });
  });

  it('normaliza teléfonos móviles y líneas bajas del interior de Paraguay a formato wa.me', () => {
    expect(normalizeParaguayPhoneToWaMe('0981 555 123')).toBe('595981555123');
    expect(normalizeParaguayPhoneToWaMe('+595 0981 555 010')).toBe('595981555010');
    expect(normalizeParaguayPhoneToWaMe('(021) 444-556')).toBe('59521444556');
    expect(normalizeParaguayPhoneToWaMe('(061) 501-234')).toBe('59561501234');
    expect(normalizeParaguayPhoneToWaMe('071 202 300')).toBe('59571202300');
    expect(normalizeParaguayPhoneToWaMe('+595 971 112 233')).toBe('595971112233');
    expect(normalizeParaguayPhoneToWaMe('123')).toBeNull();

    const parsedQuickLead = createQuickLeadBodySchema.safeParse({
      fullName: 'Juan Pérez',
      contactOrCompanyName: '',
    });
    expect(parsedQuickLead.success).toBe(true);
  });

  it('registra prisma/erp_sprint7_analytics_and_modules_2026.sql con vistas semánticas reales, idempotencia y RLS estricto', () => {
    const sql = readSrc('prisma/erp_sprint7_analytics_and_modules_2026.sql');
    expect(sql).toContain('DROP VIEW IF EXISTS analytics.sem_sales_analysis');
    expect(sql).toContain('DROP VIEW IF EXISTS analytics.sem_inventory_status');
    expect(sql).toContain('DROP VIEW IF EXISTS analytics.sem_bp_receivables');
    expect(sql).toContain('CREATE VIEW analytics.sem_sales_analysis');
    expect(sql).toContain('CREATE VIEW analytics.sem_inventory_status');
    expect(sql).toContain('CREATE VIEW analytics.sem_bp_receivables');
    expect(sql).toContain('GRANT SELECT ON analytics.sem_sales_analysis');
    expect(sql).toContain('erp_app_user');
    expect(sql).toContain('erp_readonly_role');
    expect(sql).toContain('uq_sls_quotations_source_opp_active');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS adm_company_modules');
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('FORCE ROW LEVEL SECURITY');
    expect(sql).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON adm_company_modules TO erp_app_user');

    const manifest = readSrc('scripts/sql-manifest.mjs');
    const matches = manifest.match(/erp_sprint7_analytics_and_modules_2026\.sql/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(3);
  });

  it('separa 10 módulos Core activos de 6 módulos Beta Privada desactivados y deshabilita flags heredados', () => {
    const defaults = buildDefaultCompanyModules();
    expect(defaults).toHaveLength(16);
    const core = defaults.filter((m) => m.tier === 'CORE');
    const beta = defaults.filter((m) => m.tier === 'ADVANCED_BETA');
    expect(core.map((c) => c.moduleCode)).toEqual([...ERP_CORE_MODULE_CODES]);
    expect(beta.map((b) => b.moduleCode)).toEqual([...ERP_ADVANCED_BETA_MODULE_CODES]);
    expect(core.every((c) => c.isEnabled)).toBe(true);
    expect(beta.every((b) => !b.isEnabled)).toBe(true);
    expect(defaults.find((d) => d.moduleCode === '01')?.isCoreLocked).toBe(true);

    expect(ERP_MODULE_CATALOG.SITTO_WORKSPACES.enabledByDefaultOnSignup).toBe(false);
    expect(ERP_MODULE_CATALOG.SITTO_WALLET_INTERNAL.enabledByDefaultOnSignup).toBe(false);
  });

  it('verifica invariantes backend en Cockpit, Mod 01, Mod 03, Mod 08, Mod 14 y rutas API nuevas', () => {
    const reportingSql = readSrc('src/modules/reporting/reporting-postgres.service.ts');
    expect(reportingSql).toContain("c.account_code LIKE '1.1.01.%'");
    expect(reportingSql).toContain('c.is_cash_account = TRUE');
    expect(reportingSql).toContain('je.posting_date <= $2::DATE');

    const mod01Http = readSrc('src/modules/administration/mod01-http.ts');
    expect(mod01Http).toContain("pathname.startsWith('/api/v1/admin/modules')");

    const mod03Pg = readSrc('src/modules/crm/mod03-postgres.service.ts');
    expect(mod03Pg).toContain('assertBpVisibleInScopeInTx');
    expect(mod03Pg).toContain('23505');
    expect(mod03Pg).toContain('membership_status');

    const mod14 = readSrc('src/modules/hr/mod14-postgres.service.ts');
    expect(mod14).toContain('INSERT INTO sls_invoices');
    expect(mod14).toContain('nextAtomicDocNumInTx');
    expect(mod14).toContain('2.1.05.002');
    expect(mod14).toContain('2.1.03.004');
    expect(mod14).toContain('2.1.03.005');
    expect(mod14).toContain("process.env.VITEST === 'true'");

    const mod08 = readSrc('src/modules/banking/mod08-postgres.service.ts');
    expect(mod08).toContain('BNK_CHECK_NOT_MATURED');
    expect(mod08).toContain('1.1.01.006');
    expect(mod08).toContain('clearPostdatedCheck');
    expect(mod08).toContain("'ENDORSED'");
    expect(mod08).toContain('usedJeLines');

    const legacyUsersRoute = readSrc('src/app/api/v1/admin/users/route.ts');
    expect(legacyUsersRoute).toContain('LEGACY_USER_ENDPOINT_DEPRECATED');
    expect(legacyUsersRoute).toContain('status: 410');

    const responsiveTable = readSrc('src/components/erp/core/ErpResponsiveTable.tsx');
    expect(responsiveTable).toContain('mobileFullWidth');
    expect(responsiveTable).toContain('mobileNoTruncate');

    const bpScreens = readSrc('src/components/erp/mod07/ErpBpModule07Screens.tsx');
    const mobileActionsIdx = bpScreens.indexOf('mobileActions');
    expect(mobileActionsIdx).toBeGreaterThan(-1);
    expect(bpScreens.slice(mobileActionsIdx, mobileActionsIdx + 1200)).toContain('convertingLeadId');

    expect(
      fs.existsSync(path.join(ROOT, 'src/app/api/v1/banking/checks/received/[checkKey]/clear/route.ts'))
    ).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'src/app/api/v1/crm/team/route.ts'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'src/app/api/v1/crm/contacts/route.ts'))).toBe(true);
  });

  it('garantiza estándares Precision Studio v4.0: inputs 16px en móvil, ErpResponsiveTable en 7 módulos core y cero FormModeToolbar/jerga SAP', () => {
    expect(ERP_INPUT).toContain('text-[16px]');

    const coreModuleTableFiles = [
      'src/components/erp/mod01/Mod01RbacGovernancePanel.tsx',
      'src/components/erp/mod01/Mod01InitViews.tsx',
      'src/components/erp/mod02/Mod02CoaAndJournalViews.tsx',
      'src/components/erp/mod05/ErpSalesModule05Screens.tsx',
      'src/components/erp/mod06/Mod06PrePurchaseAndOrderViews.tsx',
      'src/components/erp/mod06/Mod06ApInvoicesAndReportsViews.tsx',
      'src/components/erp/mod07/ErpBpModule07Screens.tsx',
      'src/components/erp/mod08/ErpBankingModule08Screens.tsx',
      'src/components/erp/mod08/Mod08OperationsViews.tsx',
      'src/components/erp/mod09/ErpInventoryModule09Screens.tsx',
    ];
    for (const f of coreModuleTableFiles) {
      expect(readSrc(f)).toContain('<ErpResponsiveTable');
    }

    const shellFiles = [
      'src/components/erp/mod01/ErpAdminModule01Screens.tsx',
      'src/components/erp/mod02/ErpFinanceModule02Screens.tsx',
      'src/components/erp/ErpModuleScreenShell.tsx',
      'src/components/erp/core/MarketingDocumentLayout.tsx',
    ];
    for (const f of shellFiles) {
      expect(readSrc(f)).not.toContain('<FormModeToolbar');
    }

    expect(readSrc('src/components/erp/core/MarketingDocumentLayout.tsx')).not.toContain(
      'documento de marketing'
    );
    expect(readSrc('src/components/erp/core/FormModeToolbar.tsx')).not.toContain('Núcleo Core S00');
    expect(readSrc('src/components/erp/mod01/Mod01SifenMonitorView.tsx')).not.toContain(
      'ID / DocEntry'
    );
    expect(readSrc('src/components/erp/mod02/Mod02CoaAndJournalViews.tsx')).not.toContain(
      'Auto-Storno'
    );
  });
});
