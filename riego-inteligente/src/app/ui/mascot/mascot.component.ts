import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, type OnDestroy, computed, effect, input, output, signal, untracked } from '@angular/core';
import {
  ARM_ANGLE,
  ARM_PATH,
  BODY_PATH,
  DAISY_AT,
  DAISY_PETALS,
  type MascotMood,
  faceOf,
  layoutHair,
  paletteOf,
  puffFor,
  puffX,
} from './mascot-art';

let nextId = 0;

/**
 * El pasto mascota: su cara, color y postura muestran cómo está el jardín. Respira, parpadea, mira a los lados y se le
 * mece la melena; al tocarlo salta y suelta un corazón o una gota.
 *
 * Está hecho de capas (mechones, cuerpo, cara, ojos) que solo se mueven con `transform`: la GPU las anima sin volver a
 * dibujarlas, y el teléfono no gasta batería en eso.
 */
@Component({
  selector: 'app-mascot',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mascot.component.html',
  styleUrl: './mascot.component.scss',
  host: { '[class]': '"mood-" + mood() + (watering() ? " wet" : "")' },
})
export class MascotComponent implements OnDestroy {
  readonly mood = input.required<MascotMood>();
  /** Le está cayendo agua: se sacude contento. */
  readonly watering = input(false);
  /** De noche, con la luz de la luna. */
  readonly night = input(false);
  /** Solo adorno (encabezados): no se puede tocar. */
  readonly decorative = input(false);
  /** Lo tocaron. */
  readonly poked = output();

  protected readonly id = `mascot${++nextId}-`;
  protected readonly bodyPath = BODY_PATH;
  protected readonly armPath = ARM_PATH;
  protected readonly petals = DAISY_PETALS;
  protected readonly daisyAt = DAISY_AT;

  protected readonly palette = computed(() => paletteOf(this.mood(), this.night()));
  private readonly hair = computed(() => layoutHair(this.mood()));
  protected readonly backHair = computed(() => this.hair().filter((l) => l.row < 2));
  protected readonly fringe = computed(() => this.hair().filter((l) => l.row === 2));
  protected readonly armAngle = computed(() => ARM_ANGLE[this.mood()]);
  /** Los ojos y el sudor van en sus propias capas: parpadean y gotean solos. */
  protected readonly eyes = computed(() => faceOf(this.mood()).filter((f) => EYE_PARTS.has(f.part)));
  protected readonly sweat = computed(() => faceOf(this.mood()).filter((f) => f.part === 'sweat'));
  protected readonly face = computed(() => faceOf(this.mood()).filter((f) => !EYE_PARTS.has(f.part) && f.part !== 'sweat'));

  protected readonly bouncing = signal(false);
  /** Efectos flotantes (corazones, gotas) que salen al tocarlo. */
  protected readonly puffs = signal<{ id: number; x: number; ch: string }[]>([]);
  private puffCount = 0;
  private lastMood: MascotMood | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor() {
    // Cuando el ánimo cambia (llegó la lluvia, se regó, se secó) da un saltito: se nota que reacciona.
    effect(() => {
      const mood = this.mood();
      untracked(() => {
        if (this.lastMood !== null && mood !== this.lastMood) this.hop();
        this.lastMood = mood;
      });
    });
  }

  protected poke(): void {
    this.hop();
    const n = ++this.puffCount;
    const puff = { id: n, x: puffX(n), ch: puffFor(this.mood(), n) };
    this.puffs.update((list) => [...list.slice(-3), puff]);
    this.later(() => this.puffs.update((list) => list.filter((p) => p.id !== puff.id)), 1400);
    this.poked.emit();
  }

  private hop(): void {
    this.bouncing.set(false);
    // Un instante sin la clase reinicia la animación aunque se toque varias veces seguidas.
    this.later(() => {
      this.bouncing.set(true);
      this.later(() => this.bouncing.set(false), 800);
    }, 20);
  }

  private later(fn: () => void, ms: number): void {
    this.timers.push(setTimeout(fn, ms));
  }

  ngOnDestroy(): void {
    this.timers.forEach(clearTimeout);
  }
}

const EYE_PARTS = new Set(['eye', 'glint', 'lid']);
