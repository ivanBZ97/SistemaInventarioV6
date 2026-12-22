import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CLOUDS, noise } from '../landscape/landscape-art';
import { type SkyTheme, moonPath, moonPhase, moonVisible } from './sky-theme';

/** Estrellas (en porcentaje del cielo): fuera del rincón del texto, para que no parezcan motas sobre las letras. */
const STARS = Array.from({ length: 70 }, (_, i) => ({
  x: noise(i + 1) * 100,
  y: noise(i + 200) ** 1.3 * 46,
  r: 0.9 + noise(i + 400) * 1.7,
  o: 0.35 + noise(i + 600) * 0.65,
  twinkle: i % 5 === 0,
})).filter((s) => !(s.x < 72 && s.y > 8 && s.y < 31));

/** Nubes altas de los días nublados o con lluvia: grandes y tenues, detrás del texto. */
const HIGH_CLOUDS = [
  { shape: CLOUDS[1], top: 1, width: 300, from: 34, time: 150, o: 0.55 },
  { shape: CLOUDS[0], top: 9, width: 250, from: -22, time: 190, o: 0.4 },
  { shape: CLOUDS[1], top: 21, width: 270, from: 52, time: 170, o: 0.45 },
];

/**
 * El cielo a pantalla completa, detrás del panel: cambia con la hora (amanecer, día, atardecer, noche) y trae el sol en
 * su lugar, la luna en su fase, estrellas, nubes, lluvia o viento. Los colores salen de `_landscape-colors.scss`. Es solo
 * decoración (`aria-hidden`); con «reducir movimiento» queda quieto.
 */
@Component({
  selector: 'app-sky-backdrop',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    @if (theme().stars) {
      <div class="stars">
        @for (s of stars; track $index) {
          <i
            [class.twinkle]="s.twinkle"
            [style.left.%]="s.x"
            [style.top.%]="s.y"
            [style.width.px]="s.r"
            [style.height.px]="s.r"
            [style.opacity]="s.o"
            [style.animation-delay.s]="-$index * 0.7"
          ></i>
        }
      </div>
      @if (moon(); as d) {
        <svg class="moon" viewBox="-40 -40 80 80">
          <defs>
            <radialGradient id="moon-light" cx="0.4" cy="0.36" r="0.75">
              <stop offset="0" stop-color="#fffdf2" />
              <stop offset="1" stop-color="#cdd6ee" />
            </radialGradient>
          </defs>
          <circle r="26" class="moon-dark" />
          <path [attr.d]="d" fill="url(#moon-light)" />
        </svg>
      }
    }
    @if (theme().sun; as sun) {
      <div class="sun" [style.left.%]="sun.x" [style.top.%]="sun.y"><i class="glow"></i><i class="halo"></i><i class="disc"></i></div>
    }
    @if (theme().scene === 'cloud' || theme().scene === 'rain') {
      @for (c of clouds; track $index) {
        <svg
          class="cloud"
          [attr.viewBox]="'0 0 ' + c.shape.w + ' ' + c.shape.h"
          [style.top.%]="c.top"
          [style.width.px]="c.width"
          [style.opacity]="c.o"
          [style.--from]="c.from + 'vw'"
          [style.animation-duration.s]="c.time"
          [style.animation-delay.s]="(-c.time * (c.from + 80)) / 180"
        >
          <path [attr.d]="c.shape.d" />
        </svg>
      }
    }
    @if (theme().scene === 'rain') {
      <div class="rain far"></div>
      <div class="rain"></div>
    }
    @if (theme().scene === 'wind') {
      @for (g of [0, 1, 2]; track g) {
        <svg class="gust g{{ g }}" viewBox="0 0 220 60">
          <path d="M4 34H138C158 34 160 10 144 10C134 10 132 20 139 22" />
          <path d="M40 46H186C204 46 206 26 192 26" />
        </svg>
      }
    }
  `,
  styleUrl: './sky-backdrop.component.scss',
})
export class SkyBackdropComponent {
  readonly theme = input.required<SkyTheme>();
  /** Instante (ms): de él sale la fase de la luna. */
  readonly now = input(Date.now());

  protected readonly moon = computed(() => {
    const phase = moonPhase(this.now());
    return moonVisible(phase) ? moonPath(phase, 26) : null;
  });
  protected readonly stars = STARS;
  protected readonly clouds = HIGH_CLOUDS;
}
