/**
 * En producción, desarrollo y preview, los endpoints sin autenticación y el
 * bypass por headers permanecen estrictamente bloqueados.
 * Solo Vitest habilita el modo prueba aislado sobre bases `*_test`.
 */
export function isUnauthenticatedAccessAllowed(): boolean {
  return process.env.VITEST === 'true';
}

export function isDemoSeedingAllowed(): boolean {
  return process.env.VITEST === 'true';
}

export function isDirectPgTestBypassAllowed(): boolean {
  return process.env.VITEST === 'true';
}

export class DemoDisabledError extends Error {
  constructor() {
    super('Acceso sin autenticación deshabilitado fuera del entorno de pruebas.');
  }
}
