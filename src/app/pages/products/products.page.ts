import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';

import { AnalyticsService } from '../../core/analytics.service';
import { ApiProduct } from '../../core/api/forto-api.models';
import { BACKEND_ORIGIN, FortoApi, apiErrorMessage } from '../../core/api/forto-api.service';
import { injectIsBrowser } from '../../core/platform';
import { SITE, whatsappLink } from '../../core/site.config';

type Filter = 'all' | 'available';

@Component({
  selector: 'app-products-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './products.page.html',
  styleUrl: './products.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class ProductsPage implements OnInit {
  private readonly api = inject(FortoApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly analytics = inject(AnalyticsService);
  private readonly isBrowser = injectIsBrowser();

  protected readonly whatsapp = whatsappLink('مرحباً فورتو، عايز أسأل عن المنتجات.');
  protected readonly phone = SITE.phoneDisplay;
  protected readonly phoneHref = SITE.phoneHref;

  protected readonly products = signal<ApiProduct[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly filter = signal<Filter>('all');
  protected readonly query = signal('');
  /** Products whose image failed to load: they fall back to the placeholder. */
  private readonly brokenImages = signal<ReadonlySet<number>>(new Set());

  protected readonly availableCount = computed(() => (this.products() ?? []).filter((p) => p.isAvailable).length);

  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return (this.products() ?? [])
      .filter((p) => this.filter() === 'all' || p.isAvailable)
      .filter((p) => !q || `${p.name} ${p.description ?? ''}`.toLowerCase().includes(q))
      // Available products first, then the backend's own order.
      .sort((a, b) => Number(b.isAvailable) - Number(a.isAvailable));
  });

  ngOnInit(): void {
    if (this.isBrowser) this.load();
  }

  protected load(): void {
    this.products.set(null);
    this.loadError.set(null);
    this.api
      .products()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => this.products.set(list),
        error: (e) => this.loadError.set(apiErrorMessage(e, 'مقدرناش نجيب المنتجات. جرّب تاني.')),
      });
  }

  protected setQuery(value: string): void {
    this.query.set(value);
  }

  protected image(p: ApiProduct): string | null {
    const url = p.imageUrl?.trim();
    if (!url || this.brokenImages().has(p.id)) return null;
    if (/^(https?:)?\/\//.test(url) || url.startsWith('data:')) return url;
    return `${BACKEND_ORIGIN}/${url.replace(/^\/+/, '')}`;
  }

  protected imageFailed(id: number): void {
    this.brokenImages.update((set) => new Set(set).add(id));
  }

  protected orderLink(p: ApiProduct): string {
    const price = p.price != null ? ` (${this.formatPrice(p.price)})` : '';
    return whatsappLink(`مرحباً فورتو، عايز أطلب: ${p.name}${price}`);
  }

  protected askLink(p: ApiProduct): string {
    return whatsappLink(`مرحباً فورتو، ${p.name} هيتوفر امتى؟`);
  }

  protected trackOrder(p: ApiProduct): void {
    this.analytics.track('generate_lead', { method: 'whatsapp', location: 'products_page', product: p.name });
  }

  protected formatPrice(price: number): string {
    return `${new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 2 }).format(price)} ج.م`;
  }
}
