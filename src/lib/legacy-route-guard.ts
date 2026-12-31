import { NextResponse } from 'next/server';

/**
 * Retira rutas legacy en memoria fuera del entorno de pruebas Vitest.
 * El flujo oficial en producción utiliza Centro ID (PostgreSQL) y Portal ERP.
 */
export function rejectLegacyRouteOutsideTest(): NextResponse | null {
  if (process.env.VITEST === 'true') {
    return null;
  }
  return NextResponse.json(
    {
      ok: false,
      code: 'LEGACY_ROUTE_RETIRED',
      error:
        'Este endpoint legacy fue retirado. Utilizá el flujo oficial de Centro ID y Portal ERP.',
    },
    { status: 410, headers: { 'Cache-Control': 'no-store' } }
  );
}
