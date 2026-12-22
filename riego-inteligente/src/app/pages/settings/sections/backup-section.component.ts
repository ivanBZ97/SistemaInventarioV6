import { Component, inject, signal } from '@angular/core';
import { AlertController, IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { folderOpenOutline, saveOutline } from 'ionicons/icons';
import { type Backup, BackupError, type UserData, parseBackup } from '../../../core/backup';
import { BackupService } from '../../../core/backup.service';
import { longDateEs, toISODate } from '../../../core/dates';
import { IrrigationEngineService } from '../../../core/irrigation-engine.service';
import { BalanceChangesService } from '../../../ui/balance-changes.service';
import { SnackbarService } from '../../../ui/snackbar.service';
import { SettingsForm } from '../settings-form';

/** Ajustes → Copia de seguridad: guardar todos los datos en un archivo y volver a cargarlos. */
@Component({
  selector: 'app-backup-section',
  imports: [IonIcon],
  templateUrl: './backup-section.component.html',
  styleUrl: '../../../ui/list.scss',
})
export class BackupSectionComponent {
  private form = inject(SettingsForm);
  private backups = inject(BackupService);
  private engine = inject(IrrigationEngineService);
  private changes = inject(BalanceChangesService);
  private alerts = inject(AlertController);
  private snackbar = inject(SnackbarService);

  readonly busy = signal(false);

  constructor() {
    addIcons({ folderOpenOutline, saveOutline });
  }

  save(): Promise<void> {
    return this.run(async () => {
      const name = await this.backups.save();
      if (name) this.snackbar.show(`Copia guardada: ${name}`);
    }, 'No se pudo guardar la copia.');
  }

  /** Lee el archivo elegido y, si el usuario confirma, reemplaza los datos por los de la copia. */
  open(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = ''; // para poder elegir el mismo archivo otra vez
    return this.run(async () => {
      if (!file) return;
      const backup = parseBackup(await file.text());
      if (!(await this.confirm(backup))) return;
      const before = await this.backups.restore(backup);
      await this.form.load();
      await this.changes.done(`Copia del ${dayOf(backup)} restaurada`, () => this.undo(before));
    }, 'No se pudo leer ese archivo.');
  }

  private async undo(before: UserData): Promise<void> {
    await this.engine.importData(before);
    await this.form.load();
    await this.changes.done('Volviste a los datos que tenías');
  }

  private async confirm(backup: Backup): Promise<boolean> {
    const count = backup.data.irrigations.length;
    const alert = await this.alerts.create({
      header: '¿Restaurar esta copia?',
      message:
        `Es del ${dayOf(backup)} y trae ${count === 1 ? '1 riego anotado' : `${count} riegos anotados`}. ` +
        'Reemplaza los ajustes, los riegos y el balance que hay ahora. Las claves guardadas en este teléfono no cambian.',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Restaurar', role: 'confirm' },
      ],
    });
    await alert.present();
    return (await alert.onDidDismiss()).role === 'confirm';
  }

  /** Una operación a la vez; si falla, se explica por qué. */
  private async run(task: () => Promise<void>, failure: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await task();
    } catch (e) {
      if (!(e instanceof BackupError)) console.error(failure, e);
      this.snackbar.show(e instanceof BackupError ? e.message : failure);
    } finally {
      this.busy.set(false);
    }
  }
}

/** "lunes 21 de diciembre" */
function dayOf(backup: Backup): string {
  return longDateEs(toISODate(new Date(backup.createdAt)));
}
