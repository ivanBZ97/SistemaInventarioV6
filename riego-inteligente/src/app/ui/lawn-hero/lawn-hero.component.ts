import { ChangeDetectionStrategy, Component, type OnDestroy, computed, effect, input, signal } from '@angular/core';
import type { Mood, Scene } from '../../core/lawn-mood';
import { GluePipe } from '../glue.pipe';
import { GrassComponent } from '../landscape/grass.component';
import { HorizonComponent } from '../landscape/horizon.component';
import { noise } from '../landscape/landscape-art';
import type { MascotMood } from '../mascot/mascot-art';
import { MascotComponent } from '../mascot/mascot.component';

/** Al despertarlo de noche, cuánto se queda despierto sin que lo toquen. */
const AWAKE_MS = 15_000;
/** Lluvia de la pistola de riego al anotar un riego. */
const SPLASH_MS = 3200;

/** Gotas del riego: repartidas por todo el pasto, cada una a su tiempo. */
const DROPS = Array.from({ length: 26 }, (_, i) => ({
  x: ((i + noise(i + 5) * 0.9) / 26) * 100,
  y: 8 + noise(i + 45) * 74,
  delay: -noise(i + 85) * 0.9,
}));

/** Margaritas del pasto contento (en % del ancho y píxeles desde el borde de abajo). */
const FLOWERS = [
  { x: 6, y: 62, s: 0.8 },
  { x: 58, y: 58, s: 0.75 },
  { x: 70, y: 26, s: 1 },
  { x: 84, y: 66, s: 0.7 },
  { x: 92, y: 34, s: 0.95 },
];

/**
 * El jardín: el horizonte, el pasto en tres hileras y la mascota diciendo cómo está; debajo va la tierra (`ng-content`).
 * Se dibuja sobre el cielo de la pantalla, dentro de un elemento `.land` (de ahí salen los colores según la hora y el
 * clima).
 */
@Component({
  selector: 'app-lawn-hero',
  imports: [GluePipe, GrassComponent, HorizonComponent, MascotComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-horizon [scene]="scene()" />
    <div class="lawn">
      <app-grass class="g3" [row]="3" />
      <app-grass class="g2" [row]="2" />
      @if (shownMood() === 'happy' || shownMood() === 'sleep') {
        @for (f of flowers; track f.x) {
          <svg
            class="flower"
            aria-hidden="true"
            viewBox="-10 -10 20 30"
            [style.left.%]="f.x"
            [style.bottom.px]="f.y"
            [style.width.px]="18 * f.s"
          >
            <path class="stem" d="M0 0V20" />
            @for (a of [0, 60, 120, 180, 240, 300]; track a) {
              <ellipse class="petal" cy="-5" rx="2.8" ry="4.4" [attr.transform]="'rotate(' + a + ')'" />
            }
            <circle class="pistil" r="3" />
          </svg>
        }
      }
      <div class="actors">
        @if (watering() && !night()) {
          <svg class="rainbow" aria-hidden="true" viewBox="0 0 240 124">
            @for (c of rainbow; track c; let i = $index) {
              <path
                [attr.d]="'M' + (8 + i * 7) + ' 124a' + (112 - i * 7) + ' ' + (112 - i * 7) + ' 0 0 1 ' + (224 - i * 14) + ' 0'"
                [attr.stroke]="c"
              />
            }
          </svg>
        }
        <app-mascot [mood]="shownMood()" [watering]="watering()" [night]="night()" (poked)="poke()" />
        <div role="status">
          @for (m of [message()]; track m) {
            @if (m) {
              <div class="bubble">{{ m | glue }}</div>
            }
          }
        </div>
      </div>
      <app-grass class="g1" [row]="1" />
      @if (watering()) {
        <div class="shower" aria-hidden="true">
          @for (d of drops; track $index) {
            <i [style.left.%]="d.x" [style.top.%]="d.y" [style.animation-delay.s]="d.delay"></i>
          }
        </div>
      }
      @if (scene() === 'rain') {
        <div class="rain" aria-hidden="true"></div>
      }
    </div>
    <ng-content />
  `,
  styleUrl: './lawn-hero.component.scss',
  host: { '[class]': '"grass-" + dryness() + (compact() ? " compact" : "")' },
})
export class LawnHeroComponent implements OnDestroy {
  readonly mood = input.required<Mood>();
  readonly scene = input.required<Scene>();
  readonly messages = input<string[]>([]);
  /** De noche, si está bien, el pasto duerme. */
  readonly night = input(false);
  /** Más bajo, para las hojas inferiores. */
  readonly compact = input(false);
  /** Se está regando (cronómetro en marcha): cae agua mientras dure. */
  readonly sprinkling = input(false);

  private readonly tapIndex = signal(0);
  /** Unos segundos de agua, al anotar un riego. */
  private readonly splash = signal(false);
  private readonly awake = signal(false);
  protected readonly watering = computed(() => this.sprinkling() || this.splash());

  protected readonly shownMood = computed<MascotMood>(() => {
    const mood = this.mood();
    if (this.watering()) return 'happy';
    return this.night() && !this.awake() && (mood === 'happy' || mood === 'content') ? 'sleep' : mood;
  });
  /** Color del pasto: verde, seco o muy seco. */
  protected readonly dryness = computed(() => {
    const mood = this.watering() ? 'happy' : this.mood();
    return mood === 'thirsty' || mood === 'wilted' ? mood : 'fresh';
  });
  protected readonly message = computed(() => {
    if (this.watering()) return '¡Ahhh, qué rico! 💦';
    if (this.shownMood() === 'sleep') return 'Zzz… 😴 Tócame para despertarme.';
    const list = this.messages();
    return list.length ? list[this.tapIndex() % list.length] : '';
  });

  protected readonly drops = DROPS;
  protected readonly flowers = FLOWERS;
  protected readonly rainbow = ['#ff6b6b', '#ffb44a', '#ffe766', '#6fdc7d', '#58b7ff', '#a78bfa'];
  private splashTimer: ReturnType<typeof setTimeout> | undefined;
  private awakeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // Al cambiar de ánimo o de mensajes vuelve a decir la primera frase.
    effect(() => {
      this.messages();
      this.mood();
      this.tapIndex.set(0);
    });
  }

  /** Lo tocaron: si dormía despierta; si no, dice otra frase. */
  protected poke(): void {
    if (this.shownMood() === 'sleep') this.tapIndex.set(0);
    else this.tapIndex.update((i) => i + 1);
    this.awake.set(true);
    clearTimeout(this.awakeTimer);
    this.awakeTimer = setTimeout(() => this.awake.set(false), AWAKE_MS);
  }

  /** Celebra un riego recién anotado: agua, arcoíris y el pasto feliz. */
  water(): void {
    this.splash.set(true);
    clearTimeout(this.splashTimer);
    this.splashTimer = setTimeout(() => this.splash.set(false), SPLASH_MS);
  }

  ngOnDestroy(): void {
    clearTimeout(this.splashTimer);
    clearTimeout(this.awakeTimer);
  }
}
