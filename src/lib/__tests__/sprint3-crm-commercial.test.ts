import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCrmContactsCsv,
  buildWhatsAppCommercialUrl,
  normalizeLeadDuplicateKeys,
  normalizeParaguayPhoneToWaMe,
  parseCrmAmountInput,
  parseCrmLeadsCsv,
  validateLeadQualificationInput,
  type CrmBusinessPartnerSummaryDto,
} from '@/modules/crm/crm-standalone-domain';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Sprint 3 — Estabilización Comercial de Sitto CRM', () => {
  describe('Dominio comercial Paraguay (WhatsApp, CI, duplicados, CSV)', () => {
    it('normaliza números móviles y fijos paraguayos a formato wa.me/595', () => {
      expect(normalizeParaguayPhoneToWaMe('0981 555 010')).toBe('595981555010');
      expect(normalizeParaguayPhoneToWaMe('+595 982-123-456')).toBe('595982123456');
      expect(normalizeParaguayPhoneToWaMe('981555010')).toBe('595981555010');
      expect(normalizeParaguayPhoneToWaMe('00595971444333')).toBe('595971444333');
      expect(normalizeParaguayPhoneToWaMe('021 445 678')).toBe('59521445678');
      expect(normalizeParaguayPhoneToWaMe('123')).toBeNull();
      expect(normalizeParaguayPhoneToWaMe('')).toBeNull();

      expect(buildWhatsAppCommercialUrl('0981 555 010')).toBe('https://wa.me/595981555010');
      expect(buildWhatsAppCommercialUrl('0981 555 010', 'Hola consulta')).toBe(
        'https://wa.me/595981555010?text=Hola%20consulta'
      );
      expect(buildWhatsAppCommercialUrl('no-valido')).toBeNull();
    });

    it('permite promover leads con Cédula (CI) y RUC a CUSTOMER por defecto', () => {
      const ciRes = validateLeadQualificationInput({
        fiscalDocType: 'CI',
        taxId: '4567890',
      });
      expect(ciRes.ok).toBe(true);
      expect(ciRes.data?.promoteToCustomer).toBe(true);

      const rucRes = validateLeadQualificationInput({
        fiscalDocType: 'RUC',
        taxId: '80012345-0',
      });
      expect(rucRes.ok).toBe(true);
      expect(rucRes.data?.promoteToCustomer).toBe(true);

      const innRes = validateLeadQualificationInput({
        fiscalDocType: 'INNOMINADO',
      });
      expect(innRes.ok).toBe(true);
      expect(innRes.data?.promoteToCustomer).toBe(false);

      const ciNoPromote = validateLeadQualificationInput({
        fiscalDocType: 'CI',
        taxId: '4567890',
        promoteToCustomer: false,
      });
      expect(ciNoPromote.ok).toBe(true);
      expect(ciNoPromote.data?.promoteToCustomer).toBe(false);
    });

    it('normaliza claves de detección de duplicados (RUC, cola de 8 dígitos y email)', () => {
      const k1 = normalizeLeadDuplicateKeys({
        taxId: ' 80012345-0 ',
        phone: '+595 981 555 010',
        email: '  Ventas@Comercio.COM.PY ',
      });
      const k2 = normalizeLeadDuplicateKeys({
        taxId: '80012345-0',
        phone: '0981-555-010',
        email: 'ventas@comercio.com.py',
      });
      expect(k1.normalizedTaxId).toBe(k2.normalizedTaxId);
      expect(k1.normalizedPhoneTail).toBe('81555010');
      expect(k1.normalizedPhoneTail).toBe(k2.normalizedPhoneTail);
      expect(k1.normalizedEmail).toBe('ventas@comercio.com.py');
    });

    it('parsea montos en formatos paraguayos e internacionales (4.500.000, Gs., 1.250,50, USD)', () => {
      expect(parseCrmAmountInput('4.500.000')).toBe(4500000);
      expect(parseCrmAmountInput('Gs. 4.500.000')).toBe(4500000);
      expect(parseCrmAmountInput('1.250,50')).toBe(1250.5);
      expect(parseCrmAmountInput('USD 1,250.50')).toBe(1250.5);
      expect(parseCrmAmountInput('250.000')).toBe(250000);
      expect(parseCrmAmountInput('')).toBeNull();
      expect(Number.isNaN(parseCrmAmountInput('-500'))).toBe(true);
      expect(Number.isNaN(parseCrmAmountInput('abc'))).toBe(true);

      const csvFormattedAmount = `Nombre;Telefono;Monto;Moneda
Comercio PY;0981 555 010;"4.500.000";PYG`;
      const parsed = parseCrmLeadsCsv(csvFormattedAmount, 100);
      expect(parsed.errors).toHaveLength(0);
      expect(parsed.rows[0].estimatedAmount).toBe(4500000);
    });

    it('parsea CSV con separador coma o punto y coma, BOM y validación de filas', () => {
      const csvSemicolon = `\uFEFFNombre;Teléfono;Correo;Ciudad;Monto;Moneda;Notas
"Ferretería Ñandutí";0981 444 555;;Luque;3500000;PYG;"Pedido presupuesto"
"Sin contacto";;;;1000;PYG;
Tech Paraguay;;hola@tech.com.py;Asunción;1200;USD;Interés web`;

      const parsed = parseCrmLeadsCsv(csvSemicolon, 100);
      expect(parsed.rows).toHaveLength(2);
      expect(parsed.errors).toHaveLength(1);
      expect(parsed.errors[0].rowNumber).toBe(3);
      expect(parsed.rows[0].contactOrCompanyName).toBe('Ferretería Ñandutí');
      expect(parsed.rows[0].currencyCode).toBe('PYG');
      expect(parsed.rows[1].currencyCode).toBe('USD');
      expect(parsed.rows[1].estimatedAmount).toBe(1200);
    });

    it('exporta contactos en CSV UTF-8 neutralizando inyección de fórmulas (=+-@)', () => {
      const sample: CrmBusinessPartnerSummaryDto[] = [
        {
          bpId: 1,
          bpCode: 'LD-001',
          bpName: '=CMD("calc")',
          bpType: 'LEAD',
          taxId: null,
          consentMarketing: true,
          email: 'a@b.py',
          phone: '0981555010',
          pyCityName: 'Asunción',
          remarks: '+HYPERLINK',
        },
      ];
      const csv = buildCrmContactsCsv(sample);
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain(`"'=CMD(""calc"")"`);
      expect(csv).toContain(`'+HYPERLINK`);
    });
  });

  describe('Contratos de seguridad, alcance y correcciones P0 en backend y UI', () => {
    it('P0-1: CrmOpportunitySidePeek exige motivo de pérdida antes de cerrar LOST y permite reabrir', () => {
      const sidePeek = readProjectFile('src/components/crm/CrmOpportunitySidePeek.tsx');
      expect(sidePeek).toContain('lostConfirmOpen');
      expect(sidePeek).toContain('crm-lost-reason');
      expect(sidePeek).toContain('reopenOpportunity');
      expect(sidePeek).toContain('updateOpportunity');
      expect(sidePeek).toContain('buildWhatsAppCommercialUrl');
      expect(sidePeek).not.toMatch(/closeOpportunity\(opp\.oppId,\s*['"]LOST['"]\)/);
    });

    it('P0-2: Setup catalog alinea reasons y opportunity-reasons', () => {
      const settings = readProjectFile('src/components/crm/CrmSettingsView.tsx');
      const svc = readProjectFile('src/modules/crm/mod03-postgres.service.ts');
      expect(settings).toContain("createCatalogEntry('reasons'");
      expect(svc).toContain("case 'reasons':");
      expect(svc).toContain("case 'opportunity-reasons':");
    });

    it('P0-3: +1 día reprograma la actividad vía PATCH /api/v1/crm/activities y no /snooze', () => {
      const ctxProvider = readProjectFile('src/components/crm/CrmContextProvider.tsx');
      expect(ctxProvider).toContain("sittoErpFetch('/api/v1/crm/activities'");
      expect(ctxProvider).toContain("scope: 'THIS_ONLY'");
      expect(ctxProvider).not.toContain('/snooze');
    });

    it('P0-4, P0-5 y P0-6: mod03-postgres y overview garantizan currency/rate, activities open-first PK lookup y dataScope fail-closed', () => {
      const svc = readProjectFile('src/modules/crm/mod03-postgres.service.ts');
      const overview = readProjectFile('src/app/api/v1/crm/overview/route.ts');

      // P0-4 currencyCode + exchange_rate en updateOpportunity & qualifyLead & convertOpportunityToQuotation
      expect(svc).toContain('currency_code = $28');
      expect(svc).toContain('exchange_rate = $29');
      expect(svc).toContain('currencyCode: data.currencyCode');
      expect(svc).toContain('exchangeRate: oppMeta.exchangeRate');

      // P0-5 actividades ordenadas open-first + lookup PK en follow-up
      expect(svc).toContain('ORDER BY a.is_closed ASC');
      expect(svc).toContain('SELECT * FROM crm_activities WHERE company_id = $1 AND activity_id = $2');

      // P0-6 BRANCH fail-closed & OWN includes salesperson_id/owner_employee_id + assertOppInScope
      expect(svc).toContain('cardinality($6::BIGINT[]) > 0');
      expect(svc).not.toContain('cardinality($6::BIGINT[]) = 0');
      expect(svc).toContain('salesperson_id = $5 OR owner_employee_id = $5');
      expect(svc).toContain('assertOppInScope');
      expect(svc).toContain('assertActivityInScope');

      // overview usa listScopedBusinessPartners en vez de query sin límite
      expect(overview).toContain('service.listScopedBusinessPartners(ctx, { limit: 100 })');
      expect(overview).not.toContain('FROM bp_master');
    });

    it('P0-7 y P1: CrmLeadsView usa /api/v1/crm/leads scoped, CrmQualifyLeadModal permite promover CI y existen rutas CSV/contactos B2B', () => {
      const leadsView = readProjectFile('src/components/crm/CrmLeadsView.tsx');
      const qualifyModal = readProjectFile('src/components/crm/CrmQualifyLeadModal.tsx');
      const contactsView = readProjectFile('src/components/crm/CrmContactsView.tsx');
      const pipelineView = readProjectFile('src/components/crm/CrmPipelineView.tsx');

      expect(leadsView).toContain("'/api/v1/crm/leads'");
      expect(leadsView).toContain('Importar CSV');
      expect(qualifyModal).toContain("promoteToCustomer");
      expect(qualifyModal).toContain("opt.id === 'RUC' || opt.id === 'CI'");
      expect(contactsView).toContain('CrmContactDetailDrawer');
      expect(pipelineView).toContain('xl:grid-cols-5');

      expect(fs.existsSync(path.join(ROOT, 'prisma/erp_sprint3_crm_commercial_2026.sql'))).toBe(true);
      expect(fs.existsSync(path.join(ROOT, 'src/app/api/v1/crm/leads/import-csv/route.ts'))).toBe(true);
      expect(fs.existsSync(path.join(ROOT, 'src/app/api/v1/crm/contacts/[bpId]/route.ts'))).toBe(true);
      expect(fs.existsSync(path.join(ROOT, 'src/app/api/v1/crm/contacts/[bpId]/persons/route.ts'))).toBe(true);
      expect(
        fs.existsSync(path.join(ROOT, 'src/app/api/v1/crm/contacts/[bpId]/persons/[contactId]/route.ts'))
      ).toBe(true);
    });

    it('Cierre post-auditoría: SQL to_regclass, dataScope fail-closed en interests/snooze/calendar/createOpp/ROI y validación import-csv/taxDoc', () => {
      const sql = readProjectFile('prisma/erp_sprint3_crm_commercial_2026.sql');
      const svc = readProjectFile('src/modules/crm/mod03-postgres.service.ts');
      const importCsvRoute = readProjectFile('src/app/api/v1/crm/leads/import-csv/route.ts');
      const calendarRoute = readProjectFile('src/app/api/v1/crm/calendar/route.ts');
      const contactsView = readProjectFile('src/components/crm/CrmContactsView.tsx');

      expect(sql).toContain("to_regclass('public.crm_activities')");
      expect(sql).toContain("to_regclass('public.bp_master')");
      expect(sql).toContain("to_regclass('public.bp_contacts')");

      expect(svc).toContain('assertActivityInScopeInTx');
      expect(svc).toContain('LIMIT 200');
      expect(svc).toContain("throw new Mod03ApiError(\n            403,\n            'CRM_SCOPE_FORBIDDEN',\n            'No tenés sucursales asignadas para crear oportunidades.'");
      expect(svc).toContain('resolvedBranchId');
      expect(svc).toContain("if ((mode === 'RUC' || mode === 'CI') && !rawTax)");

      expect(importCsvRoute).toContain('CRM_IMPORT_LIMIT_EXCEEDED');
      expect(importCsvRoute).toContain('validateQuickLeadInput');
      expect(calendarRoute).toContain("'Cache-Control': 'no-store'");
      expect(contactsView).toContain('detailBpId');
    });
  });
});
