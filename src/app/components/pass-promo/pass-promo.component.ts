import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { AnalyticsService } from '../../core/analytics.service';
import { FORTO_PASS_URL, whatsappLink } from '../../core/site.config';
import { PassCardComponent } from '../pass-card/pass-card.component';

/** The founders' offer: the first cars to subscribe keep the founders' price. */
const FOUNDERS_LIMIT = 50;

interface Perk {
  icon: 'wash' | 'scan' | 'tag' | 'shield';
  title: string;
  text: string;
}

/**
 * Forto Pass on the site: the membership card, what it covers and a link to the Forto Pass site.
 * No price here: the price comes from the subscriptions system and is shown on the Forto Pass site.
 */
@Component({
  selector: 'app-pass-promo',
  standalone: true,
  imports: [PassCardComponent],
  templateUrl: './pass-promo.component.html',
  styleUrl: './pass-promo.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassPromoComponent {
  private readonly analytics = inject(AnalyticsService);

  protected readonly limit = FOUNDERS_LIMIT;
  protected readonly passUrl = FORTO_PASS_URL;
  protected readonly whatsappUrl = whatsappLink('أهلاً فورتو، عايز أعرف تفاصيل اشتراك Forto Pass السنوي.');

  protected readonly perks: readonly Perk[] = [
    { icon: 'wash', title: 'غسيل دوري طول السنة', text: 'غسيل داخلي وخارجي كل شهر من غير ما تفكر في التكلفة.' },
    { icon: 'scan', title: 'فحص كمبيوتر وكشف عفشة', text: 'نطمّنك على عربيتك قبل ما أي عطل يكبر.' },
    { icon: 'tag', title: 'خصومات حصرية', text: 'على الصيانة والميكانيكا والسمكرة والتلميع والحماية.' },
    { icon: 'shield', title: 'أولوية في المواعيد', text: 'كارت باسمك، وعربيتك ليها مكان في الزحمة.' },
  ];

  protected track(cta: 'details' | 'whatsapp'): void {
    this.analytics.track('select_promotion', { promotion_name: 'forto_pass', location: 'home_promo', cta });
  }
}
