import { Component, type OnInit, inject } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import { BackgroundService } from './core/background.service';
import { IrrigationEngineService } from './core/irrigation-engine.service';
import { NotificationService } from './core/notification.service';
import { UpdateService } from './core/update.service';
import { WidgetService } from './core/widget.service';
import { BalanceChangesService } from './ui/balance-changes.service';
import { NewsSheetComponent } from './ui/news-sheet/news-sheet.component';
import { NewsService } from './ui/news-sheet/news.service';
import { SystemBarsService } from './ui/system-bars.service';
import { WateringService } from './ui/watering-bar/watering.service';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, NewsSheetComponent],
  template: `<ion-app><ion-router-outlet /><app-news-sheet /></ion-app>`,
})
export class AppComponent implements OnInit {
  private engine = inject(IrrigationEngineService);
  private notifications = inject(NotificationService);
  private background = inject(BackgroundService);
  private changes = inject(BalanceChangesService);
  private watering = inject(WateringService);
  private updates = inject(UpdateService);
  private widget = inject(WidgetService);
  private systemBars = inject(SystemBarsService);
  private news = inject(NewsService);

  /**
   * Arranque: el balance (es lo que se ve) y, con él listo, los avisos y el worker. Cada paso es independiente:
   * si uno falla (p. ej. Android niega un permiso), los demás siguen.
   */
  async ngOnInit(): Promise<void> {
    this.systemBars.start();
    void this.updates.check();
    // El widget de la pantalla de inicio recibe cada cálculo del balance, empezando por el primero.
    this.widget.start();
    // Los avisos se preparan en paralelo: si la app se abrió desde el botón "Ya regué" de un aviso, esa acción
    // debe tener quien la reciba cuanto antes (el motor la pone en fila detrás del primer cálculo).
    this.notifications.onWater = () => this.waterNow();
    const notificationsReady = this.step('preparar los avisos', () => this.notifications.init());
    if (Capacitor.isNativePlatform()) {
      void App.addListener('resume', () => void this.step('refrescar al volver a la app', () => this.onResume()));
    }
    await this.step('calcular el balance', () => this.engine.ready());
    await this.step('retomar el riego en curso', () => this.watering.check());
    await this.step('contar las novedades', () => this.news.showUnseen(!this.engine.snapshot()?.irrigations.length));
    await this.background.collectMeasured();
    await notificationsReady;
    await this.step('programar los avisos', () => this.changes.sync());
    // El GPS puede tardar: se revisa al final, y solo si el usuario se movió se recalcula todo.
    await this.step('revisar la ubicación', () => this.followLocation());
  }

  /** Al volver a primer plano: riego en curso, balance, avisos y worker al día. */
  private async onResume(): Promise<void> {
    await this.step('retomar el riego en curso', () => this.watering.check());
    await this.engine.refresh();
    await this.background.collectMeasured();
    await this.changes.sync();
    await this.followLocation();
  }

  /** El botón «Regar» de un aviso: el cronómetro empieza con el riego recomendado, y al terminar se anota solo. */
  private async waterNow(): Promise<void> {
    await this.engine.ready();
    await this.watering.check();
    await this.watering.startRecommended();
  }

  private async followLocation(): Promise<void> {
    if (await this.engine.updateLocationIfMoved()) await this.changes.sync();
  }

  private async step(name: string, run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (e) {
      console.error(`No se pudo ${name}`, e);
    }
  }
}
