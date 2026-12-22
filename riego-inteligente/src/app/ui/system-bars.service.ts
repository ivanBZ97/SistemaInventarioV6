import { Injectable } from '@angular/core';
import { Capacitor, SystemBarType, SystemBars, SystemBarsStyle } from '@capacitor/core';

/** Barras del teléfono (la hora arriba, los botones o la línea de gestos abajo): que sus íconos siempre se lean. */
@Injectable({ providedIn: 'root' })
export class SystemBarsService {
  /** Arriba siempre hay cielo: íconos claros. Abajo va el color del tema: claros u oscuros según el teléfono. */
  start(): void {
    if (!Capacitor.isNativePlatform()) return;
    void this.set(SystemBarType.StatusBar, true);
    const theme = matchMedia('(prefers-color-scheme: dark)');
    void this.set(SystemBarType.NavigationBar, theme.matches);
    theme.addEventListener('change', () => void this.set(SystemBarType.NavigationBar, theme.matches));
  }

  private async set(bar: SystemBarType, light: boolean): Promise<void> {
    try {
      await SystemBars.setStyle({ bar, style: light ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
    } catch (e) {
      console.error('No se pudo ajustar la barra del teléfono', e);
    }
  }
}
