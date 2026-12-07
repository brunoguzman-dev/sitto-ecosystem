#!/usr/bin/env node
/**
 * Script maestro e idempotente para poblar con datos reales las 4 bases de datos
 * PostgreSQL del ecosistema Sitto:
 *   1. sitto_iam_db       -> Cuentas Sitto ID reales (PBKDF2-SHA256-120K) + perfiles
 *   2. sitto_erp_db       -> Empresas reales, políticas de acceso y usuarios federados
 *   3. sitto_erp_mod01_db -> Configuración de sociedad, sucursal MAIN, períodos 2026 y usuarios
 *   4. sitto_erp_mod02_db -> Plan de cuentas 8 cajones, inventario, clientes B2B PY,
 *                            asientos S03, flujos O2C 5 pasos, eventos y tarjetas Kanban
 *
 * Uso:
 *   npm run db:seed:real
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;

const URLS = {
  iam:
    process.env.IAM_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db',
  workspaces:
    process.env.WORKSPACES_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_db',
  erpGate:
    process.env.ERP_GATE_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_db',
  mod01:
    process.env.MOD01_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_db',
  mod02:
    process.env.MOD02_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db',
};

function buildPgPoolConfig(cs) {
  let cleaned = cs;
  let urlWantsSsl = false;
  let host = '';
  try {
    const u = new URL(cs);
    host = u.hostname;
    const m = u.searchParams.get('sslmode');
    urlWantsSsl = !!m && m !== 'disable';
    u.searchParams.delete('sslmode');
    u.searchParams.delete('ssl');
    cleaned = u.toString();
  } catch {}
  const isLocal = ['localhost', '127.0.0.1', '::1', ''].includes(host);
  const mode = (process.env.PGSSL_MODE ?? '').toLowerCase();
  let ssl = false;
  if (mode === 'disable') ssl = false;
  else if (mode === 'verify-full' || mode === 'verify') {
    ssl = {
      rejectUnauthorized: true,
      ...(process.env.PGSSL_CA ? { ca: process.env.PGSSL_CA } : {}),
    };
  } else if (mode === 'require' || urlWantsSsl || (!isLocal && mode === '')) {
    ssl = { rejectUnauthorized: false };
  }
  return { connectionString: cleaned, ssl };
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const clean = hex.trim().toLowerCase();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Deriva digest compatible 1:1 con `hashIamPassword` de `src/iam/crypto.ts`.
 */
async function hashIamPasswordCompat(password, deterministicSaltSeed) {
  const saltHex = crypto
    .createHash('sha256')
    .update(`sitto-salt:${deterministicSaltSeed}`)
    .digest('hex')
    .slice(0, 32);

  const subtle = globalThis.crypto.subtle;
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer,
      iterations: 120_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return JSON.stringify({
    algorithm: 'ARGON2ID',
    memoryKiB: 65536,
    iterations: 3,
    parallelism: 4,
    saltHex,
    hashHex: bytesToHex(new Uint8Array(bits)),
    kdfEngine: 'PBKDF2-SHA256-120K',
  });
}

function computeParaguayRucDv(rucBaseRaw) {
  const normalized = rucBaseRaw.trim().toUpperCase();
  let numericStr = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    if (ch >= 48 && ch <= 57) numericStr += normalized[i];
    else if (ch >= 65 && ch <= 90) numericStr += String(ch);
  }
  if (!numericStr) return 0;
  let factor = 2;
  let total = 0;
  for (let i = numericStr.length - 1; i >= 0; i -= 1) {
    if (factor > 11) factor = 2;
    total += Number(numericStr[i]) * factor;
    factor += 1;
  }
  const resto = total % 11;
  return resto > 1 ? 11 - resto : 0;
}

