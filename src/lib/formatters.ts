// ============================================================================
// UTILIDADES TRANSVERSALES DE FORMATO Y DESCARGA EN CLIENTE (DRY)
// ============================================================================

/**
 * Formatea montos enteros en Guaraníes con separador de miles estándar (`450.000`).
 */
export function formatearGuaranies(monto: number): string {
  const safe = Number.isFinite(monto) ? Math.max(0, Math.round(monto)) : 0;
  return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Formatea una cantidad de minutos en formato compacto legible (`45 min`, `2h 15m`, `3h`).
 */
export function formatearDuracionCorta(minutos: number): string {
  if (!minutos || minutos <= 0) return '0 min';
  const horas = Math.floor(minutos / 60);
  const rem = Math.round(minutos % 60);
  if (horas === 0) return `${rem} min`;
  return rem > 0 ? `${horas}h ${rem}m` : `${horas}h`;
}

/**
 * Dispara la descarga de un archivo de texto/CSV/JSON-LD en el navegador del usuario.
 */
export function descargarArchivoCliente(
  contenido: string,
  nombreArchivo: string,
  mimeType: string
): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([contenido], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nombreArchivo;
  link.click();
  URL.revokeObjectURL(url);
}
