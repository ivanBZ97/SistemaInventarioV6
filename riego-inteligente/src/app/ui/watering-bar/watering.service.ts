import { Injectable, inject, signal } from '@angular/core';
import { IrrigationEngineService } from '../../core/irrigation-engine.service';
import { NotificationService } from '../../core/notification.service';
import { STORAGE } from '../../core/storage-keys';
import { StorageService } from '../../core/storage.service';
import {
  type WateringPlan,
  type WateringTimer,
  endsAt,
  isDone,
  partsOf,
  pauseTimer,
  resumeTimer,
  startTimer,
  wateredSoFar,
  wateringAlerts,
  wateringUnderway,
} from '../../core/watering-timer';
import { BalanceChangesService } from '../balance-changes.service';

const END_MARGIN_MS = 200;
/** Con menos déficit que esto no vale la pena regar. */
const MIN_WATERING_MM = 0.5;

/**
 * Riego en curso con el cronómetro. Queda guardado en el teléfono: si Android cierra la app, los avisos llegan igual
 * (los programa el sistema) y el riego se anota al volver a abrirla.
 */
@Injectable({ providedIn: 'root' })
export class WateringService {
  private storage = inject(StorageService);
  private engine = inject(IrrigationEngineService);
  private notifications = inject(NotificationService);
  private changes = inject(BalanceChangesService);

  /** Null si no se está regando. */
  readonly timer = signal<WateringTimer | null>(null);
  private atEnd: ReturnType<typeof setTimeout> | undefined;
  private finishing = false;
  /** Cambia con cada acción sobre el cronómetro: una revisión que empezó antes ya no manda. */
  private changesMade = 0;

  /**
   * Al abrir la app o volver a ella: retoma el riego en curso o, si ya terminó, lo anota. Manda lo guardado, porque el
   * widget pudo empezarlo, pausarlo o seguirlo mientras tanto; además, con la pantalla apagada Android detiene los
   * temporizadores de la página.
   */
  async check(): Promise<void> {
    if (this.finishing) return;
    const before = this.changesMade;
    const done = await this.storage.get<WateringTimer[]>(STORAGE.timersDone, []);
    for (const timer of done) await this.log(timer, Date.now());
    if (done.length) await this.storage.set(STORAGE.timersDone, []);
    const saved = await this.storage.get<WateringTimer | null>(STORAGE.timer, null);
    if (this.changesMade !== before || (!saved && !this.timer())) return;
    this.use(saved);
    if (saved && isDone(saved, Date.now())) await this.finish();
  }

  start(plan: WateringPlan): Promise<void> {
    return this.change(startTimer(Date.now(), plan));
  }

  /** Empieza el riego que se recomienda en este momento, si no hay otro en curso. */
  async startRecommended(): Promise<void> {
    if (this.timer()) return;
    const snap = await this.engine.refresh();
    const mm = snap.evaluation?.deficitMm ?? 0;
    const minutes = snap.evaluation?.minutes ?? 0;
    if (mm < MIN_WATERING_MM || minutes < 1) return this.changes.done('Al suelo no le falta agua: no hace falta regar.');
    await this.start({ targetMin: minutes, mm, ...partsOf(snap.settings) });
  }

  /** Pausa o sigue. */
  async toggle(): Promise<void> {
    const timer = this.timer();
    if (timer) await this.change(timer.runningSince === null ? resumeTimer(timer, Date.now()) : pauseTimer(timer, Date.now()));
  }

  /** Termina: anota lo que se regó (los minutos completos o los que van) y se puede deshacer. */
  async finish(): Promise<void> {
    const timer = this.timer();
    if (!timer || this.finishing) return;
    const now = Date.now();
    this.finishing = true;
    try {
      this.use(null);
      // Al completarse, el aviso "cierra la llave" sale justo ahora: no se toca.
      if (!isDone(timer, now)) await this.notifications.setWateringAlerts([]);
      await this.log(timer, now);
      // Se borra al final: si Android cierra la app antes de anotarlo, se anota al volver a abrirla.
      if (!this.timer()) await this.storage.set(STORAGE.timer, null);
    } finally {
      this.finishing = false;
    }
  }

  private async log(timer: WateringTimer, now: number): Promise<void> {
    const watered = wateredSoFar(timer, now);
    if (watered) await this.changes.log(watered);
    else await this.changes.done('Riego cancelado: no se anotó nada.');
  }

  private async change(timer: WateringTimer): Promise<void> {
    this.changesMade++;
    this.use(timer);
    await this.storage.set(STORAGE.timer, timer);
    await this.notifications.setWateringAlerts(wateringAlerts(timer, Date.now()));
    await this.changes.sync();
  }

  private use(timer: WateringTimer | null): void {
    const now = Date.now();
    this.timer.set(timer);
    this.engine.setUnderway(timer && wateringUnderway(timer, now));
    clearTimeout(this.atEnd);
    const end = timer && endsAt(timer);
    // Un margen después del final: así no se cancela por un milisegundo el aviso que está por salir.
    if (end) this.atEnd = setTimeout(() => void this.check(), Math.max(0, end - now) + END_MARGIN_MS);
  }
}
