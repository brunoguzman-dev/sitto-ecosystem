// ============================================================================
// SITTO WORKSPACES — FEATURE FLAGS MVP (POST-MVP DIFERIDO HASTA ACUERDOS)
// ============================================================================

import { WorkspacesPgError } from '@/modules/workspaces/workspaces-projects-pg.service';

export type WorkspaceFeatureKey =
  | 'spaces'
  | 'wallet'
  | 'marketplace'
  | 'paymentsGateway';

export interface SittoFeatureFlags {
  spacesEnabled: boolean;
  walletEnabled: boolean;
  marketplaceEnabled: boolean;
  paymentsGatewayEnabled: boolean;
}

function parseBoolEnv(raw: string | undefined): boolean {
  const clean = (raw ?? '').trim().toLowerCase();
  return clean === 'true' || clean === '1' || clean === 'yes';
}

export function getSittoFeatureFlags(): SittoFeatureFlags {
  return {
    spacesEnabled: parseBoolEnv(process.env.SITTO_SPACES_ENABLED),
    walletEnabled: parseBoolEnv(process.env.SITTO_WALLET_ENABLED),
    marketplaceEnabled: parseBoolEnv(process.env.SITTO_MARKETPLACE_ENABLED),
    paymentsGatewayEnabled: parseBoolEnv(
      process.env.SITTO_PAYMENTS_GATEWAY_ENABLED
    ),
  };
}

export function isFeatureEnabled(key: WorkspaceFeatureKey): boolean {
  const flags = getSittoFeatureFlags();
  switch (key) {
    case 'spaces':
      return flags.spacesEnabled;
    case 'wallet':
      return flags.walletEnabled;
    case 'marketplace':
      return flags.marketplaceEnabled;
    case 'paymentsGateway':
      return flags.paymentsGatewayEnabled;
  }
}

export function assertWorkspaceFeatureEnabled(key: WorkspaceFeatureKey): void {
  if (
    process.env.VITEST === 'true' &&
    process.env.SITTO_ENFORCE_FEATURE_FLAGS_IN_TEST !== 'true'
  ) {
    return;
  }
  if (!isFeatureEnabled(key)) {
    throw new WorkspacesPgError(
      403,
      'FEATURE_DISABLED_MVP',
      'Esta capacidad comercial permanece deshabilitada en el MVP de Sitto Workspaces.'
    );
  }
}
