import { Component, computed, inject, input, output, signal } from '@angular/core';
import { IonButton, IonContent, IonModal, IonRange, IonToggle } from '@ionic/angular/standalone';
import { type ISODate, toISODate } from '../../core/dates';
import { fmt } from '../../core/format';
import { IrrigationEngineService } from '../../core/irrigation-engine.service';
import {
  LOG_DAYS_BACK,
  LOG_TIMES,
  alreadyWatered,
  consumedNote,
  instantOf,
  irrigationOptions,
  irrigationPreview,
  maxMinutesFor,
  missingOn,
  recommendedMinutes,
  usualClock,
} from '../../core/irrigation-log';
import { HAND_PARTS, durationText, partsOf } from '../../core/watering-timer';
import { zoneText } from '../../core/zones';
import { BalanceChangesService } from '../balance-changes.service';
import { DayPickerComponent } from '../day-picker/day-picker.component';
import { GluePipe } from '../glue.pipe';
import { inputChecked, inputNumber } from '../ion-events';
import { WateringService } from '../watering-bar/watering.service';

/** `log`: anotar un riego ya hecho (de hoy o de otro día). `water`: regar ahora con el cronómetro. */
export type IrrigateMode = 'log' | 'water';

const DEFAULT_MINUTES = 10;

/** Hoja inferior de riego: anotar uno hecho o empezar uno con el cronómetro. */
@Component({
  selector: 'app-irrigate-sheet',
  imports: [DayPickerComponent, GluePipe, IonButton, IonContent, IonModal, IonRange, IonToggle],
  templateUrl: './irrigate-sheet.component.html',
  styleUrls: ['../sheet.scss', './irrigate-sheet.component.scss'],
})
export class IrrigateSheetComponent {
  private engine = inject(IrrigationEngineService);
  private changes = inject(BalanceChangesService);
  private watering = inject(WateringService);

  /** Ofrecer también «Regar ahora»: solo en el panel, que es donde se ve el cronómetro. */
  readonly canWater = input(true);
  /** Se anotó un riego de hoy: el panel lo celebra con el aspersor. */
  readonly loggedToday = output<void>();

  readonly fmt = fmt;
  readonly number = inputNumber;
  readonly checked = inputChecked;
  readonly parts = HAND_PARTS;
  readonly daysBack = LOG_DAYS_BACK;

  readonly isOpen = signal(false);
  readonly mode = signal<IrrigateMode>('log');
  /** Día del riego que se anota (al regar ahora, siempre hoy). */
  readonly date = signal<ISODate>(toISODate(new Date()));
  private readonly picked = signal(DEFAULT_MINUTES);
  /** true: "lo recomendado", que repone todo el déficit (no los minutos redondeados). */
  readonly full = signal(false);
  /** Los minutos elegidos; lo recomendado sigue al cálculo, que puede cambiar con la hoja abierta (lluvia recién medida). */
  readonly minutes = computed(() => (this.full() ? (this.recommended() ?? this.picked()) : this.picked()));
  /** Avisar para cambiar de parte (riego a mano). */
  readonly byParts = signal(false);
  readonly saving = signal(false);

  private readonly snap = this.engine.snapshot;
  readonly today = computed(() => this.snap()?.today ?? toISODate(new Date()));
  readonly isToday = computed(() => this.date() === this.today());

  /** Hora del riego que se anota ("22:00"), o null: recién. */
  readonly time = signal<string | null>(null);
  /** La hora a la que se suele regar: se propone sola para otro día. */
  readonly usual = computed(() => usualClock(this.snap()?.irrigations ?? []));
  /** Las horas de un toque; hoy, solo las que ya pasaron. */
  readonly times = computed(() => LOG_TIMES.filter((t) => !this.isToday() || instantOf(this.date(), t.time) <= Date.now()));
  /** La hora elegida, en ms (undefined: ahora). */
  private readonly at = computed(() => {
    const time = this.time();
    return this.mode() === 'log' && time ? instantOf(this.date(), time) : undefined;
  });
  /** Esa hora todavía no llega. */
  readonly tooLate = computed(() => (this.at() ?? 0) > Date.now());
  readonly timeNote = computed(() => {
    const at = this.at();
    if (this.tooLate()) return 'Esa hora todavía no llega.';
    if (at === undefined) return null;
    const usual = this.time() === this.usual() ? `${this.time()}: tu hora de siempre. ` : '';
    return usual + (consumedNote(this.snap(), this.date(), at) ?? '') || null;
  });

  readonly recommended = computed(() => recommendedMinutes(this.snap(), this.date(), this.at()));
  readonly max = computed(() => maxMinutesFor(this.recommended()));
  readonly options = computed(() => irrigationOptions(this.recommended(), this.isToday()));
  readonly preview = computed(() => irrigationPreview(this.snap(), this.date(), this.minutes(), this.full(), this.at()));
  readonly already = computed(() => alreadyWatered(this.snap(), this.date()));
  readonly partLength = computed(() => durationText(this.minutes() / HAND_PARTS));
  /** "Sol 8 min · Sombra 4 min", si el pasto tiene zonas. */
  readonly zones = computed(() => {
    const snap = this.snap();
    return snap && zoneText(snap.settings, this.minutes());
  });

  open(mode: IrrigateMode): void {
    this.setMode(mode);
    this.setDate(this.today());
    this.byParts.set(!!this.snap()?.settings.waterByParts);
    this.isOpen.set(true);
  }

  setMode(mode: IrrigateMode): void {
    this.mode.set(mode);
    if (mode === 'water') this.setDate(this.today());
  }

  /** Elige el día y propone lo que faltaba reponer ese día. */
  setDate(date: ISODate): void {
    this.date.set(date);
    this.setTime(date === this.today() ? null : (this.usual() ?? LOG_TIMES[0].time));
  }

  /** Elige la hora y propone lo que faltaba reponer a esa hora. */
  setTime(time: string | null): void {
    this.time.set(time);
    this.pick(this.recommended() ?? DEFAULT_MINUTES, this.recommended() !== null);
  }

  pick(minutes: number, full: boolean): void {
    this.picked.set(minutes);
    this.full.set(full);
  }

  /** El control deslizante avisa también al cambiar por código (otro día, una opción): solo cuenta si se movió. */
  slide(minutes: number): void {
    if (Number.isFinite(minutes) && minutes !== this.minutes()) this.pick(minutes, false);
  }

  async confirm(): Promise<void> {
    if (this.saving() || this.tooLate()) return;
    this.saving.set(true);
    try {
      this.isOpen.set(false);
      if (this.mode() === 'log') await this.log();
      else await this.start();
    } finally {
      this.saving.set(false);
    }
  }

  private async log(): Promise<void> {
    if (this.isToday()) this.loggedToday.emit();
    await this.changes.log({ date: this.date(), at: this.at(), minutes: this.full() ? undefined : this.minutes() });
  }

  private async start(): Promise<void> {
    const byParts = this.byParts();
    if (byParts !== !!this.snap()?.settings.waterByParts) await this.engine.saveSettings({ waterByParts: byParts || undefined });
    const missing = missingOn(this.snap(), this.today());
    await this.watering.start({
      targetMin: this.minutes(),
      ...partsOf(this.snap()?.settings ?? {}, byParts),
      ...(this.full() && missing !== null ? { mm: missing } : {}),
    });
  }
}
