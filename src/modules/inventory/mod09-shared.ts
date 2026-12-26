import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod09ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = 'Mod09ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type InvValuationMethod = 'MOVING_AVERAGE' | 'FIFO' | 'STANDARD' | 'SERIAL_BATCH';
export type InvTrackingMethod = 'NONE' | 'BATCH' | 'SERIAL';
export type InvRoundingMethod =
  | 'NO_ROUNDING'
  | 'ROUND_TO_FULL_DECIMAL'
  | 'ROUND_TO_FULL_AMOUNT'
  | 'ROUND_TO_FULL_TENS'
  | 'FIXED_ENDING_99'
  | 'FIXED_ENDING_90'
  | 'FIXED_INTERVAL';

export interface InvUomDto {
  uomId: number;
  uomCode: string;
  uomName: string;
  sifenUomCode?: string;
  weightVal: string;
  volumeVal: string;
  isActive: boolean;
}

export interface InvUomGroupDto {
  uomGroupId: number;
  code: string;
  name: string;
  baseUomId: number;
  baseUomCode: string;
  lines: Array<{
    altUomId: number;
    altUomCode: string;
    altQty: string;
    baseQty: string;
  }>;
}

export interface InvItemGroupDto {
  itemGroupId: number;
  code: string;
  name: string;
  defaultGlMethod: 'WAREHOUSE' | 'ITEM_GROUP' | 'ITEM_LEVEL';
  defaultValuationMthd: InvValuationMethod;
  glAccountsJson: Record<string, string>;
}

export interface InvItemMediaEntry {
  id: string;
  url: string;
  caption?: string;
  isPrimary?: boolean;
}

export interface InvItemDto {
  itemId: number;
  itemCode: string;
  itemName: string;
  itemType: 'ITEMS' | 'LABOR' | 'TRAVEL' | 'FIXED_ASSET';
  itemGroupId: number;
  groupName?: string;
  uomGroupId: number;
  defaultBarcode: string | null;
  ncmCode: string | null;
  sifenUomCode: string;
  defaultTaxCode: string;
  taxRatePct?: number;
  countryOfOrigin: string;
  valuationMethod: InvValuationMethod;
  trackingMethod: InvTrackingMethod;
  glMethod: 'WAREHOUSE' | 'ITEM_GROUP' | 'ITEM_LEVEL';
  invUomId: number;
  salesUomId: number;
  purchUomId: number;
  isInventoryItem: boolean;
  isSalesItem: boolean;
  isPurchaseItem: boolean;
  isActive: boolean;
  isFrozen: boolean;
  imageUrl: string | null;
  mediaGallery: InvItemMediaEntry[];
  description: string | null;
  brand: string | null;
  model: string | null;
  salesPriceLc?: string;
  totalInStockQty: string;
  totalCommittedQty: string;
  totalOrderedQty: string;
  avgCostLc: string;
  stockValueLc: string;
}

export interface InvItemDetailPayload {
  item: InvItemDto;
  warehouseStock: Array<{
    warehouseId: number;
    warehouseCode: string;
    warehouseName: string;
    inStockQty: string;
    committedQty: string;
    orderedQty: string;
    avgUnitCostLc: string;
    standardCostLc: string;
    stockValueLc: string;
    minStockQty: string;
    maxStockQty: string;
    reorderPointQty: string;
    isLocked: boolean;
  }>;
  prices: Array<{
    priceListId: number;
    listName: string;
    uomCode: string;
    price: string;
    currencyCode: string;
    isManualOverride: boolean;
  }>;
  barcodes: Array<{
    barcodeId: number;
    barcode: string;
    uomCode: string;
    isDefaultForUom: boolean;
  }>;
  batches: Array<{
    batchId: number;
    batchNumber: string;
    status: string;
    expirationDate: string | null;
    onHandQty: string;
  }>;
  serials: Array<{
    serialId: number;
    serialNumber: string;
    status: string;
    admissionDate: string;
    unitCostLc: string;
  }>;
  recentAuditLog: Array<{
    transSeq: number;
    postingDate: string;
    objType: number;
    docEntry: number;
    docNum: number;
    warehouseCode: string;
    inQty: string;
    outQty: string;
    unitCostLc: string;
    transValueLc: string;
    qtyAfter: string;
    valueAfterLc: string;
    jeId: number | null;
  }>;
}

export interface InvWarehouseDto {
  warehouseId: number;
  warehouseCode: string;
  name: string;
  branchId: number | null;
  departmentCode: number;
  cityName: string;
  streetAddress: string | null;
  isDropShip: boolean;
  isNettable: boolean;
  enableBinLocations: boolean;
  binSeparator: string;
  defaultBinId: number | null;
  enforceDefaultBin: boolean;
  enableReceivingBins: boolean;
  autoAllocOnReceipt: string;
  autoAllocOnIssue: string;
  glInventoryAcctCode: string;
  glAccountsJson: Record<string, string>;
  isActive: boolean;
}

