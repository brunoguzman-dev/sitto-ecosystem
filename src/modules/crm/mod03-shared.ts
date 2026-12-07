import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod03ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'Mod03ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface CrmStageDefDto {
  stageDefId: number;
  stageNum: number;
  name: string;
  defaultClosingPct: string;
  isSalesStage: boolean;
  isPurchasingStage: boolean;
  isCancelled: boolean;
}

export interface CrmInfoSourceDto {
  sourceId: number;
  name: string;
  isActive: boolean;
}

export interface CrmInterestLevelDto {
  interestLevelId: number;
  name: string;
  sortOrder: number;
}

export interface CrmInterestRangeDto {
  interestRangeId: number;
  name: string;
  isActive: boolean;
}

export interface CrmCompetitorDto {
  competitorId: number;
  name: string;
  defaultThreatLvl: 'LOW' | 'MEDIUM' | 'HIGH';
  website: string | null;
  memo: string | null;
  isActive: boolean;
}

export interface CrmPartnerRelationshipDto {
  relationshipId: number;
  name: string;
}

export interface CrmOpportunityReasonDto {
  reasonId: number;
  name: string;
  applicableStatus: 'WON' | 'LOST' | 'BOTH';
  isActive: boolean;
}

export interface CrmActivityTypeDto {
  actTypeId: number;
  name: string;
  isActive: boolean;
}

export interface CrmActivitySubjectDto {
  actSubjectId: number;
  actTypeId: number;
  name: string;
  isActive: boolean;
}

export interface CrmActivityLocationDto {
  locationId: number;
  name: string;
}

export interface CrmActivityStatusDto {
  statusId: number;
  name: string;
  isClosedState: boolean;
}

export interface CrmSetupCatalogsDto {
  stages: CrmStageDefDto[];
  infoSources: CrmInfoSourceDto[];
  interestLevels: CrmInterestLevelDto[];
  interestRanges: CrmInterestRangeDto[];
  competitors: CrmCompetitorDto[];
  relationships: CrmPartnerRelationshipDto[];
  reasons: CrmOpportunityReasonDto[];
  activityTypes: CrmActivityTypeDto[];
  activitySubjects: CrmActivitySubjectDto[];
  activityLocations: CrmActivityLocationDto[];
  activityStatuses: CrmActivityStatusDto[];
}

export interface CrmOpportunityStageDto {
  oppId: number;
  lineNum: number;
  stageDefId: number;
  stageName?: string;
  startDate: string;
  closingDate: string;
  salespersonId: number | null;
  ownerEmployeeId: number | null;
  stageClosingPct: string;
  potentialAmtDoc: string;
  potentialAmtLc: string;
  weightedAmtDoc: string;
  weightedAmtLc: string;
  linkedObjType: number | null;
  linkedDocEntry: number | null;
  linkedDocNum: number | null;
  linkedDocChkClosed: boolean;
  linkedDocCancelled: boolean;
  stageStatus: 'OPEN' | 'CLOSED';
  remarks: string | null;
}

export interface CrmOpportunityPartnerDto {
  lineNum: number;
  partnerBpId: number | null;
  partnerName: string;
  relationshipId: number;
  relationshipName?: string;
  remarks: string | null;
}

export interface CrmOpportunityCompetitorDto {
  lineNum: number;
  competitorId: number;
  competitorName?: string;
  threatLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  isWinner: boolean;
  remarks: string | null;
}

export interface CrmOpportunityReasonLogDto {
  reasonId: number;
  reasonName?: string;
  remarks: string | null;
}

