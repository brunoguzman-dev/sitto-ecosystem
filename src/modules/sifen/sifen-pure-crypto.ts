import crypto from 'node:crypto';
import { SifenApiError } from './sifen-shared';

/* -------------------------------------------------------------------------- */
/*  1. Codificador ASN.1 DER puro TypeScript                                  */
/* -------------------------------------------------------------------------- */

function derLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derSeq(...items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(...items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derInt(val: Buffer | number): Buffer {
  let b = typeof val === 'number' ? Buffer.from(val.toString(16).padStart(2, '0'), 'hex') : Buffer.from(val);
  if (typeof val === 'number') {
    if (val === 0) b = Buffer.from([0]);
    else {
      const hex = val.toString(16);
      b = Buffer.from(hex.length % 2 === 1 ? `0${hex}` : hex, 'hex');
    }
  }
  if (b.length === 0) b = Buffer.from([0]);
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
  return derTag(0x02, b);
}

function derBitString(buf: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map((p) => Number(p));
  const out: number[] = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    if (v === 0) {
      out.push(0);
      continue;
    }
    const enc: number[] = [];
    while (v > 0) {
      enc.unshift(v & 0x7f);
      v >>>= 7;
    }
    for (let j = 0; j < enc.length - 1; j++) enc[j] |= 0x80;
    out.push(...enc);
  }
  return derTag(0x06, Buffer.from(out));
}

function derNull(): Buffer {
  return Buffer.from([0x05, 0x00]);
}

function derUtf8(str: string): Buffer {
  return derTag(0x0c, Buffer.from(str, 'utf8'));
}

function derPrintable(str: string): Buffer {
  return derTag(0x13, Buffer.from(str, 'ascii'));
}

function derUtcTime(date: Date): Buffer {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const yy = pad2(date.getUTCFullYear() % 100);
  const mm = pad2(date.getUTCMonth() + 1);
  const dd = pad2(date.getUTCDate());
  const hh = pad2(date.getUTCHours());
  const mi = pad2(date.getUTCMinutes());
  const ss = pad2(date.getUTCSeconds());
  return derTag(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
}

function derRdn(oid: string, valueDer: Buffer): Buffer {
  return derSet(derSeq(derOid(oid), valueDer));
}

function chunkPem(base64: string, label: string): string {
  const lines = base64.match(/.{1,64}/g) ?? [base64];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

/* -------------------------------------------------------------------------- */
/*  2. Generador X.509 v3 Autofirmado puro Node (cero OpenSSL CLI)            */
/* -------------------------------------------------------------------------- */

export function generateSelfSignedX509Pure(input: {
  commonName: string;
  ruc: string;
}): { certPem: string; keyPem: string } {
  const cleanCn =
    input.commonName
      .replace(/[/=,\n\r]/g, ' ')
      .trim()
      .slice(0, 60) || 'Sitto Offline Emisor';
  const cleanRuc =
    input.ruc.replace(/[^A-Z0-9-]/gi, '').slice(0, 20) || '80000001-9';

  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  if (serial[0] === 0) serial[0] = 0x01;

  const sha256WithRsaAlg = derSeq(derOid('1.2.840.113549.1.1.11'), derNull());
  const nameDer = derSeq(
    derRdn('2.5.4.6', derPrintable('PY')),
    derRdn('2.5.4.10', derUtf8(cleanCn)),
    derRdn('2.5.4.3', derUtf8(cleanCn)),
    derRdn('2.5.4.5', derPrintable(`RUC ${cleanRuc}`))
  );

  const now = new Date();
  const notBefore = new Date(now.getTime() - 60_000);
  const notAfter = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  const tbsCertificate = derSeq(
    derTag(0xa0, derInt(2)), // v3
    derInt(serial),
    sha256WithRsaAlg,
    nameDer, // issuer
    derSeq(derUtcTime(notBefore), derUtcTime(notAfter)),
    nameDer, // subject (self-signed)
    publicKey
  );

  const signature = crypto.sign('sha256', tbsCertificate, privateKey);
  const certDer = derSeq(tbsCertificate, sha256WithRsaAlg, derBitString(signature));

  return {
    certPem: chunkPem(certDer.toString('base64'), 'CERTIFICATE'),
    keyPem: String(privateKey),
  };
}

/* -------------------------------------------------------------------------- */
/*  3. Parser ASN.1 BER/DER (soporta longitud indefinida y OCTET construidos) */
/* -------------------------------------------------------------------------- */

interface Asn1Node {
  tagByte: number;
  tagClass: number;
  constructed: boolean;
  tagNumber: number;
  value: Buffer;
  children: Asn1Node[];
  indefinite: boolean;
  endOffset: number;
}

function parseAsn1(buf: Buffer, offset = 0): Asn1Node {
  if (offset >= buf.length) {
    throw new Error('ASN1_TRUNCATED_HEADER');
  }
  const tagByte = buf[offset++];
  const tagClass = (tagByte >> 6) & 0x03;
  const constructed = (tagByte & 0x20) !== 0;
  let tagNumber = tagByte & 0x1f;
  if (tagNumber === 0x1f) {
    tagNumber = 0;
    while (offset < buf.length) {
      const b = buf[offset++];
      tagNumber = (tagNumber << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
  }

  if (offset >= buf.length) {
    throw new Error('ASN1_TRUNCATED_LENGTH');
  }
  const lenByte = buf[offset++];
  const indefinite = lenByte === 0x80;
  let contentStart = offset;
  let contentEnd = offset;

  if (indefinite) {
    if (!constructed) {
      throw new Error('ASN1_INDEFINITE_PRIMITIVE');
    }
    const children: Asn1Node[] = [];
    while (offset + 1 < buf.length) {
      if (buf[offset] === 0x00 && buf[offset + 1] === 0x00) {
        contentEnd = offset;
        offset += 2;
        return {
          tagByte,
          tagClass,
          constructed,
          tagNumber,
          value: buf.subarray(contentStart, contentEnd),
          children,
          indefinite: true,
          endOffset: offset,
        };
      }
      const child = parseAsn1(buf, offset);
      children.push(child);
      offset = child.endOffset;
    }
    throw new Error('ASN1_UNTERMINATED_INDEFINITE');
  }

  let length = 0;
  if ((lenByte & 0x80) === 0) {
    length = lenByte;
  } else {
    const numBytes = lenByte & 0x7f;
    if (numBytes === 0 || offset + numBytes > buf.length) {
      throw new Error('ASN1_INVALID_LENGTH');
    }
    for (let i = 0; i < numBytes; i++) {
      length = length * 256 + buf[offset++];
    }
  }

  contentStart = offset;
  contentEnd = contentStart + length;
  if (contentEnd > buf.length) {
    throw new Error('ASN1_CONTENT_OVERFLOW');
  }

  const value = buf.subarray(contentStart, contentEnd);
  const children: Asn1Node[] = [];
  if (constructed) {
    let p = 0;
    while (p < value.length) {
      const child = parseAsn1(value, p);
      children.push(child);
      p = child.endOffset;
    }
  }

  return {
    tagByte,
    tagClass,
    constructed,
    tagNumber,
    value,
    children,
    indefinite: false,
    endOffset: contentEnd,
  };
}

function encodeAsn1ToDer(node: Asn1Node): Buffer {
  let content: Buffer;
  if (node.constructed) {
    content = Buffer.concat(node.children.map((c) => encodeAsn1ToDer(c)));
  } else {
    content = node.value;
  }
  return derTag(node.tagByte, content);
}

function readAsn1OctetBytes(node: Asn1Node): Buffer {
  if (!node.constructed) return node.value;
  return Buffer.concat(node.children.map((c) => readAsn1OctetBytes(c)));
}

function readAsn1Int(node: Asn1Node): number {
  let v = 0;
  for (let i = 0; i < node.value.length; i++) v = v * 256 + node.value[i];
  return v;
}

function decodeAsn1Oid(buf: Buffer): string {
  if (buf.length === 0) return '';
  const first = buf[0];
  const parts: number[] = [Math.floor(first / 40), first % 40];
  let val = 0;
  for (let i = 1; i < buf.length; i++) {
    const b = buf[i];
    val = val * 128 + (b & 0x7f);
    if ((b & 0x80) === 0) {
      parts.push(val);
      val = 0;
    }
  }
  return parts.join('.');
}

/* -------------------------------------------------------------------------- */
/*  4. Descifrado PKCS#12 PBE (RFC 7292) + PBES2 + RC2-CBC puro TS            */
/* -------------------------------------------------------------------------- */

const RC2_PITABLE = [
  0xd9, 0x78, 0xf9, 0xc4, 0x19, 0xdd, 0xb5, 0xed, 0x28, 0xe9, 0xfd, 0x79, 0x4a, 0xa0, 0xd8, 0x9d,
  0xc6, 0x7e, 0x37, 0x83, 0x2b, 0x76, 0x53, 0x8e, 0x62, 0x4c, 0x64, 0x88, 0x44, 0x8b, 0xfb, 0xa2,
  0x17, 0x9a, 0x59, 0xf5, 0x87, 0xb3, 0x4f, 0x13, 0x61, 0x45, 0x6d, 0x8d, 0x09, 0x81, 0x7d, 0x32,
  0xbd, 0x8f, 0x40, 0xeb, 0x86, 0xb7, 0x7b, 0x0b, 0xf0, 0x95, 0x21, 0x22, 0x5c, 0x6b, 0x4e, 0x82,
  0x54, 0xd6, 0x65, 0x93, 0xce, 0x60, 0xb2, 0x1c, 0x73, 0x56, 0xc0, 0x14, 0xa7, 0x8c, 0xf1, 0xdc,
  0x12, 0x75, 0xca, 0x1f, 0x3b, 0xbe, 0xe4, 0xd1, 0x42, 0x3d, 0xd4, 0x30, 0xa3, 0x3c, 0xb6, 0x26,
  0x6f, 0xbf, 0x0e, 0xda, 0x46, 0x69, 0x07, 0x57, 0x27, 0xf2, 0x1d, 0x9b, 0xbc, 0x94, 0x43, 0x03,
  0xf8, 0x11, 0xc7, 0xf6, 0x90, 0xef, 0x3e, 0xe7, 0x06, 0xc3, 0xd5, 0x2f, 0xc8, 0x66, 0x1e, 0xd7,
  0x08, 0xe8, 0xea, 0xde, 0x80, 0x52, 0xee, 0xf7, 0x84, 0xaa, 0x72, 0xac, 0x35, 0x4d, 0x6a, 0x2a,
  0x96, 0x1a, 0xd2, 0x71, 0x5a, 0x15, 0x49, 0x74, 0x4b, 0x9f, 0xd0, 0x5e, 0x04, 0x18, 0xa4, 0xec,
  0xc2, 0xe0, 0x41, 0x6e, 0x0f, 0x51, 0xcb, 0xcc, 0x24, 0x91, 0xaf, 0x50, 0xa1, 0xf4, 0x70, 0x39,
  0x99, 0x7c, 0x3a, 0x85, 0x23, 0xb8, 0xb4, 0x7a, 0xfc, 0x02, 0x36, 0x5b, 0x25, 0x55, 0x97, 0x31,
  0x2d, 0x5d, 0xfa, 0x98, 0xe3, 0x8a, 0x92, 0xae, 0x05, 0xdf, 0x29, 0x10, 0x67, 0x6c, 0xba, 0xc9,
  0xd3, 0x00, 0xe6, 0xcf, 0xe1, 0x9e, 0xa8, 0x2c, 0x63, 0x16, 0x01, 0x3f, 0x58, 0xe2, 0x89, 0xa9,
  0x0d, 0x38, 0x34, 0x1b, 0xab, 0x33, 0xff, 0xb0, 0xbb, 0x48, 0x0c, 0x5f, 0xb9, 0xb1, 0xcd, 0x2e,
  0xc5, 0xf3, 0xdb, 0x47, 0xe5, 0xa5, 0x9c, 0x77, 0x0a, 0xa6, 0x20, 0x68, 0xfe, 0x7f, 0xc1, 0xad,
];

function expandRc2Key(key: Buffer, effectiveBits: number): Uint16Array {
  const L = new Uint8Array(128);
  const t = Math.min(key.length, 128);
  for (let i = 0; i < t; i++) L[i] = key[i];
  const t8 = Math.ceil(effectiveBits / 8);
  const tm = (255 >> (8 * t8 - effectiveBits)) & 0xff;
  for (let i = t; i < 128; i++) {
    L[i] = RC2_PITABLE[(L[i - 1] + L[i - t]) & 0xff];
  }
  L[128 - t8] = RC2_PITABLE[L[128 - t8] & tm];
  for (let i = 127 - t8; i >= 0; i--) {
    L[i] = RC2_PITABLE[L[i + 1] ^ L[i + t8]];
  }
  const K = new Uint16Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = L[2 * i] | (L[2 * i + 1] << 8);
  }
  return K;
}

function ror16(val: number, shift: number): number {
  return ((val >>> shift) | (val << (16 - shift))) & 0xffff;
}

function decryptRc2Cbc(
  ciphertext: Buffer,
  key: Buffer,
  iv: Buffer,
  effectiveBits: number
): Buffer {
  if (ciphertext.length === 0 || ciphertext.length % 8 !== 0) {
    throw new Error('RC2_INVALID_BLOCK_LEN');
  }
  const K = expandRc2Key(key, effectiveBits);
  const out = Buffer.alloc(ciphertext.length);
  let prev: Uint8Array = iv.subarray(0, 8);
  const shifts = [1, 2, 3, 5];

  for (let off = 0; off < ciphertext.length; off += 8) {
    const block = ciphertext.subarray(off, off + 8);
    const R = [
      block.readUInt16LE(0),
      block.readUInt16LE(2),
      block.readUInt16LE(4),
      block.readUInt16LE(6),
    ];

    const rMix = (roundIdx: number) => {
      const base = roundIdx * 4;
      for (let i = 3; i >= 0; i--) {
        const s = shifts[i];
        const j = base + i;
        const r1 = R[(i + 3) & 3];
        const r2 = R[(i + 2) & 3];
        const r3 = R[(i + 1) & 3];
        let x = ror16(R[i], s);
        x = (x - ((r1 & ~r3) + (r2 & r3) + K[j])) & 0xffff;
        R[i] = x;
      }
    };

    const rMash = () => {
      for (let i = 3; i >= 0; i--) {
        R[i] = (R[i] - K[R[(i + 3) & 3] & 63]) & 0xffff;
      }
    };

    for (let r = 15; r >= 11; r--) rMix(r);
    rMash();
    for (let r = 10; r >= 5; r--) rMix(r);
    rMash();
    for (let r = 4; r >= 0; r--) rMix(r);

    const dec = Buffer.alloc(8);
    dec.writeUInt16LE(R[0], 0);
    dec.writeUInt16LE(R[1], 2);
    dec.writeUInt16LE(R[2], 4);
    dec.writeUInt16LE(R[3], 6);

    for (let k = 0; k < 8; k++) out[off + k] = dec[k] ^ prev[k];
    prev = block;
  }

  const pad = out[out.length - 1];
  if (pad < 1 || pad > 8) {
    throw new Error('RC2_BAD_PADDING');
  }
  for (let i = out.length - pad; i < out.length; i++) {
    if (out[i] !== pad) throw new Error('RC2_BAD_PADDING');
  }
  return out.subarray(0, out.length - pad);
}

function pkcs12Kdf(
  hashAlg: 'sha1' | 'sha256',
  id: number,
  passphrase: string,
  salt: Buffer,
  iterations: number,
  dkLen: number
): Buffer {
  const u = hashAlg === 'sha256' ? 32 : 20;
  const v = 64;
  const D = Buffer.alloc(v, id);

  let S = Buffer.alloc(0);
  if (salt.length > 0) {
    const sLen = v * Math.ceil(salt.length / v);
    S = Buffer.alloc(sLen);
    for (let i = 0; i < sLen; i++) S[i] = salt[i % salt.length];
  }

  let P = Buffer.alloc(0);
  if (passphrase.length > 0) {
    const bmp = Buffer.alloc((passphrase.length + 1) * 2);
    for (let i = 0; i < passphrase.length; i++) {
      bmp.writeUInt16BE(passphrase.charCodeAt(i), i * 2);
    }
    const pLen = v * Math.ceil(bmp.length / v);
    P = Buffer.alloc(pLen);
    for (let i = 0; i < pLen; i++) P[i] = bmp[i % bmp.length];
  }

  const I = Buffer.concat([S, P]);
  const c = Math.ceil(dkLen / u);
  const parts: Buffer[] = [];

  for (let i = 0; i < c; i++) {
    let A = crypto.createHash(hashAlg).update(D).update(I).digest();
    for (let r = 1; r < iterations; r++) {
      A = crypto.createHash(hashAlg).update(A).digest();
    }
    parts.push(A);

    if (i + 1 < c && I.length > 0) {
      const B = Buffer.alloc(v);
      for (let j = 0; j < v; j++) B[j] = A[j % A.length];
      for (let chunk = 0; chunk < I.length; chunk += v) {
        let carry = 1;
        for (let j = v - 1; j >= 0; j--) {
          const sum = I[chunk + j] + B[j] + carry;
          I[chunk + j] = sum & 0xff;
          carry = sum >> 8;
        }
      }
    }
  }

  return Buffer.concat(parts).subarray(0, dkLen);
}

function requireChild(node: Asn1Node | undefined, idx: number, context: string): Asn1Node {
  if (!node || !Array.isArray(node.children) || idx >= node.children.length) {
    throw new SifenApiError(
      422,
      'SIFEN_P12_INVALID',
      `Contenedor PKCS#12 (.p12) truncado o corrupto (${context}).`
    );
  }
  return node.children[idx];
}

function decryptWithAlgorithm(
  algIdNode: Asn1Node,
  ciphertext: Buffer,
  passphrase: string
): Buffer {
  const algOidNode = requireChild(algIdNode, 0, 'algId.oid');
  const oid = decodeAsn1Oid(algOidNode.value);
  const paramNode = requireChild(algIdNode, 1, 'algId.params');

  // PBES2 (1.2.840.113549.1.5.13)
  if (oid === '1.2.840.113549.1.5.13') {
    const kdfNode = requireChild(paramNode, 0, 'pbes2.kdf');
    const encNode = requireChild(paramNode, 1, 'pbes2.enc');
    const kdfOid = decodeAsn1Oid(requireChild(kdfNode, 0, 'kdf.oid').value);
    if (kdfOid !== '1.2.840.113549.1.5.12') {
      throw new SifenApiError(422, 'SIFEN_P12_INVALID', `KDF PBES2 no soportado: ${kdfOid}`);
    }
    const pbkdf2Params = requireChild(kdfNode, 1, 'pbkdf2.params');
    const salt = readAsn1OctetBytes(requireChild(pbkdf2Params, 0, 'pbkdf2.salt'));
    const iterations = readAsn1Int(requireChild(pbkdf2Params, 1, 'pbkdf2.iter'));
    let explicitKeyLen: number | null = null;
    let prfOid = '1.2.840.113549.2.7'; // hmacWithSHA1 default
    for (let i = 2; i < pbkdf2Params.children.length; i++) {
      const ch = pbkdf2Params.children[i];
      if (ch.tagByte === 0x02) explicitKeyLen = readAsn1Int(ch);
      else if (ch.tagByte === 0x30 && ch.children.length > 0) {
        prfOid = decodeAsn1Oid(ch.children[0].value);
      }
    }

    const digestMap: Record<string, string> = {
      '1.2.840.113549.2.7': 'sha1',
      '1.2.840.113549.2.8': 'sha224',
      '1.2.840.113549.2.9': 'sha256',
      '1.2.840.113549.2.10': 'sha384',
      '1.2.840.113549.2.11': 'sha512',
    };
    const digest = digestMap[prfOid] ?? 'sha1';

    const encOid = decodeAsn1Oid(requireChild(encNode, 0, 'enc.oid').value);
    const encParam = requireChild(encNode, 1, 'enc.params');

    if (encOid === '1.2.840.113549.3.2') {
      // RC2-CBC en PBES2
      let effectiveBits = 32;
      let ivNode = encParam;
      if (encParam.tagByte === 0x30 && encParam.children.length > 0) {
        const hasVer = encParam.children.length > 1;
        const ver = hasVer ? readAsn1Int(encParam.children[0]) : 160;
        effectiveBits = ver === 58 ? 128 : ver === 120 ? 64 : ver === 160 ? 40 : 40;
        ivNode = hasVer ? encParam.children[1] : encParam.children[0];
      }
      const iv = readAsn1OctetBytes(ivNode);
      const key = crypto.pbkdf2Sync(
        passphrase,
        salt,
        iterations,
        explicitKeyLen ?? 16,
        digest
      );
      try {
        return decryptRc2Cbc(ciphertext, key, iv, effectiveBits);
      } catch {
        throw new SifenApiError(
          422,
          'SIFEN_P12_INVALID',
          'No se pudo descifrar el contenedor PKCS#12 (.p12): contraseña incorrecta o datos alterados.'
        );
      }
    }

    const cipherMap: Record<string, { alg: string; keyLen: number }> = {
      '2.16.840.1.101.3.4.1.2': { alg: 'aes-128-cbc', keyLen: 16 },
      '2.16.840.1.101.3.4.1.22': { alg: 'aes-192-cbc', keyLen: 24 },
      '2.16.840.1.101.3.4.1.42': { alg: 'aes-256-cbc', keyLen: 32 },
      '1.2.840.113549.3.7': { alg: 'des-ede3-cbc', keyLen: 24 },
    };
    const spec = cipherMap[encOid];
    if (!spec) {
      throw new SifenApiError(422, 'SIFEN_P12_INVALID', `Cifrado PBES2 no soportado: ${encOid}`);
    }
    const iv = readAsn1OctetBytes(encParam);
    const key = crypto.pbkdf2Sync(
      passphrase,
      salt,
      iterations,
      explicitKeyLen ?? spec.keyLen,
      digest
    );
    try {
      const decipher = crypto.createDecipheriv(spec.alg, key, iv);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw new SifenApiError(
        422,
        'SIFEN_P12_INVALID',
        'No se pudo descifrar el contenedor PKCS#12 (.p12): contraseña incorrecta o datos alterados.'
      );
    }
  }

  // PKCS#12 PBE (1.2.840.113549.1.12.1.*)
  const salt = readAsn1OctetBytes(requireChild(paramNode, 0, 'pbe.salt'));
  const iterations = readAsn1Int(requireChild(paramNode, 1, 'pbe.iter'));

  try {
    if (oid === '1.2.840.113549.1.12.1.3') {
      const key = pkcs12Kdf('sha1', 1, passphrase, salt, iterations, 24);
      const iv = pkcs12Kdf('sha1', 2, passphrase, salt, iterations, 8);
      const decipher = crypto.createDecipheriv('des-ede3-cbc', key, iv);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }
    if (oid === '1.2.840.113549.1.12.1.4') {
      const key16 = pkcs12Kdf('sha1', 1, passphrase, salt, iterations, 16);
      const key24 = Buffer.concat([key16, key16.subarray(0, 8)]);
      const iv = pkcs12Kdf('sha1', 2, passphrase, salt, iterations, 8);
      const decipher = crypto.createDecipheriv('des-ede3-cbc', key24, iv);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }
    if (oid === '1.2.840.113549.1.12.1.6' || oid === '1.2.840.113549.1.12.1.5') {
      const effectiveBits = oid === '1.2.840.113549.1.12.1.5' ? 128 : 40;
      const keyBytes = oid === '1.2.840.113549.1.12.1.5' ? 16 : 5;
      const key = pkcs12Kdf('sha1', 1, passphrase, salt, iterations, keyBytes);
      const iv = pkcs12Kdf('sha1', 2, passphrase, salt, iterations, 8);
      return decryptRc2Cbc(ciphertext, key, iv, effectiveBits);
    }
  } catch (err) {
    if (err instanceof SifenApiError) throw err;
    throw new SifenApiError(
      422,
      'SIFEN_P12_INVALID',
      'No se pudo descifrar el contenedor PKCS#12 (.p12): contraseña incorrecta o algoritmo corrupto.'
    );
  }

  throw new SifenApiError(422, 'SIFEN_P12_INVALID', `Algoritmo PKCS#12 PBE no soportado: ${oid}`);
}

function collectSafeBags(
  safeContentsDer: Buffer,
  passphrase: string,
  certsOut: Buffer[],
  keysOut: Buffer[]
): void {
  const safeContents = parseAsn1(safeContentsDer);
  for (const bag of safeContents.children) {
    const bagId = decodeAsn1Oid(requireChild(bag, 0, 'bag.id').value);
    const bagValueWrapper = requireChild(bag, 1, 'bag.valueWrapper');
    const bagValue = requireChild(bagValueWrapper, 0, 'bag.value');

    if (bagId === '1.2.840.113549.1.12.10.1.1') {
      // keyBag -> PrivateKeyInfo
      keysOut.push(encodeAsn1ToDer(bagValue));
    } else if (bagId === '1.2.840.113549.1.12.10.1.2') {
      // pkcs8ShroudedKeyBag -> EncryptedPrivateKeyInfo
      const encAlg = requireChild(bagValue, 0, 'shroudedKey.alg');
      const encData = readAsn1OctetBytes(requireChild(bagValue, 1, 'shroudedKey.data'));
      const decryptedKeyDer = decryptWithAlgorithm(encAlg, encData, passphrase);
      keysOut.push(decryptedKeyDer);
    } else if (bagId === '1.2.840.113549.1.12.10.1.3') {
      // certBag
      const certTypeOid = decodeAsn1Oid(requireChild(bagValue, 0, 'certBag.type').value);
      if (certTypeOid === '1.2.840.113549.1.9.22.1') {
        const certOctet = requireChild(
          requireChild(bagValue, 1, 'certBag.wrapper'),
          0,
          'certBag.octet'
        );
        certsOut.push(readAsn1OctetBytes(certOctet));
      }
    } else if (bagId === '1.2.840.113549.1.12.10.1.6') {
      // safeContentsBag (nested)
      collectSafeBags(encodeAsn1ToDer(bagValue), passphrase, certsOut, keysOut);
    }
  }
}

export function extractPkcs12Pure(
  p12Buffer: Buffer,
  passphrase: string
): { certPems: string[]; keyPems: string[] } {
  if (!Buffer.isBuffer(p12Buffer) || p12Buffer.length < 16) {
    throw new SifenApiError(422, 'SIFEN_P12_INVALID', 'Archivo PKCS#12 (.p12) vacío o demasiado corto.');
  }

  let pfx: Asn1Node;
  try {
    pfx = parseAsn1(p12Buffer);
  } catch {
    throw new SifenApiError(422, 'SIFEN_P12_INVALID', 'Estructura ASN.1 PKCS#12 (.p12) inválida.');
  }
  if (pfx.tagByte !== 0x30 || pfx.children.length < 2) {
    throw new SifenApiError(422, 'SIFEN_P12_INVALID', 'Estructura PKCS#12 (.p12) inválida.');
  }

  const authSafe = pfx.children[1];
  const authSafeOid = decodeAsn1Oid(requireChild(authSafe, 0, 'authSafe.oid').value);
  if (authSafeOid !== '1.2.840.113549.1.7.1') {
    throw new SifenApiError(422, 'SIFEN_P12_INVALID', 'Contenedor authSafe PKCS#12 no reconocido.');
  }
  const authSafeOctets = readAsn1OctetBytes(
    requireChild(requireChild(authSafe, 1, 'authSafe.wrapper'), 0, 'authSafe.octet')
  );

  let contentInfos: Asn1Node;
  try {
    contentInfos = parseAsn1(authSafeOctets);
  } catch {
    throw new SifenApiError(422, 'SIFEN_P12_INVALID', 'Contenido authSafe PKCS#12 corrupto.');
  }

  const certsDer: Buffer[] = [];
  const keysDer: Buffer[] = [];

  for (const ci of contentInfos.children) {
    const ciOid = decodeAsn1Oid(requireChild(ci, 0, 'contentInfo.oid').value);
    if (ci.children.length < 2) continue;
    const ciContent = requireChild(requireChild(ci, 1, 'contentInfo.wrapper'), 0, 'contentInfo.content');

    try {
      if (ciOid === '1.2.840.113549.1.7.1') {
        // data
        collectSafeBags(readAsn1OctetBytes(ciContent), passphrase, certsDer, keysDer);
      } else if (ciOid === '1.2.840.113549.1.7.6') {
        // encryptedData
        const encContentInfo = requireChild(ciContent, 1, 'encryptedData.contentInfo');
        const encAlg = requireChild(encContentInfo, 1, 'encryptedData.alg');
        if (encContentInfo.children.length < 3) continue;
        const encOctets = readAsn1OctetBytes(encContentInfo.children[2]);
        const decrypted = decryptWithAlgorithm(encAlg, encOctets, passphrase);
        collectSafeBags(decrypted, passphrase, certsDer, keysDer);
      }
    } catch (err) {
      if (err instanceof SifenApiError) throw err;
      throw new SifenApiError(
        422,
        'SIFEN_P12_INVALID',
        'Contenedor PKCS#12 (.p12) corrupto o contraseña incorrecta.'
      );
    }
  }

  try {
    const certPems = certsDer.map((der) =>
      chunkPem(der.toString('base64'), 'CERTIFICATE')
    );
    const keyPems = keysDer.map((der) =>
      String(
        crypto
          .createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })
          .export({ format: 'pem', type: 'pkcs8' })
      )
    );
    return { certPems, keyPems };
  } catch {
    throw new SifenApiError(
      422,
      'SIFEN_P12_INVALID',
      'La clave privada o certificado extraído del .p12 tiene formato inválido.'
    );
  }
}
