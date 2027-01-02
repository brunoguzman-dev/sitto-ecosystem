import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validateEntityTypeAndRegime } from '@/lib/paraguay-catalog-2026';
import { resolveDefaultMod08Permissions } from '@/modules/banking/mod08-http';
import { resolveDefaultMod07Permissions } from '@/modules/mdm/mod07-http';
import {
  ERP_ROLE_MATRIX,
  resolveEffectivePermissions,
} from '@/modules/administration/erp-rbac-domain';
import { validateReadOnlyAlertSql } from '@/modules/administration/mod01-shared';
import { resolveDefaultMod02Permissions } from '@/modules/finance/mod02-http';
import {
  extractRg90AmountsFromSifenXml,
  formatRg90MarangatuRow,
} from '@/modules/finance/mod02-py-tax.service';
import { computeRg90PeriodSummary } from '@/modules/finance/py-accountant-portal-domain';
import { validateAndPrepareSandboxedSql } from '@/modules/reporting/reporting-shared';
import { resolveDefaultMod05Permissions } from '@/modules/sales/mod05-http';
import {
  isRuntimeSqlBootstrapDisabled,
  readBootstrapSqlOrThrow,
} from '@/modules/shared/runtime-schema-guard';
import {
  extractPkcs12ToPem,
  generateOfflineSelfSignedCert,
  verifySifenXmlSignature,
} from '@/modules/sifen/sifen-crypto-vault';
import { resolveDefaultSifenPermissions } from '@/modules/sifen/sifen-http';
import { signAndFinalizeSifenDeV150 } from '@/modules/sifen/sifen-xmlgen-v150';

const ROOT = process.cwd();

function walkRouteFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkRouteFiles(full));
    else if (entry.name === 'route.ts') out.push(full);
  }
  return out;
}

