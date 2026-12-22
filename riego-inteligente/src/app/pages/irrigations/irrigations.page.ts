import { Component, computed, inject } from '@angular/core';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { addOutline, copyOutline, trashOutline, water } from 'ionicons/icons';
import { IrrigationEngineService } from '../../core/irrigation-engine.service';
import { irrigationMonths, irrigationsCsv, lastWateredText } from '../../core/irrigation-log';
import { BalanceChangesService } from '../../ui/balance-changes.service';
import { GardenService } from '../../ui/garden.service';
import { IrrigateSheetComponent } from '../../ui/irrigate-sheet/irrigate-sheet.component';
import { PageSceneComponent } from '../../ui/page-header/page-scene.component';
import { SnackbarService } from '../../ui/snackbar.service';

/** Todos los riegos anotados, por mes: agua, costo, anotar uno que faltó o borrar uno equivocado. */
@Component({
  selector: 'app-irrigations',
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IrrigateSheetComponent, PageSceneComponent],
  templateUrl: './irrigations.page.html',
  styleUrls: ['../../ui/list.scss', './irrigations.page.scss'],
  host: { '[class]': 'garden.skyClasses()' },
})
export class IrrigationsPage {
  private engine = inject(IrrigationEngineService);
  private snackbar = inject(SnackbarService);
  readonly changes = inject(BalanceChangesService);
  readonly garden = inject(GardenService);
  readonly snap = this.engine.snapshot;

  readonly months = computed(() => {
    const snap = this.snap();
    return snap ? irrigationMonths(snap.irrigations, snap.settings, snap.today) : [];
  });
  readonly say = computed(() => lastWateredText(this.snap()));
  /** Qué falta en Ajustes para ver litros o pesos. */
  readonly missing = computed(() => {
    const settings = this.snap()?.settings;
    if (!settings) return null;
    if (!settings.lawnAreaM2) return 'Indica la superficie del pasto en Ajustes → Riego para ver los litros.';
    return settings.waterPriceM3 ? null : 'Indica el precio del agua en Ajustes → Riego para ver cuánto cuesta.';
  });

  constructor() {
    addIcons({ addOutline, copyOutline, trashOutline, water });
    void this.engine.ready();
  }

  async copyCsv(): Promise<void> {
    const snap = this.snap();
    if (!snap) return;
    try {
      await navigator.clipboard.writeText(irrigationsCsv(snap.irrigations, snap.settings));
      this.snackbar.show('Riegos copiados: pégalos en una planilla (separado por punto y coma).');
    } catch {
      this.snackbar.show('No se pudo copiar al portapapeles.');
    }
  }
}
