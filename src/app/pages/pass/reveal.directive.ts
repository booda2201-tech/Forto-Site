import { Directive, ElementRef, NgZone, OnDestroy, OnInit, inject } from '@angular/core';

import { injectIsBrowser } from '../../core/platform';

/**
 * Adds `is-in` once the element scrolls into view (CSS in pass-theme.scss does the motion).
 * Lighter than AOS for a page that is mostly read on phones, and it never hides content
 * before JavaScript runs: the hidden state only applies under `.fp-js`.
 */
@Directive({ selector: '[fpReveal]', standalone: true, host: { class: 'fp-reveal' } })
export class RevealDirective implements OnInit, OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly isBrowser = injectIsBrowser();
  private observer?: IntersectionObserver;

  ngOnInit(): void {
    if (!this.isBrowser || !('IntersectionObserver' in window)) {
      this.el.classList.add('is-in');
      return;
    }
    this.zone.runOutsideAngular(() => {
      this.observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return;
          this.el.classList.add('is-in');
          this.observer?.disconnect();
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
      );
      this.observer.observe(this.el);
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }
}
