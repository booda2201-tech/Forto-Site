import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription, catchError, finalize, forkJoin, map, of, switchMap, tap, throwError } from 'rxjs';

import { LOYA_CONFIG, loyaEnabled } from '../../core/api/loya.config';
import { SmoothScrollService } from '../../core/smooth-scroll.service';
import { FortoPassApi, benefitsFromPlan, pickMembershipPlan } from './forto-pass-api.service';
import { FortoPassAuth } from './forto-pass-auth.service';
import { LoyaUser, MemberBenefit, MemberCard, MemberDetails, MemberSubscription, RegisterRequest, SubscriptionStatus } from './forto-pass.models';
import { isUnauthorized, loyaErrorMessage } from './loya-json';
import { CalcPrices, FALLBACK_PLAN, PassPlan, hasAnyPrice } from './pass.data';

/** loading: not answered yet (also the prerendered HTML) · ready: data shown · unavailable: none to show. */
export type LoadStatus = 'loading' | 'ready' | 'unavailable';

/**
 * What the page shows:
 * guest   — not signed in: hero, calculator, the plan, sign-in / subscription request.
 * apply   — signed in, no Forto subscription: the plan + "تقديم طلب الاشتراك الآن".
 * pending — a request waiting for Loya's admin.
 * member  — active / suspended / expired: the member dashboard.
 * loading / error — signed in, the account is still loading or failed to.
 */
export type PassView = 'guest' | 'loading' | 'error' | 'apply' | 'pending' | 'member';

export type AuthTab = 'login' | 'register';

/** Which subscription the page is about when the member has several: the first status here wins. */
const STATUS_PRIORITY: readonly SubscriptionStatus[] = ['active', 'suspended', 'pending', 'unknown', 'expired', 'terminated'];
const MEMBER_STATUSES: readonly SubscriptionStatus[] = ['active', 'suspended', 'expired', 'terminated'];

const UNAVAILABLE = 'حسابات الأعضاء مش متاحة دلوقتي. كلمنا على واتساب ونخلّصلك طلبك.';

/** State shared by the sections of the Forto Pass page (provided by the page itself). */
@Injectable()
export class PassStateService {
  private readonly scroller = inject(SmoothScrollService);
  private readonly api = inject(FortoPassApi);
  readonly auth = inject(FortoPassAuth);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  // The plan --------------------------------------------------------------------------------------

  /** Forto's membership: FALLBACK_PLAN in the prerendered HTML, Loya's plan once it answers. */
  readonly plan = signal<PassPlan>(FALLBACK_PLAN);
  readonly planStatus = signal<LoadStatus>('loading');
  /** All of Forto's plan ids in Loya, to tell Forto subscriptions from other merchants'. */
  private readonly fortoPlanIds = signal<ReadonlySet<number>>(new Set());

  /** Everyday service prices, from the Forto API only. */
  readonly prices = signal<CalcPrices | null>(null);
  readonly pricesStatus = signal<LoadStatus>('loading');

  /** The calculator needs the plan and the everyday prices. */
  readonly calcStatus = computed<LoadStatus>(() => {
    const plan = this.planStatus();
    const prices = this.pricesStatus();
    if (plan === 'unavailable' || prices === 'unavailable') return 'unavailable';
    return prices === 'ready' ? 'ready' : 'loading';
  });

  readonly topDiscount = computed(() => Math.max(0, ...this.plan().discounts.map((d) => d.value)));

  // The member ------------------------------------------------------------------------------------

  readonly authTab = signal<AuthTab>('register');
  readonly user = signal<LoyaUser | null>(null);
  private readonly accountStatus = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  readonly accountError = signal<string | null>(null);
  /** A background refresh of an account already on screen. */
  readonly refreshing = signal(false);
  /** Shown once on the sign-in form after the session ran out. */
  readonly sessionNotice = signal<string | null>(null);

  readonly subscription = signal<MemberSubscription | null>(null);
  private readonly cards = signal<readonly MemberCard[]>([]);
  readonly details = signal<MemberDetails | null>(null);
  readonly detailsStatus = signal<LoadStatus>('loading');
  readonly detailsError = signal<string | null>(null);
  /** The request just sent from this page, until /user-subscriptions/me lists it. */
  readonly sentRequest = signal<{ reference: string | null; at: string } | null>(null);
  /** The visitor's car, from the request form (Loya has no field for it); used in the WhatsApp note. */
  readonly car = signal<string>('');

  readonly applying = signal(false);
  readonly applyError = signal<string | null>(null);
  /** Tab 2 in flight: the token arrives before the request is sent, and the form must stay up till then. */
  private readonly registering = signal(false);

  readonly view = computed<PassView>(() => {
    if (!this.auth.signedIn() || this.registering()) return 'guest';
    const status = this.accountStatus();
    if (status === 'error') return 'error';
    if (status !== 'ready') return 'loading';
    const s = this.subscription();
    if (s && MEMBER_STATUSES.includes(s.status)) return 'member';
    if (s || this.sentRequest()) return 'pending';
    return 'apply';
  });

