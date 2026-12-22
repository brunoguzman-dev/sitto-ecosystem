// ============================================================================
// SITTO — FEATURE FLAGS PÚBLICOS (CLIENT + SERVER)
// ============================================================================

export function isSittoErpEnabled(): boolean {
  return (
    (process.env.NEXT_PUBLIC_SITTO_ERP_ENABLED ?? 'false')
      .trim()
      .toLowerCase() === 'true'
  );
}

export function isSittoErpRouteAccessible(): boolean {
  return isSittoErpEnabled() || process.env.NODE_ENV !== 'production';
}

export function isSittoCrmEnabled(): boolean {
  return (
    (process.env.NEXT_PUBLIC_SITTO_CRM_ENABLED ?? 'false')
      .trim()
      .toLowerCase() === 'true'
  );
}

export function isSittoCrmRouteAccessible(): boolean {
  return isSittoCrmEnabled() || process.env.NODE_ENV !== 'production';
}
