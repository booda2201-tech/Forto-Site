import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import { CountUpDirective } from '../count-up.directive';
import { PassStateService } from '../pass-state.service';
import { UsageInput, YearCost, money, yearCost } from '../pass.data';
import { RevealDirective } from '../reveal.directive';

/** "How much would I save?" A year of the visitor's own usage, paid as usual vs. with the pass. */
@Component({
  selector: 'app-pass-calculator',
  standalone: true,
  imports: [CountUpDirective, RevealDirective],
  templateUrl: './pass-calculator.component.html',
  styleUrl: './pass-calculator.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassCalculatorComponent {
  protected readonly state = inject(PassStateService);
  protected readonly money = money;

  protected readonly washMax = 8;
  protected readonly visitMax = 8;

  protected readonly washes = signal(2);
  protected readonly visits = signal(2);
  protected readonly protection = signal(false);
  protected readonly bodywork = signal(false);

  /** The plan (Loya, or the prerendered one until it answers) and everyday prices (Forto). */
  protected readonly data = computed(() => {
    const plan = this.state.plan();
    const prices = this.state.prices();
    return this.state.calcStatus() === 'ready' && prices ? { plan, prices } : null;
  });

  private readonly usage = computed<UsageInput>(() => ({
    washesPerMonth: this.washes(),
    visitsPerYear: this.visits(),
    protection: this.protection(),
    bodywork: this.bodywork(),
  }));

  protected readonly current = computed<YearCost>(() => {
    const d = this.data();
    return d ? yearCost(d.plan, d.prices, this.usage()) : { regular: 0, member: 0, savings: 0 };
  });

  protected readonly savings = computed(() => Math.max(0, this.current().savings));
  protected readonly percent = computed(() => {
    const c = this.current();
    return c.regular > 0 ? Math.max(0, Math.round((c.savings / c.regular) * 100)) : 0;
  });
  /** Width of the "with Forto Pass" bar next to the full "as usual" bar. */
  protected readonly memberBar = computed(() => {
    const c = this.current();
    return c.regular > 0 ? Math.min(100, Math.max(6, (c.member / c.regular) * 100)) : 100;
  });

  protected readonly washFill = computed(() => (this.washes() / this.washMax) * 100);

  /** What one visit is priced at, from the Forto services it stands for. */
  protected readonly visitHint = computed(() => {
    const p = this.data()?.prices;
    const parts = [
      p?.checkup && `${p.checkup.name} ${money(p.checkup.price)} ج.م`,
      p?.maintenance && `متوسط صيانة ${money(p.maintenance.price)} ج.م`,
    ].filter(Boolean);
    return `كل زيارة = ${parts.join(' + ')}`;
  });

  protected onWashes(event: Event): void {
    this.washes.set(Number((event.target as HTMLInputElement).value));
  }

  protected stepVisits(by: number): void {
    this.visits.update((v) => Math.min(this.visitMax, Math.max(0, v + by)));
  }

  protected washLabel(n: number): string {
    if (n === 0) return 'مش بغسل عندكم';
    if (n === 1) return 'مرة في الشهر';
    if (n === 2) return 'مرتين في الشهر';
    if (n === 4) return 'كل أسبوع';
    return `${n} مرات في الشهر`;
  }

  protected visitLabel(n: number): string {
    if (n === 0) return 'ولا زيارة';
    if (n === 1) return 'زيارة واحدة';
    if (n === 2) return 'زيارتين';
    return `${n} زيارات`;
  }
}