  readonly firstName = computed(() => (this.user()?.fullName || this.card()?.holderName || '').trim().split(/\s+/)[0] ?? '');

  /** The member's card for this subscription: from the details, else the matching one of their cards. */
  readonly card = computed<MemberCard | null>(() => {
    const fromDetails = this.details()?.card;
    if (fromDetails?.number || fromDetails?.qrValue || fromDetails?.qrImage) return fromDetails;
    const cards = this.cards();
    const sub = this.subscription();
    return (
      (sub?.id != null ? cards.find((c) => c.subscriptionId === sub.id) : undefined) ??
      cards.find((c) => c.merchantId === LOYA_CONFIG.fortoMerchantId) ??
      (cards.length === 1 && cards[0]!.subscriptionId == null ? cards[0]! : null)
    );
  });

  /** The subscription with whatever the details add (dates, days left). */
  readonly memberSubscription = computed<MemberSubscription | null>(() => {
    const base = this.subscription();
    const extra = this.details()?.subscription;
    if (!base || !extra) return base ?? extra ?? null;
    const merged = { ...base };
    for (const [k, v] of Object.entries(extra) as [keyof MemberSubscription, unknown][]) {
      if (v != null && !(k === 'status' && v === 'unknown')) (merged as Record<string, unknown>)[k] = v;
    }
    return merged;
  });

  /** Benefits with their balance from the details; the plan's own list (limits only) when it has none. */
  readonly benefits = computed<MemberBenefit[]>(() => {
    const fromDetails = this.details()?.benefits ?? [];
    if (fromDetails.length) return fromDetails;
    const plan = this.plan();
    const sub = this.subscription();
    return plan.id != null && (sub?.planId == null || sub.planId === plan.id) ? benefitsFromPlan(plan) : [];
  });

  private accountLoad?: Subscription;

  constructor() {
    // Signing out from anywhere (or a 401) clears the member's data.
    effect(() => {
      if (!this.auth.signedIn()) untracked(() => this.clearAccount());
    });
  }

  /** Browser only: the server renders the fallback plan and never calls the APIs. */
  load(): void {
    if (!this.isBrowser) return;
    this.loadPlan();
    this.loadPrices();
    if (this.auth.signedIn()) this.refreshAccount();
  }

