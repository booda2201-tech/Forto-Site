import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, defer, forkJoin, map, of, switchMap, timeout } from 'rxjs';

import { ApiBranch } from '../../core/api/forto-api.models';
import { FortoApi } from '../../core/api/forto-api.service';
import { LOYA_CONFIG, loyaEnabled, loyaUrl } from '../../core/api/loya.config';
import { injectIsBrowser } from '../../core/platform';
import { FortoPassAuth } from './forto-pass-auth.service';
import {
  BenefitType,
  LoyaUser,
  MemberBenefit,
  MemberCard,
  MemberDetails,
  MemberSubscription,
  SubscriptionPlanBenefitDto,
  SubscriptionPlanDto,
  SubscriptionStatus,
  UsageLimitType,
  UsageRecord,
  UsageTone,
  benefitKind,
  usageLimit,
} from './forto-pass.models';
import { Json, asArray, bool, camelKeys, date, isObject, num, pick, str, unwrap } from './loya-json';
import { CalcPrices, PassPlan, PlanDiscount, PlanMath, ServicePrice, money } from './pass.data';

/*
 * Mapping Loya responses to the page's models.
 *
 * Loya's OpenAPI file has no response schemas, so each mapper below lists the field names it
 * tries, first match wins (paths like "plan.nameAr" reach into nested objects). Once a real JSON
 * sample arrives, put its field names first in the matching list; nothing else needs to change.
 */

// Plans -> what the page shows ---------------------------------------------------------------------

/** Which line of the savings calculator a benefit feeds, guessed from its name (first match wins). */
type Category = 'check' | 'body' | 'protection' | 'wash' | 'maintenance';

const CATEGORY_RULES: readonly { category: Category; pattern: RegExp }[] = [
  { category: 'check', pattern: /فحص|كشف|عفش|كمبيوتر|check|diagnos|inspect/i },
  { category: 'body', pattern: /سمكر|دهان|body|paint/i },
  { category: 'protection', pattern: /تلميع|حماي|نانو|سيراميك|بوليش|polish|protect|ceramic|ppf/i },
  { category: 'wash', pattern: /غسيل|غسل|غسلة|wash/i },
  { category: 'maintenance', pattern: /صيان|ميكانيك|زيت|maint|mechanic|service/i },
];

function categoryOf(b: SubscriptionPlanBenefitDto): Category | null {
  const text = [b.nameAr, b.nameEn, b.descriptionAr, b.descriptionEn].filter(Boolean).join(' ');
  return CATEGORY_RULES.find((r) => r.pattern.test(text))?.category ?? null;
}

function periodLabel(days: number): string {
  if (days >= 360 && days <= 370) return 'سنة';
  if (days >= 28 && days <= 31) return 'شهر';
  if (days >= 89 && days <= 92) return '3 شهور';
  if (days >= 180 && days <= 184) return '6 شهور';
  return `${days} يوم`;
}

export function times(n: number): string {
  if (n === 1) return 'مرة';
  if (n === 2) return 'مرتين';
  return n <= 10 ? `${n} مرات` : `${n} مرة`;
}

/** How many times a year a benefit can be used (Infinity when there is no limit). */
function perYear(b: SubscriptionPlanBenefitDto, durationDays: number): number {
  const limit = b.usageLimit ?? 0;
  switch (usageLimit(b.usageLimitType)?.period) {
    case 'unlimited':
      return Infinity;
    case 'day':
      return limit * 365;
    case 'week':
      return limit * 52;
    case 'month':
      return limit * 12;
    default:
      return limit * (365 / durationDays);
  }
}

function usageText(b: SubscriptionPlanBenefitDto): string {
  const usage = usageLimit(b.usageLimitType);
  if (usage?.period === 'unlimited') return usage.label;
  if (!b.usageLimit) return '';
  return `${times(b.usageLimit)} ${usage?.label ?? ''}`.trim();
}

function cardLabelOf(plan: SubscriptionPlanDto): string {
  const label = (plan.nameEn ?? '').replace(/forto|pass/gi, '').trim().toUpperCase();
  return label.length <= 14 ? label : '';
}

