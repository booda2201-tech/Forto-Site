import { ChangeDetectionStrategy, Component, signal } from '@angular/core';

import { PASS_FAQ, PASS_STEPS } from '../pass.data';
import { RevealDirective } from '../reveal.directive';

/** How it works (the subscription's steps on Loya) + the FAQ accordion. */
@Component({
  selector: 'app-pass-how',
  standalone: true,
  imports: [RevealDirective],
  templateUrl: './pass-how.component.html',
  styleUrl: './pass-how.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassHowComponent {
  protected readonly steps = PASS_STEPS;
  protected readonly faq = PASS_FAQ;
  protected readonly open = signal<number | null>(0);

  protected toggle(i: number): void {
    this.open.update((o) => (o === i ? null : i));
  }
}
