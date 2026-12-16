// ============================================================================
// SITTO CONNECT — MOTOR EVOLUTIVO DE POPULARIDAD E INACTIVIDAD (SC-07 / SC-08)
// Funciones puras determinísticas para Fase 1 (MVP) y Fase 2 (Escala).
// ============================================================================

import type {
  ConnectListingKind,
  ConnectListingStatus,
  ConnectScoringConfigDto,
} from '@/modules/connect/connect-domain';

export const DEFAULT_CONNECT_SCORING_CONFIG: ConnectScoringConfigDto = {
  activePhase: 'PHASE_1_MVP',
  wVerified30d: 3,
  wVerified60d: 1,
  wExpired60d: 2,
  popularTopPct: 20,
  inactivityDaysP1: 60,
  consecutiveExpiredLimit: 3,
  phase2MinVerified: 3,
  phase2MinConfirmRate: 80,
  phase2LowVisRate: 50,
  phase2InactivityDays: 45,
  confirmWindowDays: 7,
  usdToPygRate: 7800,
  updatedAt: '',
};

export interface ListingScoringInput {
  listingId: string;
  listingKind: ConnectListingKind;
  category: string;
  status: ConnectListingStatus;
  verified30d: number;
  verified60d: number;
  expired60d: number;
  verifiedTotal: number;
  expiredTotal: number;
  consecutiveExpiredCount: number;
  last5Statuses: Array<'VERIFIED' | 'EXPIRED'>;
  lastVerifiedAt: Date | null;
  publishedAt: Date | null;
  createdAt: Date;
}

export interface ListingScoringEvaluation {
  listingId: string;
  scoreCurrent: number;
  isPopular: boolean;
  nextStatus: ConnectListingStatus;
}

export function computePhase1Score(
  metrics: { verified30d: number; verified60d: number; expired60d: number },
  config: Pick<
    ConnectScoringConfigDto,
    'wVerified30d' | 'wVerified60d' | 'wExpired60d'
  >
): number {
  const raw =
    metrics.verified30d * config.wVerified30d +
    metrics.verified60d * config.wVerified60d -
    metrics.expired60d * config.wExpired60d;
  return Math.round(raw * 100) / 100;
}

export function evaluateConnectListingBatch(
  inputs: ListingScoringInput[],
  config: ConnectScoringConfigDto,
  now: Date = new Date()
): ListingScoringEvaluation[] {
  const msPerDay = 86_400_000;
  const intermediate: Array<{
    input: ListingScoringInput;
    scoreCurrent: number;
    nextStatus: ConnectListingStatus;
    isPopular: boolean;
  }> = [];

  for (const input of inputs) {
    if (input.status !== 'PUBLISHED' && input.status !== 'LOW_VISIBILITY') {
      intermediate.push({
        input,
        scoreCurrent: 0,
        nextStatus: input.status,
        isPopular: false,
      });
      continue;
    }

    const anchor = input.lastVerifiedAt ?? input.publishedAt ?? input.createdAt;
    const inactiveDays = Math.max(
      0,
      (now.getTime() - anchor.getTime()) / msPerDay
    );

    if (config.activePhase === 'PHASE_2_SCALE') {
      const finalizedTotal = input.verifiedTotal + input.expiredTotal;
      const confirmRatePct =
        finalizedTotal > 0 ? (input.verifiedTotal / finalizedTotal) * 100 : 0;
      const last5Count = input.last5Statuses.length;
      const last5Verified = input.last5Statuses.filter(
        (s) => s === 'VERIFIED'
      ).length;
      const last5RatePct =
        last5Count > 0 ? (last5Verified / last5Count) * 100 : 100;

      const scoreCurrent = Math.round(confirmRatePct * 100) / 100;
      const penalized =
        (last5Count >= 5 && last5RatePct < config.phase2LowVisRate) ||
        inactiveDays >= config.phase2InactivityDays;

      let nextStatus: ConnectListingStatus = input.status;
      if (penalized) {
        nextStatus = 'LOW_VISIBILITY';
      } else if (input.status === 'LOW_VISIBILITY' && input.verifiedTotal > 0) {
        nextStatus = 'PUBLISHED';
      }

      const isPopular =
        nextStatus === 'PUBLISHED' &&
        input.verifiedTotal >= config.phase2MinVerified &&
        confirmRatePct >= config.phase2MinConfirmRate;

      intermediate.push({ input, scoreCurrent, nextStatus, isPopular });
      continue;
    }

    // PHASE_1_MVP
    const scoreCurrent = computePhase1Score(
      {
        verified30d: input.verified30d,
        verified60d: input.verified60d,
        expired60d: input.expired60d,
      },
      config
    );

    const penalized =
      input.consecutiveExpiredCount >= config.consecutiveExpiredLimit ||
      scoreCurrent < 0 ||
      (scoreCurrent <= 0 && inactiveDays >= config.inactivityDaysP1);

    let nextStatus: ConnectListingStatus = input.status;
    if (penalized) {
      nextStatus = 'LOW_VISIBILITY';
    } else if (input.status === 'LOW_VISIBILITY' && scoreCurrent > 0) {
      nextStatus = 'PUBLISHED';
    }

    intermediate.push({
      input,
      scoreCurrent,
      nextStatus,
      isPopular: false,
    });
  }

  if (config.activePhase === 'PHASE_1_MVP') {
    const groups = new Map<string, typeof intermediate>();
    for (const entry of intermediate) {
      if (entry.nextStatus === 'PUBLISHED' && entry.scoreCurrent > 0) {
        const key = `${entry.input.listingKind}::${entry.input.category
          .trim()
          .toLowerCase()}`;
        const list = groups.get(key) ?? [];
        list.push(entry);
        groups.set(key, list);
      }
    }

    const pct = Math.min(100, Math.max(1, config.popularTopPct));
    for (const group of Array.from(groups.values())) {
      group.sort((a, b) => {
        if (b.scoreCurrent !== a.scoreCurrent) {
          return b.scoreCurrent - a.scoreCurrent;
        }
        if (b.input.verified30d !== a.input.verified30d) {
          return b.input.verified30d - a.input.verified30d;
        }
        if (b.input.verified60d !== a.input.verified60d) {
          return b.input.verified60d - a.input.verified60d;
        }
        return a.input.listingId.localeCompare(b.input.listingId);
      });
      const popularLimit = Math.max(1, Math.ceil(group.length * (pct / 100)));
      for (let i = 0; i < popularLimit && i < group.length; i++) {
        group[i].isPopular = true;
      }
    }
  }

  return intermediate.map((entry) => ({
    listingId: entry.input.listingId,
    scoreCurrent: entry.scoreCurrent,
    isPopular: entry.isPopular,
    nextStatus: entry.nextStatus,
  }));
}