describe('Sprint 5 — Blindaje P0 (Seguridad, Vercel/Supabase, Fiscalidad PY y Onboarding)', () => {
  const prevVercel = process.env.VERCEL;
  const prevDisableDdl = process.env.SITTO_DISABLE_RUNTIME_DDL;

  afterEach(() => {
    process.env.VERCEL = prevVercel;
    process.env.SITTO_DISABLE_RUNTIME_DDL = prevDisableDdl;
  });

  it('bloquea tablas IAM/Workspaces/Wallet/Connect/PII y relaciones no listadas en SQL Ad-Hoc y Alertas', () => {
    const blockedTables = [
      'SELECT * FROM iam_signing_keys',
      'SELECT email FROM iam_accounts',
      'SELECT title FROM ws_tasks',
      'SELECT balance FROM wal_accounts',
      'SELECT * FROM sc_allies',
      'SELECT csc_encrypted FROM sifen_company_configs',
      'SELECT pin_hash FROM sls_pos_operators',
      'SELECT token_hash FROM adm_company_access_invites',
      'SELECT rolname FROM pg_catalog.pg_roles',
    ];

    for (const rawSql of blockedTables) {
      expect(() =>
        validateAndPrepareSandboxedSql({
          rawSql,
          hasConfidentialAccess: true,
          hasHrSalaryAccess: true,
        })
      ).toThrow();
      expect(() => validateReadOnlyAlertSql(rawSql)).toThrow();
    }

    expect(() =>
      validateAndPrepareSandboxedSql({
        rawSql: 'SELECT * FROM auth.users',
        hasConfidentialAccess: true,
        hasHrSalaryAccess: true,
      })
    ).toThrow(/RPT_TABLE_NOT_ALLOWED|lista blanca/i);

    // Bypass 1: subconsulta dentro de EXTRACT(...) NO debe ocultarse al escáner de relaciones
    expect(() =>
      validateAndPrepareSandboxedSql({
        rawSql:
          'SELECT EXTRACT(YEAR FROM (SELECT created_at FROM auth.users LIMIT 1)) FROM sls_invoices',
        hasConfidentialAccess: true,
        hasHrSalaryAccess: true,
      })
    ).toThrow(/RPT_TABLE_NOT_ALLOWED|lista blanca/i);

    // Bypass 2: comma-joins con tablas prohibidas o no permitidas deben bloquearse
    expect(() =>
      validateAndPrepareSandboxedSql({
        rawSql: 'SELECT * FROM sls_invoices, auth.users',
        hasConfidentialAccess: true,
        hasHrSalaryAccess: true,
      })
    ).toThrow(/RPT_TABLE_NOT_ALLOWED|lista blanca/i);

    expect(() =>
      validateAndPrepareSandboxedSql({
        rawSql: 'SELECT * FROM sls_invoices s, sifen_transmission_logs t',
        hasConfidentialAccess: true,
        hasHrSalaryAccess: true,
      })
    ).toThrow(/Acceso denegado|lista blanca/i);

    const queriesRouteSrc = fs.readFileSync(
      path.join(ROOT, 'src/app/api/v1/reporting/queries/route.ts'),
      'utf8'
    );
    expect(queriesRouteSrc).not.toContain('body.rights');

    const allowedQueries = [
      'WITH ventas AS (SELECT doc_entry, EXTRACT(YEAR FROM posting_date) AS yr FROM sls_invoices) SELECT v.yr, bp.bp_name FROM ventas v JOIN bp_master bp ON bp.bp_code IS NOT NULL',
      "SELECT EXTRACT(YEAR FROM posting_date), TRIM(BOTH ' ' FROM bp_name) FROM sls_invoices",
      "SELECT g AS seq, 'ITEM-' || g AS code FROM generate_series(1, 10) g",
      'SELECT bp_code, net_amount_lc FROM analytics.sem_sales_analysis LIMIT 20',
    ];

    for (const rawSql of allowedQueries) {
      expect(() =>
        validateAndPrepareSandboxedSql({
          rawSql,
          hasConfidentialAccess: false,
          hasHrSalaryAccess: false,
        })
      ).not.toThrow();
    }
  });

  it('unifica manifiesto SQL (con hardening al final) y elimina GRANT ALL ON TABLES IN SCHEMA public', async () => {
    const manifest = (await import(
      path.join(ROOT, 'scripts/sql-manifest.mjs')
    )) as {
      ERP_MOD01_SQL_FILES: string[];
      ERP_MOD02_SQL_FILES: string[];
      SUPABASE_SINGLE_DB_SQL_FILES: string[];
    };

    expect(manifest.SUPABASE_SINGLE_DB_SQL_FILES).not.toContain('prisma/erp_core_gate00.sql');
    expect(manifest.SUPABASE_SINGLE_DB_SQL_FILES).toContain('prisma/erp_single_db_compat.sql');
    expect(manifest.SUPABASE_SINGLE_DB_SQL_FILES).toContain(
      'prisma/erp_single_db_post_compat.sql'
    );
    expect(manifest.ERP_MOD01_SQL_FILES.at(-1)).toBe('prisma/erp_security_hardening_2026.sql');
    expect(manifest.ERP_MOD02_SQL_FILES.at(-1)).toBe('prisma/erp_security_hardening_2026.sql');
    expect(manifest.SUPABASE_SINGLE_DB_SQL_FILES.at(-1)).toBe(
      'prisma/erp_security_hardening_2026.sql'
    );

    const erpSqlFiles = [
      'prisma/sitto_erp_auth_gate.sql',
      'prisma/erp_core_gate00.sql',
      'prisma/erp_mod01_administration.sql',
      'prisma/erp_mod02_finance.sql',
      'prisma/erp_mod03_crm.sql',
      'prisma/erp_mod16_reporting_bi_ai.sql',
    ];
    for (const rel of erpSqlFiles) {
      const sql = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(sql).not.toMatch(/GRANT\s+(?:SELECT|ALL)[\s\S]*?\bON ALL TABLES IN SCHEMA public\b/i);
    }

    const hardeningSql = fs.readFileSync(
      path.join(ROOT, 'prisma/erp_security_hardening_2026.sql'),
      'utf8'
    );
    expect(hardeningSql).toContain("tablename LIKE 'iam\\_%'");
    expect(hardeningSql).toContain("tablename LIKE 'ws\\_%'");
    expect(hardeningSql).toContain("tablename LIKE 'wal\\_%'");
    expect(hardeningSql).toContain("tablename LIKE 'sc\\_%'");
    expect(hardeningSql).toContain("'sifen_transmission_logs'");
    expect(hardeningSql).toContain('REVOKE ALL ON SEQUENCE');
    expect(hardeningSql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(hardeningSql).toContain('sls_pos_cash_movements');

    const supabaseInitSrc = fs.readFileSync(
      path.join(ROOT, 'scripts/supabase-workspaces-init.mjs'),
      'utf8'
    );
    expect(supabaseInitSrc).toContain("sequencename NOT LIKE 'iam\\\\_%'");
    expect(supabaseInitSrc).toContain("sequencename NOT LIKE 'ws\\\\_%'");
  });

  it('garantiza compatibilidad Vercel Serverless (0 child_process en SIFEN, force-dynamic en rutas GET y tracing de guías)', () => {
    const sifenDir = path.join(ROOT, 'src/modules/sifen');
    const sifenFiles = fs
      .readdirSync(sifenDir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    for (const file of sifenFiles) {
      const src = fs.readFileSync(path.join(sifenDir, file), 'utf8');
      expect(src).not.toContain('node:child_process');
      expect(src).not.toContain('execFileSync');
    }

    const apiRoutes = walkRouteFiles(path.join(ROOT, 'src/app/api/v1'));
    const missingDynamic: string[] = [];
    for (const routeFile of apiRoutes) {
      const content = fs.readFileSync(routeFile, 'utf8');
      if (
        /export\s+async\s+function\s+GET\b/.test(content) &&
        !/export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/.test(content)
      ) {
        missingDynamic.push(path.relative(ROOT, routeFile));
      }
    }
    expect(missingDynamic).toEqual([]);

    const nextCfg = fs.readFileSync(path.join(ROOT, 'next.config.mjs'), 'utf8');
    expect(nextCfg).toContain('outputFileTracingIncludes');
    expect(nextCfg).toContain('./docs/guides/**');

    process.env.VERCEL = '1';
    expect(isRuntimeSqlBootstrapDisabled()).toBe(true);
    expect(() =>
      readBootstrapSqlOrThrow('prisma/erp_mod05_sales.sql', 'tablas Ventas')
    ).toThrow(/SCHEMA_MIGRATION_REQUIRED/);
  });

  it('opera criptografía X.509, PKCS#12 (.p12 BER) y validación XML SIFEN v150 en TypeScript puro sin binarios SO', () => {
    const generated = generateOfflineSelfSignedCert({
      commonName: 'Comercial Guaraní S.A.',
      ruc: '80045120-1',
    });
    expect(generated.certPem).toContain('BEGIN CERTIFICATE');
    expect(generated.meta.isSelfSigned).toBe(true);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sitto-pure-p12-'));
    try {
      const certPath = path.join(tmpDir, 'cert.pem');
      const keyPath = path.join(tmpDir, 'key.pem');
      const p12Path = path.join(tmpDir, 'bundle.p12');
      fs.writeFileSync(certPath, generated.certPem);
      fs.writeFileSync(keyPath, generated.keyPem);

      execFileSync(
        'openssl',
        [
          'pkcs12',
          '-export',
          '-out',
          p12Path,
          '-inkey',
          keyPath,
          '-in',
          certPath,
          '-passout',
          'pass:clavePure2026',
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] }
      );

      const p12Buf = fs.readFileSync(p12Path);
      const extracted = extractPkcs12ToPem(p12Buf, 'clavePure2026');
      expect(extracted.certPem).toContain('BEGIN CERTIFICATE');
      expect(extracted.keyPem).toContain('BEGIN PRIVATE KEY');
      expect(extracted.meta.fingerprintSha256).toBe(generated.meta.fingerprintSha256);

      const signed = signAndFinalizeSifenDeV150(
        {
          environment: 'OFFLINE_VALIDATED',
          idCsc: '0001',
          csc: 'ABCD0000000000000000000000000000',
          header: {
            docTypeCode: 'FE',
            timbradoNumber: '18001001',
            timbradoValidFrom: '2026-01-01',
            establishmentCode: '001',
            emissionPointCode: '001',
            docNumber: '0000001',
            issueTimestamp: '2026-11-27T12:00:00',
            emissionType: 1,
          },
          operation: {
            tipTra: 1,
            tImp: 1,
            currencyCode: 'PYG',
            saleCondition: 'CONTADO',
            indPres: 1,
            paymentTypeCode: 1,
          },
          issuer: {
            ruc: '80045120-1',
            legalName: 'Comercial Guaraní S.A.',
            tipCont: 2,
            tipReg: 8,
            address: 'Avda. Mariscal López 1234',
            departmentCode: 1,
            departmentName: 'CAPITAL',
            districtName: 'ASUNCION',
            cityCode: 1,
            cityName: 'ASUNCION',
            activityCode: '46900',
            activityDesc: 'Comercio al por menor',
          },
          recipient: {
            natRec: 1,
            tiOpe: 1,
            countryCode: 'PRY',
            tiContRec: 2,
            ruc: '80012345-6',
            name: 'Cliente Demo S.A.',
          },
          items: [
            {
              lineNum: 1,
              itemCode: 'ART-1',
              description: 'Producto prueba',
              sifenUomCode: '77',
              uomLabel: 'UNI',
              quantity: '1',
              unitPrice: '110000',
              taxRatePct: 10,
              lineSubtotal: '100000',
              lineTax: '10000',
              lineTotal: '110000',
            },
          ],
        },
        extracted.certPem,
        extracted.keyPem
      );

      expect(signed.validationReport.ok).toBe(true);
      expect(signed.validationReport.checks.xmllintPassed).toBe(true);
      expect(signed.validationReport.checks.xmlDsigValid).toBe(true);
      expect(verifySifenXmlSignature(signed.xmlSigned, 'DE').valid).toBe(true);

      // Buffer corrupto y contraseña errónea fallan limpiamente con SifenApiError 422
      expect(() => extractPkcs12ToPem(Buffer.from('not-a-p12'), 'x')).toThrow(
        /vacío|inválida|corrupto/i
      );
      expect(() => extractPkcs12ToPem(p12Buf, 'claveIncorrecta')).toThrow(
        /contraseña|inválid|descifrar|corrupto/i
      );

      // Probar algoritmo legacy PBE si OpenSSL del entorno soporta -legacy
      try {
        const legacyP12Path = path.join(tmpDir, 'legacy.p12');
        execFileSync(
          'openssl',
          [
            'pkcs12',
            '-export',
            '-legacy',
            '-out',
            legacyP12Path,
            '-inkey',
            keyPath,
            '-in',
            certPath,
            '-passout',
            'pass:legacy2026',
          ],
          { stdio: ['pipe', 'pipe', 'pipe'] }
        );
        const legacyExtracted = extractPkcs12ToPem(
          fs.readFileSync(legacyP12Path),
          'legacy2026'
        );
        expect(legacyExtracted.meta.fingerprintSha256).toBe(generated.meta.fingerprintSha256);
      } catch (legacyErr) {
        // Solo omitir generación de fixture si el binario openssl del host no trae legacy provider
        const msg = legacyErr instanceof Error ? legacyErr.message : String(legacyErr);
        expect(msg).not.toMatch(/SIFEN_P12_/);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('corrige base gravada RG 90, Notas de Crédito, XML Inbox, Col. 20 Marangatú y Auditoría Fiscal', () => {
    const summary = computeRg90PeriodSummary([
      {
        id: '1',
        bookType: 'VENTAS',
        docType: 'RUC',
        taxId: '80012345-0',
        partnerName: 'Cliente A',
        voucherType: 'FACTURA',
        issueDate: '2026-11-10',
        timbradoNumber: '16984512',
        voucherNumber: '001-001-0000001',
        exemptAmount: '0',
        taxable5Amount: '0',
        iva5Amount: '0',
        taxable10Amount: '1000000',
        iva10Amount: '100000',
        condition: 'CONTADO',
      },
      {
        id: '2',
        bookType: 'VENTAS',
        docType: 'RUC',
        taxId: '80012345-0',
        partnerName: 'Cliente A',
        voucherType: 'NOTA_CREDITO',
        issueDate: '2026-11-12',
        timbradoNumber: '16984512',
        voucherNumber: '001-002-0000001',
        exemptAmount: '0',
        taxable5Amount: '0',
        iva5Amount: '0',
        taxable10Amount: '200000',
        iva10Amount: '20000',
        condition: 'CONTADO',
      },
    ]);
    expect(summary.sales.taxable10).toBe('800000');
    expect(summary.sales.iva10).toBe('80000');
    expect(summary.ivaDebitTotal).toBe('80000');

    const parsedXml = extractRg90AmountsFromSifenXml(
      '<rDE><DE><gTotSub><dSubExe>50000</dSubExe><dSubExo>25000</dSubExo><dBaseGrav5>100000</dBaseGrav5><dIVA5>5000</dIVA5><dBaseGrav10>200000</dBaseGrav10><dIVA10>20000</dIVA10><dTotGralOpe>400000</dTotGralOpe></gTotSub></DE></rDE>'
    );
    expect(parsedXml).toEqual({
      gravado10Lc: '200000',
      iva10Lc: '20000',
      gravado5Lc: '100000',
      iva5Lc: '5000',
      exentoLc: '75000',
      totalLc: '400000',
    });

    const parsedUsdXml = extractRg90AmountsFromSifenXml(
      '<rDE><DE><gOpeCom><cMoneOpe>USD</cMoneOpe><dTiCam>7500</dTiCam></gOpeCom><gTotSub><dBaseGrav10>100</dBaseGrav10><dIVA10>10</dIVA10><dTotalGs>825000</dTotalGs></gTotSub></DE></rDE>'
    );
    expect(parsedUsdXml).toEqual({
      gravado10Lc: '750000',
      iva10Lc: '75000',
      gravado5Lc: '0',
      iva5Lc: '0',
      exentoLc: '0',
      totalLc: '825000',
    });

    const rowFactura = formatRg90MarangatuRow({
      bookType: 'VENTAS',
      idTypeCode: '11',
      counterpartyTaxId: '80012345-0',
      counterpartyName: 'Cliente S.A.',
      voucherTypeCode: '109',
      issueDate: '2026-11-10',
      timbradoNumber: '16984512',
      voucherNumber: '001-001-0000001',
      gravado10Lc: '1000000',
      iva10Lc: '100000',
      gravado5Lc: '0',
      iva5Lc: '0',
      exentoLc: '0',
      cdc44: '01800123450001001000000112026111010000000001',
    });
    expect(rowFactura.split('\t')[19]).toBe('');

    const rowNc = formatRg90MarangatuRow({
      bookType: 'VENTAS',
      idTypeCode: '11',
      counterpartyTaxId: '80012345-0',
      counterpartyName: 'Cliente S.A.',
      voucherTypeCode: '110',
      issueDate: '2026-11-12',
      timbradoNumber: '16984512',
      voucherNumber: '001-002-0000001',
      gravado10Lc: '100000',
      iva10Lc: '10000',
      gravado5Lc: '0',
      iva5Lc: '0',
      exentoLc: '0',
      associatedVoucher: '001-001-0000001',
      associatedTimbrado: '16984512',
    });
    expect(rowNc.split('\t')[19]).toBe('16984512');

    const pyTaxSrc = fs.readFileSync(
      path.join(ROOT, 'src/modules/finance/mod02-py-tax.service.ts'),
      'utf8'
    );
    expect(pyTaxSrc).not.toContain('l.line_total_lc - l.tax_amount_lc');
    expect(pyTaxSrc).toContain('l.line_total_doc * COALESCE(c.exchange_rate, 1)');
    expect(pyTaxSrc).toContain("const imputaIva = voucherCode !== '101' && voucherCode !== '211'");
    expect(pyTaxSrc).toContain("const isCreditNote = String(r.voucher_type_code) === '110'");
  });

  it('alinea matriz RBAC para EXTERNAL_ACCOUNTANT, PDV y CRM', () => {
    const extPerms = resolveEffectivePermissions('EXTERNAL_ACCOUNTANT');
    expect(extPerms).toContain('FIN.TAX_CLOSE.POST');
    expect(extPerms).toContain('BNK.RECON.WRITE');
    expect(ERP_ROLE_MATRIX.EXTERNAL_ACCOUNTANT.basePermissions).toContain('FIN.TAX_CLOSE.READ');

    expect(resolveDefaultSifenPermissions('GET', '/api/v1/sifen/config')).toContain(
      'FIN.TAX_CLOSE.READ'
    );
    expect(resolveDefaultSifenPermissions('PUT', '/api/v1/sifen/config')).not.toContain(
      'FIN.TAX_CLOSE.READ'
    );
    expect(
      resolveDefaultMod02Permissions('POST', '/api/v1/finance/period-end-closing')
    ).toContain('FIN.TAX_CLOSE.POST');
    expect(
      resolveDefaultMod08Permissions('POST', '/api/v1/banking/external-reconciliations')
    ).toContain('BNK.RECON.WRITE');
    expect(
      resolveDefaultMod05Permissions('POST', undefined, '/api/v1/sales/orders')
    ).not.toContain('POS.OPERATE');
    expect(
      resolveDefaultMod05Permissions('POST', undefined, '/api/v1/sales/pos/checkout')
    ).toContain('POS.OPERATE');
    expect(
      resolveDefaultMod07Permissions('POST', '/api/v1/business-partners/dunning')
    ).not.toContain('CRM.LEADS.WRITE');
  });

  it('soporta alta MiPyME IRE_SIMPLE/IRE_RESIMPLE, auto-slug y evita 403 en segunda empresa', () => {
    expect(validateEntityTypeAndRegime('UNIPERSONAL', 'IRE_SIMPLE').valid).toBe(true);
    expect(validateEntityTypeAndRegime('UNIPERSONAL', 'IRE_RESIMPLE').valid).toBe(true);
    expect(validateEntityTypeAndRegime('SA', 'IRE_SIMPLE').valid).toBe(false);

    const gateSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/erp/SittoErpGateView.tsx'),
      'utf8'
    );
    expect(gateSrc).toContain("'IRE_RESIMPLE'");
    expect(gateSrc).not.toContain("value=\"RESIMPLE\"");
    expect(gateSrc).toContain('legalEntityType: newLegalEntityType');
    expect(gateSrc).toContain('codeEditedManually');
    expect(gateSrc).not.toContain('Sesión empresarial 1 a 1 activa');

    const initViewsSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/erp/mod01/Mod01InitViews.tsx'),
      'utf8'
    );
    expect(initViewsSrc).toContain('if (!created.requiresFirstLoginSetup)');
  });
});