export interface CrmOpportunityDto {
  oppId: number;
  companyId: number;
  oppNum: number;
  oppType: 'SALES' | 'PURCHASING';
  name: string;
  bpId: number;
  bpCode: string;
  bpName: string;
  bpType?: string;
  contactPersonId: number | null;
  channelBpId: number | null;
  territoryId: number | null;
  salespersonId: number | null;
  ownerEmployeeId: number | null;
  branchId: number | null;
  projectCode: string | null;
  infoSourceId: number | null;
  campaignId: number | null;
  techContactEmpId: number | null;
  startDate: string;
  predictedClosingDate: string;
  predictedClosingDays: number | null;
  actualClosingDate: string | null;
  status: 'OPEN' | 'WON' | 'LOST';
  currentStageLineNum: number;
  currentStageDefId: number | null;
  closingPct: string;
  interestLevelId: number | null;
  currencyCode: string;
  exchangeRate: string;
  potentialAmtDoc: string;
  potentialAmtLc: string;
  potentialAmtSc: string;
  weightedAmtDoc: string;
  weightedAmtLc: string;
  weightedAmtSc: string;
  grossProfitPct: string;
  grossProfitTotalDoc: string;
  grossProfitTotalLc: string;
  remarks: string | null;
  linkedFinalObjType: number | null;
  linkedFinalDocEntry: number | null;
  version: number;
  stages: CrmOpportunityStageDto[];
  partners: CrmOpportunityPartnerDto[];
  competitors: CrmOpportunityCompetitorDto[];
  interestRangeIds: number[];
  reasons: CrmOpportunityReasonLogDto[];
}

export interface CrmRecurrenceInput {
  patternType: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'ANNUALLY';
  intervalValue?: number;
  daysOfWeek?: number[];
  dayOfMonth?: number;
  weekOfMonth?: number;
  monthOfYear?: number;
  endType: 'NO_END' | 'AFTER_OCCURRENCES' | 'END_BY_DATE';
  maxOccurrences?: number;
  seriesEndDate?: string;
}

export interface CrmActivityDto {
  activityId: number;
  companyId: number;
  actionType: 'PHONE_CALL' | 'MEETING' | 'TASK' | 'NOTE' | 'CAMPAIGN' | 'OTHER';
  actTypeId: number | null;
  actSubjectId: number | null;
  statusId: number | null;
  priority: 'LOW' | 'NORMAL' | 'HIGH';
  assignedUserId: number | null;
  assignedEmployeeId: number | null;
  handledByUserId: number;
  isPersonal: boolean;
  isMaskedPersonal?: boolean;
  isInactive: boolean;
  isClosed: boolean;
  closedAt: string | null;
  bpId: number | null;
  bpCode?: string | null;
  bpName?: string | null;
  contactPersonId: number | null;
  phone: string | null;
  linkedObjType: number | null;
  linkedDocEntry: number | null;
  linkedOppStageLine: number | null;
  parentActivityId: number | null;
  startDatetime: string;
  endDatetime: string;
  durationMinutes: number;
  isAllDay: boolean;
  locationId: number | null;
  meetingAddress: string | null;
  reminderEnabled: boolean;
  reminderQty: number;
  reminderUnit: 'MINUTES' | 'HOURS' | 'DAYS';
  reminderTriggerAt: string | null;
  reminderSent: boolean;
  reminderSnoozedUntil: string | null;
  recurrenceId: number | null;
  recurrenceSeqNum: number | null;
  isRecurrenceException: boolean;
  notes: string | null;
  contentRichText: string | null;
  version: number;
}

export interface CrmTargetGroupMemberDto {
  lineNum: number;
  bpId: number;
  bpCode?: string;
  bpName?: string;
  bpType?: string;
  contactPersonId: number | null;
  emailSnapshot: string | null;
  phoneSnapshot: string | null;
  isOptedOut: boolean;
}

export interface CrmTargetGroupDto {
  targetGroupId: number;
  code: string;
  name: string;
  groupType: 'CUSTOMER' | 'VENDOR' | 'LEAD' | 'MIXED';
  isDynamic: boolean;
  filterCriteriaJson: Record<string, unknown> | null;
  isActive: boolean;
  membersCount: number;
  optedOutCount: number;
  members: CrmTargetGroupMemberDto[];
}

export interface CrmCampaignBpDto {
  lineNum: number;
  bpId: number;
  bpCode?: string;
  bpName?: string;
  contactPersonId: number | null;
  deliveryStatus: 'PENDING' | 'SENT' | 'DELIVERED' | 'BOUNCED' | 'OPTED_OUT';
  sentAt: string | null;
  hasResponded: boolean;
  responseType: string | null;
  responseDate: string | null;
  responseNotes: string | null;
  generatedObjType: number | null;
  generatedDocEntry: number | null;
  generatedActivityId: number | null;
}

