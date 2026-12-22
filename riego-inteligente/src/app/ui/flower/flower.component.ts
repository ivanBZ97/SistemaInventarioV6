import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { FlowerKind } from '../../core/progress';

const turn = (petals: number) => Array.from({ length: petals }, (_, i) => (360 / petals) * i);

/** Una flor del jardín, con su tallo. El ancho lo pone quien la usa; mide 2:3. */
@Component({
  selector: 'app-flower',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg aria-hidden="true" viewBox="-10 -10 20 30">
      @switch (kind()) {
        @case ('copihue') {
          <path class="stem" d="M-6 20C-7 4-5-7 2-7" />
          <path class="leaf" d="M-6.6 9c-4-1-4-5-2.6-7 2.6 1.4 3.4 4 2.6 7z" />
          <path fill="#d81f4a" d="M2-8c-3 2-4.4 7-4.6 12l2.4-1.300L2 5.500l2.2-2.800L6.6 4C6.4-1 5-6 2-8z" />
          <path fill="#ff6f8d" d="M2-8C.8-4 .6 0 2 5.5 3.4 0 3.2-4 2-8z" />
        }
        @case ('tulip') {
          <path class="stem" d="M0-1V20" />
          <path class="leaf" d="M0 20C-6 16-7 10-6 5c4 3 6 8 6 15z" />
          <path fill="#f2557a" d="M-6-7C-7 1-4 4 0 4S7 1 6-7L3-4 0-9-3-4z" />
          <path fill="#ff8aa5" d="M0-9C-3-4-3 1 0 4 3 1 3-4 0-9z" />
        }
        @default {
          <path class="stem" d="M0 0V20" />
          @if (kind() === 'sunflower') {
            <path class="leaf" d="M0 13c5-1 7-4 7-7-4 0-7 3-7 7z" />
          }
          @for (a of petals[shape()]; track a) {
            <ellipse
              [attr.fill]="color()"
              [attr.cy]="kind() === 'poppy' ? -4 : -5.2"
              [attr.rx]="kind() === 'poppy' ? 4.6 : kind() === 'sunflower' ? 2 : 2.8"
              [attr.ry]="4.4"
              [attr.transform]="'rotate(' + a + ')'"
            />
          }
          <circle [attr.r]="kind() === 'sunflower' ? 4 : 2.8" [attr.fill]="center()" />
        }
      }
    </svg>
  `,
  styles: `
    :host,
    svg {
      display: block;
    }
    .stem {
      fill: none;
      stroke: var(--flower-stem, #2f8f4e);
      stroke-width: 1.6;
      stroke-linecap: round;
    }
    .leaf {
      fill: var(--flower-stem, #2f8f4e);
    }
  `,
})
export class FlowerComponent {
  readonly kind = input.required<FlowerKind>();

  protected readonly petals = { daisy: turn(6), violet: turn(5), poppy: turn(4), sunflower: turn(12) };

  protected shape(): keyof typeof this.petals {
    const kind = this.kind();
    return kind === 'copihue' || kind === 'tulip' ? 'daisy' : kind;
  }
  protected color(): string {
    return { daisy: '#ffffff', violet: '#8f6bea', poppy: '#ff5a3c', sunflower: '#ffc21a' }[this.shape()];
  }
  protected center(): string {
    return { daisy: '#ffc93c', violet: '#ffe28a', poppy: '#3b1d2a', sunflower: '#7a4218' }[this.shape()];
  }
}