/** The plan's benefits list, or its single benefit (benefitNameAr x redemptionsPerPeriod) when there is none. */
function planBenefits(plan: SubscriptionPlanDto): SubscriptionPlanBenefitDto[] {
  const list = asArray<SubscriptionPlanBenefitDto>(plan.benefits);
  if (list.length || !(plan.benefitNameAr || plan.benefitNameEn)) return list;
  const uses = plan.redemptionsPerPeriod ?? 0;
  return [
    {
      nameAr: plan.benefitNameAr,
      nameEn: plan.benefitNameEn,
      descriptionAr: plan.benefitDescriptionAr,
      descriptionEn: plan.benefitDescriptionEn,
      benefitType: BenefitType.FreeService,
      usageLimitType: UsageLimitType.PerSubscription,
      usageLimit: uses > 0 ? uses : null,
    },
  ];
}

export function mapPlan(plan: SubscriptionPlanDto): PassPlan {
  const durationDays = plan.durationDays && plan.durationDays > 0 ? plan.durationDays : 365;
  const benefits = planBenefits(plan)
    .filter((b) => b.isActive !== false)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  const included: string[] = [];
  const discounts: PlanDiscount[] = [];
  const math: PlanMath = { washes: 0, checks: 0, extraWashOff: 0, maintenanceOff: 0, protectionOff: 0, bodyOff: 0 };

  for (const b of benefits) {
    const name = b.nameAr || b.nameEn || b.descriptionAr || '';
    if (!name) continue;
    const category = categoryOf(b);
    const pct = b.percentage ?? 0;
    const kind = pct > 0 ? 'percentage' : (b.fixedAmount ?? 0) > 0 ? 'fixed' : (benefitKind(b.benefitType) ?? 'free');

    if (kind === 'percentage') {
      discounts.push({ label: name, value: Math.round(pct) });
      const off = Math.min(1, pct / 100);
      if (category === 'wash') math.extraWashOff = Math.max(math.extraWashOff, off);
      if (category === 'maintenance') math.maintenanceOff = Math.max(math.maintenanceOff, off);
      if (category === 'protection') math.protectionOff = Math.max(math.protectionOff, off);
      if (category === 'body') math.bodyOff = Math.max(math.bodyOff, off);
    } else if (kind === 'fixed') {
      included.push(`${name} — خصم ${money(b.fixedAmount ?? 0)} ج.م`);
    } else {
      const usage = usageText(b);
      included.push(usage ? `${name} (${usage})` : name);
      const count = perYear(b, durationDays);
      if (category === 'wash') math.washes += Number.isFinite(count) ? Math.round(count) : 1000;
      if (category === 'check') math.checks += Number.isFinite(count) ? Math.round(count) : 1000;
    }
  }

  return {
    id: plan.id,
    name: plan.nameAr || plan.nameEn || `اشتراك ${plan.id}`,
    cardLabel: cardLabelOf(plan),
    tagline: plan.descriptionAr || plan.descriptionEn || `اشتراك لمدة ${periodLabel(durationDays)}`,
    price: plan.price ?? 0,
    durationDays,
    period: periodLabel(durationDays),
    included,
    discounts,
    math,
    benefits,
  };
}

/** The one membership the page offers: the annual plan, else Loya's first plan. */
export function pickMembershipPlan(plans: readonly PassPlan[]): PassPlan | null {
  const annual = plans.filter((p) => (p.durationDays >= 360 && p.durationDays <= 370) || /annual|year|سنو/i.test(p.name));
  return annual[0] ?? plans[0] ?? null;
}

