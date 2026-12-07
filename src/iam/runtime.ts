// ============================================================================
// SITTO ID — SINGLETON DE RUNTIME AISLADO (`https://iam.sitto.app`)
// ============================================================================

import { SittoIamService } from './iam.service';

const globalForIam = globalThis as unknown as {
  __sittoIamService?: SittoIamService;
};

export function getSittoIamRuntime(): SittoIamService {
  if (!globalForIam.__sittoIamService) {
    globalForIam.__sittoIamService = new SittoIamService();
  }
  return globalForIam.__sittoIamService;
}

export function resetSittoIamRuntimeForTest(custom?: SittoIamService): SittoIamService {
  globalForIam.__sittoIamService = custom ?? new SittoIamService();
  return globalForIam.__sittoIamService;
}
