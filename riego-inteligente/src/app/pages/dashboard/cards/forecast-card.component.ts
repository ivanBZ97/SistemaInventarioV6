import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import type { Snapshot } from '../../../core/irrigation-engine.service';
import { humidityOf, thresholdOf } from '../../../core/soil-status';
import { GluePipe } from '../../../ui/glue.pipe';
import { type ForecastColumn, forecastDays, forecastDetail, forecastNotes } from '../dashboard.view';

/** Próximos 7 días: cómo baja el agua del suelo hasta la línea de riego, qué días toca regar y cuándo llueve. */
@Component({
  selector: 'app-forecast-card',
  imports: [GluePipe, IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card">
      @if (detail(); as d) {
        <div class="read" aria-live="polite">
          <span class="md-title-medium">{{ d.title }}</span>
          <span class="md-body-medium what">{{ d.what | glue }}</span>
          <span class="md-body-medium md-variant">{{ d.weather | glue }}</span>
        </div>
      }
      <div class="plot">
        <div class="cols" role="group" aria-label="Agua del suelo en los próximos días">
          @for (d of days(); track d.date; let i = $index) {
            <button
              type="button"
              class="col"
              [class.sel]="selectedIndex() === i"
              [class.irrigate]="d.irrigate"
              [attr.aria-pressed]="selectedIndex() === i"
              [attr.aria-label]="label(d)"
              (click)="selected.set(i)"
            >
              <span class="temp">{{ round(d.tempMaxC) }}°</span>
              <span class="rain">{{ d.rain }}</span>
              <span class="tube"><i [style.height.%]="d.level"></i></span>
              <span class="event">
                @if (d.irrigate) {
                  <ion-icon name="water" />
                } @else if (d.rain) {
                  <ion-icon class="cloud" name="rainy" />
                }
              </span>
              <span>{{ d.label }}</span>
            </button>
          }
        </div>
        <div class="line" [style.--at]="threshold() / 100" aria-hidden="true">
          <span
            >Riego<b>{{ round(threshold()) }} %</b></span
          >
        </div>
      </div>
      @for (note of notes(); track note) {
        <p class="md-body-small md-variant">{{ note | glue }}</p>
      }
    </div>
  `,
  styleUrls: ['../../../ui/list.scss', './columns.scss', './forecast-card.component.scss'],
})
export class ForecastCardComponent {
  readonly snap = input.required<Snapshot>();

  protected readonly round = Math.round;
  protected readonly days = computed(() => forecastDays(this.snap()));
  protected readonly notes = computed(() => forecastNotes(this.snap()));
  /** Humedad (%) a la que toca regar. */
  protected readonly threshold = computed(() => humidityOf(this.snap(), thresholdOf(this.snap())));

  protected readonly selected = signal<number | null>(null);
  /** El día elegido; al abrir, el del próximo riego (o hoy, si no toca en la semana). */
  protected readonly selectedIndex = computed(() => {
    const days = this.days();
    const chosen = this.selected();
    if (chosen !== null && days[chosen]) return chosen;
    return Math.max(
      0,
      days.findIndex((d) => d.irrigate),
    );
  });
  protected readonly detail = computed(() => {
    const day = this.days()[this.selectedIndex()];
    return day ? forecastDetail(day, this.snap()) : null;
  });

  /** "Mié: 41 % de humedad, día de riego" */
  protected label(d: ForecastColumn): string {
    const level = `${d.label}: ${Math.round(d.level)} % de humedad`;
    return level + (d.irrigate ? ', día de riego' : '') + (d.rain ? `, lluvia de ${d.rain}` : '');
  }
}