/** The calculator's everyday prices from Forto's priced, active services (sorted by category). */
function toCalcPrices(branches: ApiBranch[]): CalcPrices {
  const found: Record<Category, ServicePrice[]> = { check: [], body: [], protection: [], wash: [], maintenance: [] };
  for (const branch of branches) {
    if (branch.isActive === false) continue;
    for (const center of branch.centers ?? []) {
      if (center.isActive === false) continue;
      for (const s of center.services ?? []) {
        if (s.isActive === false || s.price == null || s.price <= 0) continue;
        const category =
          CATEGORY_RULES.find((r) => r.pattern.test(s.name))?.category ??
          CATEGORY_RULES.find((r) => r.pattern.test(center.name))?.category;
        if (category) found[category].push({ name: s.name, price: Number(s.price) });
      }
    }
  }

  const priciest = (list: ServicePrice[]) => list.reduce<ServicePrice | null>((a, b) => (!a || b.price > a.price ? b : a), null);
  const fullWash = found.wash.filter((s) => /داخل/.test(s.name) && /خارج/.test(s.name));
  const maintenance = found.maintenance;
  return {
    wash: priciest(fullWash.length ? fullWash : found.wash),
    checkup: priciest(found.check),
    maintenance: maintenance.length
      ? { name: maintenance.map((s) => s.name).join('، '), price: Math.round(maintenance.reduce((sum, s) => sum + s.price, 0) / maintenance.length) }
      : null,
    protection: priciest(found.protection),
    bodywork: priciest(found.body),
  };
}

// The member: user ---------------------------------------------------------------------------------

export function mapUser(body: unknown): LoyaUser {
  const root = unwrap(body);
  const u = pick(root, 'user', 'profile', 'account');
  const o = isObject(u) ? u : root;
  return {
    id: str(o, 'id', 'userId', 'sub'),
    fullName: str(o, 'fullName', 'name', 'displayName', 'userName') ?? '',
    email: str(o, 'email', 'emailAddress'),
    phoneNumber: str(o, 'phoneNumber', 'phone', 'mobile'),
  };
}

// The member: subscriptions --------------------------------------------------------------------------

/** Numeric statuses, if Loya sends the enum as a number. Change here once the real values are known. */
const SUBSCRIPTION_STATUS_CODES: Record<number, SubscriptionStatus> = {
  1: 'pending',
  2: 'active',
  3: 'suspended',
  4: 'expired',
  5: 'terminated',
  6: 'cancelled',
};

/** Status names (English or Arabic) to the page's statuses, first match wins. */
const SUBSCRIPTION_STATUS_WORDS: readonly [RegExp, SubscriptionStatus][] = [
  [/pend|await|request|review|^new$|انتظار|مراجع|معلق/i, 'pending'],
  [/suspend|pause|hold|freez|موقوف|إيقاف/i, 'suspended'],
  [/inactive|expir|ended|finish|منتهي|انتهى/i, 'expired'],
  [/terminat|ملغ/i, 'terminated'],
  [/cancel|reject|declin|refus|مرفوض/i, 'cancelled'],
  [/active|confirm|نشط|فعال|مفعل/i, 'active'],
];

function mapStatus(o: unknown): { status: SubscriptionStatus; raw: string | null } {
  const v = pick(o, 'status', 'subscriptionStatus', 'statusName', 'state');
  if (typeof v === 'number') return { status: SUBSCRIPTION_STATUS_CODES[v] ?? 'unknown', raw: String(v) };
  if (typeof v === 'string') {
    if (/^\d+$/.test(v)) return { status: SUBSCRIPTION_STATUS_CODES[Number(v)] ?? 'unknown', raw: v };
    return { status: SUBSCRIPTION_STATUS_WORDS.find(([re]) => re.test(v))?.[1] ?? 'unknown', raw: v };
  }
  if (bool(o, 'isPending') === true) return { status: 'pending', raw: null };
  const end = date(o, 'endDate', 'endsAt', 'expiresAt', 'expiryDate');
  if (end && Date.parse(end) < Date.now()) return { status: 'expired', raw: null };
  if (bool(o, 'isActive') === true) return { status: 'active', raw: null };
  return { status: 'unknown', raw: null };
}

