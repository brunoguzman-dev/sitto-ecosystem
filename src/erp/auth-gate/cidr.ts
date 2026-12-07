// ============================================================================
// SITTO ERP AUTH GATE — VALIDACIÓN IP / CIDR (IPv4 & Exact Match)
// ============================================================================

function parseIpv4ToInt(ip: string): number | null {
  const clean = ip.trim();
  const parts = clean.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = (value << 8) | n;
  }
  return value >>> 0;
}

export function isIpInCidrOrExact(clientIp: string, cidrEntry: string): boolean {
  const cleanClient = clientIp.trim();
  const cleanCidr = cidrEntry.trim();
  if (!cleanCidr) return false;
  if (!cleanCidr.includes('/')) {
    return cleanClient === cleanCidr;
  }

  const [networkStr, prefixStr] = cleanCidr.split('/');
  const prefix = Number(prefixStr);
  const netInt = parseIpv4ToInt(networkStr);
  const clientInt = parseIpv4ToInt(cleanClient);
  if (netInt === null || clientInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return false;
  }
  if (prefix === 0) return true;
  const mask = (~0 << (32 - prefix)) >>> 0;
  return (clientInt & mask) === (netInt & mask);
}

export function isIpAllowedByPolicy(clientIp: string | null | undefined, allowlist: string[]): boolean {
  if (!allowlist || allowlist.length === 0) return true;
  if (!clientIp) return false;
  return allowlist.some((entry) => isIpInCidrOrExact(clientIp, entry));
}
