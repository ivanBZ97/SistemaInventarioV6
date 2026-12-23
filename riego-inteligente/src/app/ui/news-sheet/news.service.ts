import { Injectable, inject, signal } from '@angular/core';
import { EDITIONS, type Edition, unseenEditions } from '../../core/changelog';
import { STORAGE } from '../../core/storage-keys';
import { StorageService } from '../../core/storage.service';

/** Novedades de la versión: se muestran solas una vez, al estrenarla, y cuando se piden en Ajustes. */
@Injectable({ providedIn: 'root' })
export class NewsService {
  private readonly storage = inject(StorageService);

  readonly isOpen = signal(false);
  readonly editions = signal<readonly Edition[]>(EDITIONS);

  /** Todas, desde Ajustes. */
  showAll(): void {
    this.editions.set(EDITIONS);
    this.isOpen.set(true);
  }

  /** Al abrir la app. A quien recién la instala (`firstRun`) no hay cambios que contarle. */
  async showUnseen(firstRun: boolean): Promise<void> {
    const seen = await this.storage.get<number | null>(STORAGE.newsSeen, null);
    const unseen = unseenEditions(seen);
    if (!unseen.length) return;
    await this.storage.set(STORAGE.newsSeen, EDITIONS[0].id);
    if (firstRun) return;
    this.editions.set(unseen);
    this.isOpen.set(true);
  }
}
