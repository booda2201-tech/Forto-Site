/**
 * Loya API shapes used by the Forto Pass page (see loya-bubble-forto.json and the older
 * loya-subscription.json). The OpenAPI files only document request bodies, so every response is
 * read by the mapper functions in forto-pass-api.service.ts into the view models below.
 */

/** `BenefitType` in the OpenAPI file (1, 2, 3). */
export enum BenefitType {
  Percentage = 1,
  FixedAmount = 2,
  FreeService = 3,
}

/** `UsageLimitType` in the OpenAPI file (1..5). */
export enum UsageLimitType {
  Unlimited = 1,
  PerSubscription = 2,
  PerDay = 3,
  PerWeek = 4,
  PerMonth = 5,
}

export type BenefitKind = 'percentage' | 'fixed' | 'free';
export type UsagePeriod = 'unlimited' | 'total' | 'day' | 'week' | 'month';

/**
 * What each BenefitType means on this page, by number or by name ("PercentageDiscount",
 * "FixedDiscount", "FreeQuantity"). If Loya differs, change it here. A benefit's own values win
 * anyway: one with a percentage is shown as a percentage discount.
 */
export const BENEFIT_TYPE_MAP: Record<number, BenefitKind> = {
  [BenefitType.Percentage]: 'percentage',
  [BenefitType.FixedAmount]: 'fixed',
  [BenefitType.FreeService]: 'free',
};

export const BENEFIT_KIND_LABEL: Record<BenefitKind, string> = {
  percentage: 'خصم بنسبة',
  fixed: 'خصم بمبلغ',
  free: 'خدمة مجانية',
};

/** What each UsageLimitType means, and how it is said in Arabic. Change it here if Loya differs. */
export const USAGE_LIMIT_MAP: Record<number, { period: UsagePeriod; label: string }> = {
  [UsageLimitType.Unlimited]: { period: 'unlimited', label: 'بدون حد' },
  [UsageLimitType.PerSubscription]: { period: 'total', label: 'طول مدة الاشتراك' },
  [UsageLimitType.PerDay]: { period: 'day', label: 'في اليوم' },
  [UsageLimitType.PerWeek]: { period: 'week', label: 'في الأسبوع' },
  [UsageLimitType.PerMonth]: { period: 'month', label: 'في الشهر' },
};

export function benefitKind(type: unknown): BenefitKind | null {
  if (typeof type === 'number') return BENEFIT_TYPE_MAP[type] ?? null;
  if (typeof type !== 'string' || !type) return null;
  if (/^\d+$/.test(type)) return BENEFIT_TYPE_MAP[Number(type)] ?? null;
  if (/percent/i.test(type)) return 'percentage';
  if (/fixed|amount/i.test(type)) return 'fixed';
  if (/free|quantity/i.test(type)) return 'free';
  return null;
}

export function usageLimit(type: unknown): { period: UsagePeriod; label: string } | null {
  if (typeof type === 'number') return USAGE_LIMIT_MAP[type] ?? null;
  if (typeof type !== 'string' || !type) return null;
  if (/^\d+$/.test(type)) return USAGE_LIMIT_MAP[Number(type)] ?? null;
  const name = type.toLowerCase();
  if (name.includes('unlimited')) return USAGE_LIMIT_MAP[UsageLimitType.Unlimited]!;
  if (name.includes('day')) return USAGE_LIMIT_MAP[UsageLimitType.PerDay]!;
  if (name.includes('week')) return USAGE_LIMIT_MAP[UsageLimitType.PerWeek]!;
  if (name.includes('month')) return USAGE_LIMIT_MAP[UsageLimitType.PerMonth]!;
  if (name.includes('subscription') || name.includes('total') || name.includes('period')) {
    return USAGE_LIMIT_MAP[UsageLimitType.PerSubscription]!;
  }
  return null;
}

// Plans ---------------------------------------------------------------------------------------------

export interface SubscriptionPlanBenefitDto {
  id?: number;
  nameAr?: string | null;
  nameEn?: string | null;
  descriptionAr?: string | null;
  descriptionEn?: string | null;
  benefitType?: BenefitType | number | string | null;
  percentage?: number | null;
  fixedAmount?: number | null;
  usageLimitType?: UsageLimitType | number | string | null;
  usageLimit?: number | null;
  sortOrder?: number | null;
  isActive?: boolean | null;
}

