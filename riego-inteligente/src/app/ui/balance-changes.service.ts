import { Injectable, inject } from '@angular/core';
import { BackgroundService } from '../core/background.service';
import { toISODate } from '../core/dates';
import { fmt } from '../core/format';
import { IrrigationEngineService } from '../core/irrigation-engine.service';
import { type IrrigationInput, ofDay } from '../core/irrigation-log';
import { NotificationService } from '../core/notification.service';
import { SnackbarService } from './snackbar.service';

/** Segundos con el botón "Deshacer" a la vista. */
const UNDO_MS = 6000;

/**
 * Lo que sigue a cualquier cambio en el balance: los avisos y la revisión en segundo plano quedan al día y un mensaje
 * cuenta qué pasó, con "Deshacer" si se puede.
 */
@Injectable({ providedIn: 'root' })
export class BalanceChangesService {
  private engine = inject(IrrigationEngineService);
  private notifications = inject(NotificationService);
  private background = inject(BackgroundService);
  private snackbar = inject(SnackbarService);

  async sync(): Promise<void> {
    await this.notifications.reschedule();
    await this.background.sync();
  }

  async done(message: string, undo?: () => Promise<unknown>): Promise<void> {
    await this.sync();
    this.snackbar.show(message, undo && { duration: UNDO_MS, action: { text: 'Deshacer', run: () => void undo() } });
  }

  /** Anota un riego (de hoy o de otro día). */
  async log(input: IrrigationInput): Promise<void> {
    const { event, deficitMm } = await this.engine.registerIrrigation(input);
    if (!event) return this.done('Al suelo no le faltaba agua: no se anotó nada.');
    const today = toISODate(new Date());
    const message =
      event.date === today
        ? `Riego de ${event.minutes} min registrado. ${deficitMm >= 0.05 ? `Quedan ${fmt(deficitMm)} mm de déficit.` : 'El suelo quedó húmedo.'}`
        : `Riego ${ofDay(event.date, today)} registrado (${event.minutes} min). Hoy el déficit es de ${fmt(deficitMm)} mm.`;
    await this.done(message, async () => {
      if (await this.engine.undoIrrigation()) await this.done('Riego deshecho');
    });
  }

  /** Borra un riego anotado por error. */
  async remove(at: string): Promise<void> {
    const event = await this.engine.removeIrrigation(at);
    if (!event) return;
    await this.done(`Riego ${ofDay(event.date, toISODate(new Date()))} borrado. Balance recalculado.`, async () => {
      await this.engine.restoreIrrigation(event);
      await this.done('Riego recuperado');
    });
  }
}
