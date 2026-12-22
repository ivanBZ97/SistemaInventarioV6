import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { GRASS_W, grassRow } from './landscape-art';

let nextId = 0;

/** Hileras de pasto, de atrás (3) hacia adelante (1): cantidad de hojas, alto y ancho. */
const ROWS = {
  3: { count: 46, min: 20, max: 38, width: 8 },
  2: { count: 40, min: 22, max: 40, width: 9 },
  1: { count: 34, min: 22, max: 44, width: 11 },
} as const;

/**
 * Una hilera de pasto a todo el ancho, que se mece entera desde la raíz. Tres hileras con distinto ritmo bastan para que
 * parezca una ola: cada una es una sola capa, así la GPU la mueve sin volver a dibujar las hojas.
 */
@Component({
  selector: 'app-grass',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class]': '"row-" + row()' },
  template: `
    <svg [attr.viewBox]="'0 0 ' + width + ' ' + art().h" preserveAspectRatio="xMidYMax slice" [style.height.px]="art().h">
      <defs>
        <linearGradient [attr.id]="id + 'd'" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" class="dark" />
          <stop offset="1" class="base" />
        </linearGradient>
        <linearGradient [attr.id]="id + 'l'" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" class="light" />
          <stop offset="1" class="base" />
        </linearGradient>
      </defs>
      <path [attr.d]="art().dark" [attr.fill]="'url(#' + id + 'd)'" />
      <path [attr.d]="art().light" [attr.fill]="'url(#' + id + 'l)'" />
    </svg>
  `,
  styleUrl: './grass.component.scss',
})
export class GrassComponent {
  readonly row = input.required<1 | 2 | 3>();

  protected readonly id = `grass${++nextId}-`;
  protected readonly width = GRASS_W;
  protected readonly art = computed(() => {
    const r = ROWS[this.row()];
    return grassRow(this.row() * 2 + 1, r.count, r.min, r.max, r.width);
  });
}