export interface InvBinLocationDto {
  binId: number;
  warehouseId: number;
  binCode: string;
  sublevel1Code: string | null;
  sublevel2Code: string | null;
  sublevel3Code: string | null;
  sublevel4Code: string | null;
  altSortCode: string | null;
  barcode: string | null;
  isSystemBin: boolean;
  isReceivingBin: boolean;
  isInactive: boolean;
  excludeFromAutoAlloc: boolean;
  maxLevelQty: string | null;
  itemRestriction: string;
  restrictedItemId: number | null;
  restrictedGroupId: number | null;
  uomRestriction: string;
  restrictedUomId: number | null;
  transactionRestriction: string;
}

export interface InvBatchDto {
  batchId: number;
  itemId: number;
  itemCode?: string;
  batchNumber: string;
  status: 'RELEASED' | 'NOT_ACCESSIBLE' | 'LOCKED';
  admissionDate: string;
  expirationDate: string | null;
  unitCostLc: string;
  openValueLc: string;
  onHandQty: string;
}

export interface InvSerialDto {
  serialId: number;
  itemId: number;
  itemCode?: string;
  serialNumber: string;
  status: 'AVAILABLE' | 'ALLOCATED' | 'UNAVAILABLE';
  currentWarehouseId: number | null;
  currentBinId: number | null;
  admissionDate: string;
  expirationDate: string | null;
  unitCostLc: string;
}

export interface InvAllocationInput {
  binId?: number | null;
  batchId?: number | null;
  batchNumber?: string;
  expirationDate?: string | null;
  serialId?: number | null;
  serialNumbers?: string[];
  quantity: number | string;
}

export interface PrcPriceListDto {
  priceListId: number;
  listNum: number;
  name: string;
  basePriceListId: number | null;
  factor: string;
  roundingMethod: InvRoundingMethod;
  primaryCurrency: string;
  isGrossPrice: boolean;
  isActive: boolean;
}

export interface ResolvedPriceResult {
  itemId: number;
  itemCode: string;
  uomId: number;
  quantity: string;
  grossUnitPrice: string;
  discountPct: string;
  freeQty: string;
  netUnitPrice: string;
  currencyCode: string;
  sourceLevel:
    | 'PERIOD_AND_VOLUME_DISCOUNT'
    | 'SPECIAL_PRICE'
    | 'DISCOUNT_GROUP'
    | 'PRICE_LIST'
    | 'BASE_UOM_CONVERSION'
    | 'NONE';
  priceListId: number | null;
}

export interface InvPickListDto {
  pickEntry: number;
  pickDate: string;
  pickerName: string | null;
  status:
    | 'RELEASED'
    | 'PARTIALLY_PICKED'
    | 'PICKED'
    | 'PARTIALLY_DELIVERED'
    | 'CLOSED'
    | 'CANCELLED';
  remarks: string | null;
  lines: Array<{
    lineNum: number;
    baseObjType: number;
    baseDocEntry: number;
    baseLineNum: number;
    itemId: number;
    itemCode?: string;
    warehouseId: number;
    releasedQty: string;
    pickedQty: string;
    deliveredQty: string;
    lineStatus: 'RELEASED' | 'PICKED' | 'CLOSED';
    allocationsJson: InvAllocationInput[];
    generatedDocEntry: number | null;
  }>;
}

export function roundPriceWithMethod(
  price: ErpDecimal,
  method: InvRoundingMethod
): ErpDecimal {
  const num = Number(price.toFixed(4));
  switch (method) {
    case 'ROUND_TO_FULL_DECIMAL':
      return ErpDecimal.from(Math.round(num * 10) / 10, 4);
    case 'ROUND_TO_FULL_AMOUNT':
      return ErpDecimal.from(Math.round(num), 4);
    case 'ROUND_TO_FULL_TENS':
      return ErpDecimal.from(Math.round(num / 10) * 10, 4);
    case 'FIXED_ENDING_99': {
      const floorInt = Math.floor(num);
      return ErpDecimal.from(floorInt + 0.99, 4);
    }
    case 'FIXED_ENDING_90': {
      const floorInt = Math.floor(num);
      return ErpDecimal.from(floorInt + 0.9, 4);
    }
    case 'FIXED_INTERVAL':
      return ErpDecimal.from(Math.round(num / 100) * 100, 4);
    case 'NO_ROUNDING':
    default:
      return ErpDecimal.from(price.toFixed(4), 4);
  }
}

export interface InvPyRemisionNoteDto {
  remisionId: number;
  remisionNumber: string;
  timbradoNumber: string;
  timbradoId: number | null;
  issueDate: string;
  transferStartDate: string;
  transferEndDate: string;
  reasonCode: string;
  originWarehouseId: number | null;
  destWarehouseId: number | null;
  originDepartmentCode: number;
  originAddress: string;
  destDepartmentCode: number;
  destAddress: string;
  recipientBpId: number | null;
  recipientTaxId: string | null;
  recipientName: string | null;
  carrierTaxId: string | null;
  carrierName: string | null;
  driverDocNumber: string;
  driverName: string;
  vehiclePlate: string;
  trailerPlate: string | null;
  linkedTransferEntry: number | null;
  status: 'EMITIDA' | 'EN_TRANSITO' | 'ENTREGADA' | 'ANULADA';
  remarks: string | null;
  lines: Array<{
    lineNum: number;
    itemId: number | null;
    itemCode: string;
    description: string;
    sifenUomCode: string;
    uomCode: string;
    ncmCode: string | null;
    quantity: string;
  }>;
}
