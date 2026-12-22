import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { GardenService } from '../garden.service';
import { GluePipe } from '../glue.pipe';
import { InViewDirective } from '../in-view.directive';
import { GrassComponent } from '../landscape/grass.component';
import { HorizonComponent } from '../landscape/horizon.component';
import type { MascotMood } from '../mascot/mascot-art';
import { MascotComponent } from '../mascot/mascot.component';

/**
 * Una franja del jardín bajo el título de las demás pantallas (Ajustes, Riegos, Sensor): el cielo de ahora, la cordillera
 * y el pasto que se asoma con una frase. Se va al bajar.
 */
@Component({
  selector: 'app-page-scene',
  imports: [GluePipe, GrassComponent, HorizonComponent, InViewDirective, MascotComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="strip" appInView [pauseHidden]="true">
      <app-horizon [clear]="true" />
      <div class="lawn">
        <app-grass class="g3" [row]="3" />
        <app-mascot [mood]="mood()" [night]="garden.night()" [decorative]="true" />
        <app-grass class="g1" [row]="1" />
      </div>
      <p>{{ say() | glue }}</p>
    </div>
  `,
  styleUrl: './page-scene.component.scss',
  host: { '[class]': '"grass-" + dryness()' },
})
export class PageSceneComponent {
  protected readonly garden = inject(GardenService);
  /** Lo que dice el pasto en esta pantalla. */
  readonly say = input.required<string>();

  protected readonly mood = computed<MascotMood>(() => {
    const mood = this.garden.moodAt();
    return this.garden.night() && (mood === 'happy' || mood === 'content') ? 'sleep' : mood;
  });
  protected readonly dryness = computed(() => {
    const mood = this.garden.moodAt();
    return mood === 'thirsty' || mood === 'wilted' ? mood : 'fresh';
  });
}
