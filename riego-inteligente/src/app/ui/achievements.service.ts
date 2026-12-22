import { Injectable, effect, inject, signal } from '@angular/core';
import { IrrigationEngineService } from '../core/irrigation-engine.service';
import { type Progress, celebration } from '../core/progress';
import { STORAGE } from '../core/storage-keys';
import { StorageService } from '../core/storage.service';

/** Celebra cada logro una sola vez: el pasto lo cuenta en el panel. */
@Injectable({ providedIn: 'root' })
export class AchievementsService {
  private readonly storage = inject(StorageService);
  private readonly snap = inject(IrrigationEngineService).snapshot;

  /** Lo que dice el pasto de los logros recién conseguidos (mientras la app siga abierta). */
  readonly news = signal<string | null>(null);

  constructor() {
    effect(() => {
      const earned = this.snap()?.progress.earned;
      if (earned) void this.celebrate(earned);
    });
  }

  private async celebrate(earned: Progress['earned']): Promise<void> {
    const celebrated = await this.storage.get<string[]>(STORAGE.celebrated, []);
    const text = celebration(earned, celebrated);
    if (!text) return;
    await this.storage.set(STORAGE.celebrated, Object.keys(earned));
    this.news.set(text);
  }
}
