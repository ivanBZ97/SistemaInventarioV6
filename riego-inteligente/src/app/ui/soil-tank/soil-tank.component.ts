import { ChangeDetectionStrategy, Component, afterNextRender, computed, input, signal } from '@angular/core';
import { FRINGE, GRASS_W, MAIN_ROOTS, ROOTS, STONES, wavePath } from '../landscape/landscape-art';

/** Ancho de cada onda y cuántas caben en la capa que se desliza (el doble de la pantalla, para repetir sin costura). */
const WAVE = { w: 200, count: 4, amp: 5, h: 60 };

/**
 * La tierra bajo el pasto, como un estanque: el agua llega hasta la humedad útil del suelo y una línea marca dónde toca
 * regar. Si el agua baja de la línea, falta riego. Los textos van adentro (`ng-content`).
 */
@Component({
  selector: 'app-soil-tank',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tank">
      @for (s of stones; track $index) {
        <i
          class="stone"
          [style.left.%]="s.x"
          [style.top.%]="s.y"
          [style.width.px]="2 * s.rx"
          [style.height.px]="2 * s.ry"
          [style.rotate.deg]="s.tilt"
        ></i>
      }
      <div class="water" [style.transform]="'translateY(' + (100 - shown()) + '%)'">
        <svg class="wave far" [attr.viewBox]="'0 0 800 ' + wave.h" preserveAspectRatio="none"><path [attr.d]="wavePath" /></svg>
        <svg class="wave" [attr.viewBox]="'0 0 800 ' + wave.h" preserveAspectRatio="none"><path [attr.d]="wavePath" /></svg>
      </div>
      <div
        class="mark"
        [class.under]="threshold() > 78"
        [style.bottom.%]="threshold()"
        role="meter"
        aria-label="Humedad útil del suelo"
        aria-valuemin="0"
        aria-valuemax="100"
        [attr.aria-valuenow]="percent(level())"
        [attr.aria-valuetext]="percent(level()) + ' %; se riega al llegar a ' + percent(threshold()) + ' %'"
      >
        <span>Se riega al {{ percent(threshold()) }}&nbsp;%</span>
      </div>
    </div>
    <svg class="roots" aria-hidden="true" [attr.viewBox]="'0 0 ' + width + ' 40'" preserveAspectRatio="xMidYMin slice">
      <path [attr.d]="roots" />
    </svg>
    <svg class="main-roots" aria-hidden="true" viewBox="-60 0 120 90"><path [attr.d]="mainRoots" /></svg>
    <svg class="fringe" aria-hidden="true" [attr.viewBox]="'0 0 ' + width + ' 16'" preserveAspectRatio="none">
      <path [attr.d]="fringe" />
    </svg>
    <div class="info"><ng-content /></div>
  `,
  styleUrl: './soil-tank.component.scss',
})
export class SoilTankComponent {
  /** Humedad útil del suelo (0–100). */
  readonly level = input.required<number>();
  /** Humedad a la que toca regar (0–100). */
  readonly threshold = input.required<number>();

  protected readonly percent = Math.round;
  protected readonly stones = STONES;
  protected readonly roots = ROOTS;
  protected readonly mainRoots = MAIN_ROOTS;
  protected readonly fringe = FRINGE;
  protected readonly width = GRASS_W;
  protected readonly wave = WAVE;
  protected readonly wavePath = wavePath(WAVE.w, WAVE.count, WAVE.amp, WAVE.h);

  /** Al aparecer, el agua sube desde abajo hasta su nivel. */
  private readonly ready = signal(false);
  protected readonly shown = computed(() => (this.ready() ? Math.min(100, Math.max(0, this.level())) : 0));

  constructor() {
    afterNextRender(() => requestAnimationFrame(() => this.ready.set(true)));
  }
}
