export type SittoThemeMode = 'CLARO' | 'OSCURO' | 'ALTO_CONTRASTE';

export const SITTO_THEME_STORAGE_KEY = 'sitto-theme';

/**
 * Sincroniza de forma inmediata la clase `html.sitto-dark`, la meta `theme-color`
 * y la preferencia persistida en `localStorage` (`sitto-theme`).
 * Light Mode (`CLARO`) es el tema predeterminado del ecosistema Sitto.
 */
export function applySittoThemeToDom(temaVisual: SittoThemeMode): void {
  const isDark = temaVisual === 'OSCURO';

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.remove('sitto-high-contrast');
    root.classList.toggle('sitto-dark', isDark);

    const nextColor = isDark ? '#090A0C' : '#F7F8FA';
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', nextColor);
    });
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        SITTO_THEME_STORAGE_KEY,
        isDark ? 'OSCURO' : 'CLARO'
      );
    } catch {
      // Ignorar errores de almacenamiento (modo privado o cuota excedida)
    }
  }
}