export interface SubscriptionPlanDto {
  id: number;
  nameAr?: string | null;
  nameEn?: string | null;
  descriptionAr?: string | null;
  descriptionEn?: string | null;
  /** The plan's single benefit in versions of the API without a `benefits` list. */
  benefitNameAr?: string | null;
  benefitNameEn?: string | null;
  benefitDescriptionAr?: string | null;
  benefitDescriptionEn?: string | null;
  price?: number | null;
  durationDays?: number | null;
  /** How many times that single benefit can be used during the plan's duration. */
  redemptionsPerPeriod?: number | null;
  cardCoverImageUrl?: string | null;
  primaryColor?: string | null;
  isActive?: boolean | null;
  sortOrder?: number | null;
  merchantId?: number | null;
  benefits?: SubscriptionPlanBenefitDto[] | null;
}

// Requests ------------------------------------------------------------------------------------------

export interface RegisterRequest {
  fullName: string;
  email: string;
  password: string;
  phoneNumber: string;
  role: string;
}

export interface LoginRequest {
  emailOrPhone: string;
  password: string;
}

// The member's side ---------------------------------------------------------------------------------

/** GET /api/Auth/me */
export interface LoyaUser {
  id: string | null;
  fullName: string;
  email: string | null;
  phoneNumber: string | null;
}

export type SubscriptionStatus = 'pending' | 'active' | 'suspended' | 'expired' | 'terminated' | 'cancelled' | 'unknown';

export const SUBSCRIPTION_STATUS_LABEL: Record<SubscriptionStatus, string> = {
  pending: 'في انتظار التفعيل',
  active: 'نشط',
  suspended: 'موقوف مؤقتاً',
  expired: 'منتهي',
  terminated: 'ملغي',
  cancelled: 'مرفوض',
  unknown: 'قيد المراجعة',
};

/** One of GET /api/user-subscriptions/me, or the subscription inside .../me/{id}/details. */
export interface MemberSubscription {
  id: number | null;
  /** Order / reference number to show the member (falls back to the id). */
  reference: string | null;
  planId: number | null;
  planName: string | null;
  merchantId: number | null;
  status: SubscriptionStatus;
  /** The status exactly as Loya sent it, for anything the mapper doesn't know yet. */
  statusRaw: string | null;
  createdAt: string | null;
  startDate: string | null;
  endDate: string | null;
  /** Days left, when Loya sends it. */
  remainingDays: number | null;
  price: number | null;
}

/** One of GET /api/subscription-cards/me (or the card inside the details). */
export interface MemberCard {
  id: number | null;
  number: string | null;
  /** The card's existing code, drawn as a QR; null when Loya sends none. */
  qrValue: string | null;
  /** A ready QR image, when Loya sends one instead of the code. */
  qrImage: string | null;
  subscriptionId: number | null;
  merchantId: number | null;
  holderName: string | null;
  status: string | null;
}

/** A benefit of the member's subscription, with what is left of it this period. */
export interface MemberBenefit {
  key: string;
  name: string;
  description: string | null;
  kind: BenefitKind | null;
  percentage: number | null;
  fixedAmount: number | null;
  unlimited: boolean;
  /** Uses allowed in the period; null when unknown. */
  limit: number | null;
  used: number | null;
  /** As Loya sends it; only worked out from limit - used when Loya leaves it out. */
  remaining: number | null;
  /** "في الشهر", "طول مدة الاشتراك", ... */
  periodLabel: string | null;
  /** From Loya; null when it says nothing. */
  available: boolean | null;
  /** Loya's own words about availability, or when it comes back. */
  availabilityNote: string | null;
  nextAvailableAt: string | null;
  /** Built from the plan because the details had no benefits: limits only, no balance. */
  fromPlan: boolean;
}

export type UsageTone = 'done' | 'pending' | 'cancelled' | 'other';

/** One redemption / visit in the member's history. */
export interface UsageRecord {
  key: string;
  benefitName: string;
  kind: BenefitKind | null;
  branchName: string | null;
  date: string | null;
  statusLabel: string;
  tone: UsageTone;
  quantity: number | null;
}

/** GET /api/user-subscriptions/me/{id}/details */
export interface MemberDetails {
  subscription: MemberSubscription | null;
  benefits: MemberBenefit[];
  usage: UsageRecord[];
  card: MemberCard | null;
  /** Totals when Loya sends them; otherwise the page counts the history. */
  totalUses: number | null;
  totalVisits: number | null;
  lastVisitAt: string | null;
}
