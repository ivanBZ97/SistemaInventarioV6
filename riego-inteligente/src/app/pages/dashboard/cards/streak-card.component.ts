import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { checkmarkCircle, chevronDownOutline, ribbonOutline, trophyOutline } from 'ionicons/icons';
import type { ProgressView } from '../../../core/progress';
import { FlowerComponent } from '../../../ui/flower/flower.component';
import { GluePipe } from '../../../ui/glue.pipe';

/** La racha del pasto, las flores que van naciendo y los logros. */
@Component({
  selector: 'app-streak-card',
  imports: [FlowerComponent, GluePipe, IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card">
      <div class="head">
        <span class="md-headline-small">{{ view().title | glue }}</span>
        <span class="md-body-medium md-variant">{{ view().note | glue }}</span>
      </div>
      <ul class="path">
        @for (f of view().flowers; track f.kind) {
          <li [class.open]="f.open" [attr.aria-label]="f.days + ' días' + (f.open ? ': lista' : ': por nacer')">
            <app-flower [kind]="f.kind" />
            <span class="md-label-medium" aria-hidden="true">{{ f.days }} d</span>
          </li>
        }
      </ul>
      <p class="md-body-medium">{{ view().next | glue }}</p>
      <div class="divider"></div>
      <button type="button" class="row link" [attr.aria-expanded]="open()" (click)="open.set(!open())">
        <span class="li-icon tint-sun"><ion-icon name="ribbon-outline" /></span>
        <span class="li-text">
          <span class="md-body-large">Logros</span>
          <span class="md-body-medium md-variant">{{ view().earned }} de {{ view().achievements.length }}</span>
        </span>
        <ion-icon class="go" [class.up]="open()" name="chevron-down-outline" />
      </button>
      @if (open()) {
        @for (a of view().achievements; track a.id) {
          <div class="row">
            <span [class]="'li-icon ' + (a.done ? 'tint-leaf' : 'locked')"><ion-icon [name]="a.icon" /></span>
            <span class="li-text">
              <span class="md-body-large">{{ a.title }}</span>
              <span class="md-body-medium md-variant">{{ a.hint | glue }}</span>
            </span>
            @if (a.done) {
              <ion-icon class="done" name="checkmark-circle" aria-label="Conseguido" />
            } @else if (a.progress) {
              <span class="md-label-medium md-variant">{{ a.progress | glue }}</span>
            }
          </div>
        }
      }
    </div>
  `,
  styleUrls: ['../../../ui/list.scss', './streak-card.component.scss'],
})
export class StreakCardComponent {
  readonly view = input.required<ProgressView>();
  protected readonly open = signal(false);

  constructor() {
    addIcons({ checkmarkCircle, chevronDownOutline, ribbonOutline, trophyOutline });
  }
}