export interface CrmCampaignDto {
  campaignId: number;
  campaignNum: number;
  name: string;
  campaignType: 'EMAIL' | 'MAIL' | 'FAX' | 'PHONE_CALL' | 'SMS' | 'WEB' | 'EVENT' | 'OTHER';
  targetGroupId: number | null;
  targetGroupName?: string | null;
  ownerEmployeeId: number | null;
  status: 'OPEN' | 'EXECUTED' | 'FINISHED' | 'CANCELLED';
  startDate: string;
  finishDate: string | null;
  budgetLc: string;
  actualCostLc: string;
  expectedRevenueLc: string;
  remarks: string | null;
  templateSubject: string | null;
  templateBodyHtml: string | null;
  bps: CrmCampaignBpDto[];
  itemsCount: number;
  partnersCount: number;
}

export interface CrmCampaignRoiResultDto {
  campaignId: number;
  campaignNum: number;
  name: string;
  status: string;
  totalTargets: number;
  totalSent: number;
  totalOptedOut: number;
  totalResponses: number;
  responseRatePct: string;
  actualCostLc: string;
  attributedOpportunitiesValueLc: string;
  attributedWonRevenueLc: string;
  roiPct: string;
}

export function computeDaysDiff(startDateIso: string, endDateIso: string): number {
  const s = Date.parse(`${startDateIso.slice(0, 10)}T00:00:00Z`);
  const e = Date.parse(`${endDateIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
  return Math.round((e - s) / 86400000);
}

export function addDaysIso(baseDateIso: string, days: number): string {
  const ms = Date.parse(`${baseDateIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(ms)) return baseDateIso.slice(0, 10);
  return new Date(ms + days * 86400000).toISOString().slice(0, 10);
}

export function computeOpportunityAmounts(input: {
  potentialAmtDoc: string | number;
  closingPct: string | number;
  grossProfitPct: string | number;
  currencyCode: string;
  localCurrency: string;
  systemCurrency: string;
  exchangeRate: string | number;
  sysExchangeRate: string | number;
  rateDisplayMode?: string;
  decimalsAmounts?: number;
}) {
  const decimals = Math.min(4, Math.max(0, input.decimalsAmounts ?? 2));
  const cur = input.currencyCode.trim().toUpperCase();
  const lc = input.localCurrency.trim().toUpperCase();
  const sc = input.systemCurrency.trim().toUpperCase();
  const rate = ErpDecimal.from(String(input.exchangeRate || '1'), 8);
  const sysRate = ErpDecimal.from(String(input.sysExchangeRate || '1'), 8);
  const direct = (input.rateDisplayMode ?? 'DIRECT').toUpperCase() !== 'INDIRECT';

  const potDoc = ErpDecimal.from(String(input.potentialAmtDoc || '0'), decimals);
  const pct = ErpDecimal.from(String(input.closingPct || '0'), 6);
  const gpPct = ErpDecimal.from(String(input.grossProfitPct || '0'), 6);

  let potLc: ErpDecimal;
  if (cur === lc) {
    potLc = potDoc;
  } else {
    potLc = direct
      ? potDoc.mul(rate, decimals)
      : rate.isZero()
        ? potDoc
        : potDoc.div(rate, decimals);
  }

  let potSc: ErpDecimal;
  if (cur === sc) {
    potSc = potDoc;
  } else if (sc === lc) {
    potSc = potLc;
  } else {
    potSc = direct
      ? sysRate.isZero()
        ? ErpDecimal.zero(decimals)
        : potLc.div(sysRate, decimals)
      : potLc.mul(sysRate, decimals);
  }

  const hundred = ErpDecimal.from('100', 2);
  const weightDoc = potDoc.mul(pct, 6).div(hundred, decimals);
  const weightLc = potLc.mul(pct, 6).div(hundred, decimals);
  const weightSc = potSc.mul(pct, 6).div(hundred, decimals);
  const gpDoc = potDoc.mul(gpPct, 6).div(hundred, decimals);
  const gpLc = potLc.mul(gpPct, 6).div(hundred, decimals);

  return {
    potentialAmtDoc: potDoc.toFixed(4),
    potentialAmtLc: potLc.toFixed(4),
    potentialAmtSc: potSc.toFixed(4),
    weightedAmtDoc: weightDoc.toFixed(4),
    weightedAmtLc: weightLc.toFixed(4),
    weightedAmtSc: weightSc.toFixed(4),
    grossProfitTotalDoc: gpDoc.toFixed(4),
    grossProfitTotalLc: gpLc.toFixed(4),
  };
}

export function generateRecurrenceSlots(input: {
  startDatetime: string;
  endDatetime: string;
  recurrence: CrmRecurrenceInput;
}): Array<{ seqNum: number; startDatetime: string; endDatetime: string }> {
  const baseStart = new Date(input.startDatetime);
  const baseEnd = new Date(input.endDatetime);
  if (Number.isNaN(baseStart.getTime()) || Number.isNaN(baseEnd.getTime())) {
    throw new Mod03ApiError(400, 'CRM_INVALID_DATETIME', 'Fecha u hora de actividad inválida.');
  }

  const durationMs = Math.max(0, baseEnd.getTime() - baseStart.getTime());
  const rec = input.recurrence;
  const interval = Math.max(1, rec.intervalValue ?? 1);
  const maxHard =
    rec.endType === 'AFTER_OCCURRENCES'
      ? Math.min(365, Math.max(1, rec.maxOccurrences ?? 1))
      : 365;

  const endByMs =
    rec.endType === 'END_BY_DATE' && rec.seriesEndDate
      ? Date.parse(`${rec.seriesEndDate.slice(0, 10)}T23:59:59.999Z`)
      : baseStart.getTime() + 730 * 86400000;

  const slots: Array<{ seqNum: number; startDatetime: string; endDatetime: string }> = [];

  if (rec.patternType === 'WEEKLY') {
    const targetDays =
      rec.daysOfWeek && rec.daysOfWeek.length > 0
        ? Array.from(new Set(rec.daysOfWeek)).sort((a, b) => a - b)
        : [baseStart.getUTCDay() === 0 ? 7 : baseStart.getUTCDay()];

    // Start from the Monday of baseStart's week in UTC, preserving exact UTC time-of-day
    const startDow = baseStart.getUTCDay() === 0 ? 7 : baseStart.getUTCDay();
    const weekMondayMs = baseStart.getTime() - (startDow - 1) * 86400000;

    let weekIdx = 0;
    while (slots.length < maxHard && weekIdx < 400) {
      for (const dow of targetDays) {
        const candidateMs = weekMondayMs + (weekIdx * 7 + (dow - 1)) * 86400000;
        if (candidateMs < baseStart.getTime()) continue;
        if (candidateMs > endByMs) return slots;
        slots.push({
          seqNum: slots.length + 1,
          startDatetime: new Date(candidateMs).toISOString(),
          endDatetime: new Date(candidateMs + durationMs).toISOString(),
        });
        if (slots.length >= maxHard) return slots;
      }
      weekIdx += interval;
    }
    return slots;
  }

  let cursor = new Date(baseStart.getTime());
  for (let i = 0; i < 400 && slots.length < maxHard; i += 1) {
    if (cursor.getTime() > endByMs) break;
    slots.push({
      seqNum: slots.length + 1,
      startDatetime: cursor.toISOString(),
      endDatetime: new Date(cursor.getTime() + durationMs).toISOString(),
    });
    const next = new Date(cursor.getTime());
    if (rec.patternType === 'DAILY') {
      next.setUTCDate(next.getUTCDate() + interval);
    } else if (rec.patternType === 'MONTHLY') {
      next.setUTCMonth(next.getUTCMonth() + interval);
    } else {
      next.setUTCFullYear(next.getUTCFullYear() + interval);
    }
    cursor = next;
  }

  return slots;
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatIcsDateUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '20260101T000000Z';
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildICalendarIcs(
  events: Array<{
    activityId: number;
    summary: string;
    description?: string | null;
    location?: string | null;
    startDatetime: string;
    endDatetime: string;
  }>
): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SITTO ERP//CRM Calendar//ES',
    'CALSCALE:GREGORIAN',
  ];

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:sitto-crm-act-${ev.activityId}@erp.sitto.local`);
    lines.push(`DTSTAMP:${formatIcsDateUtc(new Date().toISOString())}`);
    lines.push(`DTSTART:${formatIcsDateUtc(ev.startDatetime)}`);
    lines.push(`DTEND:${formatIcsDateUtc(ev.endDatetime)}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.summary)}`);
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    }
    if (ev.location) {
      lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
