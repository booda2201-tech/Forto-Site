import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { whatsappLink } from '../../../core/site.config';
import { PassStateService } from '../pass-state.service';
import { FOUNDERS_LIMIT, monthlyPrice, money } from '../pass.data';
import { RevealDirective } from '../reveal.directive';

/** The one membership on offer, with the way in that fits the visitor (sign up, or apply when signed in). */
@Component({
  selector: 'app-pass-plan',
  standalone: true,
  imports: [RevealDirective],
  templateUrl: './pass-plan.component.html',
  styleUrl: './pass-plan.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassPlanComponent {
  protected readonly state = inject(PassStateService);
  protected readonly limit = FOUNDERS_LIMIT;
  protected readonly money = money;
  protected readonly monthlyPrice = monthlyPrice;

  protected readonly whatsapp = whatsappLink('مرحباً فورتو، عايز أعرف تفاصيل اشتراك Forto Pass وسعره.');

  /** "Forto Pass" is set in the Latin display face; Arabic plan names keep the Arabic one. */
  protected isLatin(text: string): boolean {
    return /^[\x20-\x7E]+$/.test(text);
  }
}
