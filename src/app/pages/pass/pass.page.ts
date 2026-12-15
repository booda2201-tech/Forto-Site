import { ChangeDetectionStrategy, Component, Injector, NgZone, OnDestroy, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';

import { injectIsBrowser } from '../../core/platform';
import { SITE } from '../../core/site.config';
import { PassMemberComponent } from './member/pass-member.component';
import { PassPendingComponent } from './member/pass-pending.component';
import { PassStateService } from './pass-state.service';
import { money } from './pass.data';
import { PassCalculatorComponent } from './sections/pass-calculator.component';
import { PassFormComponent } from './sections/pass-form.component';
import { PassHeaderComponent } from './sections/pass-header.component';
import { PassHeroComponent } from './sections/pass-hero.component';
import { PassHowComponent } from './sections/pass-how.component';
import { PassPlanComponent } from './sections/pass-plan.component';

/**
 * Forto Pass: the annual membership's landing page for ad traffic, and the member portal on the
 * Loya API. It stands alone: the site's navbar, footer and booking dock are hidden on this route
 * (see AppComponent). Which view it shows is PassStateService.view().
 */
@Component({
  selector: 'app-pass-page',
  standalone: true,
  imports: [
    PassHeaderComponent,
    PassHeroComponent,
    PassCalculatorComponent,
    PassPlanComponent,
    PassHowComponent,
    PassFormComponent,
    PassPendingComponent,
    PassMemberComponent,
  ],
  providers: [PassStateService],
  templateUrl: './pass.page.html',
  styleUrl: './pass.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassPage implements OnDestroy {
  protected readonly state = inject(PassStateService);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly isBrowser = injectIsBrowser();

  protected readonly money = money;
  protected readonly site = SITE;
  protected readonly year = new Date().getFullYear();
  /** Scroll reveals only hide content where a browser is there to show it again (not in the prerendered HTML). */
  protected readonly js = this.isBrowser;
  /** The mobile bar belongs to the offer (guests, and members-to-be applying). */
  protected readonly hasDock = computed(() => this.state.view() === 'guest' || this.state.view() === 'apply');
  /** Mobile bar: shown once the hero is gone, hidden again while the form is on screen. */
  protected readonly barVisible = signal(false);

  private observer?: IntersectionObserver;

  constructor() {
    // Starts at once in the browser; the server renders the fallback plan and never calls the APIs.
    this.state.load();

    // The hero and the form are swapped out with the view, so the bar watches the new ones.
    effect(() => {
      const dock = this.hasDock();
      untracked(() => {
        this.observer?.disconnect();
        this.barVisible.set(false);
        if (dock) afterNextRender(() => this.watchSections(), { injector: this.injector });
      });
    });
  }

  private watchSections(): void {
    if (!('IntersectionObserver' in window)) return;

    const hero = document.getElementById('top');
    const form = document.getElementById('join');
    if (!hero || !form) return;
    const onScreen = new Map<Element, boolean>([
      [hero, true],
      [form, false],
    ]);

    this.zone.runOutsideAngular(() => {
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) onScreen.set(e.target, e.isIntersecting);
          const next = !onScreen.get(hero) && !onScreen.get(form);
          if (next !== this.barVisible()) this.zone.run(() => this.barVisible.set(next));
        },
        { rootMargin: '0px 0px -15% 0px' },
      );
      this.observer.observe(hero);
      this.observer.observe(form);
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }
}
