import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { PassStateService } from '../pass-state.service';
import { formatDate } from '../pass.data';
import { kindLabel } from './member-format';

/** "سجل الاستهلاك والزيارات": quick totals and every redemption, newest first. */
@Component({
  selector: 'app-member-usage',
  standalone: true,
  templateUrl: './member-usage.component.html',
  styleUrl: './member-usage.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class MemberUsageComponent {
  protected readonly state = inject(PassStateService);
  protected readonly formatDate = formatDate;
  protected readonly kindLabel = kindLabel;

  protected readonly records = computed(() => this.state.details()?.usage ?? []);
  private readonly counted = computed(() => this.records().filter((r) => r.tone !== 'cancelled'));

  /** Loya's totals when it sends them; otherwise counted from the history. */
  protected readonly totalUses = computed(() => this.state.details()?.totalUses ?? this.counted().reduce((n, r) => n + (r.quantity ?? 1), 0));
  protected readonly totalVisits = computed(
    () => this.state.details()?.totalVisits ?? new Set(this.counted().map((r) => `${r.date?.slice(0, 10) ?? r.key}|${r.branchName ?? ''}`)).size,
  );
  protected readonly lastVisit = computed(() => this.state.details()?.lastVisitAt ?? this.counted().find((r) => r.date)?.date ?? null);
}
