import crypto from 'node:crypto';

export type PosOperatorRole = 'CASHIER' | 'ATC_SELLER' | 'SUPERVISOR';

export interface PosOperatorTokenPayload {
  companyId: number;
  operatorId: number;
  operatorCode: string;
  displayName: string;
  operatorRole: PosOperatorRole;
  userId: number;
  sessionId: number | null;
  iat: number;
  exp: number;
}

function getPosOperatorTokenSecret(): string {
  return (
    process.env.ERP_SESSION_SECRET ||
    process.env.JWT_SECRET ||
    'sitto-pos-operator-dev-secret-v1'
  );
}

export function signPosOperatorToken(
  payload: Omit<PosOperatorTokenPayload, 'iat' | 'exp'>,
  ttlSeconds = 16 * 3600
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const full: PosOperatorTokenPayload = {
    ...payload,
    iat: nowSec,
    exp: nowSec + Math.max(60, Math.floor(ttlSeconds)),
  };
  const body = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getPosOperatorTokenSecret())
    .update(body)
    .digest('hex');
  return `${body}.${sig}`;
}

export function verifyPosOperatorToken(
  token: string | null | undefined,
  expectedCompanyId: number
): PosOperatorTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0) return null;

  const body = trimmed.slice(0, dotIdx);
  const sigHex = trimmed.slice(dotIdx + 1);
  if (!body || !sigHex || !/^[0-9a-f]+$/i.test(sigHex)) return null;

  const expectedSigHex = crypto
    .createHmac('sha256', getPosOperatorTokenSecret())
    .update(body)
    .digest('hex');

  const sigBuf = Buffer.from(sigHex, 'hex');
  const expectedBuf = Buffer.from(expectedSigHex, 'hex');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as PosOperatorTokenPayload;
    if (
      !parsed ||
      Number(parsed.companyId) !== Number(expectedCompanyId) ||
      !Number.isInteger(Number(parsed.operatorId)) ||
      Number(parsed.operatorId) <= 0
    ) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(Number(parsed.exp)) || Number(parsed.exp) <= nowSec) {
      return null;
    }
    return {
      companyId: Number(parsed.companyId),
      operatorId: Number(parsed.operatorId),
      operatorCode: String(parsed.operatorCode ?? ''),
      displayName: String(parsed.displayName ?? ''),
      operatorRole:
        parsed.operatorRole === 'SUPERVISOR' ||
        parsed.operatorRole === 'ATC_SELLER'
          ? parsed.operatorRole
          : 'CASHIER',
      userId: Number(parsed.userId ?? 0),
      sessionId:
        parsed.sessionId != null && Number.isFinite(Number(parsed.sessionId))
          ? Number(parsed.sessionId)
          : null,
      iat: Number(parsed.iat),
      exp: Number(parsed.exp),
    };
  } catch {
    return null;
  }
}
