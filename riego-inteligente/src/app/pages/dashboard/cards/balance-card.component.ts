import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import type { ISODate } from '../../../core/dates';
import { fmt } from '../../../core/format';
import type { Snapshot } from '../../../core/irrigation-engine.service';
import { GluePipe } from '../../../ui/glue.pipe';
import { type WeekBar, selectedDayView, weekChart } from '../dashboard.view';

/** Los últimos 7 días: el agua que gastó el pasto frente a la que recibió. */
@Component({
  selector: 'app-balance-card',
  imports: [GluePipe, IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card">
      @if (day(); as d) {
        <div class="read" aria-live="polite">
          <span class="md-title-medium">{{ d.title }}</span>
          <!-- Las cifras del día, que además son la leyenda de los colores. -->
          <div class="figures">
            <span
              ><i class="key loss"></i><b>{{ d.loss }}</b> mm gastó el pasto</span
            >
            <span
              ><i class="key gain"></i><b>{{ d.gain }}</b> mm recibió</span
            >
          </div>
          <span class="md-body-medium md-variant">{{ d.detail | glue }}</span>
          @if (d.canCorrect) {
            <button type="button" class="fix" (click)="correctRain.emit(d.date)">
              <ion-icon name="create-outline" />Corregir lluvia de este día
            </button>
          }
        </div>
      }
      <div class="plot">
        @for (t of chart().ticks; track t.at) {
          <div class="tick" [style.--at]="t.at / 100" aria-hidden="true">
            <span>{{ t.label }}</span>
          </div>
        }
        <div class="cols" role="group" aria-label="Agua que gastó y que recibió el pasto cada día">
          @for (b of chart().bars; track b.day.date; let i = $index) {
            <button
              type="button"
              class="col"
              [class.sel]="selectedIndex() === i"
              [class.estimated]="b.day.estimated"
              [attr.aria-pressed]="selectedIndex() === i"
              [attr.aria-label]="label(b)"
              (click)="selected.set(i)"
            >
              <span class="bars"><i class="loss" [style.height.%]="b.loss"></i><i class="gain" [style.height.%]="b.gain"></i></span>
              <span>{{ b.label }}</span>
            </button>
          }
        </div>
      </div>
    </div>
  `,
  styleUrls: ['../../../ui/list.scss', './columns.scss', './balance-card.component.scss'],
})
export class BalanceCardComponent {
  readonly snap = input.required<Snapshot>();
  /** Pide corregir la lluvia de un día. */
  readonly correctRain = output<ISODate>();

  protected readonly chart = computed(() => weekChart(this.snap().chart));
  protected readonly selected = signal<number | null>(null);
  /** Día elegido (al abrir, hoy: el último). */
  protected readonly selectedIndex = computed(() => this.selected() ?? this.chart().bars.length - 1);
  protected readonly day = computed(() => {
    const bar = this.chart().bars[this.selectedIndex()];
    return bar ? selectedDayView(bar.day, this.snap()) : null;
  });

  protected label(b: WeekBar): string {
    return `${b.label}: gastó ${fmt(b.day.etcMm)} milímetros, recibió ${fmt(b.day.replenishedMm)}`;
  }
}