export function mapSubscription(raw: unknown): MemberSubscription {
  const o = camelKeys<Json>(raw);
  const { status, raw: statusRaw } = mapStatus(o);
  return {
    id: num(o, 'id', 'userSubscriptionId', 'subscriptionId'),
    reference: str(o, 'referenceNumber', 'reference', 'orderNumber', 'requestNumber', 'code'),
    planId: num(o, 'planId', 'subscriptionPlanId', 'plan.id', 'subscriptionPlan.id'),
    planName: str(o, 'planNameAr', 'planName', 'plan.nameAr', 'subscriptionPlan.nameAr', 'planNameEn', 'plan.nameEn', 'subscriptionPlan.nameEn', 'plan.name'),
    merchantId: num(o, 'merchantId', 'merchantProfileId', 'plan.merchantId', 'subscriptionPlan.merchantId', 'merchant.id'),
    status,
    statusRaw,
    createdAt: date(o, 'createdAt', 'requestedAt', 'subscribedAt', 'createdOn', 'createdDate'),
    startDate: date(o, 'startDate', 'startsAt', 'startAt', 'activatedAt', 'activationDate', 'confirmedAt', 'currentPeriodStart'),
    endDate: date(o, 'endDate', 'endsAt', 'endAt', 'expiresAt', 'expiryDate', 'expirationDate', 'currentPeriodEnd'),
    remainingDays: num(o, 'remainingDays', 'daysRemaining', 'daysLeft'),
    price: num(o, 'price', 'amount', 'paidAmount', 'plan.price', 'subscriptionPlan.price'),
  };
}

// The member: cards ---------------------------------------------------------------------------------

function looksLikeImage(value: string): boolean {
  return value.startsWith('data:image') || /^https?:\/\/\S+\.(png|svg|jpe?g|webp|gif)(\?|$)/i.test(value);
}

export function mapCard(raw: unknown): MemberCard {
  const o = camelKeys<Json>(raw);
  const number = str(o, 'cardNumber', 'number', 'code', 'cardCode', 'serialNumber');
  let qr = str(o, 'qrCode', 'qrValue', 'qrPayload', 'qrData', 'qrCodeValue');
  let image = str(o, 'qrImageUrl', 'qrCodeUrl', 'qrCodeImage', 'qrImage');
  if (qr && looksLikeImage(qr)) {
    image ??= qr;
    qr = null;
  }
  return {
    id: num(o, 'id', 'cardId'),
    number,
    qrValue: qr ?? (image ? null : number),
    qrImage: image,
    subscriptionId: num(o, 'userSubscriptionId', 'subscriptionId', 'userSubscription.id', 'subscription.id'),
    merchantId: num(o, 'merchantId', 'merchantProfileId', 'batch.merchantId', 'plan.merchantId', 'subscriptionPlan.merchantId'),
    holderName: str(o, 'holderName', 'fullName', 'customerName', 'userFullName', 'user.fullName'),
    status: str(o, 'status', 'cardStatus', 'statusName'),
  };
}

// The member: benefits and usage ---------------------------------------------------------------------

