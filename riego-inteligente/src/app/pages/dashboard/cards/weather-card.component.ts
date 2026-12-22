import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { alarmOutline, bugOutline, flameOutline, snowOutline } from 'ionicons/icons';
import type { LawnWeatherView } from '../../../core/lawn-weather';
import { GluePipe } from '../../../ui/glue.pipe';

/** El clima visto desde el pasto: la mejor hora para regar, helada o calor que viene y riesgo de hongos. */
@Component({
  selector: 'app-weather-card',
  imports: [GluePipe, IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card">
      @if (view().best; as b) {
        <div class="row">
          <span class="li-icon tint-water"><ion-icon name="alarm-outline" /></span>
          <span class="li-text">
            <span class="md-headline-small">{{ b.value }}</span>
            <span class="md-body-medium md-variant">{{ b.title }}</span>
          </span>
        </div>
      }
      <div class="hours" role="group" aria-label="Qué tan buena es cada hora para regar">
        @for (h of view().hours; track h.hour) {
          <button
            type="button"
            [class]="'hour ' + h.quality"
            [class.past]="h.past"
            [class.sel]="shown() === h"
            [attr.aria-pressed]="shown() === h"
            [attr.aria-label]="h.label"
            (click)="selected.set(h.hour)"
          >
            <i></i><span aria-hidden="true">{{ h.hour }}</span>
          </button>
        }
      </div>
      @if (shown(); as h) {
        <p class="read md-body-medium" aria-live="polite">{{ h.label | glue }}</p>
      }
      <div class="row">
        <span [class]="'li-icon ' + riskTint()"><ion-icon [name]="view().risk.kind === 'heat' ? 'flame-outline' : 'snow-outline'" /></span>
        <span class="li-text">
          <span class="md-body-large">{{ view().risk.title }}</span>
          <span class="md-body-medium md-variant">{{ view().risk.note | glue }}</span>
        </span>
      </div>
      @if (view().fungus; as f) {
        <div class="row">
          <span [class]="'li-icon ' + fungusTint[f.level]"><ion-icon name="bug-outline" /></span>
          <span class="li-text">
            <span class="md-body-large">{{ f.title | glue }}</span>
            <span class="md-body-medium md-variant">{{ f.note }}</span>
          </span>
        </div>
      }
    </div>
  `,
  styleUrls: ['../../../ui/list.scss', './weather-card.component.scss'],
})
export class WeatherCardComponent {
  readonly view = input.required<LawnWeatherView>();

  protected readonly selected = signal<number | null>(null);
  /** La hora elegida; al abrir, la mejor. */
  protected readonly shown = computed(() => {
    const hours = this.view().hours;
    return hours.find((h) => h.hour === this.selected()) ?? hours.find((h) => h.best);
  });
  protected readonly riskTint = computed(
    () => ({ frost: 'tint-water', heat: 'tint-alert', none: 'tint-leaf' })[this.view().risk.kind ?? 'none'],
  );
  protected readonly fungusTint = { low: 'tint-leaf', medium: 'tint-sun', high: 'tint-alert' };

  constructor() {
    addIcons({ alarmOutline, bugOutline, flameOutline, snowOutline });
  }
}
