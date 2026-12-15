import { BENEFIT_KIND_LABEL, BenefitKind, MemberBenefit, SUBSCRIPTION_STATUS_LABEL, SubscriptionStatus } from '../forto-pass.models';
import { money } from '../pass.data';

const DAY = 86_400_000;

export type Tone = 'ok' | 'wait' | 'warn' | 'off';

export function statusTone(status: SubscriptionStatus): Tone {
  switch (status) {
    case 'active':
      return 'ok';
    case 'pending':
    case 'unknown':
      return 'wait';
    case 'suspended':
      return 'warn';
    default:
      return 'off';
  }
}

export function statusLabel(status: SubscriptionStatus, raw: string | null): string {
  return status === 'unknown' && raw ? raw : SUBSCRIPTION_STATUS_LABEL[status];
}

/** Days left (Loya's number when it sends one) and how much of the period is left, 0-100. */
export function periodLeft(start: string | null, end: string | null, fromLoya: number | null): { days: number | null; percent: number | null } {
  const endMs = end ? Date.parse(end) : NaN;
  const days = fromLoya ?? (Number.isNaN(endMs) ? null : Math.max(0, Math.ceil((endMs - Date.now()) / DAY)));
  const startMs = start ? Date.parse(start) : NaN;
  if (days == null || Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return { days, percent: null };
  const total = (endMs - startMs) / DAY;
  return { days, percent: Math.min(100, Math.max(0, (days / total) * 100)) };
}

/** The word after a count of days ("3 أيام", "265 يوم"). */
export function daysUnit(n: number): string {
  return n >= 3 && n <= 10 ? 'أيام' : 'يوم';
}

export function kindLabel(kind: BenefitKind | null): string {
  return kind ? BENEFIT_KIND_LABEL[kind] : 'ميزة';
}

/** The benefit's headline value: "15%", "100 ج.م", "مجاناً". */
export function benefitValue(b: MemberBenefit): string {
  if (b.kind === 'percentage' && b.percentage != null) return `${Math.round(b.percentage)}%`;
  if (b.kind === 'fixed' && b.fixedAmount != null) return `${money(b.fixedAmount)} ج.م`;
  if (b.kind === 'free') return 'مجاناً';
  return '';
}
