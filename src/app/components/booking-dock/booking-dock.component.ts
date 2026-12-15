import {
  ChangeDetectionStrategy,
  Component,
  NgZone,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { RouterLink } from '@angular/router';

import { departmentBySlug } from '../../core/departments';
import { injectIsBrowser } from '../../core/platform';
import { PageStateService } from '../../core/page-state.service';
import { SITE, whatsappLink } from '../../core/site.config';

/**
 * A floating booking bar. Once the visitor has scrolled past the first screen it slides up
 * from the bottom edge with the three things they need: book on WhatsApp, call, find us.
 * It tucks away again when the contact section is on screen, since that already says it all.
 */
@Component({
  selector: 'app-booking-dock',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './booking-dock.component.html',
  styleUrl: './booking-dock.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dock-host' },
})
export class BookingDockComponent implements OnInit, OnDestroy {
  private readonly zone = inject(NgZone);
  private readonly pageState = inject(PageStateService);

  protected readonly visible = signal(false);

  /** The department of the page being read, if any: the booking message then names it. */
  private readonly dept = computed(() => departmentBySlug(this.pageState.path().replace(/^\//, '')));

  /** WhatsApp stays one tap away; the main button opens online booking. */
  protected readonly bookUrl = computed(() => this.dept()?.bookingUrl ?? whatsappLink());
  protected readonly bookQuery = computed(() => (this.dept() ? { dept: this.dept()!.slug } : null));
  protected readonly subtitle = computed(() => this.dept()?.title ?? 'أونلاين في دقيقة');

  /** The booking page is the booking: the bar has nothing to add there. */
  protected readonly shown = computed(() => this.visible() && this.pageState.path() !== '/book');

  protected readonly phoneHref = SITE.phoneHref;
  protected readonly mapsUrl = SITE.mapsUrl;

  /** Same query the centre section uses to decide whether it pins. */
  private pinnedLayout?: MediaQueryList;
  private readonly isBrowser = injectIsBrowser();

  private frame = 0;
  private readonly onScroll = (): void => {
    // Show/hide needs no frame-perfect timing, and each check measures the layout. Doing it at
    // most ~6 times a second keeps those reads out of the scrolling frames.
    if (this.frame) return;
    this.frame = window.setTimeout(() => {
      this.frame = 0;
      this.update();
    }, 160);
  };

  ngOnInit(): void {
    if (!this.isBrowser) return;
    this.pinnedLayout = window.matchMedia('(min-width: 1024px) and (prefers-reduced-motion: no-preference)');
    this.zone.runOutsideAngular(() => {
      window.addEventListener('scroll', this.onScroll, { passive: true });
      window.addEventListener('resize', this.onScroll, { passive: true });
    });
    this.onScroll();
  }

  ngOnDestroy(): void {
    if (!this.isBrowser) return;
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('resize', this.onScroll);
    clearTimeout(this.frame);
  }

  /**
   * The "see the station" section pins to the screen on desktop and its photo, counter and list
   * fill the bottom edge, exactly where the dock sits. Step aside while that section is on screen.
   */
  private overStage(vh: number): boolean {
    if (!this.pinnedLayout?.matches) return false;
    const stage = document.getElementById('center');
    if (!stage) return false;
    const r = stage.getBoundingClientRect();
    return r.top < vh * 0.5 && r.bottom > vh * 0.5;
  }

  private update(): void {
    const vh = window.innerHeight;
    const pastIntro = window.scrollY > vh * 0.7;
    const contact = document.getElementById('contact');
    const contactInView = !!contact && contact.getBoundingClientRect().top < vh - 80;
    const next = pastIntro && !contactInView && !this.overStage(vh);
    if (next !== this.visible()) this.zone.run(() => this.visible.set(next));
  }
}
