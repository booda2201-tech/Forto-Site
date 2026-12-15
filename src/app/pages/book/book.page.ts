import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AnalyticsService } from '../../core/analytics.service';
import { AuthService } from '../../core/api/auth.service';
import {
  ApiBranch,
  ApiCenter,
  ApiService,
  ApiVehicle,
  AvailabilityDay,
  AvailabilitySlot,
  VehicleType,
} from '../../core/api/forto-api.models';
import { FortoApi, apiErrorMessage } from '../../core/api/forto-api.service';
import { DEPARTMENTS, Department } from '../../core/departments';
import { injectIsBrowser } from '../../core/platform';
import { SITE, whatsappLink } from '../../core/site.config';

/** A center as the booking page shows it: with the department it belongs to on this site. */
interface CenterView extends ApiCenter {
  branchName: string;
  dept: Department | null;
}

interface DayChip {
  iso: string;
  /** English day name, as the backend writes it in `workingHours`. */
  name: string;
  weekday: string;
  day: string;
  month: string;
}

interface Confirmation {
  id: string | null;
  center: string;
  services: string[];
  date: string;
  time: string | null;
  vehicle: string;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HORIZON = 14;

/** The backend names its centers in Arabic; the department of the site is matched by those words. */
function departmentOf(centerName: string): Department | null {
  const slug = /غسيل|تلميع/.test(centerName)
    ? 'car-care'
    : /صيانة|ميكانيك/.test(centerName)
      ? 'service'
      : /حماية|سمكرة|سيراميك/.test(centerName)
        ? 'protection'
        : null;
  return DEPARTMENTS.find((d) => d.slug === slug) ?? null;
}

/** Digits typed on an Arabic keyboard (٠١٢…) turned into 0123…, so phone numbers always validate. */
function latinDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

@Component({
  selector: 'app-book-page',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './book.page.html',
  styleUrl: './book.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class BookPage implements OnInit {
  private readonly api = inject(FortoApi);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly analytics = inject(AnalyticsService);
  private readonly isBrowser = injectIsBrowser();
  protected readonly auth = inject(AuthService);

  protected readonly whatsapp = whatsappLink();
  protected readonly phone = SITE.phoneDisplay;
  protected readonly phoneHref = SITE.phoneHref;

  protected readonly steps = ['الخدمة', 'الموعد', 'بياناتك', 'تأكيد'] as const;
  protected readonly step = signal(0);

  // Data from the backend --------------------------------------------------------------------
  protected readonly branches = signal<ApiBranch[] | null>(null);
  protected readonly loadFailed = signal(false);
  protected readonly vehicleTypes = signal<VehicleType[]>([]);

  protected readonly centers = computed<CenterView[]>(() =>
    (this.branches() ?? [])
      .filter((b) => b.isActive)
      .flatMap((b) =>
        b.centers
          .filter((c) => c.isActive)
          .map((c) => ({
            ...c,
            services: c.services.filter((s) => s.isActive),
            branchName: b.name,
            dept: departmentOf(c.name),
          })),
      )
      // Same order as the rest of the site (car care, service, protection), not the backend's.
      .sort((a, b) => this.rank(a) - this.rank(b)),
  );
  protected readonly manyBranches = computed(() => new Set(this.centers().map((c) => c.branchId)).size > 1);

  // 1 - service ------------------------------------------------------------------------------
  protected readonly centerId = signal<number | null>(null);
  protected readonly center = computed(() => this.centers().find((c) => c.id === this.centerId()) ?? null);
  protected readonly serviceIds = signal<number[]>([]);
  protected readonly chosenServices = computed<ApiService[]>(() =>
    (this.center()?.services ?? []).filter((s) => this.serviceIds().includes(s.id)),
  );
  protected readonly totalPrice = computed(() =>
    this.chosenServices().reduce((sum, s) => sum + (s.price ?? 0), 0),
  );
  protected readonly unpricedCount = computed(() => this.chosenServices().filter((s) => s.price == null).length);
  protected readonly totalMinutes = computed(() =>
    this.chosenServices().reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0),
  );

  // 2 - time ---------------------------------------------------------------------------------
  protected readonly days = computed<DayChip[]>(() => this.buildDays());
  protected readonly date = signal<string | null>(null);
  protected readonly time = signal<string | null>(null);
  protected readonly slots = signal<AvailabilitySlot[]>([]);
  protected readonly dayAvailability = signal<AvailabilityDay[]>([]);
  protected readonly timesLoading = signal(false);
  protected readonly timesError = signal<string | null>(null);
  protected readonly byDay = computed(() => this.center()?.bookingMode === 'Day');
  private timesRequest = 0;

  // 3 - account + car ------------------------------------------------------------------------
  protected readonly authMode = signal<'login' | 'register'>('login');
  protected readonly authBusy = signal(false);
  protected readonly authError = signal<string | null>(null);
  protected readonly vehicles = signal<ApiVehicle[]>([]);
  protected readonly vehiclesLoading = signal(false);
  protected readonly vehicleId = signal<number | null>(null);
  protected readonly addingVehicle = signal(false);
  protected readonly vehicleBusy = signal(false);
  protected readonly vehicleError = signal<string | null>(null);

  protected readonly loginForm = this.fb.nonNullable.group({
    identifier: ['', [Validators.required]],
    password: ['', [Validators.required]],
  });
  protected readonly registerForm = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(3)]],
    phone: ['', [Validators.required, (c: AbstractControl) => (/^\+?\d{10,14}$/.test(latinDigits(String(c.value ?? '').trim())) || !c.value ? null : { phone: true })]],
    gender: ['Male' as 'Male' | 'Female', [Validators.required]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });
  protected readonly vehicleForm = this.fb.nonNullable.group({
    brandModel: ['', [Validators.required]],
    manufactureYear: [''],
    plateNumber: [''],
    color: [''],
    vehicleTypeId: [''],
  });

  // 4 - confirm ------------------------------------------------------------------------------
  protected readonly submitting = signal(false);
  protected readonly submitError = signal<string | null>(null);
  protected readonly done = signal<Confirmation | null>(null);

  protected readonly vehicle = computed(() => this.vehicles().find((v) => v.id === this.vehicleId()) ?? null);

  protected readonly canContinue = computed(() => {
    switch (this.step()) {
      case 0:
        return !!this.center() && this.serviceIds().length > 0;
      case 1:
        return !!this.date() && (this.byDay() || !!this.time());
      case 2:
        return this.auth.signedIn() && !!this.vehicle();
      default:
        return true;
    }
  });

  constructor() {
    // Once there is a signed-in visitor (now, or after logging in) fetch their cars.
    effect(() => {
      const signedIn = this.auth.signedIn();
      untracked(() => {
        if (signedIn) this.loadVehicles();
        else {
          this.vehicles.set([]);
          this.vehicleId.set(null);
        }
      });
    });
  }

  ngOnInit(): void {
    if (!this.isBrowser) return;

    this.api
      .branches()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (b) => {
          this.branches.set(b);
          const wanted = this.route.snapshot.queryParamMap.get('dept');
          const match = this.centers().find((c) => c.dept?.slug === wanted);
          if (match) this.pickCenter(match.id);
          else if (this.centers().length === 1) this.pickCenter(this.centers()[0]!.id);
          if (!this.centers().length) this.loadFailed.set(true);
        },
        error: () => this.loadFailed.set(true),
      });

    this.api
      .vehicleTypes()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (t) => this.vehicleTypes.set(t), error: () => undefined });
  }

  private rank(c: CenterView): number {
    const i = c.dept ? DEPARTMENTS.indexOf(c.dept) : DEPARTMENTS.length;
    return i * 1000 + c.id;
  }

  // Steps ------------------------------------------------------------------------------------

  protected next(): void {
    if (!this.canContinue()) return;
    const to = this.step() + 1;
    this.goTo(to);
  }

  protected back(): void {
    this.goTo(this.step() - 1);
  }

  protected goTo(to: number): void {
    if (to < 0 || to > 3 || to > this.step() + 1) return;
    this.step.set(to);
    if (to === 1) this.prepareTimes();
    if (this.isBrowser) {
      document.getElementById('book-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // 1 - service ------------------------------------------------------------------------------

  protected pickCenter(id: number): void {
    if (this.centerId() === id) return;
    this.centerId.set(id);
    this.serviceIds.set([]);
    this.resetTimes();
  }

  protected toggleService(id: number): void {
    this.serviceIds.update((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    // The length of the visit depends on the services, so the times offered change with them.
    this.resetTimes();
  }

  // 2 - time ---------------------------------------------------------------------------------

  private resetTimes(): void {
    this.timesRequest++;
    this.date.set(null);
    this.time.set(null);
    this.slots.set([]);
    this.dayAvailability.set([]);
    this.timesError.set(null);
    this.timesLoading.set(false);
  }

  private prepareTimes(): void {
    const center = this.center();
    if (!center) return;
    if (center.bookingMode === 'Day') {
      this.loadDays(center);
    } else if (!this.date()) {
      const first = this.days().find((d) => !this.isClosed(d));
      if (first) this.pickDate(first.iso);
    } else {
      this.loadSlots(center, this.date()!);
    }
  }

  protected isClosed(day: DayChip): boolean {
    const hours = this.center()?.workingHours.find((h) => h.dayOfWeek === day.name);
    return !hours || hours.isClosed;
  }

  protected dayState(day: DayChip): { open: boolean; full: boolean } {
    if (this.byDay()) {
      const a = this.dayAvailability().find((d) => d.date === day.iso);
      return { open: !!a?.isOpen, full: !!a?.isOpen && a.remainingCars <= 0 };
    }
    return { open: !this.isClosed(day), full: false };
  }

  protected pickDate(iso: string): void {
    const center = this.center();
    if (!center) return;
    this.date.set(iso);
    this.time.set(null);
    if (center.bookingMode === 'TimeSlot') this.loadSlots(center, iso);
  }

  protected pickTime(start: string): void {
    this.time.set(start);
  }

  private loadSlots(center: ApiCenter, iso: string): void {
    const request = ++this.timesRequest;
    this.timesLoading.set(true);
    this.timesError.set(null);
    this.slots.set([]);
    this.api
      .availability(center.id, { date: iso, serviceIds: this.serviceIds() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (a) => {
          if (request !== this.timesRequest) return;
          this.slots.set(a.slots);
          this.timesLoading.set(false);
          if (!a.slots.some((s) => s.remainingCars > 0)) {
            this.analytics.trackNoAvailability({ service: center.name, date: iso });
          }
        },
        error: (e) => {
          if (request !== this.timesRequest) return;
          this.timesError.set(apiErrorMessage(e, 'مقدرناش نجيب المواعيد. جرّب تاني.'));
          this.timesLoading.set(false);
        },
      });
  }

  private loadDays(center: ApiCenter): void {
    const request = ++this.timesRequest;
    const all = this.days();
    this.timesLoading.set(true);
    this.timesError.set(null);
    this.api
      .availability(center.id, { from: all[0]!.iso, to: all[all.length - 1]!.iso, serviceIds: this.serviceIds() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (a) => {
          if (request !== this.timesRequest) return;
          this.dayAvailability.set(a.days);
          this.timesLoading.set(false);
          const stillOk = a.days.some((d) => d.date === this.date() && d.isOpen && d.remainingCars > 0);
          if (!stillOk) this.date.set(null);
          if (!a.days.some((d) => d.isOpen && d.remainingCars > 0)) {
            this.analytics.trackNoAvailability({ service: center.name });
          }
        },
        error: (e) => {
          if (request !== this.timesRequest) return;
          this.timesError.set(apiErrorMessage(e, 'مقدرناش نجيب المواعيد. جرّب تاني.'));
          this.timesLoading.set(false);
        },
      });
  }

  protected retryTimes(): void {
    this.prepareTimes();
  }

  // 3 - account + car ------------------------------------------------------------------------

  protected setAuthMode(mode: 'login' | 'register'): void {
    this.authMode.set(mode);
    this.authError.set(null);
  }

  protected submitLogin(): void {
    const form = this.loginForm;
    if (form.invalid) {
      form.markAllAsTouched();
      return;
    }
    const { identifier, password } = form.getRawValue();
    this.authBusy.set(true);
    this.authError.set(null);
    this.auth
      .login(latinDigits(identifier.trim()), password)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.authBusy.set(false),
        error: (e) => {
          this.authBusy.set(false);
          this.authError.set(apiErrorMessage(e, 'مقدرناش نسجّل دخولك. جرّب تاني.'));
          this.analytics.trackFormError('booking_login', 'credentials', 'rejected');
        },
      });
  }

  protected submitRegister(): void {
    const form = this.registerForm;
    if (form.invalid) {
      form.markAllAsTouched();
      return;
    }
    const v = form.getRawValue();
    this.authBusy.set(true);
    this.authError.set(null);
    this.auth
      .register({ ...v, fullName: v.fullName.trim(), email: v.email.trim(), phone: latinDigits(v.phone.trim()) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.authBusy.set(false),
        error: (e) => {
          this.authBusy.set(false);
          this.authError.set(apiErrorMessage(e, 'مقدرناش نعمل الحساب. جرّب تاني.'));
          this.analytics.trackFormError('booking_register', 'form', 'rejected');
        },
      });
  }

  protected logout(): void {
    this.auth.logout();
    this.authError.set(null);
  }

  private loadVehicles(): void {
    if (!this.isBrowser) return;
    this.vehiclesLoading.set(true);
    this.api
      .vehicles()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          const active = list.filter((v) => v.isActive !== false);
          this.vehicles.set(active);
          this.vehiclesLoading.set(false);
          if (active.length === 1) this.vehicleId.set(active[0]!.id);
          this.addingVehicle.set(active.length === 0);
        },
        error: () => {
          this.vehiclesLoading.set(false);
          this.vehicleError.set('مقدرناش نجيب عربياتك. جرّب تاني.');
        },
      });
  }

  protected startAddingVehicle(): void {
    this.addingVehicle.set(true);
    this.vehicleError.set(null);
  }

  protected pickVehicle(id: number): void {
    this.vehicleId.set(id);
  }

  protected submitVehicle(): void {
    const form = this.vehicleForm;
    if (form.invalid) {
      form.markAllAsTouched();
      return;
    }
    const v = form.getRawValue();
    const year = Number(latinDigits(v.manufactureYear));
    this.vehicleBusy.set(true);
    this.vehicleError.set(null);
    this.api
      .addVehicle({
        brandModel: v.brandModel.trim(),
        manufactureYear: Number.isFinite(year) && year > 0 ? year : null,
        plateNumber: v.plateNumber.trim() || null,
        color: v.color.trim() || null,
        vehicleTypeId: v.vehicleTypeId ? Number(v.vehicleTypeId) : null,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.vehicleBusy.set(false);
          this.vehicles.update((list) => [...list, created]);
          this.vehicleId.set(created.id);
          this.addingVehicle.set(false);
          this.vehicleForm.reset({ brandModel: '', manufactureYear: '', plateNumber: '', color: '', vehicleTypeId: '' });
        },
        error: (e) => {
          this.vehicleBusy.set(false);
          this.vehicleError.set(apiErrorMessage(e, 'مقدرناش نضيف العربية. جرّب تاني.'));
        },
      });
  }

  // 4 - confirm ------------------------------------------------------------------------------

  protected confirm(): void {
    const center = this.center();
    const date = this.date();
    const vehicle = this.vehicle();
    if (!center || !date || !vehicle || this.submitting()) return;

    this.submitting.set(true);
    this.submitError.set(null);
    this.api
      .book({
        centerId: center.id,
        serviceIds: this.serviceIds(),
        date,
        startTime: this.byDay() ? null : this.time(),
        source: 'Website',
        vehicleId: vehicle.id,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.submitting.set(false);
          const id = created && (created['id'] ?? created['bookingId']);
          this.done.set({
            id: id != null ? String(id) : null,
            center: center.name,
            services: this.chosenServices().map((s) => s.name),
            date,
            time: this.byDay() ? null : this.time(),
            vehicle: vehicle.brandModel,
          });
          this.analytics.track('generate_lead', {
            method: 'online_booking',
            location: 'book_page',
            department: center.dept?.slug ?? 'other',
          });
          if (this.isBrowser) document.getElementById('book-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        error: (e) => {
          this.submitting.set(false);
          this.submitError.set(apiErrorMessage(e, 'الحجز ماتمّش. جرّب تاني أو كلمنا.'));
          // Somebody else may have taken that slot a moment ago: offer fresh times.
          this.prepareTimes();
        },
      });
  }

  protected again(): void {
    this.done.set(null);
    this.submitError.set(null);
    this.serviceIds.set([]);
    this.resetTimes();
    this.step.set(0);
  }

  // Formatting -------------------------------------------------------------------------------

  protected formatTime(hhmm: string): string {
    const [h = '0', m = '00'] = hhmm.split(':');
    const hour = Number(h);
    const suffix = hour < 12 ? 'ص' : 'م';
    return `${hour % 12 || 12}:${m} ${suffix}`;
  }

  protected formatDate(iso: string): string {
    return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${iso}T00:00:00Z`));
  }

  protected formatDuration(minutes: number): string {
    if (minutes < 60) return `${minutes} دقيقة`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? `${h} ساعة و${m} دقيقة` : h === 1 ? 'ساعة' : `${h} ساعات`;
  }

  /** The next two weeks, counted from today in Cairo (the centers' own time), not the visitor's. */
  private buildDays(): DayChip[] {
    if (!this.isBrowser) return [];
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
    const [y = 0, m = 1, d = 1] = today.split('-').map(Number);
    const weekday = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'short', timeZone: 'UTC' });
    const month = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'short', timeZone: 'UTC' });
    return Array.from({ length: HORIZON }, (_, i) => {
      const date = new Date(Date.UTC(y, m - 1, d + i));
      return {
        iso: date.toISOString().slice(0, 10),
        name: DAY_NAMES[date.getUTCDay()]!,
        weekday: i === 0 ? 'النهارده' : i === 1 ? 'بكرة' : weekday.format(date),
        day: String(date.getUTCDate()),
        month: month.format(date),
      };
    });
  }
}
