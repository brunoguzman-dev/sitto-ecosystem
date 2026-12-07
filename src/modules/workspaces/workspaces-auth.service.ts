// ============================================================================
// SITTO WORKSPACES — VERIFICADOR OIDC AISLADO CONTRA SITTO ID (Doc 17 / Doc 18)
// Cero conexión, tablas ni importaciones hacia Sitto ERP.
// ============================================================================

import { verifyHmacSha256Hex, verifyJwtWithJwks } from '@/iam/crypto';
import { getSittoIamRuntime } from '@/iam/runtime';
import type { IamJwtClaims, IamPublicJwk } from '@/iam/types';

export class WorkspacesAuthError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'WorkspacesAuthError';
  }
}

export class WorkspacesAuthService {
  private readonly iamIssuer: string;
  private readonly backchannelWebhookSecret: string;
  private readonly getIamJwks: () => Promise<{ keys: IamPublicJwk[] }>;
  private readonly revokedAccountCutoffSec = new Map<string, number>();

  constructor(options: {
    iamIssuer?: string;
    backchannelWebhookSecret: string;
    getIamJwks: () => Promise<{ keys: IamPublicJwk[] }>;
  }) {
    this.iamIssuer = options.iamIssuer ?? 'https://iam.sitto.app';
    this.backchannelWebhookSecret = options.backchannelWebhookSecret;
    this.getIamJwks = options.getIamJwks;
  }

  private extractBearer(authorizationHeader?: string | null): string | null {
    if (!authorizationHeader) return null;
    const trimmed = authorizationHeader.trim();
    if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
    return trimmed.slice(7).trim() || null;
  }

  async requireWorkspacesAuth(authorizationHeader?: string | null): Promise<IamJwtClaims> {
    const token = this.extractBearer(authorizationHeader);
    if (!token) {
      throw new WorkspacesAuthError(
        401,
        'AUTH_WORKSPACES_TOKEN_REQUIRED',
        'Se requiere un token de sesión válido para Sitto Workspaces.'
      );
    }

    const jwks = await this.getIamJwks();
    const res = await verifyJwtWithJwks<IamJwtClaims>(token, jwks, {
      expectedIssuer: this.iamIssuer,
      expectedAudience: 'sitto-workspaces',
    });

    if (!res.valid) {
      throw new WorkspacesAuthError(
        401,
        'AUTH_WORKSPACES_TOKEN_REQUIRED',
        `Token rechazado en Sitto Workspaces (${res.reason}).`
      );
    }

    const revokedAtSec = this.revokedAccountCutoffSec.get(res.claims.sub);
    if (revokedAtSec !== undefined && res.claims.iat <= revokedAtSec) {
      throw new WorkspacesAuthError(
        401,
        'AUTH_WORKSPACES_SESSION_REVOKED',
        'Tu sesión en Sitto Workspaces fue revocada por cierre de sesión global en Sitto ID.'
      );
    }

    return res.claims;
  }

  async handleBackchannelLogout(params: {
    rawBody: string;
    signatureHex: string;
  }): Promise<{ ok: true; sittoAccountId: string }> {
    const valid = await verifyHmacSha256Hex(
      this.backchannelWebhookSecret,
      params.rawBody,
      params.signatureHex
    );
    if (!valid) {
      throw new WorkspacesAuthError(
        401,
        'WS_INVALID_WEBHOOK_SIGNATURE',
        'Firma HMAC-SHA256 de Back-Channel Logout inválida.'
      );
    }
    const parsed = JSON.parse(params.rawBody) as { sitto_account_id?: string };
    if (!parsed.sitto_account_id) {
      throw new WorkspacesAuthError(400, 'WS_INVALID_WEBHOOK_PAYLOAD', 'Falta sitto_account_id.');
    }

    const nowSec = Math.floor(Date.now() / 1000);
    this.revokedAccountCutoffSec.set(parsed.sitto_account_id, nowSec);
    return { ok: true, sittoAccountId: parsed.sitto_account_id };
  }
}

const globalForWsAuth = globalThis as unknown as {
  __sittoWorkspacesAuthService?: WorkspacesAuthService;
};

export function getWorkspacesAuthRuntime(): WorkspacesAuthService {
  if (!globalForWsAuth.__sittoWorkspacesAuthService) {
    const iam = getSittoIamRuntime();
    const secret = iam.getClientWebhookSecret('sitto-workspaces');
    const wsAuth = new WorkspacesAuthService({
      backchannelWebhookSecret: secret,
      getIamJwks: () => iam.getPublicJwks(),
    });
    iam.registerBackchannelHandler('sitto-workspaces', async ({ rawBody, signatureHex }) => {
      await wsAuth.handleBackchannelLogout({ rawBody, signatureHex });
    });
    globalForWsAuth.__sittoWorkspacesAuthService = wsAuth;
  }
  return globalForWsAuth.__sittoWorkspacesAuthService;
}

export function resetWorkspacesAuthRuntimeForTest(
  custom?: WorkspacesAuthService
): WorkspacesAuthService {
  if (custom) {
    globalForWsAuth.__sittoWorkspacesAuthService = custom;
    return custom;
  }
  globalForWsAuth.__sittoWorkspacesAuthService = undefined;
  return getWorkspacesAuthRuntime();
}
