import { Component, computed, input, output } from '@angular/core';
import { type ISODate, addDays } from '../../core/dates';
import { logDayOptions, shortDay } from '../../core/irrigation-log';

/** Elige un día ya pasado: hoy, ayer o anteayer con un toque, u otro con el calendario del teléfono. */
@Component({
  selector: 'app-day-picker',
  templateUrl: './day-picker.component.html',
  styleUrls: ['../sheet.scss', './day-picker.component.scss'],
})
export class DayPickerComponent {
  readonly date = input.required<ISODate>();
  readonly today = input.required<ISODate>();
  /** Cuántos días atrás se puede elegir. */
  readonly back = input(30);
  readonly label = input('Día');
  readonly picked = output<ISODate>();

  readonly options = computed(() => logDayOptions(this.today()));
  /** "Mar 3/11" si el día elegido no es uno de los de un toque. */
  readonly other = computed(() => (this.options().some((d) => d.date === this.date()) ? null : shortDay(this.date())));
  readonly first = computed(() => addDays(this.today(), -this.back()));

  pick(date: ISODate): void {
    if (date && date >= this.first() && date <= this.today()) this.picked.emit(date);
  }

  openCalendar(field: HTMLInputElement): void {
    try {
      field.showPicker();
    } catch {
      field.focus();
    }
  }
}
