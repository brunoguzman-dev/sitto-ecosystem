// ============================================================================
// SITTO — VALIDACIÓN FAIL-FAST DE SECRETOS EN PRODUCCIÓN (INV-11, SEC-10)
// ============================================================================

const REQUIRED_PRODUCTION_SECRETS = [
  'SITTO_WS_BACKCHANNEL_SECRET',
  'SITTO_ERP_BACKCHANNEL_SECRET',
  'SIFEN_CERT_ENCRYPTION_KEY',
  'SITTO_PII_ENCRYPTION_KEY',
  'ERP_SESSION_SECRET',
] as const;

const MIN_SECRET_BYTES = 32;

export function validateProductionSecretsOrThrow(): void {
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.NEXT_PHASE === 'phase-production-build'
  ) {
    return;
  }

  const invalid: string[] = [];
  for (const key of REQUIRED_PRODUCTION_SECRETS) {
    const raw = process.env[key]?.trim() ?? '';
    if (!raw || Buffer.byteLength(raw, 'utf8') < MIN_SECRET_BYTES) {
      invalid.push(key);
    }
  }

  if (invalid.length > 0) {
    throw new Error(
      `[SITTO:ENV:FATAL] Faltan o tienen < ${MIN_SECRET_BYTES} bytes los secretos críticos de producción: ${invalid.join(', ')}`
    );
  }
}
