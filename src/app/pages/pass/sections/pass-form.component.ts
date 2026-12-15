import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';

import { AnalyticsService } from '../../../core/analytics.service';
import { LOYA_CONFIG } from '../../../core/api/loya.config';
import { PassLeadService, latinDigits, normalizeEgyptianMobile } from '../../../core/pass-lead.service';
import { injectIsBrowser } from '../../../core/platform';
import { loyaErrorMessage, loyaServerMessage } from '../loya-json';
import { PassCardComponent } from '../pass-card/pass-card.component';
import { AuthTab, ExistingAccountLoginError, PassStateService } from '../pass-state.service';
import { CAR_BRANDS, money } from '../pass.data';
import { RevealDirective } from '../reveal.directive';

function egyptianMobile(control: AbstractControl): ValidationErrors | null {
  const value = String(control.value ?? '').trim();
  return !value || normalizeEgyptianMobile(value) ? null : { mobile: true };
}

/** Arabic letter variants folded together so "اودي" finds "أودي". */
function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\s\-]/g, '');
}

/** Sign in, or sign up + send the subscription request (guests); the apply panel (signed in, no subscription). */
@Component({
  selector: 'app-pass-form',
  standalone: true,
  imports: [ReactiveFormsModule, PassCardComponent, RevealDirective],
  templateUrl: './pass-form.component.html',
  styleUrl: './pass-form.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassFormComponent {
  protected readonly state = inject(PassStateService);
  protected readonly plan = this.state.plan;
  private readonly leads = inject(PassLeadService);
  private readonly analytics = inject(AnalyticsService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = injectIsBrowser();

  protected readonly money = money;
  protected readonly tab = this.state.authTab;
  protected readonly showPassword = signal(false);

  protected readonly loginForm = this.fb.nonNullable.group({
    identifier: ['', [Validators.required, Validators.maxLength(120)]],
    password: ['', [Validators.required]],
  });

  protected readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(60)]],
    phone: ['', [Validators.required, egyptianMobile]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(120)]],
    password: ['', [Validators.required, Validators.minLength(6), Validators.maxLength(64)]],
    brand: ['', [Validators.maxLength(40)]],
    model: ['', [Validators.maxLength(60)]],
  });

  protected readonly loginSubmitted = signal(false);
  protected readonly submitted = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Register said the account exists: offer the sign-in tab with the same email. */
  protected readonly accountExists = signal(false);

  private readonly nameValue = toSignal(this.form.controls.name.valueChanges, { initialValue: '' });
  protected readonly holder = computed(() => {
    const typed = this.nameValue().trim();
    const name = typed || this.state.user()?.fullName || '';
    return name.split(/\s+/).slice(0, 2).join(' ');
  });

  // Brand combobox ------------------------------------------------------------------------------
  private readonly brandInput = viewChild<ElementRef<HTMLInputElement>>('brandInput');
  protected readonly brandOpen = signal(false);
  protected readonly brandActive = signal(0);
  private readonly brandQuery = toSignal(this.form.controls.brand.valueChanges, { initialValue: '' });
  protected readonly brandOptions = computed(() => {
    const q = fold(this.brandQuery().trim());
    if (!q) return CAR_BRANDS.slice(0, 12);
    return CAR_BRANDS.filter((b) => fold(b.name).includes(q) || fold(b.ar).includes(q)).slice(0, 8);
  });

  protected invalid(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || this.submitted());
  }

  protected loginInvalid(name: keyof typeof this.loginForm.controls): boolean {
    const c = this.loginForm.controls[name];
    return c.invalid && (c.touched || this.loginSubmitted());
  }

  // Tabs ----------------------------------------------------------------------------------------

  protected selectTab(tab: AuthTab): void {
    this.tab.set(tab);
    this.error.set(null);
    this.accountExists.set(false);
  }

  /** Arrow keys move between the two tabs (WAI-ARIA tabs pattern; RTL, so both arrows just toggle). */
  protected onTabKey(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next: AuthTab = this.tab() === 'login' ? 'register' : 'login';
    this.selectTab(next);
    if (this.isBrowser) document.getElementById(`pass-tab-${next}`)?.focus();
  }

  protected switchToLogin(): void {
    this.loginForm.controls.identifier.setValue(this.form.controls.email.value.trim());
    this.selectTab('login');
    if (this.isBrowser) requestAnimationFrame(() => document.getElementById('pass-login-password')?.focus());
  }

  // Brand combobox ------------------------------------------------------------------------------

  protected openBrands(): void {
    this.brandOpen.set(true);
    this.brandActive.set(0);
  }

  protected onBrandInput(): void {
    this.brandOpen.set(true);
    this.brandActive.set(0);
  }

  protected onBrandKey(event: KeyboardEvent): void {
    const count = this.brandOptions().length;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!this.brandOpen()) this.openBrands();
        else if (count) this.brandActive.update((i) => (i + 1) % count);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (count) this.brandActive.update((i) => (i - 1 + count) % count);
        break;
      case 'Enter':
        if (this.brandOpen() && count) {
          event.preventDefault();
          this.pickBrand(this.brandOptions()[this.brandActive()]!.name);
        }
        break;
      case 'Escape':
        this.brandOpen.set(false);
        break;
    }
  }

  protected closeBrands(): void {
    // Let a tap on an option land before the list goes away.
    setTimeout(() => this.brandOpen.set(false), 120);
  }

  protected pickBrand(name: string): void {
    this.form.controls.brand.setValue(name);
    this.form.controls.brand.markAsTouched();
    this.brandOpen.set(false);
    if (this.isBrowser) document.getElementById('pass-model')?.focus();
  }

  protected clearBrand(): void {
    this.form.controls.brand.setValue('');
    this.brandInput()?.nativeElement.focus();
    this.openBrands();
  }

  // Submit --------------------------------------------------------------------------------------

  protected submitLogin(): void {
    this.loginSubmitted.set(true);
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      const firstBad = (['identifier', 'password'] as const).find((k) => this.loginForm.controls[k].invalid);
      if (firstBad && this.isBrowser) document.getElementById(`pass-login-${firstBad}`)?.focus();
      return;
    }
    if (this.sending()) return;

    const v = this.loginForm.getRawValue();
    const raw = latinDigits(v.identifier.trim());
    const identifier = normalizeEgyptianMobile(raw) ?? raw;
    this.sending.set(true);
    this.error.set(null);
    this.state
      .login(identifier, v.password)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.sending.set(false);
          this.loginForm.reset();
          this.loginSubmitted.set(false);
          this.analytics.track('login', { method: 'loya', location: 'pass_page' });
          this.scrollToTop();
        },
        error: (err: unknown) => {
          this.sending.set(false);
          const wrongCredentials = err instanceof HttpErrorResponse && (err.status === 401 || err.status === 400) && !loyaServerMessage(err);
          this.error.set(
            wrongCredentials ? 'الإيميل أو رقم الموبايل أو كلمة المرور مش صح.' : loyaErrorMessage(err, 'مش قادرين نسجّل دخولك دلوقتي.'),
          );
        },
      });
  }

  protected submit(): void {
    this.submitted.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      const firstBad = Object.keys(this.form.controls).find((k) => this.form.get(k)?.invalid);
      if (firstBad) {
        this.analytics.trackFormError('forto_pass', firstBad, 'invalid');
        if (this.isBrowser) document.getElementById(`pass-${firstBad}`)?.focus();
      }
      return;
    }
    if (this.sending()) return;

    const v = this.form.getRawValue();
    const name = v.name.trim().replace(/\s+/g, ' ');
    const phone = normalizeEgyptianMobile(v.phone)!;
    const car = [v.brand.trim(), v.model.trim()].filter(Boolean).join(' ');
    this.sending.set(true);
    this.error.set(null);
    this.accountExists.set(false);

    const email = v.email.trim();
    const lead = {
      name,
      phone,
      carBrand: v.brand.trim(),
      carModel: v.model.trim(),
    };

    this.state
      .register({ fullName: name, phoneNumber: phone, email, password: v.password }, car)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ requested, existingAccount }) => this.finishRequest(requested, existingAccount, lead),
        error: (err: unknown) => {
          this.sending.set(false);
          const loginErr = err instanceof ExistingAccountLoginError ? err.reason : null;
          if (loginErr) {
            const wrongPassword =
              loginErr instanceof HttpErrorResponse && (loginErr.status === 401 || loginErr.status === 400) && !loyaServerMessage(loginErr);
            this.accountExists.set(true);
            this.error.set(
              wrongPassword
                ? 'رقم الموبايل مرتبط بحساب موجود، وكلمة المرور مش هي اللي الحساب متسجل بيها.'
                : loyaErrorMessage(loginErr, 'رقم الموبايل مرتبط بحساب موجود.'),
            );
            return;
          }
          const message = loyaErrorMessage(err, 'مش قادرين نعمل حسابك دلوقتي. جرّب تاني.');
          this.error.set(message);
          this.accountExists.set(
            (err instanceof HttpErrorResponse && err.status === 409) || /exist|already|taken|duplicate|مسجل|موجود|مستخدم|مرتبط/i.test(message),
          );
        },
      });
  }

  private finishRequest(
    requested: boolean,
    existingAccount: boolean,
    lead: { name: string; phone: string; carBrand: string; carModel: string },
  ): void {
    this.sending.set(false);
    const plan = this.plan();
    this.analytics.track(existingAccount ? 'login' : 'sign_up', { method: 'loya', location: 'pass_page' });
    if (requested) {
      this.analytics.track('generate_lead', { method: 'forto_pass_loya', location: 'pass_page', value: plan.price });
      const reference = this.state.sentRequest()?.reference ?? null;
      this.leads
        .submit(
          this.leads.build({
            ...lead,
            planName: plan.name,
            price: plan.price,
            period: plan.period,
            planId: LOYA_CONFIG.fortoPlanId,
            orderId: reference,
          }),
        )
        .subscribe();
    }
    this.form.reset();
    this.submitted.set(false);
    this.scrollToTop();
  }

  private scrollToTop(): void {
    if (this.isBrowser) requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }
}
