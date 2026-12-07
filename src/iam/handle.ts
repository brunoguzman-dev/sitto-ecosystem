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
