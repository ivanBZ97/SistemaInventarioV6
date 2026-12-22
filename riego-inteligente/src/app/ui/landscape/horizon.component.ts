import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Scene } from '../../core/lawn-mood';
import { ANDES, ANDES_SHADE, ANDES_SNOW, CLOUDS, FOOTHILLS, HILL, POPLARS, RANGE_BOX, poplarPath } from './landscape-art';

let nextId = 0;

/** Nubes bajas, sobre las cumbres: posición de partida (en % del ancho) y cuánto demoran en cruzar. */
const LOW_CLOUDS = [
  { id: 'a', shape: CLOUDS[0], top: -14, width: 132, from: 62, time: 120, o: 0.95 },
  { id: 'b', shape: CLOUDS[2], top: 22, width: 88, from: 6, time: 95, o: 0.8 },
  { id: 'c', shape: CLOUDS[1], top: -34, width: 176, from: -30, time: 145, o: 0.9 },
  { id: 'd', shape: CLOUDS[2], top: 4, width: 104, from: 34, time: 110, o: 0.85 },
];

/** El horizonte: la cordillera nevada, la precordillera, una loma con álamos y unas nubes que pasan. */
@Component({
  selector: 'app-horizon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    @for (c of clouds(); track c.id) {
      <svg
        class="cloud"
        [attr.viewBox]="'0 0 ' + c.shape.w + ' ' + c.shape.h"
        [style.top.px]="c.top"
        [style.width.px]="c.width"
        [style.opacity]="c.o"
        [style.--from]="c.from + 'vw'"
        [style.animation-duration.s]="c.time"
        [style.animation-delay.s]="(-c.time * (c.from + 60)) / 160"
      >
        <defs>
          <linearGradient [attr.id]="id + c.id" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class="cloud-1" />
            <stop offset="1" class="cloud-2" />
          </linearGradient>
        </defs>
        <path [attr.d]="c.shape.d" [attr.fill]="'url(#' + id + c.id + ')'" />
        <path [attr.d]="c.shape.top" class="cloud-top" />
      </svg>
    }
    <svg class="range" [attr.viewBox]="'0 0 ' + box.w + ' ' + box.h" preserveAspectRatio="xMidYMax slice">
      <defs>
        @for (g of gradients; track g) {
          <linearGradient [attr.id]="id + g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" [attr.class]="g + '-1'" />
            <stop offset="0.85" [attr.class]="g + '-2'" />
          </linearGradient>
        }
      </defs>
      <path [attr.d]="andes" [attr.fill]="'url(#' + id + 'rock)'" />
      <path [attr.d]="snow" [attr.fill]="'url(#' + id + 'snow)'" />
      <path [attr.d]="shade" class="slope" />
      <path [attr.d]="foothills" [attr.fill]="'url(#' + id + 'foothill)'" />
      <rect class="haze" y="40" [attr.width]="box.w" height="130" [attr.fill]="'url(#' + id + 'haze)'" />
      <path [attr.d]="hill" [attr.fill]="'url(#' + id + 'hill)'" />
      @for (p of poplars; track p.x) {
        <path class="tree" [attr.d]="p.d" [attr.transform]="'translate(' + p.x + ' ' + p.y + ')'" />
      }
    </svg>
  `,
  styleUrl: './horizon.component.scss',
})
export class HorizonComponent {
  readonly scene = input<Scene>('sun');
  /** Sin nubes: donde el cielo es solo una franja, quedarían cortadas. */
  readonly clear = input(false);

  protected readonly id = `horizon${++nextId}-`;
  protected readonly clouds = computed(() => {
    if (this.clear()) return [];
    return this.scene() === 'cloud' || this.scene() === 'rain' ? LOW_CLOUDS : LOW_CLOUDS.slice(0, 2);
  });
  protected readonly gradients = ['rock', 'snow', 'foothill', 'haze', 'hill'];
  protected readonly box = RANGE_BOX;
  protected readonly andes = ANDES;
  protected readonly snow = ANDES_SNOW;
  protected readonly shade = ANDES_SHADE;
  protected readonly foothills = FOOTHILLS;
  protected readonly hill = HILL;
  protected readonly poplars = POPLARS.map((p) => ({ x: p.x, y: p.y, d: poplarPath(p.h) }));
}
