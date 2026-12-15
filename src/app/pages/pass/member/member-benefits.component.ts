import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { times } from '../forto-pass-api.service';
import { MemberBenefit } from '../forto-pass.models';
import { PassStateService } from '../pass-state.service';
import { formatDate } from '../pass.data';
import { benefitValue, kindLabel } from './member-format';

/**
 * "مزايا باقتي": one card per benefit, by type and limit. View only: there is no way to redeem
 * from here, and the balance is Loya's own number (worked out only when Loya leaves it out).
 */
@Component({
  selector: 'app-member-benefits',
  standalone: true,
  templateUrl: './member-benefits.component.html',
  styleUrl: './member-benefits.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class MemberBenefitsComponent {
  protected readonly state = inject(PassStateService);

  protected readonly kindLabel = kindLabel;
  protected readonly benefitValue = benefitValue;
  protected readonly formatDate = formatDate;
  protected readonly times = times;

  /** Share of the allowance still left, 0-100; null when there is nothing to draw. */
  protected leftPercent(b: MemberBenefit): number | null {
    if (b.unlimited || b.remaining == null || !b.limit) return null;
    return Math.min(100, Math.max(0, (b.remaining / b.limit) * 100));
  }

  protected retry(): void {
    const id = this.state.subscription()?.id;
    if (id != null) this.state.loadDetails(id);
  }
}
