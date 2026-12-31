const ALLOWED_WEB_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'updates-autopush.stage.mozaws.net',
]);

const ALLOWED_WEB_PUSH_HOST_SUFFIXES = [
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
  '.webpush.opera.com',
  '.push.samsungosp.com',
  '.push.services.microsoft.com',
] as const;

const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

export type WebPushEndpointValidation =
  | { ok: true; url: string }
  | { ok: false; reason: string };

/**
 * Valida estrictamente que un endpoint Web Push sea HTTPS y pertenezca a un
 * proveedor oficial (FCM, Mozilla Push, Apple Push, Windows WNS, Opera, Samsung),
 * bloqueando URLs internas, IPs literales o destinos arbitrarios (anti-SSRF).
 */
export function validateWebPushEndpoint(raw: string): WebPushEndpointValidation {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, reason: 'ENDPOINT_EMPTY_OR_TOO_LONG' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'ENDPOINT_INVALID_URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'ENDPOINT_HTTPS_REQUIRED' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'ENDPOINT_CREDENTIALS_FORBIDDEN' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, reason: 'ENDPOINT_PORT_FORBIDDEN' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.includes(':') ||
    IPV4_RE.test(host)
  ) {
    return { ok: false, reason: 'ENDPOINT_HOST_FORBIDDEN' };
  }

  const isAllowed =
    ALLOWED_WEB_PUSH_EXACT_HOSTS.has(host) ||
    ALLOWED_WEB_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));

  if (!isAllowed) {
    return { ok: false, reason: 'ENDPOINT_PROVIDER_NOT_ALLOWLISTED' };
  }

  return { ok: true, url: parsed.toString() };
}
