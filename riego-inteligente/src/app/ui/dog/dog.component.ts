import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, type OnDestroy, type OnInit, computed, input, output, signal } from '@angular/core';
import { type Dog, dogLines } from '../../core/dog';
import type { Group, Path } from '../mascot/android-art';
import { DOG_BOX, dogTree } from './dog-art';

/** Cada cuánto cambia de lugar, y cuánto demora en cruzar todo su espacio. */
const REST_MS = [5000, 11_000] as const;
const CROSS_MS = 4200;
/** Los paseos más cortos que esto (parte de su espacio) no valen la pena. */
const MIN_WALK = 0.3;
const TALK_MS = 2600;
const HOP_MS = 900;

/**
 * El perrito del jardín: pasea de un lado a otro, menea la cola y, al tocarlo, salta y ladra. Ocupa todo el ancho por
 * donde pasea. Con `still` es solo un adorno quieto (Ajustes).
 */
@Component({
  selector: 'app-dog',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #part let-node>
      @if (asGroup(node); as g) {
        <svg:g
          [class]="g.name ? 'p-' + g.name : ''"
          [attr.transform]="transformOf(g)"
          [style.transform-origin]="g.pivot ? g.pivot[0] + 'px ' + g.pivot[1] + 'px' : null"
        >
          @for (child of g.children; track $index) {
            <ng-container [ngTemplateOutlet]="part" [ngTemplateOutletContext]="{ $implicit: child }" />
          }
        </svg:g>
      } @else {
        <svg:path
          [attr.d]="node.d"
          [attr.fill]="node.fill ?? 'none'"
          [attr.stroke]="node.stroke"
          [attr.stroke-width]="node.width"
          [attr.opacity]="node.alpha"
        />
      }
    </ng-template>
    <ng-template #drawing>
      <svg [attr.viewBox]="viewBox" aria-hidden="true">
        <ng-container [ngTemplateOutlet]="part" [ngTemplateOutletContext]="{ $implicit: tree() }" />
      </svg>
    </ng-template>

    @if (still()) {
      <ng-container [ngTemplateOutlet]="drawing" />
    } @else {
      <div class="track" [style.transform]="'translateX(' + at() * 100 + '%)'" [style.transition-duration.ms]="walkMs()">
        <button type="button" class="dog" [class.walking]="walking()" [class.hop]="hopping()" [attr.aria-label]="label()" (click)="poke()">
          <span class="shadow"></span>
          <span class="side" [class.right]="facingRight()"><ng-container [ngTemplateOutlet]="drawing" /></span>
        </button>
        @for (h of hearts(); track h) {
          <i class="heart" aria-hidden="true">❤️</i>
        }
        <div role="status">
          @if (says(); as s) {
            <div class="says">{{ s }}</div>
          }
        </div>
      </div>
    }
  `,
  styleUrl: './dog.component.scss',
  host: { '[class.asleep]': 'asleep()' },
})
export class DogComponent implements OnInit, OnDestroy {
  readonly dog = input.required<Dog>();
  readonly asleep = input(false);
  readonly still = input(false);
  /** Lo tocaron. */
  readonly poked = output();
  /** Empezó o terminó de hablar. */
  readonly talking = output<boolean>();

  protected readonly viewBox = `0 0 ${DOG_BOX.w} ${DOG_BOX.h}`;
  protected readonly tree = computed(() => dogTree(this.dog().coat, { asleep: this.asleep() }));
  protected readonly label = computed(() => (this.dog().name ? `${this.dog().name}, tu perrito` : 'Tu perrito'));

  /** Dónde está (o hacia dónde va), de 0 a 1. */
  protected readonly at = signal(0.9);
  protected readonly walkMs = signal(0);
  protected readonly walking = signal(false);
  protected readonly facingRight = signal(false);
  protected readonly hopping = signal(false);
  protected readonly hearts = signal<number[]>([]);
  protected readonly says = signal('');
  private touches = 0;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  ngOnInit(): void {
    if (!this.still() && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.rest();
  }

  private rest(): void {
    const [min, max] = REST_MS;
    this.later('walk', min + Math.random() * (max - min), () => this.walk());
  }

  private walk(): void {
    if (this.asleep()) return this.rest();
    const from = this.at();
    let to = Math.random();
    if (Math.abs(to - from) < MIN_WALK) to = from > 0.5 ? from - MIN_WALK - 0.1 : from + MIN_WALK + 0.1;
    const ms = Math.abs(to - from) * CROSS_MS;
    this.facingRight.set(to > from);
    this.walkMs.set(ms);
    this.walking.set(true);
    this.at.set(to);
    this.later('walk', ms, () => {
      this.walking.set(false);
      // En la orilla derecha mira al pasto.
      if (to > 0.7) this.facingRight.set(false);
      this.rest();
    });
  }

  protected poke(): void {
    this.poked.emit();
    if (this.asleep()) return;
    const lines = dogLines(this.dog());
    this.says.set(lines[this.touches % lines.length]);
    this.touches++;
    this.talking.emit(true);
    this.later('talk', TALK_MS, () => {
      this.says.set('');
      this.talking.emit(false);
    });
    this.hearts.set([this.touches]);
    // Un instante sin la clase reinicia el salto aunque se toque varias veces seguidas.
    this.hopping.set(false);
    this.later('hop', 20, () => {
      this.hopping.set(true);
      this.later('hop', HOP_MS, () => {
        this.hopping.set(false);
        this.hearts.set([]);
      });
    });
  }

  private later(name: string, ms: number, fn: () => void): void {
    clearTimeout(this.timers.get(name));
    this.timers.set(name, setTimeout(fn, ms));
  }

  ngOnDestroy(): void {
    this.timers.forEach(clearTimeout);
  }

  protected asGroup(node: Path | Group): Group | null {
    return 'children' in node ? node : null;
  }

  protected transformOf({ translate, rotate, scale }: Group): string | null {
    const parts = [
      translate && `translate(${translate.join(' ')})`,
      rotate && `rotate(${rotate})`,
      scale && `scale(${scale.join(' ')})`,
    ].filter(Boolean);
    return parts.length ? parts.join(' ') : null;
  }
}
