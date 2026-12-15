import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { PassStateService } from '../pass-state.service';
import { MemberBenefitsComponent } from './member-benefits.component';
import { MemberCardComponent } from './member-card.component';
import { MemberUsageComponent } from './member-usage.component';

/** State 4: the member dashboard (active, suspended or expired). View only. */
@Component({
  selector: 'app-pass-member',
  standalone: true,
  imports: [MemberCardComponent, MemberBenefitsComponent, MemberUsageComponent],
  templateUrl: './pass-member.component.html',
  styleUrl: './pass-member.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassMemberComponent {
  protected readonly state = inject(PassStateService);
  protected readonly status = computed(() => this.state.memberSubscription()?.status ?? 'unknown');
  protected readonly ended = computed(() => this.status() === 'expired' || this.status() === 'terminated');
}
