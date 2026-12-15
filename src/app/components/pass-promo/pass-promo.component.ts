import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AnalyticsService } from '../../core/analytics.service';
import { whatsappLink } from '../../core/site.config';
import { PassCardComponent } from '../../pages/pass/pass-card/pass-card.component';
import { FOUNDERS_LIMIT } from '../../pages/pass/pass.data';

interface Perk {
  icon: 'wash' | 'scan' | 'tag' | 'shield';
  title: string;
  text: string;
}

/**
 * Forto Pass on the site: the membership card, what it covers and a way to the /pass page.
 * No price here: the price comes from the subscriptions system and is shown on /pass only.
 */
@Component({
  selector: 'app-pass-promo',
  standalone: true,
  imports: [RouterLink, PassCardComponent],
  templateUrl: './pass-promo.component.html',
  styleUrl: './pass-promo.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassPromoComponent {
  private readonly analytics = inject(AnalyticsService);

  protected readonly limit = FOUNDERS_LIMIT;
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