export function mapBenefit(raw: unknown, index: number): MemberBenefit {
  const o = camelKeys<Json>(raw);
  const percentage = num(o, 'percentage', 'discountPercentage', 'benefit.percentage', 'planBenefit.percentage');
  const fixedAmount = num(o, 'fixedAmount', 'discountAmount', 'benefit.fixedAmount', 'planBenefit.fixedAmount');
  const kind =
    benefitKind(pick(o, 'benefitType', 'type', 'benefit.benefitType', 'planBenefit.benefitType')) ??
    ((percentage ?? 0) > 0 ? 'percentage' : (fixedAmount ?? 0) > 0 ? 'fixed' : null);
  const usage = usageLimit(pick(o, 'usageLimitType', 'limitType', 'benefit.usageLimitType', 'planBenefit.usageLimitType'));
  const unlimited = bool(o, 'isUnlimited', 'unlimited') ?? usage?.period === 'unlimited';
  const limit = num(o, 'usageLimit', 'limit', 'totalAllowed', 'allowedQuantity', 'maxUses', 'totalQuantity', 'quantity', 'benefit.usageLimit', 'planBenefit.usageLimit');
  const used = num(o, 'usedCount', 'used', 'usedQuantity', 'usageCount', 'redeemedCount', 'timesUsed', 'consumed');
  const remaining = num(o, 'remaining', 'remainingCount', 'remainingQuantity', 'remainingUses', 'remainingUsage', 'availableQuantity', 'balance');

  return {
    key: str(o, 'periodBenefitId', 'id', 'benefitId') ?? `b${index}`,
    name:
      str(o, 'nameAr', 'benefitNameAr', 'benefit.nameAr', 'planBenefit.nameAr', 'name', 'benefitName', 'title', 'nameEn', 'benefit.nameEn', 'planBenefit.nameEn') ??
      'ميزة',
    description: str(o, 'descriptionAr', 'description', 'benefit.descriptionAr', 'planBenefit.descriptionAr'),
    kind,
    percentage,
    fixedAmount,
    unlimited,
    limit: unlimited ? null : limit,
    used,
    remaining: unlimited ? null : (remaining ?? (limit != null && used != null ? Math.max(0, limit - used) : null)),
    periodLabel: usage && usage.period !== 'unlimited' ? usage.label : null,
    available: bool(o, 'isAvailable', 'available', 'canRedeem', 'canUse', 'isRedeemable'),
    availabilityNote: str(o, 'availabilityMessage', 'availabilityStatus', 'availabilityReason', 'unavailableReason', 'statusMessage', 'reason'),
    nextAvailableAt: date(o, 'nextAvailableAt', 'availableFrom', 'nextResetAt', 'resetsAt', 'nextPeriodStart'),
    fromPlan: false,
  };
}

/** The plan's benefits as member benefits: limits only, for when the details carry none. */
export function benefitsFromPlan(plan: PassPlan): MemberBenefit[] {
  return plan.benefits.map((b, i) => {
    const usage = usageLimit(b.usageLimitType);
    const unlimited = usage?.period === 'unlimited';
    return {
      key: `p${b.id ?? i}`,
      name: b.nameAr || b.nameEn || 'ميزة',
      description: b.descriptionAr ?? null,
      kind: (b.percentage ?? 0) > 0 ? 'percentage' : (b.fixedAmount ?? 0) > 0 ? 'fixed' : benefitKind(b.benefitType),
      percentage: b.percentage ?? null,
      fixedAmount: b.fixedAmount ?? null,
      unlimited,
      limit: unlimited ? null : (b.usageLimit ?? null),
      used: null,
      remaining: null,
      periodLabel: usage && !unlimited ? usage.label : null,
      available: null,
      availabilityNote: null,
      nextAvailableAt: null,
      fromPlan: true,
    };
  });
}

/** Redemption statuses, first match wins. */
const USAGE_STATUS_WORDS: readonly [RegExp, UsageTone, string][] = [
  [/cancel|revers|void|refund|ملغ/i, 'cancelled', 'ملغية'],
  [/pend|await|انتظار/i, 'pending', 'قيد التأكيد'],
  [/confirm|complet|success|redeem|done|used|approved|تم|مؤكد/i, 'done', 'تمت'],
];

export function mapUsage(raw: unknown, index: number): UsageRecord {
  const o = camelKeys<Json>(raw);
  const statusValue = pick(o, 'status', 'state', 'redemptionStatus');
  const cancelled = bool(o, 'isCancelled', 'cancelled', 'isReversed') === true || !!date(o, 'cancelledAt');
  let tone: UsageTone = 'done';
  let statusLabel = 'تمت';
  if (cancelled) {
    tone = 'cancelled';
    statusLabel = 'ملغية';
  } else if (typeof statusValue === 'string' && statusValue && !/^\d+$/.test(statusValue)) {
    const match = USAGE_STATUS_WORDS.find(([re]) => re.test(statusValue));
    tone = match?.[1] ?? 'other';
    statusLabel = match?.[2] ?? statusValue;
  }

  return {
    key: str(o, 'id', 'redemptionId') ?? `u${index}`,
    benefitName:
      str(
        o,
        'benefitNameAr',
        'benefitName',
        'serviceName',
        'periodBenefit.nameAr',
        'periodBenefit.benefitNameAr',
        'benefit.nameAr',
        'planBenefit.nameAr',
        'nameAr',
        'name',
        'benefitNameEn',
        'benefit.nameEn',
        'title',
      ) ?? 'زيارة',
    kind: benefitKind(pick(o, 'benefitType', 'type', 'benefit.benefitType', 'periodBenefit.benefitType', 'planBenefit.benefitType')),
    branchName: str(o, 'branchNameAr', 'branchName', 'branch.nameAr', 'branch.name', 'branch.nameEn', 'branchNameEn'),
    date: date(o, 'redeemedAt', 'redeemedOn', 'usedAt', 'redemptionDate', 'visitDate', 'createdAt', 'createdOn', 'date', 'timestamp'),
    statusLabel,
    tone,
    quantity: num(o, 'quantity', 'usedQuantity', 'count'),
  };
}

