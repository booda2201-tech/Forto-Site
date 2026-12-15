import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { PassCardComponent } from '../pass-card/pass-card.component';
import { PassStateService } from '../pass-state.service';
import { FOUNDERS_LIMIT } from '../pass.data';

@Component({
  selector: 'app-pass-hero',
  standalone: true,
  imports: [PassCardComponent],
  templateUrl: './pass-hero.component.html',
  styleUrl: './pass-hero.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassHeroComponent {
  protected readonly state = inject(PassStateService);
  protected readonly limit = FOUNDERS_LIMIT;

  protected readonly perks = computed(() => {
    const top = this.state.topDiscount();
    return [
      { icon: 'wash', label: 'غسيل دوري طول السنة' },
      { icon: 'scan', label: 'فحص كمبيوتر وكشف عفشة' },
      { icon: 'tag', label: top > 0 ? `خصومات لحد ${top}%` : 'خصومات حصرية' },
      { icon: 'shield', label: 'سمكرة ودهان وحماية' },
    ];
  });
}
