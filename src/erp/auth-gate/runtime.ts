// ============================================================================
// SITTO ERP AUTH GATE — RUNTIME SINGLETON CONECTADO SOLO AL IdP JWKS + LOGOUT
// Cero importaciones ni comunicación con módulos ajenos al ERP.
// ============================================================================

import { getSittoIamRuntime } from '@/iam/runtime';
import { ErpAuthGateService } from './erp-auth-gate.service';

const globalForErpGate = globalThis as unknown as {
  __sittoErpAuthGateService?: ErpAuthGateService;
};

export function getErpAuthGateRuntime(): ErpAuthGateService {
  if (!globalForErpGate.__sittoErpAuthGateService) {
    const iam = getSittoIamRuntime();
    const secret = iam.getClientWebhookSecret('sitto-erp');
    const gate = new ErpAuthGateService({
      backchannelWebhookSecret: secret,
      getIamJwks: () => iam.getPublicJwks(),
    });
    iam.registerBackchannelHandler('sitto-erp', async ({ rawBody, signatureHex }) => {
      await gate.handleBackchannelLogout({ rawBody, signatureHex });
    });
    globalForErpGate.__sittoErpAuthGateService = gate;
  }
  return globalForErpGate.__sittoErpAuthGateService;
}

export function resetErpAuthGateRuntimeForTest(custom?: ErpAuthGateService): ErpAuthGateService {
  if (custom) {
    globalForErpGate.__sittoErpAuthGateService = custom;
    return custom;
  }
  globalForErpGate.__sittoErpAuthGateService = undefined;
  return getErpAuthGateRuntime();
}
