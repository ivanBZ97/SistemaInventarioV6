import { Injectable, computed, inject, signal } from '@angular/core';
import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { StorageService } from './storage.service';
import { fetchWithTimeout } from './http';
import { STORAGE } from './storage-keys';
import { APK_URL, RELEASE_API, type ReleaseInfo, parseRelease, updateAvailable } from './update';

const CHECK_EVERY_MS = 12 * 3_600_000;
const RETRY_AFTER_FAILURE_MS = 3_600_000;
/** Una red mala (portal cautivo) puede dejar la consulta colgada: se abandona a los 10 s. */
const TIMEOUT_MS = 10_000;

interface UpdateCache {
  at: number;
  ok?: boolean;
  release: ReleaseInfo | null;
}

/** Plugin propio (android/.../update/RiegoUpdatePlugin.java): baja el APK, lo comprueba y abre el instalador de Android. */
interface RiegoUpdatePlugin {
  download(options: { url: string; sha256: string; run: number }): Promise<void>;
  install(options: { run: number }): Promise<{ opened: boolean }>;
  addListener(event: 'progress', listener: (p: { percent: number }) => void): Promise<PluginListenerHandle>;
}

const RiegoUpdate = registerPlugin<RiegoUpdatePlugin>('RiegoUpdate');

/** En qué va la actualización: bajando (con su %), en manos del instalador de Android, sin permiso o fallida. */
export type UpdateStep = { step: 'download'; percent: number } | { step: 'install' | 'denied' | 'failed' };

/** Revisa en GitHub si hay un APK más nuevo (como máximo cada 12 h). */
@Injectable({ providedIn: 'root' })
export class UpdateService {
  private storage = inject(StorageService);

  readonly release = signal<ReleaseInfo | null>(null);
  readonly available = computed(() => updateAvailable(this.release()));
  /** null: aún no se revisa; si no, cuándo fue la última revisión y si resultó. */
  readonly checked = signal<{ at: number; ok: boolean } | null>(null);

  /** null: no se está actualizando. */
  readonly progress = signal<UpdateStep | null>(null);
  readonly busy = computed(() => this.progress()?.step === 'download' || this.progress()?.step === 'install');
  /** Fuera del teléfono, o si falló, queda el camino de siempre: bajar el APK con el navegador. */
  readonly byBrowser = computed(() => !Capacitor.isNativePlatform() || this.progress()?.step === 'failed');

  private inflight: Promise<void> | null = null;

  /** Baja la versión nueva y abre el instalador. Nunca falla: el resultado queda en `progress`. */
  async install(): Promise<void> {
    if (this.busy()) return;
    this.progress.set({ step: 'download', percent: 0 });
    let listener: PluginListenerHandle | undefined;
    try {
      // Lo último publicado, con su huella: pudo salir otra versión desde la revisión anterior.
      await this.check(true);
      const release = this.release();
      if (!release?.run || !release.sha256 || !this.available()) throw new Error('No hay una versión que se pueda comprobar');
      listener = await RiegoUpdate.addListener('progress', ({ percent }) => this.progress.set({ step: 'download', percent }));
      await RiegoUpdate.download({ url: APK_URL, sha256: release.sha256, run: release.run });
      this.progress.set({ step: 'install' });
      const { opened } = await RiegoUpdate.install({ run: release.run });
      this.progress.set(opened ? null : { step: 'denied' });
    } catch (e) {
      console.warn('No se pudo actualizar', e);
      this.progress.set({ step: 'failed' });
    } finally {
      void listener?.remove();
    }
  }

  /**
   * Una sola consulta a la vez (la app y Ajustes pueden pedirla juntas); una forzada ("Actualizar") espera a la que
   * esté en curso y luego consulta de verdad. Nunca falla: ante cualquier error queda lo último sabido.
   */
  check(force = false): Promise<void> {
    if (this.inflight && !force) return this.inflight;
    const run: Promise<void> = (this.inflight ?? Promise.resolve())
      .then(() => this.run(force))
      .catch(() => undefined)
      .finally(() => {
        if (this.inflight === run) this.inflight = null;
      });
    this.inflight = run;
    return run;
  }

  private async run(force: boolean): Promise<void> {
    const cache = await this.storage.get<UpdateCache | null>(STORAGE.updateCheck, null);
    const wait = cache?.ok === false ? RETRY_AFTER_FAILURE_MS : CHECK_EVERY_MS;
    if (!force && cache && Date.now() - cache.at < wait) {
      this.release.set(cache.release);
      this.checked.set({ at: cache.at, ok: cache.ok !== false });
      return;
    }
    const at = Date.now();
    try {
      const res = await fetchWithTimeout(RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } }, TIMEOUT_MS);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const release = parseRelease(await res.json());
      this.release.set(release);
      this.checked.set({ at, ok: true });
      await this.storage.set<UpdateCache>(STORAGE.updateCheck, { at, ok: true, release });
    } catch {
      // Sin red o límite de GitHub: se conserva lo último sabido y se reintenta en 1 h.
      this.release.set(cache?.release ?? null);
      this.checked.set({ at, ok: false });
      await this.storage.set<UpdateCache>(STORAGE.updateCheck, { at, ok: false, release: cache?.release ?? null }).catch(() => undefined);
    }
  }
}
