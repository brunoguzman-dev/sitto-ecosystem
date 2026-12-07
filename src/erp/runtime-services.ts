// ============================================================================
// SITTO ERP — CONTENEDOR UNIFICADO DE SERVICIOS PRODUCTIVOS (KERNEL + MÓDULOS)
// Conecta el Kernel y los Bounded Contexts al driver hexagonal activo
// (IndexedDB en navegador web hoy; PostgreSQL + Prisma al activar DB cloud).
// ============================================================================

import {
  createSittoErpKernel,
  getErpPersistenceDriver,
  type ErpPersistenceDriver,
  type SittoErpKernel,
} from './kernel';
import { BpAdvancedService, MdmService } from '@/modules/mdm';
import { HrAdvancedService, HrOperationsService } from '@/modules/hr';
import { OperationsService } from '@/modules/operations';
import { WorkspacesService } from '@/modules/workspaces';
import { InternalWalletService } from '@/modules/wallet';
import { InventoryService, WmsService } from '@/modules/inventory';
import { PurchasingApService, PurchasingService } from '@/modules/purchasing';
import { SalesArService, SalesService } from '@/modules/sales';
import { AccountingService, FinanceAdvancedService } from '@/modules/accounting';
import { AdministrationService } from '@/modules/administration';
import { BankingService } from '@/modules/banking';
import { BiAdvancedService, ExecutiveBiService } from '@/modules/analytics';
import { CrmService } from '@/modules/crm';
import { ProjectsService } from '@/modules/projects';
import { ManufacturingService } from '@/modules/manufacturing';
import { ServiceDeskService } from '@/modules/service';
import { IntegrationsService } from '@/modules/integrations';
import { LocalizationService } from '@/modules/localization';
import { AgileErpService } from './agile-bootstrap.service';

export interface SittoErpRuntime {
  readonly kernel: SittoErpKernel;
  readonly admin: AdministrationService;
  readonly mdm: MdmService;
  readonly bpAdvanced: BpAdvancedService;
  readonly crm: CrmService;
  readonly hr: HrOperationsService;
  readonly hrAdvanced: HrAdvancedService;
  readonly ops: OperationsService;
  readonly workspaces: WorkspacesService;
  readonly wallet: InternalWalletService;
  readonly inventory: InventoryService;
  readonly wms: WmsService;
  readonly purchasing: PurchasingService;
  readonly purchasingAp: PurchasingApService;
  readonly sales: SalesService;
  readonly salesAr: SalesArService;
  readonly accounting: AccountingService;
  readonly finance: FinanceAdvancedService;
  readonly banking: BankingService;
  readonly projects: ProjectsService;
  readonly analytics: ExecutiveBiService;
  readonly biAdvanced: BiAdvancedService;
  readonly manufacturing: ManufacturingService;
  readonly service: ServiceDeskService;
  readonly integrations: IntegrationsService;
  readonly localization: LocalizationService;
  readonly agile: AgileErpService;
}

let browserRuntimeSingleton: SittoErpRuntime | null = null;

export function createSittoErpRuntime(
  driver: ErpPersistenceDriver = getErpPersistenceDriver()
): SittoErpRuntime {
  const kernel = createSittoErpKernel(driver);
  return {
    kernel,
    admin: new AdministrationService(driver),
    mdm: new MdmService(driver),
    bpAdvanced: new BpAdvancedService(driver),
    crm: new CrmService(driver),
    hr: new HrOperationsService(driver),
    hrAdvanced: new HrAdvancedService(driver),
    ops: new OperationsService(driver),
    workspaces: new WorkspacesService(driver),
    wallet: new InternalWalletService(driver),
    inventory: new InventoryService(driver),
    wms: new WmsService(driver),
    purchasing: new PurchasingService(driver),
    purchasingAp: new PurchasingApService(driver),
    sales: new SalesService(driver),
    salesAr: new SalesArService(driver),
    accounting: new AccountingService(driver),
    finance: new FinanceAdvancedService(driver),
    banking: new BankingService(driver),
    projects: new ProjectsService(driver),
    analytics: new ExecutiveBiService(driver),
    biAdvanced: new BiAdvancedService(driver),
    manufacturing: new ManufacturingService(driver),
    service: new ServiceDeskService(driver),
    integrations: new IntegrationsService(driver),
    localization: new LocalizationService(driver),
    agile: new AgileErpService(driver),
  };
}

export function getSittoErpRuntime(): SittoErpRuntime {
  if (typeof window === 'undefined') {
    return createSittoErpRuntime();
  }
  if (!browserRuntimeSingleton) {
    browserRuntimeSingleton = createSittoErpRuntime(getErpPersistenceDriver());
  }
  return browserRuntimeSingleton;
}