function escXml(val) {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSeededDe(input) {
  const issuerRuc = '80091234-9';
  const timbrado = '16842519';
  const [rucBaseRaw, rucDvRaw] = issuerRuc.split('-');
  const ruc8 = rucBaseRaw.padStart(8, '0').slice(-8);
  const rucDv = rucDvRaw ?? String(computeParaguayRucDv(ruc8));
  const [est, pun, num7] = input.invoiceNumber.split('-');
  const fechaYmd = input.postingDate.replace(/\D/g, '').slice(0, 8);
  const seedHash = crypto
    .createHash('sha256')
    .update(`${input.invoiceNumber}:${input.recipientTaxId}:${input.totalLc}:DEMO_SIMULATED`)
    .digest('hex');

  let codSeg = '';
  for (let i = 0; i < seedHash.length && codSeg.length < 9; i += 1) {
    codSeg += String(seedHash.charCodeAt(i) % 10);
  }
  codSeg = codSeg.padEnd(9, '7').slice(0, 9);

  const base43 = `01${ruc8}${rucDv}${est}${pun}${num7}2${fechaYmd}1${codSeg}`;
  const dvCdc = computeParaguayRucDv(base43);
  const cdc44 = `${base43}${dvCdc}`;
  const totalIvaLc = String(Number(input.iva10Lc) + Number(input.iva5Lc));
  const cscHash = crypto
    .createHash('sha256')
    .update(`${cdc44}:SITTO_CSC_DEMO_PY_2026`)
    .digest('hex')
    .slice(0, 32);

  const qrPayload = `https://ekuatia.set.gov.py/consultas/qr?nVersion=150&Id=${cdc44}&dFeEmiDE=${input.postingDate}&dTotGralOpe=${input.totalLc}&dTotIVA=${totalIvaLc}&cHashQR=${cscHash}`;

  const [rb, rdv] = input.recipientTaxId.split('-');
  const recIdentXml =
    input.recipientDocType === 'RUC'
      ? `<iNatRec>1</iNatRec><iTiOpe>1</iTiOpe><dRucRec>${escXml(rb)}</dRucRec><dDVRec>${escXml(rdv ?? '0')}</dDVRec>`
      : `<iNatRec>2</iNatRec><iTiOpe>2</iTiOpe><iTipIDRec>1</iTipIDRec><dNumIDRec>${escXml(input.recipientTaxId)}</dNumIDRec>`;

  const itemsXml = input.lines
    .map((line, idx) => {
      const iAfecIVA = line.taxRatePct === 0 ? '3' : '1';
      const dPropIVA = line.taxRatePct === 0 ? '0' : '100';
      const grav = line.taxRatePct === 0 ? '0' : line.lineSubtotalLc;
      const iva = line.taxRatePct === 0 ? '0' : line.lineTaxLc;
      return `    <gCamItem>
      <dCodInt>${escXml(line.itemCode)}</dCodInt>
      <dDesProSer>${escXml(line.itemName)}</dDesProSer>
      <dCantProSer>${escXml(line.quantity)}</dCantProSer>
      <gValorItem><dPUniProSer>${line.unitPriceLc}</dPUniProSer><dTotBruOpeItem>${line.lineTotalLc}</dTotBruOpeItem></gValorItem>
      <gCamIVA><iAfecIVA>${iAfecIVA}</iAfecIVA><dPropIVA>${dPropIVA}</dPropIVA><dTasaIVA>${line.taxRatePct}</dTasaIVA><dBasGravIVA>${grav}</dBasGravIVA><dLiqIVAItem>${iva}</dLiqIVAItem></gCamIVA>
      <!-- Item #${idx + 1} -->
    </gCamItem>`;
    })
    .join('\n');

  const digestValue = crypto
    .createHash('sha256')
    .update(`${cdc44}:${input.totalLc}:${itemsXml}`)
    .digest('base64');

  const xmlDe = `<?xml version="1.0" encoding="UTF-8"?>
<rDE xmlns="http://ekuatia.set.gov.py/sifen/xsd" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dVerFor>150</dVerFor>
  <DE Id="${cdc44}">
    <dDVId>${dvCdc}</dDVId>
    <dFecFirma>${input.postingDate}T12:00:00</dFecFirma>
    <dSisFact>1</dSisFact>
    <gOpeDE>
      <iTipEmi>1</iTipEmi>
      <dDesTipEmi>Normal</dDesTipEmi>
      <dCodSeg>${codSeg}</dCodSeg>
      <dInfoEmi>SITTO ERP PY · DEMO_SIMULATED</dInfoEmi>
    </gOpeDE>
    <gTimb>
      <iTiDE>1</iTiDE>
      <dDesTiDE>Factura electrónica</dDesTiDE>
      <dNumTim>${timbrado}</dNumTim>
      <dEst>${est}</dEst>
      <dPunExp>${pun}</dPunExp>
      <dNumDoc>${num7}</dNumDoc>
      <dFeIniT>2026-01-01</dFeIniT>
    </gTimb>
    <gDatGralOpe>
      <dFeEmiDE>${input.postingDate}T12:00:00</dFeEmiDE>
      <gOpeCom>
        <iTipTra>1</iTipTra>
        <iTImp>1</iTImp>
        <cMoneOpe>${input.currencyCode}</cMoneOpe>
        ${input.currencyCode === 'USD' ? `<dTiCam>${input.exchangeRate}</dTiCam>` : ''}
      </gOpeCom>
      <gEmis>
        <dRucEm>${ruc8}</dRucEm>
        <dDVEmi>${rucDv}</dDVEmi>
        <dNomEmi>Grupo Industrial Sur S.A.</dNomEmi>
        <dDirEmi>Avda. Aviadores del Chaco 2890, Asunción, Paraguay</dDirEmi>
      </gEmis>
      <gDatRec>
        ${recIdentXml}
        <dNomRec>${escXml(input.recipientName)}</dNomRec>
      </gDatRec>
    </gDatGralOpe>
    <gDtipDE>
${itemsXml}
    </gDtipDE>
    <gTotSub>
      <dSubExe>${input.exentoLc}</dSubExe>
      <dSub5>${input.gravado5Lc}</dSub5>
      <dSub10>${input.gravado10Lc}</dSub10>
      <dTotOpe>${input.totalLc}</dTotOpe>
      <dTotGralOpe>${input.totalLc}</dTotGralOpe>
      <dIVA5>${input.iva5Lc}</dIVA5>
      <dIVA10>${input.iva10Lc}</dIVA10>
      <dTotIVA>${totalIvaLc}</dTotIVA>
    </gTotSub>
  </DE>
  <Signature xmlns="http://www.w3.org/2000/09/xmldsig#">
    <SignedInfo>
      <Reference URI="#${cdc44}">
        <DigestValue>${digestValue}</DigestValue>
      </Reference>
    </SignedInfo>
  </Signature>
  <gCamFuFD>
    <dCarQR>${escXml(qrPayload)}</dCarQR>
  </gCamFuFD>
</rDE>
`;

  return { timbradoNumber: timbrado, cdc44, qrPayload, xmlDe };
}

const COMPANIES = [
  {
    companyCode: 'GRUPO-IND-SUR-PY',
    legalName: 'Grupo Industrial Sur S.A.',
    tradeName: 'Grupo Industrial Sur Paraguay',
    taxId: '80091234-9',
    baseCurrency: 'PYG',
    systemCurrency: 'USD',
  },
  {
    companyCode: 'ANDP-PY',
    legalName: 'Agencia Nacional de Datos Públicos (ANDP)',
    tradeName: 'ANDP Paraguay',
    taxId: '80011223-7',
    baseCurrency: 'PYG',
    systemCurrency: 'USD',
  },
];

const REAL_USERS = [
  {
    seedId: '01934b10-0000-7000-8000-000000000001',
    handle: 'valeria.dominguez',
    email: 'v.dominguez@grupoindustrial.com.py',
    fullName: 'Valeria Domínguez',
    passwordPlain: 'AdminSur#2026',
    companyCode: 'GRUPO-IND-SUR-PY',
    rolOperativo: 'ADMIN_CORP',
    isSuperuser: true,
    especialidad: 'Dirección General y Operaciones',
    area: 'Dirección Ejecutiva',
    equipoNombre: 'Dirección & Operaciones Sur',
    zonaPreferida: 'OFICINA_PROPIA',
    horarioHabitual: '08:00 a 17:00',
  },
  {
    seedId: '01934b10-0000-7000-8000-000000000002',
    handle: 'diego.ventas',
    email: 'd.samaniego@grupoindustrial.com.py',
    fullName: 'Diego Samaniego',
    passwordPlain: 'VentasSur#2026',
    companyCode: 'GRUPO-IND-SUR-PY',
    rolOperativo: 'LIDER_EQUIPO',
    isSuperuser: false,
    especialidad: 'Comercial y Ventas B2B',
    area: 'Comercial y Ventas',
    equipoNombre: 'Comercial B2B Asunción',
    zonaPreferida: 'COWORKING',
    horarioHabitual: '08:00 a 17:30',
  },
  {
    seedId: '01934b10-0000-7000-8000-000000000003',
    handle: 'raul.logistica',
    email: 'r.mendez@grupoindustrial.com.py',
    fullName: 'Raúl Méndez',
    passwordPlain: 'LogisticaSur#2026',
    companyCode: 'GRUPO-IND-SUR-PY',
    rolOperativo: 'LIDER_EQUIPO',
    isSuperuser: false,
    especialidad: 'Logística y Almacenes',
    area: 'Logística y Despachos',
    equipoNombre: 'Logística Planta Villeta',
    zonaPreferida: 'OFICINA_PROPIA',
    horarioHabitual: '07:30 a 16:30',
  },
  {
    seedId: '01934b10-0000-7000-8000-000000000004',
    handle: 'clara.finanzas',
    email: 'c.ortiz@grupoindustrial.com.py',
    fullName: 'Clara Ortiz',
    passwordPlain: 'FinanzasSur#2026',
    companyCode: 'GRUPO-IND-SUR-PY',
    rolOperativo: 'ADMIN_CORP',
    isSuperuser: true,
    especialidad: 'Facturación, Cobranzas y Finanzas',
    area: 'Finanzas y Tesorería',
    equipoNombre: 'Facturación y Finanzas',
    zonaPreferida: 'OFICINA_PROPIA',
    horarioHabitual: '08:00 a 17:00',
  },
  {
    seedId: '01934b10-0000-7000-8000-000000000005',
    handle: 'camila.benitez',
    email: 'c.benitez@grupoindustrial.com.py',
    fullName: 'Camila Benítez',
    passwordPlain: 'MiembroSur#2026',
    companyCode: 'GRUPO-IND-SUR-PY',
    rolOperativo: 'COLABORADOR',
    isSuperuser: false,
    especialidad: 'Operaciones y Seguimiento de Entregas',
    area: 'Operaciones y Seguimiento',
    equipoNombre: 'Operaciones Planta Villeta',
    zonaPreferida: 'HOME',
    horarioHabitual: '08:30 a 17:30',
  },
  {
    seedId: '01934b10-0000-7000-8000-000000000006',
    handle: 'rodrigo.acosta',
    email: 'r.acosta@andp.gob.py',
    fullName: 'Rodrigo Acosta',
    passwordPlain: 'AdminPub#2026',
    companyCode: 'ANDP-PY',
    rolOperativo: 'ADMIN_CORP',
    isSuperuser: true,
    especialidad: 'Dirección TIC',
    area: 'Transformación Digital ANDP',
    equipoNombre: 'Infraestructura Digital ANDP',
    zonaPreferida: 'OFICINA_PROPIA',
    horarioHabitual: '08:00 a 16:00',
  },
];

async function applySchemaIfPresent(pool, relPath) {
  const full = path.join(process.cwd(), relPath);
  if (fs.existsSync(full)) {
    const ddl = fs.readFileSync(full, 'utf8');
    await pool.query(ddl);
  }
}

async function seedIamDb() {
  const pool = new Pool({ ...buildPgPoolConfig(URLS.iam), max: 4 });
  const accountIdByHandle = new Map();
  try {
    await applySchemaIfPresent(pool, 'prisma/sitto_iam_schema.sql');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS iam_account_profiles (
        sitto_account_id UUID PRIMARY KEY REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
        rol_operativo    VARCHAR(30) NOT NULL DEFAULT 'LIDER_EQUIPO',
        especialidad     VARCHAR(120) NOT NULL,
        area             VARCHAR(120) NOT NULL,
        equipo_nombre    VARCHAR(120) NOT NULL,
        zona_preferida   VARCHAR(40) NOT NULL DEFAULT 'OFICINA_PROPIA',
        horario_habitual VARCHAR(60) NOT NULL DEFAULT '08:00 a 17:00',
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    for (const u of REAL_USERS) {
      const digestJson = await hashIamPasswordCompat(u.passwordPlain, u.handle);
      const existing = await pool.query(
        `SELECT sitto_account_id FROM iam_accounts WHERE LOWER(handle) = $1 OR LOWER(primary_email) = $2 LIMIT 1`,
        [u.handle.toLowerCase(), u.email.toLowerCase()]
      );

      let sittoAccountId;
      if (existing.rows.length > 0) {
        sittoAccountId = String(existing.rows[0].sitto_account_id);
        await pool.query(
          `UPDATE iam_accounts
           SET handle = $2,
               full_name = $3,
               primary_email = $4,
               is_email_verified = TRUE,
               email_verified_at = COALESCE(email_verified_at, NOW()),
               password_hash = $5,
               password_updated_at = NOW(),
               status = 'ACTIVE',
               failed_login_count = 0,
               locked_until = NULL,
               updated_at = NOW()
           WHERE sitto_account_id = $1`,
          [sittoAccountId, u.handle, u.fullName, u.email, digestJson]
        );
      } else {
        sittoAccountId = u.seedId;
        await pool.query(
          `INSERT INTO iam_accounts (
             sitto_account_id, handle, full_name, primary_email,
             is_email_verified, email_verified_at, password_hash, password_updated_at,
             locale, timezone_iana, mfa_enabled, status
           ) VALUES (
             $1, $2, $3, $4,
             TRUE, NOW(), $5, NOW(),
             'es-PY', 'America/Asuncion', FALSE, 'ACTIVE'
           )`,
          [sittoAccountId, u.handle, u.fullName, u.email, digestJson]
        );
      }

      await pool.query(
        `INSERT INTO iam_account_profiles (
           sitto_account_id, rol_operativo, especialidad, area,
           equipo_nombre, zona_preferida, horario_habitual, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
         ON CONFLICT (sitto_account_id) DO UPDATE
         SET rol_operativo = EXCLUDED.rol_operativo,
             especialidad = EXCLUDED.especialidad,
             area = EXCLUDED.area,
             equipo_nombre = EXCLUDED.equipo_nombre,
             zona_preferida = EXCLUDED.zona_preferida,
             horario_habitual = EXCLUDED.horario_habitual,
             updated_at = NOW()`,
        [
          sittoAccountId,
          u.rolOperativo,
          u.especialidad,
          u.area,
          u.equipoNombre,
          u.zonaPreferida,
          u.horarioHabitual,
        ]
      );
      accountIdByHandle.set(u.handle, sittoAccountId);
    }

    return accountIdByHandle;
  } finally {
    await pool.end();
  }
}

async function seedErpGateDb(accountIdByHandle) {
  const pool = new Pool({ ...buildPgPoolConfig(URLS.erpGate), max: 4 });
  try {
    await applySchemaIfPresent(pool, 'prisma/sitto_erp_auth_gate.sql');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const companyIds = new Map();
      for (const comp of COMPANIES) {
        const res = await client.query(
          `INSERT INTO adm_companies (company_code, legal_name, tax_id, base_currency, system_currency, status)
           VALUES ($1, $2, $3, $4, $5, 'ACTIVE')
           ON CONFLICT (company_code) DO UPDATE
           SET legal_name = EXCLUDED.legal_name,
               tax_id = EXCLUDED.tax_id,
               base_currency = EXCLUDED.base_currency,
               system_currency = EXCLUDED.system_currency,
               status = 'ACTIVE'
           RETURNING company_id`,
          [comp.companyCode, comp.legalName, comp.taxId, comp.baseCurrency, comp.systemCurrency]
        );
        companyIds.set(comp.companyCode, Number(res.rows[0].company_id));
      }

      for (const comp of COMPANIES) {
        const cid = companyIds.get(comp.companyCode);
        await client.query(`SELECT set_config('app.current_company_id', $1, true)`, [String(cid)]);

        const usersOfCompany = REAL_USERS.filter((u) => u.companyCode === comp.companyCode);
        let firstAdminUserId = null;

        for (const u of usersOfCompany) {
          const sittoAccountId = accountIdByHandle.get(u.handle);
          const uRes = await client.query(
            `INSERT INTO adm_users (
               company_id, user_code, full_name, email, password_hash,
               is_superuser, is_active, sitto_account_id, sitto_handle_cached, linked_at
             ) VALUES ($1, $2, $3, $4, NULL, $5, TRUE, $6, $7, NOW())
             ON CONFLICT (company_id, user_code) DO UPDATE
             SET full_name = EXCLUDED.full_name,
                 email = EXCLUDED.email,
                 password_hash = NULL,
                 is_superuser = EXCLUDED.is_superuser,
                 is_active = TRUE,
                 sitto_account_id = EXCLUDED.sitto_account_id,
                 sitto_handle_cached = EXCLUDED.sitto_handle_cached,
                 linked_at = NOW()
             RETURNING user_id`,
            [cid, u.handle, u.fullName, u.email, u.isSuperuser, sittoAccountId, u.handle]
          );
          if (!firstAdminUserId && u.isSuperuser) {
            firstAdminUserId = Number(uRes.rows[0].user_id);
          }
        }

        await client.query(
          `INSERT INTO adm_company_auth_policies (
             company_id, allowed_auth_methods, require_verified_email,
             require_mfa_in_erp, allow_company_code_lookup, updated_by
           ) VALUES (
             $1, ARRAY['PASSWORD'],
             TRUE, FALSE, TRUE, $2
           )
           ON CONFLICT (company_id) DO UPDATE
           SET allowed_auth_methods = ARRAY['PASSWORD'],
               require_mfa_in_erp = FALSE,
               allow_company_code_lookup = TRUE,
               updated_at = NOW()`,
          [cid, firstAdminUserId ?? 1]
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function purgeCompaniesByWhere(client, whereClause) {
  const idsRes = await client.query(
    `SELECT company_id FROM adm_companies WHERE ${whereClause}`
  );
  const ids = idsRes.rows.map((r) => Number(r.company_id));
  if (ids.length === 0) return 0;

  const tablesRes = await client.query(`
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND t.table_type = 'BASE TABLE'
      AND c.column_name = 'company_id'
      AND c.table_name <> 'adm_companies'
    ORDER BY c.table_name
  `);

  await client.query(`SET LOCAL session_replication_role = 'replica'`);
  for (const row of tablesRes.rows) {
    const tbl = row.table_name.replace(/[^a-zA-Z0-9_]/g, '');
    await client.query(`DELETE FROM "${tbl}" WHERE company_id = ANY($1::bigint[])`, [ids]);
  }
  await client.query(`DELETE FROM adm_companies WHERE company_id = ANY($1::bigint[])`, [ids]);
  await client.query(`SET LOCAL session_replication_role = 'origin'`);
  return ids.length;
}

async function seedMod01Db(accountIdByHandle) {
  const pool = new Pool({ ...buildPgPoolConfig(URLS.mod01), max: 4 });
  try {
    await applySchemaIfPresent(pool, 'prisma/erp_mod01_administration.sql');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await purgeCompaniesByWhere(client, `company_code LIKE 'G01-%'`);

      for (const comp of COMPANIES) {
        let cid;
        const ex = await client.query(
          `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
          [comp.companyCode]
        );
        if (ex.rows.length === 0) {
          const ins = await client.query(
            `INSERT INTO adm_companies (
               company_code, legal_name, trade_name, tax_id, country_code, localization_code,
               created_by, updated_by
             ) VALUES ($1, $2, $3, $4, 'PY', 'PY-SIFEN', 1, 1)
             RETURNING company_id`,
            [comp.companyCode, comp.legalName, comp.tradeName, comp.taxId]
          );
          cid = Number(ins.rows[0].company_id);
        } else {
          cid = Number(ex.rows[0].company_id);
          await client.query(
            `UPDATE adm_companies SET legal_name = $2, trade_name = $3, tax_id = $4 WHERE company_id = $1`,
            [cid, comp.legalName, comp.tradeName, comp.taxId]
          );
        }

        await client.query(`SELECT set_config('app.current_company_id', $1, true)`, [String(cid)]);

        await client.query(
          `INSERT INTO adm_company_settings (
             company_id, local_currency, system_currency, exchange_rate_display_mode,
             decimals_amounts, updated_by
           ) VALUES ($1, $2::erp_currency, $3::erp_currency, 'DIRECT', 0, 1)
           ON CONFLICT (company_id) DO UPDATE
           SET decimals_amounts = 0, updated_at = NOW()`,
          [cid, comp.baseCurrency, comp.systemCurrency]
        );

        const brRes = await client.query(
          `INSERT INTO adm_branches (company_id, branch_code, name, is_main_branch, created_by, updated_by)
           VALUES ($1, 'MAIN', 'Casa Matriz Asunción', TRUE, 1, 1)
           ON CONFLICT (company_id, branch_code) DO UPDATE SET name = EXCLUDED.name, updated_by = 1
           RETURNING branch_id`,
          [cid]
        );
        const mainBranchId = Number(brRes.rows[0].branch_id);

        const piRes = await client.query(
          `INSERT INTO adm_period_indicators (company_id, code, description)
           VALUES ($1, 'DEFAULT', 'Indicador Ejercicio Paraguay 2026')
           ON CONFLICT (company_id, code) DO UPDATE SET description = EXCLUDED.description
           RETURNING period_ind_id`,
          [cid]
        );
        const periodIndId = Number(piRes.rows[0].period_ind_id);

        for (let m = 1; m <= 12; m += 1) {
          const pad2 = String(m).padStart(2, '0');
          const lastD = new Date(Date.UTC(2026, m, 0)).getUTCDate();
          const from = `2026-${pad2}-01`;
          const to = `2026-${pad2}-${String(lastD).padStart(2, '0')}`;
          await client.query(
            `INSERT INTO adm_posting_periods (
               company_id, period_code, period_name, fiscal_year, period_category,
               subperiod_type, subperiod_num, period_ind_id,
               posting_date_from, posting_date_to, due_date_from, due_date_to,
               tax_date_from, tax_date_to, period_status, created_by, updated_by
             ) VALUES (
               $1, $2, $3, 2026, '2026', 'MONTH', $4, $5,
               $6::date, $7::date, $6::date, $7::date, $6::date, $7::date, 'UNLOCKED', 1, 1
             )
             ON CONFLICT (company_id, period_code) DO NOTHING`,
            [cid, `2026-${pad2}`, `2026-${pad2}`, m, periodIndId, from, to]
          );
        }

        const usersOfCompany = REAL_USERS.filter((u) => u.companyCode === comp.companyCode);
        for (const u of usersOfCompany) {
          const sittoAccountId = accountIdByHandle.get(u.handle);
          await client.query(
            `INSERT INTO adm_users (
               company_id, user_code, full_name, email, sitto_account_id,
               sitto_handle_cached, is_superuser, is_active, default_branch_id,
               created_by, updated_by
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, 1, 1)
             ON CONFLICT (company_id, user_code) DO UPDATE
             SET full_name = EXCLUDED.full_name,
                 email = EXCLUDED.email,
                 sitto_account_id = EXCLUDED.sitto_account_id,
                 sitto_handle_cached = EXCLUDED.sitto_handle_cached,
                 is_superuser = EXCLUDED.is_superuser,
                 is_active = TRUE,
                 default_branch_id = EXCLUDED.default_branch_id`,
            [cid, u.handle, u.fullName, u.email, sittoAccountId, u.handle, u.isSuperuser, mainBranchId]
          );
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function seedStandardCoaForCompany(client, cid) {
  const drawers = [
    { code: '1.0.00.000', name: 'ACTIVO', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL' },
    { code: '2.0.00.000', name: 'PASIVO', d: 'LIABILITIES', t: 'OTHER', cur: 'LOCAL' },
    { code: '3.0.00.000', name: 'PATRIMONIO NETO', d: 'EQUITY', t: 'OTHER', cur: 'LOCAL' },
    { code: '4.0.00.000', name: 'INGRESOS', d: 'REVENUES', t: 'REVENUE', cur: 'LOCAL' },
    { code: '5.0.00.000', name: 'COSTO DE VENTAS', d: 'COST_OF_SALES', t: 'EXPENSE', cur: 'LOCAL' },
    { code: '6.0.00.000', name: 'GASTOS OPERATIVOS', d: 'EXPENSES', t: 'EXPENSE', cur: 'LOCAL' },
    { code: '7.0.00.000', name: 'FINANZAS', d: 'FINANCING', t: 'EXPENSE', cur: 'LOCAL' },
    { code: '8.0.00.000', name: 'OTROS INGRESOS Y GASTOS', d: 'OTHER_REV_EXP', t: 'OTHER', cur: 'LOCAL' },
  ];
  const rootIds = new Map();
  for (const dr of drawers) {
    const r = await client.query(
      `INSERT INTO fin_chart_of_accounts (
         company_id, account_code, format_code, name, drawer_code, level_num,
         is_postable, account_type, currency_code
       ) VALUES ($1, $2::erp_code, $2::varchar, $3, $4, 1, FALSE, $5, $6)
       ON CONFLICT (company_id, account_code) DO UPDATE SET name = EXCLUDED.name
       RETURNING account_id`,
      [cid, dr.code, dr.name, dr.d, dr.t, dr.cur]
    );
    rootIds.set(dr.d, Number(r.rows[0].account_id));
  }

  const leaves = [
    { code: '1.1.01.001', name: 'Banco Itaú Paraguay - Cta. Cte. PYG', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '1.1.01.002', name: 'Banco Continental - Cta. Cte. USD', d: 'ASSETS', t: 'OTHER', cur: 'ALL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '1.1.02.001', name: 'Clientes Nacionales Control', d: 'ASSETS', t: 'OTHER', cur: 'ALL', ctrl: true, bp: 'CUSTOMER', tax: false, bud: false },
    { code: '1.1.04.001', name: 'Mercaderías / Inventario General', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '1.1.05.001', name: 'IVA Crédito Fiscal 10%', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, tax: true, bud: false },
    { code: '1.1.09.001', name: 'Compensación Multi-Sucursal', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '1.2.01.001', name: 'Activos Fijos Rodados y Maquinaria', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '1.2.01.099', name: 'Depreciación Acumulada Activos Fijos', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '1.2.09.001', name: 'Puente Capitalización Activos Fijos', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '2.1.01.001', name: 'Proveedores Control', d: 'LIABILITIES', t: 'OTHER', cur: 'ALL', ctrl: true, bp: 'VENDOR', tax: false, bud: false },
    { code: '2.1.05.001', name: 'IVA Débito Fiscal 10%', d: 'LIABILITIES', t: 'OTHER', cur: 'ALL', ctrl: false, bp: null, tax: true, bud: false },
    { code: '2.1.05.002', name: 'IVA Débito Fiscal 5%', d: 'LIABILITIES', t: 'OTHER', cur: 'ALL', ctrl: false, bp: null, tax: true, bud: false },
    { code: '3.1.01.001', name: 'Capital Social Integrado', d: 'EQUITY', t: 'OTHER', cur: 'ALL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '3.2.01.001', name: 'Resultados Acumulados', d: 'EQUITY', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '3.2.09.001', name: 'Puente Cierre de Período', d: 'EQUITY', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '4.1.01.001', name: 'Ventas de Equipos y Tableros Industriales', d: 'REVENUES', t: 'REVENUE', cur: 'ALL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '4.1.02.001', name: 'Servicios de Ingeniería y Montaje Industrial', d: 'REVENUES', t: 'REVENUE', cur: 'ALL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '4.2.01.001', name: 'Diferencia de Cambio Ganancia', d: 'REVENUES', t: 'REVENUE', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '4.2.01.002', name: 'Diferencia de Conversión Ganancia (SC)', d: 'REVENUES', t: 'REVENUE', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '5.1.01.001', name: 'Costo de Mercaderías Vendidas', d: 'COST_OF_SALES', t: 'EXPENSE', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: true },
    { code: '6.1.01.001', name: 'Honorarios y Gastos Generales', d: 'EXPENSES', t: 'EXPENSE', cur: 'ALL', ctrl: false, bp: null, tax: false, bud: true },
    { code: '6.1.02.001', name: 'Depreciación del Ejercicio', d: 'EXPENSES', t: 'EXPENSE', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '7.1.01.001', name: 'Diferencia de Cambio Pérdida', d: 'FINANCING', t: 'EXPENSE', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
    { code: '7.1.01.002', name: 'Diferencia de Conversión Pérdida (SC)', d: 'FINANCING', t: 'EXPENSE', cur: 'LOCAL', ctrl: false, bp: null, tax: false, bud: false },
  ];

  const acctIdByCode = new Map();
  for (const a of leaves) {
    const r = await client.query(
      `INSERT INTO fin_chart_of_accounts (
         company_id, account_code, format_code, name, parent_account_id,
         drawer_code, level_num, is_postable, account_type,
         currency_code, is_control_account, control_bp_type, is_tax_account, is_budget_relevant
       ) VALUES ($1, $2::erp_code, $2::varchar, $3, $4, $5, 2, TRUE, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (company_id, account_code) DO UPDATE
       SET name = EXCLUDED.name, currency_code = EXCLUDED.currency_code
       RETURNING account_id`,
      [cid, a.code, a.name, rootIds.get(a.d), a.d, a.t, a.cur, a.ctrl, a.bp, a.tax, a.bud]
    );
    acctIdByCode.set(a.code, Number(r.rows[0].account_id));
  }
  return acctIdByCode;
}

async function seedMod02Db() {
  const pool = new Pool({ ...buildPgPoolConfig(URLS.mod02), max: 4 });
  try {
    await applySchemaIfPresent(pool, 'prisma/erp_mod02_finance.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod07_bp.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod05_sales.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod06_purchasing.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod08_banking.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod09_inventory.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod10_resources.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod11_production.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod12_mrp.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod13_service.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod14_hr.sql');
    await applySchemaIfPresent(pool, 'prisma/erp_mod15_projects.sql');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await purgeCompaniesByWhere(
        client,
        `company_code LIKE 'G02-%' OR company_code LIKE 'G08-%' OR company_code LIKE 'G09-%' OR company_code = '101'`
      );

      // Asegurar ambas sociedades y limpiar datos previos de GRUPO-IND-SUR-PY y ANDP-PY
      const companyIdMap = new Map();
      for (const comp of COMPANIES) {
        const ex = await client.query(
          `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
          [comp.companyCode]
        );
        let cid;
        if (ex.rows.length === 0) {
          const ins = await client.query(
            `INSERT INTO adm_companies (company_code, legal_name, tax_id)
             VALUES ($1, $2, $3) RETURNING company_id`,
            [comp.companyCode, comp.legalName, comp.taxId]
          );
          cid = Number(ins.rows[0].company_id);
        } else {
          cid = Number(ex.rows[0].company_id);
          await client.query(
            `UPDATE adm_companies SET legal_name = $2, tax_id = $3 WHERE company_id = $1`,
            [cid, comp.legalName, comp.taxId]
          );
        }
        companyIdMap.set(comp.companyCode, cid);
      }

      // Reset limpio de datos transaccionales de ambas sociedades reales
      const targetIds = Array.from(companyIdMap.values());
      await client.query(`SET LOCAL session_replication_role = 'replica'`);
      for (const tbl of [
        'bnk_bills_of_exchange',
        'bnk_external_reconciliation_lines',
        'bnk_external_reconciliations',
        'bnk_bank_statement_lines',
        'bnk_bank_statements',
        'bnk_statement_matching_rules',
        'bnk_payment_wizard_lines',
        'bnk_payment_wizard_runs',
        'bnk_deposits',
        'bnk_credit_card_vouchers',
        'bnk_issued_checks',
        'bnk_received_checks',
        'bnk_payment_accounts',
        'bnk_payment_invoices',
        'bnk_payments',
        'bnk_cash_flow_line_items',
        'bnk_payment_methods',
        'bnk_credit_card_payment_methods',
        'bnk_credit_cards',
        'bnk_house_bank_accounts',
        'bnk_banks',
        'inv_pick_list_lines',
        'inv_pick_lists',
        'prc_discount_group_rules',
        'prc_discount_groups',
        'prc_special_price_periods',
        'prc_special_prices',
        'prc_item_prices',
        'prc_price_lists',
        'inv_revaluation_lines',
        'inv_revaluations',
        'inv_stock_posting_lines',
        'inv_stock_postings',
        'inv_counting_multi_entries',
        'inv_counting_lines',
        'inv_countings',
        'inv_stock_transfer_lines',
        'inv_stock_transfers',
        'inv_stock_adjustment_lines',
        'inv_stock_adjustments',
        'inv_batch_serial_log',
        'inv_serials',
        'inv_batch_stock',
        'inv_batches',
        'inv_audit_log',
        'inv_fifo_layers',
        'inv_bin_stock',
        'inv_item_warehouse_stock',
        'inv_bin_locations',
        'inv_warehouses',
        'inv_item_preferred_vendors',
        'inv_item_alternatives',
        'inv_item_barcodes',
        'inv_items',
        'inv_item_groups',
        'inv_uom_group_lines',
        'inv_uom_groups',
        'inv_uoms',
        'prj_revenue_recognitions',
        'prj_linked_documents',
        'prj_open_issues',
        'prj_stage_dependencies',
        'prj_stages',
        'prj_projects',
        'prj_issue_areas',
        'prj_task_catalog',
        'prj_stage_catalog',
        'prj_financial_projects',
        'hr_payroll_batch_lines',
        'hr_payroll_batches',
        'hr_timesheet_lines',
        'hr_timesheets',
        'hr_employee_prev_employment',
        'hr_employee_reviews',
        'hr_employee_education',
        'hr_employee_absences',
        'hr_team_members',
        'hr_employee_role_assignments',
        'hr_employees',
        'hr_timesheet_activity_types',
        'hr_absence_types',
        'hr_teams',
        'hr_employee_roles',
        'hr_education_types',
        'hr_termination_reasons',
        'hr_employee_statuses',
        'hr_positions',
        'adm_pii_access_log',
        'adm_departments',
        'svc_monitor_outbox',
        'svc_call_expenses',
        'svc_call_schedules',
        'svc_call_solutions',
        'svc_call_sla_pauses',
        'svc_calls',
        'svc_solutions',
        'svc_contract_coverage_hours',
        'svc_contract_lines',
        'svc_contracts',
        'svc_equipment_cards',
        'svc_contract_templates',
        'svc_call_statuses',
        'svc_call_types',
        'svc_problem_subtypes',
        'svc_problem_types',
        'svc_origins',
        'svc_queue_members',
        'svc_queues',
        'mrp_transfer_requests',
        'mrp_recommendations',
        'mrp_run_pegging',
        'mrp_run_results',
        'mrp_runs',
        'mrp_scenarios',
        'mrp_forecast_lines',
        'mrp_forecasts',
        'mrp_order_intervals',
        'mrp_demand_supply_events',
        'mrp_item_warehouse_stock',
        'mrp_warehouses',
        'prod_batch_serial_log',
        'prod_transaction_lines',
        'prod_transactions',
        'prod_order_lines',
        'prod_order_stages',
        'prod_orders',
        'prod_bom_lines',
        'prod_bom_headers',
        'prod_route_stages',
        'rsc_system_alerts',
        'rsc_capacity_ledger',
        'rsc_capacity_calendar',
        'rsc_linked_employees',
        'rsc_linked_fixed_assets',
        'rsc_daily_capacity_rules',
        'rsc_warehouses',
        'rsc_master',
        'rsc_plant_holidays',
        'rsc_groups',
        'rsc_cost_component_defs',
        'pur_document_relations',
        'pur_inventory_audit_log',
        'pur_recurring_templates',
        'pur_landed_cost_charges',
        'pur_landed_cost_items',
        'pur_landed_costs',
        'pur_invoice_down_payments',
        'pur_document_wht_lines',
        'pur_document_installments',
        'pur_credit_memo_lines',
        'pur_credit_memos',
        'pur_invoice_lines',
        'pur_invoices',
        'pur_down_payment_lines',
        'pur_down_payments',
        'pur_goods_return_lines',
        'pur_goods_returns',
        'pur_return_request_lines',
        'pur_return_requests',
        'pur_goods_receipt_lines',
        'pur_goods_receipts',
        'pur_order_lines',
        'pur_orders',
        'pur_quotation_lines',
        'pur_quotations',
        'pur_request_lines',
        'pur_requests',
        'pur_landed_cost_types',
        'pur_wht_codes',
        'demo_ws_kanban_cards',
        'sls_document_relations',
        'sls_inventory_audit_log',
        'sls_drafts',
        'sls_doc_generation_runs',
        'sls_recurring_templates',
        'sls_invoice_down_payments',
        'sls_document_installments',
        'sls_credit_memo_lines',
        'sls_credit_memos',
        'sls_invoice_lines',
        'sls_invoices',
        'sls_down_payment_lines',
        'sls_down_payments',
        'sls_return_lines',
        'sls_returns',
        'sls_return_request_lines',
        'sls_return_requests',
        'sls_delivery_packages',
        'sls_delivery_lines',
        'sls_deliveries',
        'sls_order_lines',
        'sls_orders',
        'sls_quotation_lines',
        'sls_quotations',
        'sls_bom_components',
        'sls_bom_definitions',
        'sls_warehouses',
        'bp_dunning_run_lines',
        'bp_dunning_runs',
        'bp_dunning_levels',
        'bp_dunning_terms',
        'bp_blanket_agreement_fulfillments',
        'bp_blanket_agreement_schedules',
        'bp_blanket_agreement_lines',
        'bp_blanket_agreements',
        'bp_catalog_numbers',
        'bp_branches',
        'bp_control_accounts',
        'bp_withholding_taxes',
        'bp_payment_methods',
        'bp_bank_accounts',
        'bp_addresses',
        'bp_contacts',
        'bp_groups',
        'demo_outbox_events',
        'demo_o2c_flows',
        'demo_sales_invoices',
        'demo_items',
        'fin_internal_reconciliation_lines',
        'fin_internal_reconciliations',
        'fin_journal_entry_lines',
        'fin_journal_entries',
        'bp_master',
      ]) {
        await client.query(`DELETE FROM "${tbl}" WHERE company_id = ANY($1::bigint[])`, [targetIds]);
      }
      await client.query(
        `UPDATE fin_chart_of_accounts SET balance_lc = 0, balance_sc = 0, balance_fc = 0 WHERE company_id = ANY($1::bigint[])`,
        [targetIds]
      );
      await client.query(`SET LOCAL session_replication_role = 'origin'`);

      await client.query('SET LOCAL ROLE erp_app_user');

      // Config común (settings, sucursal, períodos, usuarios, tasas USD, plan de cuentas) para ambas empresas
      const coaByCompany = new Map();
      for (const comp of COMPANIES) {
        const cid = companyIdMap.get(comp.companyCode);
        await client.query(`SELECT set_config('app.current_company_id', $1, true)`, [String(cid)]);

        await client.query(
          `INSERT INTO adm_company_settings (
             company_id, local_currency, system_currency, exchange_rate_display_mode,
             decimals_amounts, is_multi_branch_enabled, enable_budget, budget_deviation_action,
             exchange_gain_acct_code, exchange_loss_acct_code,
             conv_diff_gain_acct_code, conv_diff_loss_acct_code,
             retained_earnings_acct_code, period_closing_acct_code, interbranch_clearing_acct_code
           ) VALUES (
             $1, 'PYG', 'USD', 'DIRECT', 0, FALSE, FALSE, 'WARN',
             '4.2.01.001', '7.1.01.001', '4.2.01.002', '7.1.01.002',
             '3.2.01.001', '3.2.09.001', '1.1.09.001'
           )
           ON CONFLICT (company_id) DO UPDATE SET decimals_amounts = 0`,
          [cid]
        );

        await client.query(
          `INSERT INTO adm_branches (company_id, branch_code, name, is_main_branch)
           VALUES ($1, 'MAIN', 'Casa Matriz Asunción', TRUE)
           ON CONFLICT (company_id, branch_code) DO NOTHING`,
          [cid]
        );

        for (const u of REAL_USERS.filter((usr) => usr.companyCode === comp.companyCode)) {
          await client.query(
            `INSERT INTO adm_users (company_id, user_code, full_name, is_superuser, is_active)
             VALUES ($1, $2, $3, $4, TRUE)
             ON CONFLICT (company_id, user_code) DO UPDATE
             SET full_name = EXCLUDED.full_name, is_superuser = EXCLUDED.is_superuser, is_active = TRUE`,
            [cid, u.handle, u.fullName, u.isSuperuser]
          );
        }

        for (let m = 1; m <= 12; m += 1) {
          const pad2 = String(m).padStart(2, '0');
          const lastD = new Date(Date.UTC(2026, m, 0)).getUTCDate();
          await client.query(
            `INSERT INTO adm_posting_periods (
               company_id, period_code, fiscal_year, posting_date_from, posting_date_to, period_status
             ) VALUES ($1, $2, 2026, $3::date, $4::date, 'UNLOCKED')
             ON CONFLICT (company_id, period_code) DO NOTHING`,
            [cid, `2026-${pad2}`, `2026-${pad2}-01`, `2026-${pad2}-${String(lastD).padStart(2, '0')}`]
          );
        }

        for (const d of [
          '2026-01-01',
          '2026-11-01',
          '2026-11-10',
          '2026-11-12',
          '2026-11-15',
          '2026-11-18',
          '2026-11-19',
          '2026-11-20',
          '2026-11-30',
        ]) {
          await client.query(
            `INSERT INTO adm_exchange_rates (company_id, currency_code, rate_date, rate)
             VALUES ($1, 'USD', $2::date, 7550.000000)
             ON CONFLICT (company_id, rate_date, currency_code) DO UPDATE SET rate = EXCLUDED.rate`,
            [cid, d]
          );
        }

        coaByCompany.set(comp.companyCode, await seedStandardCoaForCompany(client, cid));
      }

      // Poblar operativamente GRUPO-IND-SUR-PY
      const cid = companyIdMap.get('GRUPO-IND-SUR-PY');
      const accts = coaByCompany.get('GRUPO-IND-SUR-PY');
      await client.query(`SELECT set_config('app.current_company_id', $1, true)`, [String(cid)]);

      // Centros de Costo y Presupuesto
      await client.query(
        `INSERT INTO fin_cost_dimensions (company_id, dim_code, dim_name, is_active)
         VALUES ($1, 1, 'Unidad Operativa Industrial', TRUE)
         ON CONFLICT (company_id, dim_code) DO UPDATE SET dim_name = EXCLUDED.dim_name`,
        [cid]
      );
      for (const cc of [
        { code: 'ADM', name: 'Administración Central Asunción' },
        { code: 'COM', name: 'Comercial Gran Asunción' },
        { code: 'PROD', name: 'Centro Logístico Villeta' },
      ]) {
        await client.query(
          `INSERT INTO fin_cost_centers (company_id, dim_code, code, name, valid_from, is_active)
           VALUES ($1, 1, $2, $3, '2026-01-01', TRUE)
           ON CONFLICT (company_id, dim_code, code) DO UPDATE SET name = EXCLUDED.name`,
          [cid, cc.code, cc.name]
        );
      }

      const scenRes = await client.query(
        `INSERT INTO fin_budget_scenarios (
           company_id, name, fiscal_year, start_date, end_date, is_main_scenario
         ) VALUES ($1, 'Presupuesto Industrial Sur 2026', 2026, '2026-01-01', '2026-12-31', TRUE)
         ON CONFLICT (company_id, name, fiscal_year) DO UPDATE SET is_main_scenario = TRUE
         RETURNING scenario_id`,
        [cid]
      );
      const scenarioId = Number(scenRes.rows[0].scenario_id);
      const expAcctId = accts.get('6.1.01.001');
      const exBud = await client.query(
        `SELECT budget_id FROM fin_budgets WHERE company_id = $1 AND scenario_id = $2 AND account_id = $3 LIMIT 1`,
        [cid, scenarioId, expAcctId]
      );
      if (exBud.rows.length === 0) {
        const bRes = await client.query(
          `INSERT INTO fin_budgets (
             company_id, scenario_id, account_id, cost_center_dim1,
             annual_debit_lc, annual_credit_lc, annual_debit_sc, annual_credit_sc
           ) VALUES ($1, $2, $3, 'ADM', 180000000, 0, 23841.06, 0)
           RETURNING budget_id`,
          [cid, scenarioId, expAcctId]
        );
        const budId = Number(bRes.rows[0].budget_id);
        for (let m = 1; m <= 12; m += 1) {
          await client.query(
            `INSERT INTO fin_budget_monthly_lines (company_id, budget_id, month_num, debit_lc, credit_lc, debit_sc, credit_sc)
             VALUES ($1, $2, $3, 15000000, 0, 1986.75, 0)
             ON CONFLICT (budget_id, month_num) DO NOTHING`,
            [cid, budId, m]
          );
        }
      }

      // 4 Clientes Paraguay (RUC Mod 11 + CI)
      const bpMap = new Map();
      const ctrlAcctId = accts.get('1.1.02.001');
      for (const c of [
        { code: 'C-SUR-01', name: 'Agroindustrial Chaco S.A.', docType: 'RUC', taxId: '80045112-0' },
        { code: 'C-SUR-02', name: 'Constructora Del Este S.R.L.', docType: 'RUC', taxId: '80078341-7' },
        { code: 'C-SUR-03', name: 'Frigorífico Guaraní S.A.', docType: 'RUC', taxId: '80061908-0' },
        { code: 'C-SUR-04', name: 'Carlos Benítez (Consumidor Final)', docType: 'CI', taxId: '4521890' },
      ]) {
        const r = await client.query(
          `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id)
           VALUES ($1, $2, $3, 'CUSTOMER', 'MULTI', $4)
           RETURNING bp_id`,
          [cid, c.code, `${c.name} (${c.docType} ${c.taxId})`, ctrlAcctId]
        );
        bpMap.set(c.code, { bpId: Number(r.rows[0].bp_id), ...c });
      }

      // 4 Proveedores Paraguay (RUC Mod 11) conectados a Proveedores Control 2.1.01.001
      const apCtrlAcctId = accts.get('2.1.01.001');
      for (const v of [
        { code: 'P-SUR-01', name: 'Importadora Industrial Mercosur S.A.', docType: 'RUC', taxId: '80019283-4', cur: 'MULTI' },
        { code: 'P-SUR-02', name: 'Aceros & Bombas del Paraná S.R.L.', docType: 'RUC', taxId: '80033812-1', cur: 'MULTI' },
        { code: 'P-SUR-03', name: 'Despachante & Logística Aduanera Paraguay S.A.', docType: 'RUC', taxId: '80054119-0', cur: 'MULTI' },
        { code: 'P-SUR-04', name: 'Insumos Eléctricos Alto Paraná S.A.', docType: 'RUC', taxId: '80071204-8', cur: 'LOCAL' },
      ]) {
        const rv = await client.query(
          `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id, tax_id)
           VALUES ($1, $2, $3, 'VENDOR', $4, $5, $6)
           RETURNING bp_id`,
          [cid, v.code, `${v.name} (${v.docType} ${v.taxId})`, v.cur, apCtrlAcctId, v.taxId]
        );
        bpMap.set(v.code, { bpId: Number(rv.rows[0].bp_id), ...v });
      }

      // 4 Artículos con Stock neto tras despachos previos (23 / 17 / 38 / 29) y 0 comprometido
      for (const it of [
        {
          code: 'IND-001',
          name: 'Tablero Eléctrico Trifásico IP65 400A',
          um: 'UN',
          pyg: 12500000,
          usd: 1655.63,
          qtyOnHand: 23,
          avgCost: 8200000,
          taxRate: 10,
          acct: '4.1.01.001',
          taxCode: 'IVA10',
          dim1: 'PROD',
        },
        {
          code: 'IND-002',
          name: 'Bomba Centrífuga Industrial 15HP Inox',
          um: 'UN',
          pyg: 18000000,
          usd: 2384.11,
          qtyOnHand: 17,
          avgCost: 11900000,
          taxRate: 10,
          acct: '4.1.01.001',
          taxCode: 'IVA10',
          dim1: 'COM',
        },
        {
          code: 'IND-003',
          name: 'Insumo Agroindustrial Fertilizante Base Mineral',
          um: 'TON',
          pyg: 4200000,
          usd: 556.29,
          qtyOnHand: 38,
          avgCost: 2950000,
          taxRate: 5,
          acct: '4.1.01.001',
          taxCode: 'IVA5',
          dim1: 'PROD',
        },
        {
          code: 'IND-004',
          name: 'Kit Técnico Capacitación Zona Franca (Exento)',
          um: 'KIT',
          pyg: 3500000,
          usd: 463.58,
          qtyOnHand: 29,
          avgCost: 1800000,
          taxRate: 0,
          acct: '4.1.02.001',
          taxCode: 'EXENTO',
          dim1: 'ADM',
        },
      ]) {
        await client.query(
          `INSERT INTO demo_items (
             company_id, item_code, name, unit_measure,
             unit_price_pyg, unit_price_usd, qty_on_hand, qty_committed,
             avg_cost_pyg, tax_rate_pct, revenue_account_code, tax_code, dim1_code
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $11, $12)`,
          [cid, it.code, it.name, it.um, it.pyg, it.usd, it.qtyOnHand, it.avgCost, it.taxRate, it.acct, it.taxCode, it.dim1]
        );
      }

      async function insertJe(entry) {
        const res = await client.query(
          `INSERT INTO fin_journal_entries (
             company_id, trans_num, trans_type, posting_date, due_date, tax_date,
             memo, ref1, ref2, total_debit_lc, total_credit_lc, total_debit_sc, total_credit_sc, created_by
           ) VALUES ($1, $2, $3, $4::date, $5::date, $4::date, $6, $7, $8, $9, $9, $10, $10, 1)
           RETURNING trans_id`,
          [
            cid,
            entry.transNum,
            entry.transType,
            entry.postingDate,
            entry.dueDate ?? entry.postingDate,
            entry.memo,
            entry.ref1 ?? null,
            entry.ref2 ?? null,
            entry.totalLc,
            entry.totalSc,
          ]
        );
        const transId = Number(res.rows[0].trans_id);
        for (let i = 0; i < entry.lines.length; i += 1) {
          const l = entry.lines[i];
          await client.query(
            `INSERT INTO fin_journal_entry_lines (
               trans_id, line_id, company_id, account_id, short_name, bp_id,
               debit_lc, credit_lc, debit_sc, credit_sc, fc_currency, debit_fc, credit_fc,
               bal_due_debit_lc, bal_due_credit_lc, bal_due_debit_sc, bal_due_credit_sc,
               bal_due_debit_fc, bal_due_credit_fc, dim1_code, due_date, line_memo
             ) VALUES (
               $1, $2, $3, $4, $5, $6,
               $7, $8, $9, $10, $11, $12, $13,
               $14, $15, $16, $17, $18, $19, $20, $21::date, $22
             )`,
            [
              transId,
              i + 1,
              cid,
              accts.get(l.accountCode),
              l.bpCode ?? l.accountCode,
              l.bpId ?? null,
              l.debitLc,
              l.creditLc,
              l.debitSc,
              l.creditSc,
              l.fcCurrency ?? null,
              l.debitFc ?? 0,
              l.creditFc ?? 0,
              l.balDueDebitLc ?? 0,
              l.balDueCreditLc ?? 0,
              l.balDueDebitSc ?? 0,
              l.balDueCreditSc ?? 0,
              l.balDueDebitFc ?? 0,
              l.balDueCreditFc ?? 0,
              l.dim1Code ?? null,
              entry.dueDate ?? entry.postingDate,
              l.memo,
            ]
          );
        }
        return transId;
      }

      // JE 1: Apertura Capital Social + Inventario Inicial
      await insertJe({
        transNum: 1,
        transType: 30,
        postingDate: '2026-11-01',
        memo: 'Apertura Capital Social e Inventario Inicial — Grupo Industrial Sur S.A.',
        ref1: 'CAP-INI-2026',
        totalLc: 841200000,
        totalSc: 111417.22,
        lines: [
          { accountCode: '1.1.01.001', debitLc: 250000000, creditLc: 0, debitSc: 33112.58, creditSc: 0, memo: 'Saldo inicial Banco Itaú Paraguay PYG' },
          { accountCode: '1.1.04.001', debitLc: 591200000, creditLc: 0, debitSc: 78304.64, creditSc: 0, memo: 'Inventario Inicial valorizado a Costo Promedio' },
          { accountCode: '3.1.01.001', debitLc: 0, creditLc: 841200000, debitSc: 0, creditSc: 111417.22, memo: 'Capital Social Integrado PYG' },
        ],
      });

      // Flujo 1 (O2C-2026-0001): PAID en PYG (IVA 10% + IVA 5%)
      const c1 = bpMap.get('C-SUR-01');
      const je1Del = await insertJe({
        transNum: 2,
        transType: 15,
        postingDate: '2026-11-13',
        memo: 'Entrega / Remisión O2C-2026-0001 — Costo de Ventas (CPP)',
        ref1: 'REM-0001',
        ref2: 'C-SUR-01',
        totalLc: 22300000,
        totalSc: 2953.64,
        lines: [
          { accountCode: '5.1.01.001', debitLc: 22300000, creditLc: 0, debitSc: 2953.64, creditSc: 0, dim1Code: 'PROD', memo: 'Costo de Ventas Entrega REM-0001' },
          { accountCode: '1.1.04.001', debitLc: 0, creditLc: 22300000, debitSc: 0, creditSc: 2953.64, dim1Code: 'PROD', memo: 'Baja de Inventario CPP — 2 productos' },
        ],
      });

      const je1Inv = await insertJe({
        transNum: 3,
        transType: 13,
        postingDate: '2026-11-14',
        memo: 'Factura Electrónica 001-001-0004625 — Agroindustrial Chaco S.A. (PYG)',
        ref1: '001-001-0004625',
        ref2: 'C-SUR-01',
        totalLc: 36320000,
        totalSc: 4810.60,
        lines: [
          { accountCode: '1.1.02.001', bpId: c1.bpId, bpCode: 'C-SUR-01', debitLc: 36320000, creditLc: 0, debitSc: 4810.60, creditSc: 0, memo: 'Deudor Factura 001-001-0004625 (RUC 80045112-0)' },
          { accountCode: '4.1.01.001', debitLc: 0, creditLc: 33400000, debitSc: 0, creditSc: 4423.84, dim1Code: 'PROD', memo: 'Ingresos por Ventas Mercaderías (PYG)' },
          { accountCode: '2.1.05.001', debitLc: 0, creditLc: 2500000, debitSc: 0, creditSc: 331.13, memo: 'IVA Débito Fiscal 10% Paraguay' },
          { accountCode: '2.1.05.002', debitLc: 0, creditLc: 420000, debitSc: 0, creditSc: 55.63, memo: 'IVA Débito Fiscal 5% Paraguay' },
        ],
      });

      const je1Pay = await insertJe({
        transNum: 4,
        transType: 24,
        postingDate: '2026-11-15',
        memo: 'Cobro Factura 001-001-0004625 (TRANSFERENCIA_SIPAP) — Agroindustrial Chaco S.A.',
        ref1: 'REC-0001',
        ref2: 'C-SUR-01',
        totalLc: 36320000,
        totalSc: 4810.60,
        lines: [
          { accountCode: '1.1.01.001', debitLc: 36320000, creditLc: 0, debitSc: 4810.60, creditSc: 0, memo: 'Ingreso en Banco Itaú PYG vía TRANSFERENCIA_SIPAP' },
          { accountCode: '1.1.02.001', bpId: c1.bpId, bpCode: 'C-SUR-01', debitLc: 0, creditLc: 36320000, creditSc: 4810.60, debitSc: 0, memo: 'Cancelación Deudor 001-001-0004625' },
        ],
      });

      const f1Lines = [
        {
          itemCode: 'IND-001',
          itemName: 'Tablero Eléctrico Trifásico IP65 400A',
          unitMeasure: 'UN',
          quantity: '2',
          unitPriceFc: '12500000',
          unitPriceLc: '12500000',
          avgCostPyg: '8200000',
          taxRatePct: 10,
          lineSubtotalFc: '25000000',
          lineTaxFc: '2500000',
          lineTotalFc: '27500000',
          lineSubtotalLc: '25000000',
          lineTaxLc: '2500000',
          lineTotalLc: '27500000',
          cogsTotalLc: '16400000',
          revenueAccountCode: '4.1.01.001',
          dim1Code: 'PROD',
        },
        {
          itemCode: 'IND-003',
          itemName: 'Insumo Agroindustrial Fertilizante Base Mineral',
          unitMeasure: 'TON',
          quantity: '2',
          unitPriceFc: '4200000',
          unitPriceLc: '4200000',
          avgCostPyg: '2950000',
          taxRatePct: 5,
          lineSubtotalFc: '8400000',
          lineTaxFc: '420000',
          lineTotalFc: '8820000',
          lineSubtotalLc: '8400000',
          lineTaxLc: '420000',
          lineTotalLc: '8820000',
          cogsTotalLc: '5900000',
          revenueAccountCode: '4.1.01.001',
          dim1Code: 'PROD',
        },
      ];

      const de1 = buildSeededDe({
        invoiceNumber: '001-001-0004625',
        postingDate: '2026-11-14',
        recipientDocType: 'RUC',
        recipientTaxId: '80045112-0',
        recipientName: 'Agroindustrial Chaco S.A.',
        currencyCode: 'PYG',
        exchangeRate: '7550',
        gravado10Lc: '25000000',
        iva10Lc: '2500000',
        gravado5Lc: '8400000',
        iva5Lc: '420000',
        exentoLc: '0',
        totalLc: '36320000',
        lines: f1Lines,
      });

      const inv1Res = await client.query(
        `INSERT INTO demo_sales_invoices (
           company_id, invoice_number, posting_date, due_date,
           bp_id, bp_code, bp_name, bp_tax_id,
           currency_code, exchange_rate, subtotal_fc, tax_fc, total_fc,
           subtotal_lc, tax_lc, total_lc, total_sc,
           journal_trans_id, journal_number, status, remarks, lines_json
         ) VALUES (
           $1, '001-001-0004625', '2026-11-14', '2026-11-14',
           $2, 'C-SUR-01', 'Agroindustrial Chaco S.A.', '80045112-0',
           'PYG', 7550, 33400000, 2920000, 36320000,
           33400000, 2920000, 36320000, 4810.60,
           $3::bigint, $3::integer, 'PAID', 'Provisión planta Agroindustrial Chaco S.A. (IVA 10% + 5%)', $4::jsonb
         ) RETURNING invoice_id`,
        [cid, c1.bpId, je1Inv, JSON.stringify(f1Lines)]
      );

      const f1Res = await client.query(
        `INSERT INTO demo_o2c_flows (
           company_id, flow_code, bp_id, bp_code, bp_name, bp_doc_type, bp_tax_id,
           currency_code, exchange_rate, current_stage,
           quotation_number, quotation_date, order_number, order_date,
           delivery_number, delivery_date, delivery_je_trans_id,
           invoice_number, invoice_date, invoice_id, invoice_je_trans_id,
           timbrado_number, cdc_44, qr_payload, xml_de, fiscal_mode, fiscal_status,
           payment_number, payment_date, payment_method, payment_account_code, payment_je_trans_id,
           paid_amount_lc, paid_amount_fc,
           gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc,
           total_lc, total_fc, total_sc, cogs_total_lc, lines_json, remarks
         ) VALUES (
           $1, 'O2C-2026-0001', $2, 'C-SUR-01', 'Agroindustrial Chaco S.A.', 'RUC', '80045112-0',
           'PYG', 7550, 'PAID',
           'OF-1001', '2026-11-12', 'PED-0001', '2026-11-12',
           'REM-0001', '2026-11-13', $3,
           '001-001-0004625', '2026-11-14', $4, $5,
           $6, $7, $8, $9, 'DEMO_SIMULATED', 'APPROVED_DEMO_SIMULATED',
           'REC-0001', '2026-11-15', 'TRANSFERENCIA_SIPAP', '1.1.01.001', $10,
           36320000, 36320000,
           25000000, 2500000, 8400000, 420000, 0,
           36320000, 36320000, 4810.60, 22300000, $11::jsonb,
           'Provisión planta Agroindustrial Chaco S.A. (IVA 10% + 5%)'
         ) RETURNING flow_id`,
        [
          cid,
          c1.bpId,
          je1Del,
          Number(inv1Res.rows[0].invoice_id),
          je1Inv,
          de1.timbradoNumber,
          de1.cdc44,
          de1.qrPayload,
          de1.xmlDe,
          je1Pay,
          JSON.stringify(f1Lines),
        ]
      );
      const flow1Id = Number(f1Res.rows[0].flow_id);

      // Flujo 2 (O2C-2026-0002): INVOICE USD (IVA 10% + Exento) lista para cobrar
      const c2 = bpMap.get('C-SUR-02');
      const je2Del = await insertJe({
        transNum: 5,
        transType: 15,
        postingDate: '2026-11-18',
        memo: 'Entrega / Remisión O2C-2026-0002 — Costo de Ventas (CPP)',
        ref1: 'REM-0002',
        ref2: 'C-SUR-02',
        totalLc: 13700000,
        totalSc: 1814.57,
        lines: [
          { accountCode: '5.1.01.001', debitLc: 13700000, creditLc: 0, debitSc: 1814.57, creditSc: 0, dim1Code: 'COM', memo: 'Costo de Ventas Entrega REM-0002' },
          { accountCode: '1.1.04.001', debitLc: 0, creditLc: 13700000, debitSc: 0, creditSc: 1814.57, dim1Code: 'COM', memo: 'Baja de Inventario CPP — 2 productos' },
        ],
      });

      const je2Inv = await insertJe({
        transNum: 6,
        transType: 13,
        postingDate: '2026-11-19',
        memo: 'Factura Electrónica 001-001-0004626 — Constructora Del Este S.R.L. (USD)',
        ref1: '001-001-0004626',
        ref2: 'C-SUR-02',
        totalLc: 23300056,
        totalSc: 3086.10,
        lines: [
          {
            accountCode: '1.1.02.001',
            bpId: c2.bpId,
            bpCode: 'C-SUR-02',
            debitLc: 23300056,
            creditLc: 0,
            debitSc: 3086.10,
            creditSc: 0,
            fcCurrency: 'USD',
            debitFc: 3086.10,
            creditFc: 0,
            balDueDebitLc: 23300056,
            balDueDebitSc: 3086.10,
            balDueDebitFc: 3086.10,
            memo: 'Deudor Factura 001-001-0004626 (RUC 80078341-7)',
          },
          {
            accountCode: '4.1.01.001',
            debitLc: 0,
            creditLc: 18000031,
            debitSc: 0,
            creditSc: 2384.11,
            fcCurrency: 'USD',
            creditFc: 2384.11,
            dim1Code: 'COM',
            memo: 'Ingreso Venta IND-002 (USD)',
          },
          {
            accountCode: '4.1.02.001',
            debitLc: 0,
            creditLc: 3500029,
            debitSc: 0,
            creditSc: 463.58,
            fcCurrency: 'USD',
            creditFc: 463.58,
            dim1Code: 'ADM',
            memo: 'Ingreso Venta IND-004 (Exento USD)',
          },
          {
            accountCode: '2.1.05.001',
            debitLc: 0,
            creditLc: 1799996,
            debitSc: 0,
            creditSc: 238.41,
            fcCurrency: 'USD',
            creditFc: 238.41,
            memo: 'IVA Débito Fiscal 10% Paraguay',
          },
        ],
      });

      const f2Lines = [
        {
          itemCode: 'IND-002',
          itemName: 'Bomba Centrífuga Industrial 15HP Inox',
          unitMeasure: 'UN',
          quantity: '1',
          unitPriceFc: '2384.11',
          unitPriceLc: '18000031',
          avgCostPyg: '11900000',
          taxRatePct: 10,
          lineSubtotalFc: '2384.11',
          lineTaxFc: '238.41',
          lineTotalFc: '2622.52',
          lineSubtotalLc: '18000031',
          lineTaxLc: '1799996',
          lineTotalLc: '19800027',
          cogsTotalLc: '11900000',
          revenueAccountCode: '4.1.01.001',
          dim1Code: 'COM',
        },
        {
          itemCode: 'IND-004',
          itemName: 'Kit Técnico Capacitación Zona Franca (Exento)',
          unitMeasure: 'KIT',
          quantity: '1',
          unitPriceFc: '463.58',
          unitPriceLc: '3500029',
          avgCostPyg: '1800000',
          taxRatePct: 0,
          lineSubtotalFc: '463.58',
          lineTaxFc: '0.00',
          lineTotalFc: '463.58',
          lineSubtotalLc: '3500029',
          lineTaxLc: '0',
          lineTotalLc: '3500029',
          cogsTotalLc: '1800000',
          revenueAccountCode: '4.1.02.001',
          dim1Code: 'ADM',
        },
      ];

      const de2 = buildSeededDe({
        invoiceNumber: '001-001-0004626',
        postingDate: '2026-11-19',
        recipientDocType: 'RUC',
        recipientTaxId: '80078341-7',
        recipientName: 'Constructora Del Este S.R.L.',
        currencyCode: 'USD',
        exchangeRate: '7550',
        gravado10Lc: '18000031',
        iva10Lc: '1799996',
        gravado5Lc: '0',
        iva5Lc: '0',
        exentoLc: '3500029',
        totalLc: '23300056',
        lines: f2Lines,
      });

      const inv2Res = await client.query(
        `INSERT INTO demo_sales_invoices (
           company_id, invoice_number, posting_date, due_date,
           bp_id, bp_code, bp_name, bp_tax_id,
           currency_code, exchange_rate, subtotal_fc, tax_fc, total_fc,
           subtotal_lc, tax_lc, total_lc, total_sc,
           journal_trans_id, journal_number, status, remarks, lines_json
         ) VALUES (
           $1, '001-001-0004626', '2026-11-19', '2026-11-19',
           $2, 'C-SUR-02', 'Constructora Del Este S.R.L.', '80078341-7',
           'USD', 7550, 2847.69, 238.41, 3086.10,
           21500060, 1799996, 23300056, 3086.10,
           $3::bigint, $3::integer, 'POSTED', 'Contrato Constructora Del Este USD (IVA 10% + Exento)', $4::jsonb
         ) RETURNING invoice_id`,
        [cid, c2.bpId, je2Inv, JSON.stringify(f2Lines)]
      );

      const f2Res = await client.query(
        `INSERT INTO demo_o2c_flows (
           company_id, flow_code, bp_id, bp_code, bp_name, bp_doc_type, bp_tax_id,
           currency_code, exchange_rate, current_stage,
           quotation_number, quotation_date, order_number, order_date,
           delivery_number, delivery_date, delivery_je_trans_id,
           invoice_number, invoice_date, invoice_id, invoice_je_trans_id,
           timbrado_number, cdc_44, qr_payload, xml_de, fiscal_mode, fiscal_status,
           gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc,
           total_lc, total_fc, total_sc, cogs_total_lc, lines_json, remarks
         ) VALUES (
           $1, 'O2C-2026-0002', $2, 'C-SUR-02', 'Constructora Del Este S.R.L.', 'RUC', '80078341-7',
           'USD', 7550, 'INVOICE',
           'OF-1002', '2026-11-18', 'PED-0002', '2026-11-18',
           'REM-0002', '2026-11-18', $3,
           '001-001-0004626', '2026-11-19', $4, $5,
           $6, $7, $8, $9, 'DEMO_SIMULATED', 'APPROVED_DEMO_SIMULATED',
           18000031, 1799996, 0, 0, 3500029,
           23300056, 3086.10, 3086.10, 13700000, $10::jsonb,
           'Contrato Constructora Del Este USD (IVA 10% + Exento)'
         ) RETURNING flow_id`,
        [
          cid,
          c2.bpId,
          je2Del,
          Number(inv2Res.rows[0].invoice_id),
          je2Inv,
          de2.timbradoNumber,
          de2.cdc44,
          de2.qrPayload,
          de2.xmlDe,
          JSON.stringify(f2Lines),
        ]
      );
      const flow2Id = Number(f2Res.rows[0].flow_id);

      // Flujo 3 (O2C-2026-0003): QUOTATION (OF-1003) lista para convertir en vivo
      const c3 = bpMap.get('C-SUR-03');
      const f3Lines = [
        {
          itemCode: 'IND-001',
          itemName: 'Tablero Eléctrico Trifásico IP65 400A',
          unitMeasure: 'UN',
          quantity: '1',
          unitPriceFc: '12500000',
          unitPriceLc: '12500000',
          avgCostPyg: '8200000',
          taxRatePct: 10,
          lineSubtotalFc: '12500000',
          lineTaxFc: '1250000',
          lineTotalFc: '13750000',
          lineSubtotalLc: '12500000',
          lineTaxLc: '1250000',
          lineTotalLc: '13750000',
          cogsTotalLc: '8200000',
          revenueAccountCode: '4.1.01.001',
          dim1Code: 'PROD',
        },
      ];
      await client.query(
        `INSERT INTO demo_o2c_flows (
           company_id, flow_code, bp_id, bp_code, bp_name, bp_doc_type, bp_tax_id,
           currency_code, exchange_rate, current_stage,
           quotation_number, quotation_date,
           gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc,
           total_lc, total_fc, total_sc, cogs_total_lc, lines_json, remarks
         ) VALUES (
           $1, 'O2C-2026-0003', $2, 'C-SUR-03', 'Frigorífico Guaraní S.A.', 'RUC', '80061908-0',
           'PYG', 7550, 'QUOTATION',
           'OF-1003', '2026-11-20',
           12500000, 1250000, 0, 0, 0,
           13750000, 13750000, 1821.19, 8200000, $3::jsonb,
           'Oferta comercial industrial activa — Frigorífico Guaraní S.A.'
         )`,
        [cid, c3.bpId, JSON.stringify(f3Lines)]
      );

      // Outbox y Tarjetas Kanban para Flows 1 y 2
      const checklistPaid = [
        { id: 'chk-1', texto: 'Reserva / Pedido comprometido', completado: true },
        { id: 'chk-2', texto: 'Despacho y remisión de inventario', completado: true },
        { id: 'chk-3', texto: 'Facturación DE / KuDE emitida', completado: true },
        { id: 'chk-4', texto: 'Cobranza aplicada en Banco/Caja', completado: true },
      ];
      await client.query(
        `INSERT INTO demo_ws_kanban_cards (
           company_id, flow_id, flow_code, title, description, assigned_role,
           kanban_column, stage, reference_doc, amount_display, checklist_json
         ) VALUES (
           $1, $2, 'O2C-2026-0001', 'Ciclo cerrado REC-0001 · Agroindustrial Chaco S.A.',
           'Cobro recibido vía TRANSFERENCIA_SIPAP en cuenta 1.1.01.001. Ciclo O2C completado.',
           'FACTURACION_COBRANZAS', 'COMPLETADA', 'PAID', 'REC-0001', '36320000 PYG', $3::jsonb
         )`,
        [cid, flow1Id, JSON.stringify(checklistPaid)]
      );
      await client.query(
        `INSERT INTO demo_outbox_events (
           company_id, flow_id, topic, target_role, kanban_column, payload_json
         ) VALUES (
           $1, $2, 'banking.payment.received', 'FACTURACION_COBRANZAS', 'COMPLETADA', $3::jsonb
         )`,
        [cid, flow1Id, JSON.stringify({ flowCode: 'O2C-2026-0001', paymentNumber: 'REC-0001' })]
      );

      const checklistInv = [
        { id: 'chk-1', texto: 'Reserva / Pedido comprometido', completado: true },
        { id: 'chk-2', texto: 'Despacho y remisión de inventario', completado: true },
        { id: 'chk-3', texto: 'Facturación DE / KuDE emitida', completado: true },
        { id: 'chk-4', texto: 'Cobranza aplicada en Banco/Caja', completado: false },
      ];
      await client.query(
        `INSERT INTO demo_ws_kanban_cards (
           company_id, flow_id, flow_code, title, description, assigned_role,
           kanban_column, stage, reference_doc, amount_display, checklist_json
         ) VALUES (
           $1, $2, 'O2C-2026-0002', 'Cobranza pendiente 001-001-0004626 · Constructora Del Este S.R.L.',
           'Factura USD emitida con KuDE y XML DE. Pendiente registrar pago recibido en Bancos.',
           'FACTURACION_COBRANZAS', 'EN_PROGRESO', 'INVOICE', '001-001-0004626', '3086.10 USD (23300056 PYG)', $3::jsonb
         )`,
        [cid, flow2Id, JSON.stringify(checklistInv)]
      );
      await client.query(
        `INSERT INTO demo_outbox_events (
           company_id, flow_id, topic, target_role, kanban_column, payload_json
         ) VALUES (
           $1, $2, 'sales.invoice.posted', 'FACTURACION_COBRANZAS', 'EN_PROGRESO', $3::jsonb
         )`,
        [cid, flow2Id, JSON.stringify({ flowCode: 'O2C-2026-0002', invoiceNumber: '001-001-0004626' })]
      );

      // Recalcular saldos exactos en fin_chart_of_accounts y bp_master desde fin_journal_entry_lines
      await client.query(
        `UPDATE fin_chart_of_accounts coa
         SET balance_lc = COALESCE(s.net_lc, 0),
             balance_sc = COALESCE(s.net_sc, 0),
             balance_fc = COALESCE(s.net_fc, 0)
         FROM (
           SELECT account_id,
                  SUM(debit_lc - credit_lc) AS net_lc,
                  SUM(debit_sc - credit_sc) AS net_sc,
                  SUM(debit_fc - credit_fc) AS net_fc
           FROM fin_journal_entry_lines
           WHERE company_id = $1
           GROUP BY account_id
         ) s
         WHERE coa.company_id = $1 AND coa.account_id = s.account_id`,
        [cid]
      );

      await client.query(
        `UPDATE bp_master bp
         SET balance_lc = COALESCE(s.net_lc, 0),
             balance_sc = COALESCE(s.net_sc, 0)
         FROM (
           SELECT bp_id,
                  SUM(debit_lc - credit_lc) AS net_lc,
                  SUM(debit_sc - credit_sc) AS net_sc
           FROM fin_journal_entry_lines
           WHERE company_id = $1 AND bp_id IS NOT NULL
           GROUP BY bp_id
         ) s
         WHERE bp.company_id = $1 AND bp.bp_id = s.bp_id`,
        [cid]
      );

      await client.query('COMMIT');
      return {
        grupoIndustrialSurId: cid,
        andpId: companyIdMap.get('ANDP-PY'),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

const SEED_WS_SPACES = [
  {
    code: 'SITTO-CW-VM01',
    name: 'Hub Sitto Villa Morra',
    category: 'COWORKING',
    zone: 'Villa Morra · Asunción',
    address: 'Senador Long 742 casi Lillo',
    lat: -25.2956,
    lng: -57.5812,
    hoursLabel: '07:30 – 21:00',
    mapCoords: { x: 48, y: 52 },
    totalSeats: 48,
    wifiMbps: 350,
    amenities: ['Wi-Fi Fibra 350M', 'Cabinas de llamada', 'Café de especialidad', 'Lockers'],
    benefitSummary: 'Acceso por puesto diario con mesa reservada y sala de foco',
    walkInWithoutWallet: false,
    commissionBps: 1200,
    photos: [
      { url: '/workspaces/cowork-villa-morra.svg', caption: 'Área abierta de coworking y mesas compartidas' },
      { url: '/workspaces/cabinas-carmelitas.svg', caption: 'Cabinas silenciosas para videollamadas' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Pase Diario por Persona', pricePyg: 45000, requiresWallet: true, minSeats: 1, maxSeats: 20 },
      { rateType: 'HALF_DAY', label: 'Media Jornada (4h)', pricePyg: 28000, requiresWallet: true, minSeats: 1, maxSeats: 20 },
    ],
  },
  {
    code: 'SITTO-CW-LM02',
    name: 'Estación Las Mercedes',
    category: 'COWORKING',
    zone: 'Las Mercedes · Asunción',
    address: 'Padre Cardozo 415 esq. España',
    lat: -25.2845,
    lng: -57.6118,
    hoursLabel: '08:00 – 20:00',
    mapCoords: { x: 28, y: 40 },
    totalSeats: 36,
    wifiMbps: 300,
    amenities: ['Wi-Fi Simétrico', 'Estacionamiento', 'Terraza jardín', 'Monitores USB-C'],
    benefitSummary: 'Puestos ergonómicos para equipos de producto y operación',
    walkInWithoutWallet: false,
    commissionBps: 1000,
    photos: [
      { url: '/workspaces/cowork-las-mercedes.svg', caption: 'Zona colaborativa con monitores USB-C' },
      { url: '/workspaces/cafe-mora.svg', caption: 'Barra de café y terraza verde' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Pase Diario por Persona', pricePyg: 40000, requiresWallet: true, minSeats: 1, maxSeats: 15 },
      { rateType: 'HALF_DAY', label: 'Media Jornada (4h)', pricePyg: 25000, requiresWallet: true, minSeats: 1, maxSeats: 15 },
    ],
  },
  {
    code: 'SITTO-OP-EC01',
    name: 'Suites Corporativas Aviadores',
    category: 'OFICINA_PRIVADA',
    zone: 'Eje Corporativo · Asunción',
    address: 'Av. Aviadores del Chaco 2190, Piso 6',
    lat: -25.2843,
    lng: -57.5653,
    hoursLabel: '07:00 – 22:00',
    mapCoords: { x: 74, y: 31 },
    totalSeats: 24,
    wifiMbps: 500,
    amenities: ['Salas de directorio', 'Pantalla 4K', 'Recepción Sitto', 'Estacionamiento'],
    benefitSummary: 'Oficina privada por día para 4 a 12 personas sin contratos anuales',
    walkInWithoutWallet: false,
    commissionBps: 1400,
    photos: [
      { url: '/workspaces/oficina-aviadores.svg', caption: 'Sala ejecutiva equipada con pantalla 4K' },
      { url: '/workspaces/oficina-carmelitas.svg', caption: 'Módulo cerrado para equipos de hasta 12 personas' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Oficina Privada (Jornada Completa / pers.)', pricePyg: 75000, requiresWallet: true, minSeats: 2, maxSeats: 12 },
      { rateType: 'HOUR_ROOM', label: 'Sala de Directorio por Hora / pers.', pricePyg: 30000, requiresWallet: true, minSeats: 2, maxSeats: 12 },
    ],
  },
  {
    code: 'SITTO-OP-CM02',
    name: 'Atelier Carmelitas Privado',
    category: 'OFICINA_PRIVADA',
    zone: 'Carmelitas · Asunción',
    address: 'Malutín 812 casi Guido Spano',
    lat: -25.2827,
    lng: -57.5754,
    hoursLabel: '08:00 – 20:30',
    mapCoords: { x: 61, y: 27 },
    totalSeats: 16,
    wifiMbps: 300,
    amenities: ['Primera oficina ágil', 'Pizarra acústica', 'Acceso 24/7 por PIN', 'Cocina'],
    benefitSummary: 'Módulos cerrados listos para equipos MiPyME en expansión',
    walkInWithoutWallet: false,
    commissionBps: 1300,
    photos: [
      { url: '/workspaces/oficina-carmelitas.svg', caption: 'Oficinas privadas modulares en Carmelitas' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Módulo Privado (Día / pers.)', pricePyg: 65000, requiresWallet: true, minSeats: 2, maxSeats: 8 },
      { rateType: 'HALF_DAY', label: 'Bloque 4 horas / pers.', pricePyg: 40000, requiresWallet: true, minSeats: 2, maxSeats: 8 },
    ],
  },
  {
    code: 'SITTO-CF-VM01',
    name: 'Tostadería Mora WorkFriendly',
    category: 'CAFETERIA',
    zone: 'Villa Morra · Central',
    address: 'Cruz del Defensor 1445',
    lat: -25.2974,
    lng: -57.5847,
    hoursLabel: '07:00 – 20:00',
    mapCoords: { x: 43, y: 63 },
    totalSeats: 26,
    wifiMbps: 200,
    amenities: ['Tomas en cada mesa', 'Wi-Fi dedicado', '20% off café de filtro', 'Zona silencio'],
    benefitSummary: 'Walk-in sin Wallet por Check-in/out; reserva de mesa con Wallet',
    walkInWithoutWallet: true,
    commissionBps: 800,
    photos: [
      { url: '/workspaces/cafe-mora.svg', caption: 'Salón tranquilo con enchufes y 20% off en café' },
    ],
    rates: [
      { rateType: 'CAFE_BENEFIT', label: 'Check-in Walk-in (Beneficio 20% off)', pricePyg: 0, requiresWallet: false, minSeats: 1, maxSeats: 4 },
      { rateType: 'DAY_PASS', label: 'Mesa Reservada con Voucher Café', pricePyg: 25000, requiresWallet: true, minSeats: 1, maxSeats: 6 },
    ],
  },
  {
    code: 'SITTO-CF-CT02',
    name: 'Café Palma Abierta',
    category: 'CAFETERIA',
    zone: 'Centro · Asunción',
    address: 'Palma 628 entre 15 de Agosto y O’Leary',
    lat: -25.2819,
    lng: -57.6352,
    hoursLabel: '07:30 – 19:30',
    mapCoords: { x: 16, y: 54 },
    totalSeats: 22,
    wifiMbps: 180,
    amenities: ['Check-in sin Wallet', 'Enchufes USB-C', 'Agua e infusión libre', 'Salón interno'],
    benefitSummary: 'Beneficios walk-in verificados desde la app sin uso de billetera',
    walkInWithoutWallet: true,
    commissionBps: 700,
    photos: [
      { url: '/workspaces/cafe-palma.svg', caption: 'Mesas con conectividad USB-C en el Centro Histórico' },
    ],
    rates: [
      { rateType: 'CAFE_BENEFIT', label: 'Check-in Walk-in (Agua e infusión libre)', pricePyg: 0, requiresWallet: false, minSeats: 1, maxSeats: 4 },
      { rateType: 'DAY_PASS', label: 'Mesa Reservada con Consumición', pricePyg: 20000, requiresWallet: true, minSeats: 1, maxSeats: 6 },
    ],
  },
  {
    code: 'SITTO-OT-SL01',
    name: 'Campus Tecnológico San Lorenzo',
    category: 'OTROS',
    zone: 'San Lorenzo · Central',
    address: 'Av. Mariscal López Km 10.5',
    lat: -25.3396,
    lng: -57.5218,
    hoursLabel: '08:00 – 21:00',
    mapCoords: { x: 84, y: 74 },
    totalSeats: 40,
    wifiMbps: 400,
    amenities: ['Auditorio modular', 'Estudio grabación', 'Proyector HD', 'Estacionamiento amplio'],
    benefitSummary: 'Auditorio y estudio multimedia bajo demanda con Sitto Wallet',
    walkInWithoutWallet: false,
    commissionBps: 1500,
    photos: [
      { url: '/workspaces/campus-san-lorenzo.svg', caption: 'Auditorio modular y estudio de capacitación' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Pase Diario Campus / pers.', pricePyg: 55000, requiresWallet: true, minSeats: 1, maxSeats: 40 },
      { rateType: 'HOUR_ROOM', label: 'Estudio o Auditorio por Hora / pers.', pricePyg: 25000, requiresWallet: true, minSeats: 2, maxSeats: 40 },
    ],
  },
  {
    code: 'SITTO-OT-CR02',
    name: 'Cabinas Acústicas y Terraza Norte',
    category: 'OTROS',
    zone: 'Carmelitas · Asunción',
    address: 'Roque Centurión Miranda 1620',
    lat: -25.2861,
    lng: -57.5721,
    hoursLabel: '08:00 – 21:00',
    mapCoords: { x: 67, y: 58 },
    totalSeats: 18,
    wifiMbps: 300,
    amenities: ['Cabinas insonorizadas', 'Terraza outdoor', 'Luz natural', 'Café incluido'],
    benefitSummary: 'Cabinas individuales y espacios al aire libre administrados por Sitto',
    walkInWithoutWallet: false,
    commissionBps: 1100,
    photos: [
      { url: '/workspaces/cabinas-carmelitas.svg', caption: 'Cabinas insonorizadas de enfoque individual' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Cabina + Terraza Jornada Completa', pricePyg: 48000, requiresWallet: true, minSeats: 1, maxSeats: 6 },
      { rateType: 'HALF_DAY', label: 'Bloque Foco 4 horas', pricePyg: 30000, requiresWallet: true, minSeats: 1, maxSeats: 6 },
    ],
  },
];

async function ensureWorkspacesDatabaseExists() {
  const u = new URL(URLS.workspaces);
  const dbName = u.pathname.replace(/^\/+/, '') || 'sitto_workspaces_db';
  u.pathname = '/postgres';
  const adminPool = new Pool({ ...buildPgPoolConfig(u.toString()), max: 1 });
  try {
    const check = await adminPool.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [dbName]);
    if (check.rows.length === 0) {
      await adminPool.query(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await adminPool.end();
  }
}

async function seedWorkspacesDb(accountIdByHandle) {
  await ensureWorkspacesDatabaseExists();
  const pool = new Pool({ ...buildPgPoolConfig(URLS.workspaces), max: 4 });
  try {
    await applySchemaIfPresent(pool, 'prisma/sitto_workspaces_schema.sql');

    for (const sp of SEED_WS_SPACES) {
      const existing = await pool.query(`SELECT space_id FROM ws_spaces WHERE code = $1 LIMIT 1`, [
        sp.code,
      ]);
      const spaceId = existing.rows[0]?.space_id
        ? String(existing.rows[0].space_id)
        : crypto.randomUUID();

      if (existing.rows.length === 0) {
        await pool.query(
          `INSERT INTO ws_spaces (
             space_id, code, name, category, zone, address, lat, lng,
             hours_label, hours_json, total_seats, wifi_mbps, amenities_json,
             benefit_summary, walk_in_without_wallet, commission_bps, active
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8,
             $9, $10::jsonb, $11, $12, $13::jsonb,
             $14, $15, $16, TRUE
           )`,
          [
            spaceId,
            sp.code,
            sp.name,
            sp.category,
            sp.zone,
            sp.address,
            sp.lat,
            sp.lng,
            sp.hoursLabel,
            JSON.stringify({ label: sp.hoursLabel, mapCoords: sp.mapCoords }),
            sp.totalSeats,
            sp.wifiMbps,
            JSON.stringify(sp.amenities),
            sp.benefitSummary,
            sp.walkInWithoutWallet,
            sp.commissionBps,
          ]
        );
      }

      const photoCnt = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM ws_space_photos WHERE space_id = $1`,
        [spaceId]
      );
      if (Number(photoCnt.rows[0]?.cnt ?? 0) === 0) {
        for (let idx = 0; idx < sp.photos.length; idx += 1) {
          const ph = sp.photos[idx];
          await pool.query(
            `INSERT INTO ws_space_photos (photo_id, space_id, url, caption, sort_order, is_cover)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [crypto.randomUUID(), spaceId, ph.url, ph.caption, idx, idx === 0]
          );
        }
      }

      const rateCnt = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM ws_space_rates WHERE space_id = $1`,
        [spaceId]
      );
      if (Number(rateCnt.rows[0]?.cnt ?? 0) === 0) {
        for (const rt of sp.rates) {
          await pool.query(
            `INSERT INTO ws_space_rates (
               rate_id, space_id, rate_type, label, price_pyg, requires_wallet, min_seats, max_seats, active
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)`,
            [
              crypto.randomUUID(),
              spaceId,
              rt.rateType,
              rt.label,
              rt.pricePyg,
              rt.requiresWallet,
              rt.minSeats,
              rt.maxSeats,
            ]
          );
        }
      }
    }

    // Sembrar billetera personal y proyecto base para usuarios sembrados (idempotente)
    for (const [handle, accId] of accountIdByHandle.entries()) {
      const existingWal = await pool.query(
        `SELECT wallet_id FROM wal_accounts WHERE owner_type = 'USER' AND owner_id = $1 LIMIT 1`,
        [accId]
      );
      if (existingWal.rows.length === 0) {
        const walId = crypto.randomUUID();
        const initialAmount = 500000;
        await pool.query(
          `INSERT INTO wal_accounts (
             wallet_id, owner_type, owner_id, label, currency, balance_available_pyg, balance_held_pyg, status
           ) VALUES ($1, 'USER', $2, $3, 'PYG', $4, 0, 'ACTIVE')
           ON CONFLICT (owner_type, owner_id) DO NOTHING`,
          [walId, accId, `Sitto Wallet Personal · @${handle}`, initialAmount]
        );
        const idemKey = `seed-personal-wallet:${accId}`;
        const entryHash = crypto
          .createHash('sha256')
          .update(`${walId}:TOPUP_CREDIT:${initialAmount}:${idemKey}`)
          .digest('hex');
        await pool.query(
          `INSERT INTO wal_ledger_entries (
             wallet_id, entry_type, amount_pyg, balance_after_pyg, held_after_pyg,
             ref_type, ref_id, idempotency_key, actor_account_id, memo, entry_hash_sha256
           ) VALUES ($1, 'TOPUP_CREDIT', $2, $2, 0, 'SEED_ALPHA', $3, $4, $5, $6, $7)
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            walId,
            initialAmount,
            accId,
            idemKey,
            accId,
            `Saldo inicial Alpha v0.1 para @${handle}`,
            entryHash,
          ]
        );
      }
    }

    const valeriaId = accountIdByHandle.get('valeria.dominguez');
    const diegoId = accountIdByHandle.get('diego.ventas');
    const camilaId = accountIdByHandle.get('camila.benitez');
    if (valeriaId) {
      const projRes = await pool.query(
        `SELECT project_id FROM ws_projects WHERE owner_account_id = $1 AND LOWER(code) = 'alpha-py' LIMIT 1`,
        [valeriaId]
      );
      let projId = projRes.rows[0]?.project_id;
      if (!projId) {
        projId = crypto.randomUUID();
        await pool.query(
          `INSERT INTO ws_projects (
             project_id, org_id, owner_account_id, code, name, description, color, budget_pyg, status
           ) VALUES ($1, NULL, $2, 'ALPHA-PY', 'Operación Comercial Asunción', 'Proyecto base de coordinación de equipo y espacios.', '#6E8B14', 1500000, 'ACTIVE')`,
          [projId, valeriaId]
        );
      }

      const memberSeeds = [
        {
          accountId: valeriaId,
          role: 'LEAD',
          modality: 'HIBRIDO',
          schedule: { LUN: 'OFICINA', MAR: 'HIBRIDO', MIE: 'OFICINA', JUE: 'COWORKING', VIE: 'REMOTO' },
        },
        ...(diegoId
          ? [
              {
                accountId: diegoId,
                role: 'MEMBER',
                modality: 'COWORKING',
                schedule: { LUN: 'COWORKING', MAR: 'COWORKING', MIE: 'OFICINA', JUE: 'COWORKING', VIE: 'REMOTO' },
              },
            ]
          : []),
        ...(camilaId
          ? [
              {
                accountId: camilaId,
                role: 'MEMBER',
                modality: 'REMOTO',
                schedule: { LUN: 'REMOTO', MAR: 'REMOTO', MIE: 'HIBRIDO', JUE: 'REMOTO', VIE: 'REMOTO' },
              },
            ]
          : []),
      ];

      for (const m of memberSeeds) {
        await pool.query(
          `INSERT INTO ws_project_members (
             project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json
           ) VALUES ($1, $2, $3, $4, $5::jsonb)
           ON CONFLICT DO NOTHING`,
          [projId, m.accountId, m.role, m.modality, JSON.stringify(m.schedule)]
        );
      }

      const taskSeeds = [
        {
          code: 'ALPHA-PY-1',
          title: 'Coordinar agenda comercial Villa Morra Q4',
          description: 'Alinear reuniones semanales con clientes corporativos en sedes Sitto.',
          status: 'IN_PROGRESS',
          priority: 'HIGH',
          areaTag: 'Comercial',
          checklist: [
            { id: 'chk-1', text: 'Confirmar disponibilidad de sala ejecutiva', done: true },
            { id: 'chk-2', text: 'Enviar agenda al equipo comercial', done: false },
          ],
          assignees: [valeriaId, ...(diegoId ? [diegoId] : [])],
          seedForum: true,
        },
        {
          code: 'ALPHA-PY-2',
          title: 'Validar pases de coworking equipo híbrido',
          description: 'Revisar modalidades semanales y asignar cupos de trabajo en Central.',
          status: 'TODO',
          priority: 'MEDIUM',
          areaTag: 'Espacios',
          checklist: [
            { id: 'chk-3', text: 'Verificar agenda semanal del equipo', done: false },
          ],
          assignees: diegoId ? [diegoId] : [valeriaId],
          seedForum: false,
        },
        {
          code: 'ALPHA-PY-3',
          title: 'Definir turnos semanales sede Carmelitas',
          description: 'Resolver superposición de horarios para soporte en horario extendido.',
          status: 'BLOCKED',
          priority: 'URGENT',
          areaTag: 'Operaciones',
          checklist: [
            { id: 'chk-4', text: 'Confirmar cobertura miércoles y jueves', done: false },
          ],
          assignees: camilaId ? [camilaId] : [valeriaId],
          seedForum: false,
        },
      ];

      for (let i = 0; i < taskSeeds.length; i += 1) {
        const ts = taskSeeds[i];
        const existingTask = await pool.query(
          `SELECT task_id FROM ws_tasks WHERE project_id = $1 AND code = $2 LIMIT 1`,
          [projId, ts.code]
        );
        let taskId = existingTask.rows[0]?.task_id;
        if (!taskId) {
          taskId = crypto.randomUUID();
          await pool.query(
            `INSERT INTO ws_tasks (
               task_id, project_id, code, title, description, status, priority, area_tag, position, checklist_json, created_by
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)`,
            [
              taskId,
              projId,
              ts.code,
              ts.title,
              ts.description,
              ts.status,
              ts.priority,
              ts.areaTag,
              i,
              JSON.stringify(ts.checklist),
              valeriaId,
            ]
          );
        }

        for (const assigneeId of ts.assignees) {
          await pool.query(
            `INSERT INTO ws_task_assignees (task_id, sitto_account_id)
             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [taskId, assigneeId]
          );
        }

        if (ts.seedForum) {
          const attCheck = await pool.query(
            `SELECT COUNT(*) AS c FROM ws_task_attachments WHERE task_id = $1`,
            [taskId]
          );
          if (Number(attCheck.rows[0]?.c ?? 0) === 0) {
            await pool.query(
              `INSERT INTO ws_task_attachments (attachment_id, task_id, kind, title, url, created_by)
               VALUES ($1, $2, 'LINK', 'Guía Operativa Asunción Q4', 'https://sitto.com.py/docs/operacion-asuncion', $3)`,
              [crypto.randomUUID(), taskId, valeriaId]
            );
          }

          const comCheck = await pool.query(
            `SELECT COUNT(*) AS c FROM ws_task_comments WHERE task_id = $1`,
            [taskId]
          );
          if (Number(comCheck.rows[0]?.c ?? 0) === 0) {
            await pool.query(
              `INSERT INTO ws_task_comments (comment_id, task_id, author_account_id, body)
               VALUES ($1, $2, $3, 'Arrancamos la coordinación Q4. Reportar acá avances de reuniones y bloqueos de espacio.')`,
              [crypto.randomUUID(), taskId, valeriaId]
            );
          }
        }
      }
    }

    // Sembrar Wallets reales (Personal + Corporativa) con cadena SHA-256 íntegra
    async function seedWalletInitialCredit({
      ownerType,
      ownerId,
      label,
      amountPyg,
      actorAccountId,
      idempotencyKey,
      memo,
    }) {
      await pool.query(
        `INSERT INTO wal_accounts (
           wallet_id, owner_type, owner_id, label, currency, balance_available_pyg, balance_held_pyg, status
         ) VALUES ($1, $2, $3, $4, 'PYG', 0, 0, 'ACTIVE')
         ON CONFLICT (owner_type, owner_id) DO NOTHING`,
        [crypto.randomUUID(), ownerType, ownerId, label]
      );
      const wRes = await pool.query(
        `SELECT wallet_id, balance_available_pyg, balance_held_pyg
           FROM wal_accounts
          WHERE owner_type = $1 AND owner_id = $2
          LIMIT 1`,
        [ownerType, ownerId]
      );
      const wallet = wRes.rows[0];
      if (!wallet) return null;

      const existing = await pool.query(
        `SELECT entry_id FROM wal_ledger_entries WHERE idempotency_key = $1 LIMIT 1`,
        [idempotencyKey]
      );
      if (existing.rows.length > 0) return wallet.wallet_id;

      const prevRes = await pool.query(
        `SELECT entry_hash_sha256
           FROM wal_ledger_entries
          WHERE wallet_id = $1
          ORDER BY entry_id DESC
          LIMIT 1`,
        [wallet.wallet_id]
      );
      const prevHash = prevRes.rows[0]?.entry_hash_sha256 ?? 'GENESIS';
      const nextAvail = Number(wallet.balance_available_pyg) + Number(amountPyg);
      const nextHeld = Number(wallet.balance_held_pyg);
      const refType = 'SEED_INITIAL';
      const refId = idempotencyKey;
      const payload = `${prevHash}|${wallet.wallet_id}|TOPUP_CREDIT|${amountPyg}|${nextAvail}|${nextHeld}|${refType}|${refId}|${actorAccountId}|${memo}`;
      const entryHash = crypto.createHash('sha256').update(payload).digest('hex');

      await pool.query(
        `UPDATE wal_accounts
            SET balance_available_pyg = $2,
                version = version + 1,
                updated_at = NOW()
          WHERE wallet_id = $1`,
        [wallet.wallet_id, nextAvail]
      );
      await pool.query(
        `INSERT INTO wal_ledger_entries (
           wallet_id, entry_type, amount_pyg, balance_after_pyg, held_after_pyg,
           ref_type, ref_id, idempotency_key, actor_account_id, memo, entry_hash_sha256
         ) VALUES ($1, 'TOPUP_CREDIT', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          wallet.wallet_id,
          amountPyg,
          nextAvail,
          nextHeld,
          refType,
          refId,
          idempotencyKey,
          actorAccountId,
          memo,
          entryHash,
        ]
      );
      return wallet.wallet_id;
    }

    if (valeriaId) {
      await seedWalletInitialCredit({
        ownerType: 'USER',
        ownerId: valeriaId,
        label: 'Wallet Personal · @valeria.dominguez',
        amountPyg: 450000,
        actorAccountId: valeriaId,
        idempotencyKey: 'seed:valeria:initial-topup',
        memo: 'Saldo inicial Sitto Wallet Paraguay',
      });
    }
    if (diegoId) {
      await seedWalletInitialCredit({
        ownerType: 'USER',
        ownerId: diegoId,
        label: 'Wallet Personal · @diego.ventas',
        amountPyg: 200000,
        actorAccountId: diegoId,
        idempotencyKey: 'seed:diego:initial-topup',
        memo: 'Saldo inicial Sitto Wallet Paraguay',
      });
    }

    const iamPoolSeed = new Pool(buildPgPoolConfig(URLS.iam));
    try {
      const orgRes = await iamPoolSeed.query(
        `SELECT org_id, legal_name FROM iam_organizations WHERE LOWER(org_slug) = 'grupo-ind-sur-py' LIMIT 1`
      );
      const grupoOrg = orgRes.rows[0];
      if (grupoOrg && valeriaId) {
        const corpWalletId = await seedWalletInitialCredit({
          ownerType: 'ORGANIZATION',
          ownerId: grupoOrg.org_id,
          label: `Wallet Corp · ${grupoOrg.legal_name}`,
          amountPyg: 3500000,
          actorAccountId: valeriaId,
          idempotencyKey: 'seed:grupo-ind-sur:initial-topup',
          memo: 'Fondeo inicial corporativo Paraguay (SIPAP)',
        });
        if (corpWalletId) {
          const demoTopupCheck = await pool.query(
            `SELECT 1 FROM wal_topup_requests WHERE wallet_id = $1 AND bank_reference = 'SIPAP-2026-DEMO-001' LIMIT 1`,
            [corpWalletId]
          );
          if (demoTopupCheck.rows.length === 0) {
            await pool.query(
              `INSERT INTO wal_topup_requests (
                 topup_id, wallet_id, requested_by_account_id, amount_pyg, bank_reference, receipt_url, status
               ) VALUES ($1, $2, $3, 500000, 'SIPAP-2026-DEMO-001', 'https://sitto.com.py/comprobantes/sipap-demo-001', 'PENDING')`,
              [crypto.randomUUID(), corpWalletId, valeriaId]
            );
          }
        }
      }
    } finally {
      await iamPoolSeed.end();
    }
  } finally {
    await pool.end();
  }
}

async function main() {
  const iamOnly = process.argv.includes('--iam-only');
  const accountIdByHandle = await seedIamDb();
  if (iamOnly) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: 'iam-only',
          seededDatabases: ['sitto_iam_db'],
          usersSeeded: REAL_USERS.length,
        },
        null,
        2
      )
    );
    return;
  }

  await seedWorkspacesDb(accountIdByHandle);
  await seedErpGateDb(accountIdByHandle);
  await seedMod01Db(accountIdByHandle);
  const mod02Summary = await seedMod02Db();

  console.log(
    JSON.stringify(
      {
        ok: true,
        seededDatabases: [
          'sitto_iam_db',
          'sitto_workspaces_db',
          'sitto_erp_db',
          'sitto_erp_mod01_db',
          'sitto_erp_mod02_db',
        ],
        workspacesSpacesSeeded: SEED_WS_SPACES.length,
        usersSeeded: REAL_USERS.length,
        companiesSeeded: COMPANIES.map((c) => ({ code: c.companyCode, taxId: c.taxId })),
        mod02Summary,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('[seed-sitto-real-db] ERROR:', err);
  process.exit(1);
});
