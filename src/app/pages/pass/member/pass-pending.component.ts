import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { LOYA_CONFIG } from '../../../core/api/loya.config';
import { PassLeadService } from '../../../core/pass-lead.service';
import { SITE } from '../../../core/site.config';
import { SUBSCRIPTION_STATUS_LABEL } from '../forto-pass.models';
import { PassStateService } from '../pass-state.service';
import { PASS_STEPS, formatDate, money } from '../pass.data';

/** State 3: the request is with Loya's admin; what happens next, at the branch. */
@Component({
  selector: 'app-pass-pending',
  standalone: true,
  templateUrl: './pass-pending.component.html',
  styleUrl: './pass-pending.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassPendingComponent {
  protected readonly state = inject(PassStateService);
  private readonly leads = inject(PassLeadService);

  protected readonly site = SITE;
  protected readonly money = money;
  protected readonly formatDate = formatDate;
  /** Paying and picking up the card at the branch (the online request is already done). */
  protected readonly steps = PASS_STEPS.slice(1);

  protected readonly sub = this.state.subscription;

  protected readonly reference = computed(() => {
    const s = this.sub();
    return s?.reference ?? (s?.id != null ? String(s.id) : null) ?? this.state.sentRequest()?.reference ?? null;
  });

  protected readonly planName = computed(() => this.sub()?.planName ?? this.state.plan().name);
  protected readonly price = computed(() => this.sub()?.price ?? (this.state.plan().id != null ? this.state.plan().price : null));
  protected readonly requestedAt = computed(() => this.sub()?.createdAt ?? this.state.sentRequest()?.at ?? null);

  protected readonly statusLabel = computed(() => {
    const s = this.sub();
    if (!s) return SUBSCRIPTION_STATUS_LABEL.pending;
    return s.status === 'unknown' && s.statusRaw ? s.statusRaw : SUBSCRIPTION_STATUS_LABEL[s.status];
  });

  protected readonly whatsapp = computed(() => {
    const user = this.state.user();
    const plan = this.state.plan();
    return this.leads.whatsappUrl({
      name: user?.fullName ?? '',
      phone: user?.phoneNumber ?? '',
      carBrand: this.state.car(),
      carModel: '',
      planName: this.planName(),
      price: this.price(),
      period: plan.period,
      planId: this.sub()?.planId ?? LOYA_CONFIG.fortoPlanId,
      orderId: this.reference(),
    });
  });
}
