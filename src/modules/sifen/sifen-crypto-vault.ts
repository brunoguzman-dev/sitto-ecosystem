import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { SifenApiError } from './sifen-shared';

const XMLNS_SIFEN = 'http://ekuatia.set.gov.py/sifen/xsd';
const XMLNS_DS = 'http://www.w3.org/2000/09/xmldsig#';

/* -------------------------------------------------------------------------- */
/*  1. Bóveda Cifrada AES-256-GCM (Secretos CSC y Certificados .p12/PEM)      */
/* -------------------------------------------------------------------------- */

function resolveVaultAesKey(): Buffer {
  const raw =
    process.env.SIFEN_CERT_ENCRYPTION_KEY?.trim() ||
    process.env.SIFEN_VAULT_MASTER_KEY?.trim() ||
    '';
  const isStrictProd =
    process.env.NODE_ENV === 'production' &&
    process.env.VITEST !== 'true';
  if (!raw) {
    if (isStrictProd) {
      throw new SifenApiError(
        503,
        'SIFEN_VAULT_KEY_MISSING',
        'Falta configurar SIFEN_CERT_ENCRYPTION_KEY (mínimo 32 caracteres) para descifrar certificados y CSC en producción.'
      );
    }
    return crypto
      .createHash('sha256')
      .update('SITTO_SIFEN_OFFLINE_DEV_VAULT_KEY_2026_V1')
      .digest();
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  try {
    const b64 = Buffer.from(raw, 'base64');
    if (b64.length === 32) return b64;
  } catch {
    // fallback SHA-256 abajo
  }
  if (isStrictProd && raw.length < 32) {
    throw new SifenApiError(
      503,
      'SIFEN_VAULT_KEY_TOO_SHORT',
      'SIFEN_CERT_ENCRYPTION_KEY debe tener al menos 32 caracteres en producción.'
    );
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function encryptVaultSecret(plaintext: string): string {
  const key = resolveVaultAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptVaultSecret(encoded: string): string {
  const parts = encoded.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new SifenApiError(
      400,
      'SIFEN_VAULT_CORRUPT',
      'Formato inválido de secreto cifrado en bóveda SIFEN.'
    );
  }
  try {
    const key = resolveVaultAesKey();
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    throw new SifenApiError(
      400,
      'SIFEN_VAULT_DECRYPT_FAILED',
      'No se pudo descifrar el secreto SIFEN: llave maestra inválida o dato alterado.'
    );
  }
}

/* -------------------------------------------------------------------------- */
/*  2. Certificados X.509, PKCS#12 (.p12/.pfx) y Generación Local Offline     */
/* -------------------------------------------------------------------------- */

export interface X509CertMetadata {
  subject: string;
  issuer: string;
  issuerRfc2253: string;
  serialNumberHex: string;
  serialNumberDec: string;
  validFromIso: string;
  validToIso: string;
  fingerprintSha256: string;
  derBase64: string;
  isSelfSigned: boolean;
}

export function parseX509CertificateMeta(certPem: string): X509CertMetadata {
  try {
    const x509 = new crypto.X509Certificate(certPem);
    const serialHex = x509.serialNumber.replace(/[^0-9a-fA-F]/g, '') || '1';
    const serialDec = BigInt(`0x${serialHex}`).toString(10);
    const issuerRfc2253 = x509.issuer
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .reverse()
      .join(',');
    const subjectOneLine = x509.subject
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
    const issuerOneLine = x509.issuer
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
    return {
      subject: subjectOneLine || 'CN=Sitto Emisor',
      issuer: issuerOneLine || 'CN=CA',
      issuerRfc2253: issuerRfc2253 || 'CN=CA',
      serialNumberHex: serialHex.toUpperCase(),
      serialNumberDec: serialDec,
      validFromIso: new Date(x509.validFrom).toISOString(),
      validToIso: new Date(x509.validTo).toISOString(),
      fingerprintSha256: x509.fingerprint256.replace(/:/g, '').toUpperCase(),
      derBase64: x509.raw.toString('base64'),
      isSelfSigned: x509.subject === x509.issuer,
    };
  } catch (err) {
    throw new SifenApiError(
      422,
      'SIFEN_INVALID_CERTIFICATE',
      `Certificado X.509 PEM inválido: ${err instanceof Error ? err.message : 'formato incorrecto'}.`
    );
  }
}

export function validateCertAndKeyPair(certPem: string, keyPem: string): X509CertMetadata {
  const meta = parseX509CertificateMeta(certPem);
  try {
    const pubFromCert = new crypto.X509Certificate(certPem).publicKey.export({
      type: 'spki',
      format: 'pem',
    });
    const privObj = crypto.createPrivateKey(keyPem);
    const pubFromPriv = crypto.createPublicKey(privObj).export({
      type: 'spki',
      format: 'pem',
    });
    if (String(pubFromCert) !== String(pubFromPriv)) {
      throw new SifenApiError(
        422,
        'SIFEN_CERT_KEY_MISMATCH',
        'La clave privada no corresponde a la clave pública del certificado X.509.'
      );
    }
    return meta;
  } catch (err) {
    if (err instanceof SifenApiError) throw err;
    throw new SifenApiError(
      422,
      'SIFEN_INVALID_PRIVATE_KEY',
      `Clave privada PEM inválida: ${err instanceof Error ? err.message : 'error de lectura'}.`
    );
  }
}

export function extractPkcs12ToPem(
  p12Buffer: Buffer,
  passphrase: string
): { certPem: string; keyPem: string; meta: X509CertMetadata } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sitto-p12-'));
  const p12Path = path.join(tmpDir, 'cert.p12');
  try {
    fs.writeFileSync(p12Path, p12Buffer, { mode: 0o600 });
    let stdout = '';
    try {
      stdout = execFileSync(
        'openssl',
        ['pkcs12', '-in', p12Path, '-nodes', '-passin', 'stdin'],
        {
          input: `${passphrase}\n`,
          encoding: 'utf8',
          maxBuffer: 4 * 1024 * 1024,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );
    } catch {
      // OpenSSL 3 suele requerir -legacy para .p12 emitidos con PBE-SHA1-RC2-40 (ej. firmas PY antiguas)
      stdout = execFileSync(
        'openssl',
        ['pkcs12', '-in', p12Path, '-nodes', '-passin', 'stdin', '-legacy'],
        {
          input: `${passphrase}\n`,
          encoding: 'utf8',
          maxBuffer: 4 * 1024 * 1024,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );
    }

    const certMatches = stdout.match(
      /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g
    );
    const keyMatch = stdout.match(
      /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA |EC )?PRIVATE KEY-----/
    );
    if (!certMatches?.length || !keyMatch) {
      throw new SifenApiError(
        422,
        'SIFEN_P12_EXTRACT_FAILED',
        'No se encontró certificado X.509 y clave privada válidos dentro del archivo .p12.'
      );
    }

    // Buscar el certificado hoja que empareje con la clave privada
    const keyPem = `${keyMatch[0].trim()}\n`;
    for (const candidateCert of certMatches) {
      const certPem = `${candidateCert.trim()}\n`;
      try {
        const meta = validateCertAndKeyPair(certPem, keyPem);
        return { certPem, keyPem, meta };
      } catch {
        // probar siguiente certificado de la cadena
      }
    }
    throw new SifenApiError(
      422,
      'SIFEN_CERT_KEY_MISMATCH',
      'Ningún certificado del contenedor PKCS#12 coincide con la clave privada extraída.'
    );
  } catch (err) {
    if (err instanceof SifenApiError) throw err;
    throw new SifenApiError(
      422,
      'SIFEN_P12_INVALID',
      `No se pudo abrir el archivo PKCS#12 (.p12): verifique la contraseña o formato (${err instanceof Error ? err.message : 'error openssl'}).`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function generateOfflineSelfSignedCert(input: {
  commonName: string;
  ruc: string;
}): { certPem: string; keyPem: string; meta: X509CertMetadata } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sitto-cert-'));
  const keyPath = path.join(tmpDir, 'key.pem');
  const certPath = path.join(tmpDir, 'cert.pem');
  try {
    const cleanCn = input.commonName
      .replace(/[/=,\n\r]/g, ' ')
      .trim()
      .slice(0, 60) || 'Sitto Offline Emisor';
    const cleanRuc = input.ruc.replace(/[^A-Z0-9-]/gi, '').slice(0, 20) || '80000001-9';
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '365',
        '-sha256',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-subj',
        `/C=PY/O=${cleanCn}/CN=${cleanCn}/serialNumber=RUC ${cleanRuc}`,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] }
    );
    const certPem = fs.readFileSync(certPath, 'utf8');
    const keyPem = fs.readFileSync(keyPath, 'utf8');
    const meta = validateCertAndKeyPair(certPem, keyPem);
    return { certPem, keyPem, meta };
  } catch (err) {
    if (err instanceof SifenApiError) throw err;
    throw new SifenApiError(
      500,
      'SIFEN_CERT_GEN_FAILED',
      `Error generando certificado X.509 local de pruebas: ${err instanceof Error ? err.message : 'error openssl'}.`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/* -------------------------------------------------------------------------- */
/*  3. Canonicalización Exclusiva W3C (exc-c14n) y Firma XMLDSig RSA-SHA256   */
/* -------------------------------------------------------------------------- */

function escapeC14nText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeC14nAttr(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#x9;')
    .replace(/\n/g, '&#xA;')
    .replace(/\r/g, '&#xD;');
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#([0-9]+);/g, (_m, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10))
    )
    .replace(/&amp;/g, '&');
}

interface XmlToken {
  type: 'open' | 'close' | 'self' | 'text';
  name?: string;
  attrs?: Array<{ name: string; value: string }>;
  text?: string;
}

function tokenizeXmlFragment(xml: string): XmlToken[] {
  const clean = xml.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const tokens: XmlToken[] = [];
  let pos = 0;

  while (pos < clean.length) {
    const lt = clean.indexOf('<', pos);
    if (lt === -1) {
      const text = clean.slice(pos);
      if (text) tokens.push({ type: 'text', text: decodeXmlEntities(text) });
      break;
    }
    if (lt > pos) {
      const text = clean.slice(pos, lt);
      tokens.push({ type: 'text', text: decodeXmlEntities(text) });
    }
    const gt = clean.indexOf('>', lt + 1);
    if (gt === -1) {
      throw new SifenApiError(422, 'SIFEN_XML_MALFORMED', 'Etiqueta XML sin cierre ">".');
    }
    const inside = clean.slice(lt + 1, gt).trim();
    pos = gt + 1;

    if (inside.startsWith('?')) continue;
    if (inside.startsWith('/')) {
      tokens.push({ type: 'close', name: inside.slice(1).trim() });
      continue;
    }

    const isSelf = inside.endsWith('/');
    const body = isSelf ? inside.slice(0, -1).trim() : inside;
    const spaceIdx = body.search(/[\s\n\t]/);
    const name = spaceIdx === -1 ? body : body.slice(0, spaceIdx);
    const attrStr = spaceIdx === -1 ? '' : body.slice(spaceIdx + 1);
    const attrs: Array<{ name: string; value: string }> = [];
    const attrRe = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(attrStr)) !== null) {
      attrs.push({ name: m[1], value: decodeXmlEntities(m[2] ?? m[3] ?? '') });
    }
    tokens.push({ type: isSelf ? 'self' : 'open', name, attrs });
  }
  return tokens;
}

/**
 * Canonicalización Exclusiva C14N determinística para nodos XML sin comentarios.
 */
export function exclusiveC14nElement(xmlElement: string, defaultNs?: string): string {
  const tokens = tokenizeXmlFragment(xmlElement.trim());
  const out: string[] = [];
  const stack: string[] = [];

  for (const tok of tokens) {
    if (tok.type === 'text') {
      out.push(escapeC14nText(tok.text ?? ''));
      continue;
    }
    const tag = tok.name!;
    if (tok.type === 'close') {
      const expected = stack.pop();
      if (expected !== tag) {
        throw new SifenApiError(
          422,
          'SIFEN_XML_MALFORMED',
          `XML desbalanceado al cerrar </${tag}> (esperado </${expected ?? 'EOF'}>).`
        );
      }
      out.push(`</${tag}>`);
      continue;
    }

    const nsDecls: Array<{ name: string; value: string }> = [];
    const regularAttrs: Array<{ name: string; value: string }> = [];
    let hasDefaultXmlns = false;

    for (const a of tok.attrs ?? []) {
      if (a.name === 'xmlns') {
        hasDefaultXmlns = true;
        nsDecls.push(a);
      } else if (a.name.startsWith('xmlns:')) {
        nsDecls.push(a);
      } else {
        regularAttrs.push(a);
      }
    }

    const isRoot = stack.length === 0 && out.every((chunk) => !chunk.startsWith('<'));
    if (isRoot && defaultNs && !hasDefaultXmlns && !tag.includes(':')) {
      nsDecls.push({ name: 'xmlns', value: defaultNs });
    }

    nsDecls.sort((a, b) => a.name.localeCompare(b.name));
    regularAttrs.sort((a, b) => a.name.localeCompare(b.name));
    const renderedAttrs = [...nsDecls, ...regularAttrs]
      .map((a) => ` ${a.name}="${escapeC14nAttr(a.value)}"`)
      .join('');

    if (tok.type === 'self') {
      out.push(`<${tag}${renderedAttrs}></${tag}>`);
    } else {
      stack.push(tag);
      out.push(`<${tag}${renderedAttrs}>`);
    }
  }

  if (stack.length > 0) {
    throw new SifenApiError(
      422,
      'SIFEN_XML_MALFORMED',
      `XML incompleto: faltan cierres para ${stack.join(', ')}.`
    );
  }
  return out.join('');
}

export function buildXmlSignatureBlock(input: {
  targetXml: string;
  targetId: string;
  targetDefaultNs: string;
  certPem: string;
  keyPem: string;
}): {
  signatureXml: string;
  digestValue: string;
  signatureValue: string;
} {
  const meta = validateCertAndKeyPair(input.certPem, input.keyPem);
  const c14nTarget = exclusiveC14nElement(input.targetXml, input.targetDefaultNs);
  const digestValue = crypto.createHash('sha256').update(c14nTarget, 'utf8').digest('base64');

  const signedInfoXml =
    `<SignedInfo xmlns="${XMLNS_DS}">` +
    `<CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>` +
    `<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>` +
    `<Reference URI="#${escapeC14nAttr(input.targetId)}">` +
    `<Transforms>` +
    `<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>` +
    `<Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>` +
    `</Transforms>` +
    `<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>` +
    `<DigestValue>${digestValue}</DigestValue>` +
    `</Reference>` +
    `</SignedInfo>`;

  const c14nSignedInfo = exclusiveC14nElement(signedInfoXml, XMLNS_DS);
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(c14nSignedInfo, 'utf8');
  const signatureValue = signer.sign(input.keyPem, 'base64');

  const canonicalSignedInfoInside = signedInfoXml.replace(
    `<SignedInfo xmlns="${XMLNS_DS}">`,
    '<SignedInfo>'
  );

  const signatureXml =
    `<Signature xmlns="${XMLNS_DS}">` +
    canonicalSignedInfoInside +
    `<SignatureValue>${signatureValue}</SignatureValue>` +
    `<KeyInfo>` +
    `<X509Data>` +
    `<X509Certificate>${meta.derBase64}</X509Certificate>` +
    `</X509Data>` +
    `</KeyInfo>` +
    `</Signature>`;

  return { signatureXml, digestValue, signatureValue };
}

export function extractXmlElementByName(xml: string, tagName: string): string | null {
  const openRe = new RegExp(`<${tagName}(?:\\s[^>]*)?>`);
  const m = openRe.exec(xml);
  if (!m) return null;
  const closeTag = `</${tagName}>`;
  const closeIdx = xml.indexOf(closeTag, m.index + m[0].length);
  if (closeIdx === -1) return null;
  return xml.slice(m.index, closeIdx + closeTag.length);
}

export function verifySifenXmlSignature(
  xmlSigned: string,
  targetTagName: 'DE' | 'rEve' = 'DE'
): { valid: boolean; digestMatches: boolean; signatureMatches: boolean; reason?: string } {
  const targetXml = extractXmlElementByName(xmlSigned, targetTagName);
  const sigXml = extractXmlElementByName(xmlSigned, 'Signature');
  if (!targetXml || !sigXml) {
    return {
      valid: false,
      digestMatches: false,
      signatureMatches: false,
      reason: `Falta elemento <${targetTagName}> o bloque <Signature>.`,
    };
  }

  const idMatch = new RegExp(`<${targetTagName}\\s+[^>]*Id="([^"]+)"`).exec(targetXml);
  const signedInfoRaw = extractXmlElementByName(sigXml, 'SignedInfo');
  const digestMatch = /<DigestValue>([^<]+)<\/DigestValue>/.exec(sigXml);
  const sigValMatch = /<SignatureValue>([^<]+)<\/SignatureValue>/.exec(sigXml);
  const certMatch = /<X509Certificate>([^<]+)<\/X509Certificate>/.exec(sigXml);

  if (!idMatch || !signedInfoRaw || !digestMatch || !sigValMatch || !certMatch) {
    return {
      valid: false,
      digestMatches: false,
      signatureMatches: false,
      reason: 'Estructura XMLDSig incompleta (Id, SignedInfo, DigestValue, SignatureValue o X509Certificate).',
    };
  }

  const refUriMatch = /<Reference\s+[^>]*URI="#([^"]+)"/.exec(signedInfoRaw);
  if (!refUriMatch || refUriMatch[1] !== idMatch[1]) {
    return {
      valid: false,
      digestMatches: false,
      signatureMatches: false,
      reason: 'Reference URI de XMLDSig no coincide con el Id del documento.',
    };
  }

  try {
    const c14nTarget = exclusiveC14nElement(targetXml, XMLNS_SIFEN);
    const expectedDigest = crypto
      .createHash('sha256')
      .update(c14nTarget, 'utf8')
      .digest('base64');
    const digestMatches = expectedDigest === digestMatch[1].trim();

    const c14nSignedInfo = exclusiveC14nElement(signedInfoRaw, XMLNS_DS);
    const certB64 = certMatch[1].replace(/\s+/g, '');
    const wrapped = certB64.match(/.{1,64}/g)?.join('\n') ?? certB64;
    const certPem = `-----BEGIN CERTIFICATE-----\n${wrapped}\n-----END CERTIFICATE-----\n`;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(c14nSignedInfo, 'utf8');
    const signatureMatches = verifier.verify(certPem, sigValMatch[1].trim(), 'base64');

    return {
      valid: digestMatches && signatureMatches,
      digestMatches,
      signatureMatches,
      ...(!digestMatches
        ? { reason: 'DigestValue SHA-256 no coincide con el contenido canonicalizado del DE.' }
        : !signatureMatches
          ? { reason: 'Firma RSA-SHA256 de SignedInfo inválida.' }
          : {}),
    };
  } catch (err) {
    return {
      valid: false,
      digestMatches: false,
      signatureMatches: false,
      reason: err instanceof Error ? err.message : 'Error verificando firma XMLDSig.',
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  4. Generador Estándar PKZIP (sin dependencias externas) para rLoteDE      */
/* -------------------------------------------------------------------------- */

const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildPkzipSingleFileBuffer(filename: string, content: Buffer): Buffer {
  const nameBuf = Buffer.from(filename, 'utf8');
  const compressed = zlib.deflateRawSync(content);
  const crc = crc32(content);

  const lfh = Buffer.alloc(30 + nameBuf.length);
  lfh.writeUInt32LE(0x04034b50, 0); // Local file header signature
  lfh.writeUInt16LE(20, 4); // Version needed (2.0)
  lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
  lfh.writeUInt16LE(8, 8); // Compression: Deflate
  lfh.writeUInt16LE(0, 10);
  lfh.writeUInt16LE(0x5421, 12);
  lfh.writeUInt32LE(crc, 14);
  lfh.writeUInt32LE(compressed.length, 18);
  lfh.writeUInt32LE(content.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  lfh.writeUInt16LE(0, 28);
  nameBuf.copy(lfh, 30);

  const cdOffset = lfh.length + compressed.length;
  const cdh = Buffer.alloc(46 + nameBuf.length);
  cdh.writeUInt32LE(0x02014b50, 0); // Central directory header signature
  cdh.writeUInt16LE(20, 4);
  cdh.writeUInt16LE(20, 6);
  cdh.writeUInt16LE(0x0800, 8);
  cdh.writeUInt16LE(8, 10);
  cdh.writeUInt16LE(0, 12);
  cdh.writeUInt16LE(0x5421, 14);
  cdh.writeUInt32LE(crc, 16);
  cdh.writeUInt32LE(compressed.length, 20);
  cdh.writeUInt32LE(content.length, 24);
  cdh.writeUInt16LE(nameBuf.length, 28);
  cdh.writeUInt16LE(0, 30);
  cdh.writeUInt16LE(0, 32);
  cdh.writeUInt16LE(0, 34);
  cdh.writeUInt16LE(0, 36);
  cdh.writeUInt32LE(0, 38);
  cdh.writeUInt32LE(0, 42); // Local header offset
  nameBuf.copy(cdh, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdh.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([lfh, compressed, cdh, eocd]);
}
