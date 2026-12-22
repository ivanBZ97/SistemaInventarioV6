import { Injectable, Injector, effect, inject } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { IrrigationEngineService, type Snapshot } from './irrigation-engine.service';
import { widgetData } from './widget';

/** Plugin propio de la app (android/app/src/main/java/cl/riego/inteligente/widget/RiegoWidgetPlugin.java). */
interface RiegoWidgetPlugin {
  update(options: { data: string }): Promise<void>;
  status(): Promise<WidgetStatus>;
  pin(): Promise<{ requested: boolean }>;
}

export interface WidgetStatus {
  /** Cuántos hay en la pantalla de inicio. */
  installed: number;
  /** Android permite agregarlo desde la app (si no, se agrega desde la pantalla de inicio). */
  canPin: boolean;
}

const RiegoWidget = registerPlugin<RiegoWidgetPlugin>('RiegoWidget');

/**
 * Widget de la pantalla de inicio: cada vez que la app recalcula el balance le entrega lo que debe mostrar (con la app
 * cerrada lo hace el worker en segundo plano). Fuera del teléfono no hace nada.
 */
@Injectable({ providedIn: 'root' })
export class WidgetService {
  private engine = inject(IrrigationEngineService);
  private injector = inject(Injector);
  private started = false;

  /** Desde ahora, cada cálculo nuevo del balance llega al widget. */
  start(): void {
    if (this.started || !Capacitor.isNativePlatform()) return;
    this.started = true;
    effect(
      () => {
        const snap = this.engine.snapshot();
        if (snap) void this.publish(snap);
      },
      { injector: this.injector },
    );
  }

  /** Cuántos widgets hay y si se puede agregar uno desde la app; null fuera del teléfono. */
  async status(): Promise<WidgetStatus | null> {
    if (!Capacitor.isNativePlatform()) return null;
    try {
      return await RiegoWidget.status();
    } catch {
      return null;
    }
  }

  /** Pide a Android que agregue el widget: true si mostró su aviso para confirmarlo. */
  async pin(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      return (await RiegoWidget.pin()).requested;
    } catch {
      return false;
    }
  }

  private async publish(snap: Snapshot): Promise<void> {
    const data = widgetData({
      evaluation: snap.evaluation,
      next: snap.next,
      state: snap.state,
      irrigations: snap.irrigations,
      settings: snap.settings,
      today: snap.today,
      now: new Date(),
    });
    try {
      await RiegoWidget.update({ data: JSON.stringify(data) });
    } catch (e) {
      console.warn('No se pudo actualizar el widget', e);
    }
  }
}
