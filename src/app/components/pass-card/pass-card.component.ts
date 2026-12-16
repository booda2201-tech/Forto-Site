import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { TiltDirective } from '../../directives/tilt.directive';
import { LOGO_SHIELD_PATH } from '../../core/logo-shield.path';

/** The Forto Pass membership card: matte black, Forto orange, tilts under the pointer. */
@Component({
  selector: 'app-pass-card',
  standalone: true,
  imports: [TiltDirective],
  templateUrl: './pass-card.component.html',
  styleUrl: './pass-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class PassCardComponent {
  /** The plan's short name (e.g. "ANNUAL"); left out when there is none. */
  readonly label = input('');
  readonly holder = input('');
  /** Bottom-left corner: the founders' numbering on the offer. */
  readonly numberLabel = input('FOUNDING');
  readonly number = input('No. 001 / 050');
  /** Gentle floating loop. */
  readonly float = input(true);

  protected readonly logo = LOGO_SHIELD_PATH;
}
