import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { BackgroundRunner } from '@capacitor/background-runner';
import { IrrigationEngineService } from './irrigation-engine.service';
import { RUNNER_EVENT, RUNNER_LABEL, type RunnerMeasured } from './runner-protocol';
import type { RunnerStatus } from './models';

/**
 * Worker en segundo plano (WorkManager vía @capacitor/background-runner).
 * La app le entrega una copia del estado y ajustes; el worker (runner/background.ts) cada ~15 min revisa el clima,
 * recalcula con el MISMO motor y deja al día los avisos de los próximos días y el widget, con la app cerrada.
 */
@Injectable({ providedIn: 'root' })
export class BackgroundService {
  private engine = inject(IrrigationEngineService);

  /** Cómo le fue a la última revisión en segundo plano (null fuera del teléfono). */
  async status(): Promise<RunnerStatus | null> {
    if (!Capacitor.isNativePlatform()) return null;
    try {
      return await BackgroundRunner.dispatchEvent<RunnerStatus>({ label: RUNNER_LABEL, event: RUNNER_EVENT.getStatus, details: {} });
    } catch (e) {
      return { lastRunAt: null, ok: false, error: `el worker no respondió (${e instanceof Error ? e.message : String(e)})` };
    }
  }

  async sync(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const details = await this.engine.exportForRunner();
      await BackgroundRunner.dispatchEvent({ label: RUNNER_LABEL, event: RUNNER_EVENT.syncState, details });
    } catch (e) {
      console.warn('No se pudo sincronizar con el worker en segundo plano', e);
    }
  }

  /**
   * Recoge los días que midió la estación con la app cerrada (cada consulta trae ~12 h: solo el worker alcanza a juntar
   * días completos) y corrige con ellos el balance.
   */
  async collectMeasured(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const { measured } = await BackgroundRunner.dispatchEvent<RunnerMeasured>({
        label: RUNNER_LABEL,
        event: RUNNER_EVENT.getMeasured,
        details: {},
      });
      if (measured) await this.engine.addMeasured(measured);
    } catch (e) {
      console.warn('No se pudieron recoger los días medidos por la estación', e);
    }
  }
}
