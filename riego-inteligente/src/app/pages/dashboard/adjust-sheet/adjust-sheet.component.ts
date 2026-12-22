import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { IonButton, IonContent, IonModal, IonRange } from '@ionic/angular/standalone';
import { fmt } from '../../../core/format';
import { round1 } from '../../../core/irrigation-core';
import { IrrigationEngineService } from '../../../core/irrigation-engine.service';
import { lawnMood } from '../../../core/lawn-mood';
import { adjustMax, deficitOf, humidityOf, normalThresholdOf, thresholdOf } from '../../../core/soil-status';
import { BalanceChangesService } from '../../../ui/balance-changes.service';
import { inputNumber } from '../../../ui/ion-events';
import { LawnHeroComponent } from '../../../ui/lawn-hero/lawn-hero.component';
import { SoilTankComponent } from '../../../ui/soil-tank/soil-tank.component';

/** Hoja inferior «Ajustar humedad»: se corrige a ojo el agua del suelo y el jardín muestra cómo quedaría. */
@Component({
  selector: 'app-adjust-sheet',
  imports: [IonButton, IonContent, IonModal, IonRange, LawnHeroComponent, SoilTankComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './adjust-sheet.component.html',
  styleUrls: ['../../../ui/sheet.scss', './adjust-sheet.component.scss'],
})
export class AdjustSheetComponent {
  private engine = inject(IrrigationEngineService);
  private changes = inject(BalanceChangesService);
  private readonly snap = this.engine.snapshot;

  protected readonly fmt = fmt;
  protected readonly round = Math.round;
  protected readonly number = inputNumber;

  protected readonly isOpen = signal(false);
  /** Déficit elegido (mm): lo que le falta al suelo para estar lleno. */
  protected readonly value = signal(0);
  /** Fin del control: el suelo sin agua útil. */
  protected readonly max = computed(() => adjustMax(this.snap()));
  protected readonly humidity = computed(() => humidityOf(this.snap(), this.value()));
  protected readonly threshold = computed(() => humidityOf(this.snap(), thresholdOf(this.snap())));
  protected readonly mood = computed(() =>
    lawnMood(this.value(), normalThresholdOf(this.snap()), this.value() >= thresholdOf(this.snap()) ? 'irrigate' : 'ok'),
  );
  protected readonly messages = computed(() => [MESSAGES[this.mood()]]);

  open(): void {
    this.value.set(round1(deficitOf(this.snap())));
    this.isOpen.set(true);
  }

  protected close(): void {
    this.isOpen.set(false);
  }

  protected async apply(): Promise<void> {
    const mm = this.value();
    this.close();
    await this.engine.setDeficit(mm);
    await this.changes.done(`Humedad ajustada a ${Math.round(humidityOf(this.snap(), mm))} %`);
  }
}

const MESSAGES = {
  happy: 'Así me siento lleno 💚',
  content: 'Así estoy bien 🙂',
  thirsty: 'Así ya tengo sed 🥵',
  wilted: 'Así estoy muy seco 🥀',
};
