'use client';

export const CRM_BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/45';

export const CRM_BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[38px] px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14]/60 text-[var(--studio-ink)] text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/40';

export const CRM_BTN_GHOST =
  'inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-2.5 py-1.5 rounded-[8px] text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] text-[12.5px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/40';

export const CRM_INPUT =
  'w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[16px] sm:text-[13px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14] focus-visible:ring-2 focus-visible:ring-[#6E8B14]/25';

export const CRM_LABEL =
  'block text-[12px] font-semibold text-[var(--studio-body)] mb-1';

export const CRM_CARD =
  'rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)]';

export function trafficLightBadgeClass(
  light: 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'CLOSED' | 'NONE'
): string {
  switch (light) {
    case 'OVERDUE':
      return 'bg-[#FEF3F2] dark:bg-rose-950/50 border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200';
    case 'TODAY':
      return 'bg-[#FFFAEB] dark:bg-amber-950/45 border-[#FEC84B]/70 dark:border-amber-500/40 text-[#B54708] dark:text-amber-200';
    case 'UPCOMING':
      return 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-body)]';
    case 'CLOSED':
      return 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 border-[#C5DE7A] dark:border-[#6E8B14]/45 text-[#243016] dark:text-[#CBE766]';
    default:
      return 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-muted)]';
  }
}
