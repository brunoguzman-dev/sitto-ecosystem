/**
 * En producción (o con SITTO_DEMO_ENABLED=false), los endpoints sin token Bearer
 * y la carga automática de datos ficticios permanecen bloqueados.
 * Vitest habilita el modo prueba aislado sobre bases `*_test`.
 */
export function isUnauthenticatedAccessAllowed(): boolean {
  return process.env.SITTO_DEMO_ENABLED === 'true' || process.env.VITEST === 'true';
}

export function isDemoSeedingAllowed(): boolean {
  return process.env.SITTO_DEMO_ENABLED === 'true' || process.env.VITEST === 'true';
}

export function isDirectPgTestBypassAllowed(): boolean {
  return process.env.VITEST === 'true';
}

export class DemoDisabledError extends Error {
  constructor() {
    super('Acceso sin autenticación deshabilitado en producción. Defina SITTO_DEMO_ENABLED=true para la demo.');
  }
}