const USAGE_LIST_KEYS = [
  'redemptions',
  'usageHistory',
  'history',
  'redemptionHistory',
  'visits',
  'usages',
  'transactions',
  'operations',
  'subscriptionRedemptions',
] as const;

/** A redemption list on this object, or one redemption object sent on its own. */
function usageList(source: unknown): unknown[] {
  const list = asArray(pick(source, ...USAGE_LIST_KEYS));
  if (list.length) return list;
  const one = pick(source, ...USAGE_LIST_KEYS);
  return isObject(one) && pick(one, 'redeemedAt', 'redeemedOn', 'id', 'branchId') !== undefined ? [one] : [];
}

/**
 * Redemptions may sit on the payload, inside its envelope (`data`), or on the nested subscription.
 * `unwrap` keeps only the first envelope, so the raw body is searched too.
 */
function usageFrom(body: unknown): unknown[] {
  const root = camelKeys<unknown>(body);
  const sources: unknown[] = [root, unwrap(body)];
  for (const source of [root, unwrap(body)]) {
    if (!isObject(source)) continue;
    for (const key of ['data', 'result', 'value', 'payload', 'subscription', 'userSubscription'] as const) {
      if (isObject(source[key])) sources.push(source[key]);
    }
  }
  for (const source of sources) {
    const list = usageList(source);
    if (list.length) return list;
  }
  return [];
}

export function mapDetails(body: unknown): MemberDetails {
  const root = unwrap(body);
  const subRaw = pick(root, 'subscription', 'userSubscription');
  const hasOwnSubscription = isObject(root) && pick(root, 'status', 'planId', 'startDate', 'endDate', 'subscriptionStatus') !== undefined;

  const cardRaw = pick(root, 'card', 'subscriptionCard');
  const cardNumber = str(root, 'cardNumber', 'cardCode');

  const usage = usageFrom(body)
    .map(mapUsage)
    .sort((a, b) => (b.date ? Date.parse(b.date) : 0) - (a.date ? Date.parse(a.date) : 0));

  return {
    subscription: isObject(subRaw) ? mapSubscription(subRaw) : hasOwnSubscription ? mapSubscription(root) : null,
    benefits: asArray(pick(root, 'benefits', 'periodBenefits', 'currentPeriodBenefits', 'subscriptionBenefits', 'planBenefits', 'currentPeriod.benefits')).map(mapBenefit),
    usage,
    card: isObject(cardRaw) ? mapCard(cardRaw) : cardNumber ? mapCard({ cardNumber, qrCode: pick(root, 'qrCode', 'qrValue') }) : null,
    totalUses: num(root, 'totalRedemptions', 'totalUses', 'redemptionsCount', 'usageCount', 'totalUsage'),
    totalVisits: num(root, 'totalVisits', 'visitsCount', 'visitCount'),
    lastVisitAt: date(root, 'lastVisitAt', 'lastRedemptionAt', 'lastUsedAt', 'lastVisit'),
  };
}

// Service ---------------------------------------------------------------------------------------------

export interface SubscribeResult {
  /** Order number to show the member: Loya's reference, else the subscription id. */
  reference: string | null;
  subscription: MemberSubscription | null;
}

