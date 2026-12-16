import { ChangeDetectionStrategy, Component } from '@angular/core';

import { CenterComponent } from '../../components/center/center.component';
import { CtaComponent } from '../../components/cta/cta.component';
import { HeroStoryComponent } from '../../components/hero-story/hero-story.component';
import { MarqueeComponent } from '../../components/marquee/marquee.component';
import { PassPromoComponent } from '../../components/pass-promo/pass-promo.component';
import { ReelsComponent } from '../../components/reels/reels.component';
import { ServicesComponent } from '../../components/services/services.component';
import { CENTER_REELS } from '../../core/departments';
import { SHOW_PASS_PROMO } from '../../core/site.config';

/** Home: the hero, the three departments, Forto Pass, the place, a tour video and how to reach us. */
@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [HeroStoryComponent, MarqueeComponent, ServicesComponent, PassPromoComponent, CenterComponent, ReelsComponent, CtaComponent],
  template: `
    <app-hero-story />
    <app-marquee />
    <app-services />
    @if (showPassPromo) {
      <app-pass-promo />
    }
    <app-center />
    <app-reels [reels]="centerReels" kicker="فيديو المركز" titleLead="خد" titleAccent="جولة" titleTail="في المركز" />
    <app-cta />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class HomePage {
  protected readonly centerReels = CENTER_REELS;
  protected readonly showPassPromo = SHOW_PASS_PROMO;
}
