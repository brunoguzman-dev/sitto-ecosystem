// ============================================================================
// SITTO ID — NORMALIZACIÓN Y VALIDACIÓN ESTRICTA DE @handle GLOBAL (Doc 17)
// ============================================================================

export const RESERVED_IAM_HANDLES = new Set([
  'admin',
  'root',
  'sitto',
  'erp',
  'workspaces',
  'wallet',
  'support',
  'api',
  'auth',
  'iam',
]);

const HANDLE_REGEX = /^[a-z0-9](?:[a-z0-9._]{1,28}[a-z0-9])?$/;

export function normalizeIamHandle(raw: string): string {
  return raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^@+/, '');
}

export function validateIamHandle(raw: string): {
  ok: boolean;
  normalized: string;
  reason?: string;
} {
  const normalized = normalizeIamHandle(raw);
  if (!normalized || normalized.length < 3 || normalized.length > 30) {
    return {
      ok: false,
      normalized,
      reason: 'El @handle debe tener entre 3 y 30 caracteres.',
    };
  }
  if (/\s/.test(normalized)) {
    return {
      ok: false,
      normalized,
      reason: 'El @handle no puede contener espacios.',
    };
  }
  if (normalized.includes('..')) {
    return {
      ok: false,
      normalized,
      reason: 'El @handle no puede contener puntos consecutivos (..).',
    };
  }
  if (!HANDLE_REGEX.test(normalized)) {
    return {
      ok: false,
      normalized,
      reason:
        'Usá solo letras minúsculas, números, punto o guion bajo sin terminar en símbolo.',
    };
  }
  if (RESERVED_IAM_HANDLES.has(normalized)) {
    return {
      ok: false,
      normalized,
      reason: 'Este @handle está reservado por la plataforma.',
    };
  }
  return { ok: true, normalized };
}

const HANDLE_CONNECTOR_TOKENS = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'y',
  'e',
  'da',
  'do',
  'dos',
  'das',
]);

/**
 * Genera un @handle legible y compacto a partir del nombre o correo de Google.
 * Evita truncar apellidos compuestos largos a mitad de palabra.
 */
export function buildHandleCandidateFromGoogle(
  email: string,
  fullName: string
): string {
  const maxLen = 20;
  const cleanTokens = fullName
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  const meaningful = cleanTokens.filter(
    (t) => !HANDLE_CONNECTOR_TOKENS.has(t)
  );
  const tokens = meaningful.length > 0 ? meaningful : cleanTokens;

  let candidate = '';
  if (tokens.length >= 2) {
    const first = tokens[0];
    const last = tokens[tokens.length - 1];
    const combined = `${first}.${last}`;
    if (combined.length <= maxLen) {
      candidate = combined;
    } else if (`${first[0]}.${last}`.length <= maxLen) {
      candidate = `${first[0]}.${last}`;
    } else if (`${first}.${last[0]}`.length <= maxLen) {
      candidate = `${first}.${last[0]}`;
    } else {
      candidate = first.slice(0, maxLen);
    }
  } else if (tokens.length === 1) {
    candidate = tokens[0].slice(0, maxLen);
  }

  if (candidate.length < 3) {
    const emailLocal = (email.split('@')[0] ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9._]+/g, '.')
      .replace(/\.{2,}/g, '.')
      .replace(/^[._]+|[._]+$/g, '')
      .slice(0, maxLen);
    if (emailLocal.length >= 3) {
      candidate = emailLocal;
    }
  }

  candidate = candidate.replace(/\.{2,}/g, '.').replace(/^[._]+|[._]+$/g, '');
  if (candidate.length < 3) {
    candidate = `sitto.${candidate || 'user'}`;
  }
  if (RESERVED_IAM_HANDLES.has(candidate)) {
    candidate = `${candidate}.py`.slice(0, maxLen);
  }

  const check = validateIamHandle(candidate);
  return check.ok ? check.normalized : 'sitto.usuario';
}

export function generateAvailableHandle(
  fullNameOrEmail: string,
  isTaken: (handle: string) => boolean
): string {
  const rawSource = fullNameOrEmail.includes('@')
    ? fullNameOrEmail.split('@')[0]
    : fullNameOrEmail;

  let base = rawSource
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .replace(/\.{2,}/g, '.');

  if (base.length < 3) {
    base = `usuario.${base || 'sitto'}`;
  }
  if (base.length > 24) {
    base = base.slice(0, 24).replace(/\.+$/, '');
  }
  if (RESERVED_IAM_HANDLES.has(base)) {
    base = `${base}.user`;
  }

  if (validateIamHandle(base).ok && !isTaken(base)) {
    return base;
  }

  for (let suffix = 2; suffix < 10_000; suffix++) {
    const candidate = `${base}${suffix}`.slice(0, 30);
    if (validateIamHandle(candidate).ok && !isTaken(candidate)) {
      return candidate;
    }
  }
  return `sitto.${Date.now().toString(36).slice(-6)}`;
}
