import { Injectable, computed, inject, signal } from '@angular/core';
import { IrrigationEngineService } from '../core/irrigation-engine.service';
import { type Scene, lawnMood, lawnScene } from '../core/lawn-mood';
import { deficitOf, evaluationNow, normalThresholdOf } from '../core/soil-status';
import { hourOfDay, skyClasses, skyTheme } from './sky-backdrop/sky-theme';

/** Cada cuánto se actualizan los textos "hace X min", el cielo y el avance del riego en curso. */
const CLOCK_TICK_MS = 30_000;

/** El jardín de ahora (cielo, clima y ánimo del pasto): lo dibujan el panel y el encabezado de las demás pantallas. */
@Injectable({ providedIn: 'root' })
export class GardenService {
  private readonly snap = inject(IrrigationEngineService).snapshot;

  /** Reloj de las pantallas. */
  readonly now = signal(Date.now());
  /** La evaluación de hoy, con el pronóstico de lluvia de lo que falta del día. */
  readonly evaluation = computed(() => evaluationNow(this.snap()?.evaluation));
  readonly scene = computed<Scene>(() => {
    const ev = this.evaluation();
    return ev ? lawnScene(ev) : 'sun';
  });
  readonly sky = computed(() => skyTheme(this.scene(), hourOfDay(this.now())));
  readonly night = computed(() => this.sky().phase === 'night');
  /** Clases del elemento de la pantalla: de ellas salen los colores del paisaje (ui/landscape). */
  readonly skyClasses = computed(() => skyClasses(this.sky()));

  constructor() {
    setInterval(() => this.tick(), CLOCK_TICK_MS);
  }

  tick(): void {
    this.now.set(Date.now());
  }

  /** Ánimo del pasto con un déficit dado (por defecto, el actual). */
  moodAt(deficitMm = deficitOf(this.snap())) {
    const snap = this.snap();
    // Lo que gastó hoy no lo pone triste: se repone en la mañana.
    const ev = snap?.evaluation;
    const spentToday = ev ? ev.deficitMm - ev.dawnDeficitMm : 0;
    return lawnMood(Math.max(0, deficitMm - spentToday), normalThresholdOf(snap), snap?.evaluation?.status ?? 'ok');
  }
}
