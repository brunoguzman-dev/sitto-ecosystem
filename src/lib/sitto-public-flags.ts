// ============================================================================
// SITTO — FEATURE FLAGS PÚBLICOS (CLIENT + SERVER)
// ============================================================================

export function isSittoErpEnabled(): boolean {
  return (
    (process.env.NEXT_PUBLIC_SITTO_ERP_ENABLED ?? 'true')
      .trim()
      .toLowerCase() !== 'false'
  );
}
