import { Component, computed, inject, signal } from '@angular/core';
import { IonButton, IonContent, IonIcon, IonModal, IonToggle } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { closeOutline } from 'ionicons/icons';
import { type ISODate, longDateEs, toISODate } from '../../core/dates';
import { capitalize } from '../../core/format';
import { IrrigationEngineService } from '../../core/irrigation-engine.service';
import { CARE_INTERVALS, CARE_SEASONAL, CARE_TIPS, careView, markDone, unmarkDone } from '../../core/lawn-care';
import type { CareKind } from '../../core/models';
import { BalanceChangesService } from '../balance-changes.service';
import { DayPickerComponent } from '../day-picker/day-picker.component';
import { inputChecked } from '../ion-events';

/** Registros anteriores a la vista. */
const SHOWN = 5;

/** Hoja de un cuidado del pasto (corte o abono): anotar cuándo se hizo, cada cuánto toca y si se recuerda. */
@Component({
  selector: 'app-care-sheet',
  imports: [DayPickerComponent, IonButton, IonContent, IonIcon, IonModal, IonToggle],
  templateUrl: './care-sheet.component.html',
  styleUrls: ['../sheet.scss', './care-sheet.component.scss'],
})
export class CareSheetComponent {
  private engine = inject(IrrigationEngineService);
  private changes = inject(BalanceChangesService);

  readonly checked = inputChecked;
  readonly isOpen = signal(false);
  readonly kind = signal<CareKind>('mow');
  readonly date = signal<ISODate>(toISODate(new Date()));

  readonly today = computed(() => this.engine.snapshot()?.today ?? toISODate(new Date()));
  private readonly task = computed(() => this.engine.snapshot()?.care[this.kind()]);
  readonly view = computed(() => {
    const snap = this.engine.snapshot();
    return careView(this.kind(), snap?.care, this.today(), !!snap?.overseedDaysLeft);
  });
  readonly tip = computed(() => CARE_TIPS[this.kind()]);
  readonly seasonal = computed(() => CARE_SEASONAL[this.kind()]);
  readonly intervals = computed(() => CARE_INTERVALS[this.kind()]);
  readonly everyDays = computed(() => this.task()?.everyDays ?? null);
  readonly remind = computed(() => this.task()?.remind !== false);
  readonly last = computed(() =>
    (this.task()?.done ?? [])
      .slice(-SHOWN)
      .reverse()
      .map((date) => ({ date, label: capitalize(longDateEs(date)) })),
  );

  constructor() {
    addIcons({ closeOutline });
  }

  open(kind: CareKind): void {
    this.kind.set(kind);
    this.date.set(this.today());
    this.isOpen.set(true);
  }

  /** Lo anota y lo cuenta, con "Deshacer". */
  async done(kind: CareKind, date: ISODate): Promise<void> {
    this.isOpen.set(false);
    const before = this.engine.snapshot()?.care[kind]?.done.includes(date);
    await this.engine.updateCare(kind, (task) => markDone(task, date));
    const { detail } = careView(kind, this.engine.snapshot()?.care, this.today(), false);
    await this.changes.done(`Anotado. ${detail}`, before ? undefined : () => this.remove(kind, date));
  }

  async remove(kind: CareKind, date: ISODate): Promise<void> {
    await this.engine.updateCare(kind, (task) => unmarkDone(task, date));
    await this.changes.done(kind === 'mow' ? 'Corte borrado' : 'Abono borrado');
  }

  async setEvery(days: number | null): Promise<void> {
    await this.engine.updateCare(this.kind(), (task) => ({ ...task, done: task?.done ?? [], everyDays: days ?? undefined }));
    await this.changes.sync();
  }

  async setRemind(on: boolean): Promise<void> {
    await this.engine.updateCare(this.kind(), (task) => ({ ...task, done: task?.done ?? [], remind: on ? undefined : false }));
    await this.changes.sync();
  }
}
