import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { fmt } from '../../../core/format';
import { GluePipe } from '../../../ui/glue.pipe';
import { type LiveRainView, hourDetail } from '../dashboard.view';

const CHIP = { raining: 'Lloviendo', live: 'En vivo', stale: 'Sin datos nuevos' };

/** Lluvia de hoy en la estación más cercana: cuánta, hasta qué hora y en qué horas cayó. */
@Component({
  selector: 'app-rain-card',
  imports: [GluePipe, IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rain-card.component.html',
  styleUrls: ['../../../ui/list.scss', './rain-card.component.scss'],
})
export class RainCardComponent {
  readonly view = input.required<LiveRainView>();

  protected readonly fmt = fmt;
  protected readonly chip = CHIP;
  protected readonly selectedHour = signal<number | null>(null);
  protected readonly hourDetail = computed(() => hourDetail(this.view(), this.selectedHour()));
}