  loadPlan(): void {
    if (!loyaEnabled()) {
      this.planStatus.set('unavailable');
      return;
    }
    this.planStatus.set('loading');
    this.api
      .getMerchantPlans()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (plans) => {
          this.fortoPlanIds.set(new Set(plans.map((p) => p.id).filter((id): id is number => id != null)));
          const plan = pickMembershipPlan(plans);
          if (plan) this.plan.set(plan);
          this.planStatus.set(plan ? 'ready' : 'unavailable');
        },
        error: () => this.planStatus.set('unavailable'),
      });
  }

  private loadPrices(): void {
    this.api
      .getServicePrices()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (prices) => {
          this.prices.set(prices);
          this.pricesStatus.set(hasAnyPrice(prices) ? 'ready' : 'unavailable');
        },
        error: () => this.pricesStatus.set('unavailable'),
      });
  }

  // Signing in / up -------------------------------------------------------------------------------

  login(emailOrPhone: string, password: string): Observable<void> {
    if (!loyaEnabled()) return throwError(() => new Error(UNAVAILABLE));
    return this.auth.login({ emailOrPhone, password }).pipe(
      tap(() => {
        this.sessionNotice.set(null);
        this.refreshAccount();
      }),
      map(() => undefined),
    );
  }

  /**
   * Tab 2: register (+ login when register gives no token), then send the subscription request.
   * Errors before the account exists come out of the Observable; a failed request after it does
   * not, it lands on the "apply" view with the server's message so the member can retry there.
   */
  register(request: Omit<RegisterRequest, 'role'>, car: string): Observable<{ requested: boolean }> {
    if (!loyaEnabled()) return throwError(() => new Error(UNAVAILABLE));
    this.car.set(car);
    this.registering.set(true);
    return this.auth.register(request).pipe(
      tap(() => this.sessionNotice.set(null)),
      switchMap(() => this.sendRequest()),
      tap((requested) => this.refreshAccount(requested)),
      map((requested) => ({ requested })),
      finalize(() => this.registering.set(false)),
    );
  }

  /** State 2's button. */
  applyNow(): void {
    if (this.applying()) return;
    this.sendRequest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((requested) => {
        if (requested) this.refreshAccount(true);
      });
  }

  /** POST subscribe/{planId}; true when Loya took it. Never errors: the message goes to `applyError`. */
  private sendRequest(): Observable<boolean> {
    const planId = this.plan().id;
    if (planId == null) {
      this.applyError.set('الباقة لسه بتتحمّل من السيستم. استنى ثواني وجرّب تاني.');
      return of(false);
    }
    this.applying.set(true);
    this.applyError.set(null);
    return this.api.subscribe(planId).pipe(
      tap((res) => this.sentRequest.set({ reference: res.reference, at: new Date().toISOString() })),
      map(() => true),
      catchError((err: unknown) => {
        if (isUnauthorized(err)) this.expireSession();
        else this.applyError.set(loyaErrorMessage(err, 'طلب الاشتراك ما اتبعتش. جرّب تاني.'));
        return of(false);
      }),
      finalize(() => this.applying.set(false)),
    );
  }

  logout(): void {
    this.auth.logout();
    this.authTab.set('login');
    this.scroller.scrollTo('#top');
  }

  // The member's data -----------------------------------------------------------------------------

  /** GET Auth/me + user-subscriptions/me + subscription-cards/me, then the details for a member. */
  refreshAccount(quiet = false): void {
    if (!this.auth.signedIn()) return;
    this.accountLoad?.unsubscribe();
    if (!quiet || this.accountStatus() !== 'ready') this.accountStatus.set('loading');
    this.accountError.set(null);
    this.refreshing.set(true);

    this.accountLoad = forkJoin({
      user: this.api.me().pipe(catchError((err: unknown) => (isUnauthorized(err) ? throwError(() => err) : of(null)))),
      subscriptions: this.api.mySubscriptions(),
      cards: this.api.myCards().pipe(catchError((err: unknown) => (isUnauthorized(err) ? throwError(() => err) : of([])))),
    })
      .pipe(
        finalize(() => this.refreshing.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ user, subscriptions, cards }) => {
          if (user) this.user.set(user);
          this.cards.set(cards);
          const sub = this.pickFortoSubscription(subscriptions);
          if (sub?.status !== this.subscription()?.status || sub?.id !== this.subscription()?.id) this.details.set(null);
          this.subscription.set(sub);
          if (sub) this.sentRequest.set(null);
          this.accountStatus.set('ready');
          if (sub && MEMBER_STATUSES.includes(sub.status) && sub.id != null) this.loadDetails(sub.id);
        },
        error: (err: unknown) => {
          if (isUnauthorized(err)) return this.expireSession();
          this.accountError.set(loyaErrorMessage(err, 'مش قادرين نحمّل بيانات حسابك دلوقتي.'));
          this.accountStatus.set('error');
        },
      });
  }

  loadDetails(id: number): void {
    this.detailsStatus.set('loading');
    this.detailsError.set(null);
    this.api
      .subscriptionDetails(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (details) => {
          this.details.set(details);
          this.detailsStatus.set('ready');
        },
        error: (err: unknown) => {
          if (isUnauthorized(err)) return this.expireSession();
          this.detailsError.set(loyaErrorMessage(err, 'مش قادرين نحمّل تفاصيل اشتراكك دلوقتي.'));
          this.detailsStatus.set('unavailable');
        },
      });
  }

  private pickFortoSubscription(all: MemberSubscription[]): MemberSubscription | null {
    const fortoId = LOYA_CONFIG.fortoMerchantId;
    const planIds = this.fortoPlanIds();
    const plan = this.plan().id;
    const forto = all.filter((s) => {
      if (s.status === 'cancelled') return false;
      if (s.merchantId != null) return s.merchantId === fortoId;
      if (s.planId != null && (planIds.size || plan != null)) return planIds.has(s.planId) || s.planId === plan;
      return true;
    });
    const rank = (s: MemberSubscription) => STATUS_PRIORITY.indexOf(s.status);
    const time = (s: MemberSubscription) => Date.parse(s.startDate ?? s.createdAt ?? '') || s.id || 0;
    return [...forto].sort((a, b) => rank(a) - rank(b) || time(b) - time(a))[0] ?? null;
  }

  private expireSession(): void {
    this.auth.logout();
    this.authTab.set('login');
    this.sessionNotice.set('انتهت الجلسة. سجّل دخولك تاني.');
  }

  private clearAccount(): void {
    this.accountLoad?.unsubscribe();
    this.refreshing.set(false);
    this.accountStatus.set('idle');
    this.accountError.set(null);
    this.user.set(null);
    this.subscription.set(null);
    this.cards.set([]);
    this.details.set(null);
    this.detailsStatus.set('loading');
    this.detailsError.set(null);
    this.sentRequest.set(null);
    this.applyError.set(null);
  }

  // Navigation ------------------------------------------------------------------------------------

  /** "اشترك الآن" / "دخول الأعضاء": open the right tab and glide to the form. */
  openAuth(tab: AuthTab): void {
    this.authTab.set(tab);
    this.goTo('join');
  }

  goTo(section: string): void {
    this.scroller.scrollTo(`#${section}`);
  }
}
