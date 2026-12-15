import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

import { PassCardComponent } from '../pass-card/pass-card.component';
import { PassStateService } from '../pass-state.service';
import { formatDate } from '../pass.data';
import { daysUnit, periodLeft, statusLabel, statusTone } from './member-format';

/** The member's digital metal card: status, dates, days left, and the card's QR code on demand. */
@Component({
  selector: 'app-member-card',
  standalone: true,
  imports: [PassCardComponent],
  templateUrl: './member-card.component.html',
  styleUrl: './member-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '(document:keydown.escape)': 'closeQr()' },
})
export class MemberCardComponent {
  protected readonly state = inject(PassStateService);
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly formatDate = formatDate;
  protected readonly daysUnit = daysUnit;
  protected readonly round = Math.round;

  protected readonly sub = this.state.memberSubscription;
  protected readonly card = this.state.card;

  protected readonly holder = computed(() => this.card()?.holderName || this.state.user()?.fullName || '');
  protected readonly tone = computed(() => statusTone(this.sub()?.status ?? 'unknown'));
  protected readonly status = computed(() => {
    const s = this.sub();
    return s ? statusLabel(s.status, s.statusRaw) : '';
  });
  protected readonly left = computed(() => {
    const s = this.sub();
    return s ? periodLeft(s.startDate, s.endDate, s.remainingDays) : { days: null, percent: null };
  });
  protected readonly hasQr = computed(() => !!(this.card()?.qrValue || this.card()?.qrImage));

  protected readonly qrOpen = signal(false);
  protected readonly qrSvg = signal<SafeHtml | null>(null);
  protected readonly qrError = signal(false);
  private readonly closeBtn = viewChild<ElementRef<HTMLButtonElement>>('qrClose');
  private opener: HTMLElement | null = null;
  private drawn: string | null = null;

  /** Draws the card's existing code (no new code is made); the QR library loads on first use. */
  protected async openQr(event: Event): Promise<void> {
    this.opener = event.currentTarget as HTMLElement;
    this.qrOpen.set(true);
    requestAnimationFrame(() => this.closeBtn()?.nativeElement.focus());
    const value = this.card()?.qrValue;
    if (!value || value === this.drawn) return;
    this.drawn = value;
    this.qrSvg.set(null);
    this.qrError.set(false);
    try {
      const { renderSVG } = await import('uqr');
      this.qrSvg.set(this.sanitizer.bypassSecurityTrustHtml(renderSVG(value, { border: 2, ecc: 'M' })));
    } catch {
      this.drawn = null;
      this.qrError.set(true);
    }
  }

  protected closeQr(): void {
    if (!this.qrOpen()) return;
    this.qrOpen.set(false);
    this.opener?.focus();
  }
}
