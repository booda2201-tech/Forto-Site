import { Directive, ElementRef, NgZone, OnDestroy, effect, inject, input, untracked } from '@angular/core';

import { injectIsBrowser } from '../../core/platform';
import { SmoothScrollService } from '../../core/smooth-scroll.service';
import { money } from './pass.data';

/** Writes a number into its element, rolling from the previous value to the new one. */
@Directive({ selector: '[fpCountUp]', standalone: true })
export class CountUpDirective implements OnDestroy {
  readonly value = input.required<number>({ alias: 'fpCountUp' });

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly isBrowser = injectIsBrowser();
  private readonly reducedMotion = inject(SmoothScrollService).reducedMotion;
  private shown: number | null = null;
  private frame = 0;

  constructor() {
    effect(() => {
      const to = this.value();
      untracked(() => this.roll(to));
    });
  }

  ngOnDestroy(): void {
    if (this.isBrowser) cancelAnimationFrame(this.frame);
  }

  private roll(to: number): void {
    const from = this.shown;
    if (!this.isBrowser || this.reducedMotion || from === null || from === to) {
      this.write(to);
      return;
    }
    cancelAnimationFrame(this.frame);
    const start = performance.now();
    const duration = 650;
    this.zone.runOutsideAngular(() => {
      const tick = (now: number): void => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        this.write(Math.round(from + (to - from) * eased));
        if (t < 1) this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    });
  }

  private write(value: number): void {
    this.shown = value;
    this.el.textContent = money(value);
  }
}
