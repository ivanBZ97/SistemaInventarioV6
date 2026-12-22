import { Component, type OnDestroy, computed, inject, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { pause, play } from 'ionicons/icons';
import { timerView } from '../../core/watering-timer';
import { WateringService } from './watering.service';

/** Riego en curso: cuánto falta, la parte que toca y los botones para pausar o terminar. */
@Component({
  selector: 'app-watering-bar',
  imports: [IonIcon],
  templateUrl: './watering-bar.component.html',
  styleUrl: './watering-bar.component.scss',
})
export class WateringBarComponent implements OnDestroy {
  readonly watering = inject(WateringService);
  readonly round = Math.round;
  private readonly now = signal(Date.now());
  private readonly tick = setInterval(() => this.now.set(Date.now()), 500);

  readonly view = computed(() => {
    const timer = this.watering.timer();
    // Recién tocado, el reloj del componente puede ir unas décimas atrás del cronómetro.
    return timer && timerView(timer, Math.max(this.now(), timer.runningSince ?? 0));
  });

  constructor() {
    addIcons({ pause, play });
  }

  ngOnDestroy(): void {
    clearInterval(this.tick);
  }
}