/** Forto Pass on the Loya API: the merchant's plans, and everything the signed-in member sees. */
@Injectable({ providedIn: 'root' })
export class FortoPassApi {
  private readonly http = inject(HttpClient);
  private readonly forto = inject(FortoApi);
  private readonly auth = inject(FortoPassAuth);
  private readonly isBrowser = injectIsBrowser();

  /** Everyday service prices from the Forto API, for the savings calculator. */
  getServicePrices(): Observable<CalcPrices> {
    return this.forto.branches().pipe(timeout(LOYA_CONFIG.timeoutMs), map(toCalcPrices));
  }

  /** Forto's active plans, with their benefits. Empty when Loya is not set up (or on the server). */
  getMerchantPlans(): Observable<PassPlan[]> {
    if (!loyaEnabled() || !this.isBrowser) return of([]);
    return this.http.get<unknown>(loyaUrl(`subscription-plans/merchant/${LOYA_CONFIG.fortoMerchantId}`)).pipe(
      timeout(LOYA_CONFIG.timeoutMs),
      map((body) =>
        asArray<SubscriptionPlanDto>(unwrap(body)).filter((p) => p && p.id != null && p.isActive !== false && typeof p.price === 'number'),
      ),
      switchMap((plans) =>
        plans.length ? forkJoin(plans.map((p) => (asArray(p.benefits).length ? of(p) : this.withBenefits(p)))) : of([] as SubscriptionPlanDto[]),
      ),
      map((plans) =>
        [...plans]
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.price ?? 0) - (b.price ?? 0))
          .map(mapPlan),
      ),
    );
  }

  /** POST /api/user-subscriptions/subscribe/{planId}: a pending request Loya's admin confirms. */
  subscribe(planId: number): Observable<SubscribeResult> {
    return this.authed((headers) =>
      this.http.post<unknown>(loyaUrl(`user-subscriptions/subscribe/${planId}`), null, { headers }).pipe(
        map((body): SubscribeResult => {
          const value = unwrap(body);
          if (typeof value === 'number' || typeof value === 'string') return { reference: String(value) || null, subscription: null };
          if (!isObject(value)) return { reference: null, subscription: null };
          const subscription = mapSubscription(value);
          return { reference: subscription.reference ?? (subscription.id != null ? String(subscription.id) : null), subscription };
        }),
      ),
    );
  }

  me(): Observable<LoyaUser> {
    return this.authed((headers) => this.http.get<unknown>(loyaUrl('Auth/me'), { headers }).pipe(map(mapUser)));
  }

  mySubscriptions(): Observable<MemberSubscription[]> {
    return this.authed((headers) =>
      this.http.get<unknown>(loyaUrl('user-subscriptions/me'), { headers }).pipe(map((body) => asArray(unwrap(body)).map(mapSubscription))),
    );
  }

  myCards(): Observable<MemberCard[]> {
    return this.authed((headers) =>
      this.http.get<unknown>(loyaUrl('subscription-cards/me'), { headers }).pipe(map((body) => asArray(unwrap(body)).map(mapCard))),
    );
  }

  /** GET /api/user-subscriptions/me/{id}/details — subscription, benefits, card, and redemptions. */
  subscriptionDetails(id: number): Observable<MemberDetails> {
    return this.authed((headers) =>
      this.http.get<unknown>(loyaUrl(`user-subscriptions/me/${id}/details`), { headers }).pipe(map(mapDetails)),
    );
  }

  private authed<T>(call: (headers: HttpHeaders) => Observable<T>): Observable<T> {
    return defer(() => call(this.auth.headers())).pipe(timeout(LOYA_CONFIG.timeoutMs));
  }

  private withBenefits(plan: SubscriptionPlanDto): Observable<SubscriptionPlanDto> {
    return this.http.get<unknown>(loyaUrl(`subscription-plans/${plan.id}`)).pipe(
      timeout(LOYA_CONFIG.timeoutMs),
      map((body) => {
        const full = unwrap(body);
        const benefits = asArray<SubscriptionPlanBenefitDto>(isObject(full) ? pick(full, 'benefits', 'planBenefits') : null);
        return benefits.length ? { ...plan, benefits } : plan;
      }),
      catchError(() => of(plan)),
    );
  }
}
