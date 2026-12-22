import { Injectable, inject } from '@angular/core';
import { type Backup, type UserData, backupFileName, createBackup, restoredData } from './backup';
import { saveTextFile } from './files';
import { DEFAULT_SETTINGS } from './irrigation-core';
import { IrrigationEngineService } from './irrigation-engine.service';
import { SensorHistoryService } from './sensor-history.service';

/** Copia de seguridad en un archivo que elige el usuario. */
@Injectable({ providedIn: 'root' })
export class BackupService {
  private engine = inject(IrrigationEngineService);
  private sensorHistory = inject(SensorHistoryService);

  /** Guarda una copia. Devuelve el nombre del archivo, o null si el usuario se arrepintió. */
  async save(): Promise<string | null> {
    const now = new Date();
    const name = backupFileName(now);
    const backup = createBackup(await this.engine.exportData(), await this.sensorHistory.load(), now);
    return (await saveTextFile(name, 'application/json', JSON.stringify(backup))) ? name : null;
  }

  /** Reemplaza los datos de la app por los de la copia. Devuelve los que había, para poder deshacerlo. */
  async restore(backup: Backup): Promise<UserData> {
    const before = await this.engine.exportData();
    // Las mediciones del sensor se suman a las que ya hay: no se repiten ni se pierde ninguna.
    await this.sensorHistory.add(backup.data.sensorHistory);
    await this.engine.importData(restoredData(backup, before.settings, DEFAULT_SETTINGS));
    return before;
  }
}
