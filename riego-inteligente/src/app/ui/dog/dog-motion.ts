// Cómo se mueve el perrito en el widget de Android (ver widget-motion.ts). Su paseo dura DOG_CYCLE_MS y se repite: se
// queda un rato en su puesto (a la derecha), cruza el jardín por detrás del pasto, vuelve, se asoma y descansa.
import { DOG_BOX, DOG_HEARTS } from './dog-art';
import { type Move, steps, sway } from '../mascot/widget-motion';

export const DOG_CYCLE_MS = 24_000;
export type DogReaction = 'jump' | 'spin';
export const DOG_REACTIONS: DogReaction[] = ['jump', 'spin'];

/** Por donde pasea: a lo ancho, del borde de la tarjeta al otro; arriba queda espacio para los saltos y los corazones. */
export const DOG_LANE = { w: 440, h: 150 } as const;
/** Dónde está el perrito en reposo dentro de la franja. */
export const DOG_HOME = { x: DOG_LANE.w - DOG_BOX.w - 4, y: DOG_LANE.h - DOG_BOX.ground } as const;
const FAR = -(DOG_HOME.x - 6);

/** Dónde se asoma por el lado del pasto, a la vuelta. */
const PEEK = -140;

/** El paseo: cada tramo parte y termina en un momento de la vuelta. Entre medio, se detiene. */
const WALKS = [
  { from: 0.36, to: 0.5, x: FAR },
  { from: 0.56, to: 0.65, x: PEEK },
  { from: 0.77, to: 0.84, x: 0 },
] as const;
const TROT_MS = 640;

type Point = [t: number, value: number];

/**
 * Una propiedad que recorre `points` en cada vuelta. La animación va de 0 a 1 y la curva hace el recorrido: sus alturas
 * son los valores mismos (Android solo exige que parta en 0,0 y termine en 1,1).
 */
function track(target: string, prop: Move['prop'], points: Point[]): Move {
  const n = (v: number) => String(Math.round(v * 1e5) / 1e5);
  const path = ['M0 0', ...points.map(([t, v]) => `L${n(t)} ${n(v)}`), 'L1 1'].join('');
  return { target, prop, from: 0, to: 1, ms: DOG_CYCLE_MS, loop: 'restart', path };
}

/** Vaivén mientras camina; quieto el resto. */
function trot(target: string, prop: Move['prop'], wave: (phase: number) => number): Move {
  const points: Point[] = [];
  for (const { from, to } of WALKS) {
    const count = Math.round(((to - from) * DOG_CYCLE_MS) / TROT_MS) * 8;
    for (let i = 0; i <= count; i++)
      points.push([from + ((to - from) * i) / count, i === 0 || i === count ? 0 : wave((i / 8) * 2 * Math.PI)]);
  }
  return track(target, prop, points);
}

/** Lo que hace siempre: menea la cola, pestañea y mueve la oreja. */
const calm = (): Move[] => [
  sway('tail', 'rotation', 15, 240),
  { target: 'eyes', prop: 'scaleY', from: 1, to: 0.08, ms: 2400, loop: 'reverse', curve: 'blink' },
  { target: 'earNear', prop: 'rotation', from: 0, to: -7, ms: 1200, loop: 'reverse' },
  { target: 'tongue', prop: 'scaleY', from: 1, to: 0.8, ms: 300, loop: 'reverse' },
];

export function dogIdleMoves(): Move[] {
  // Las patas en diagonal van juntas.
  const phase = [Math.PI, 0, 0, Math.PI];
  return [
    ...calm(),
    track(
      'walk',
      'translateX',
      WALKS.flatMap(({ from, to, x }, i): Point[] => [
        [from, i ? WALKS[i - 1].x : 0],
        [to, x],
      ]),
    ),
    // Se da vuelta en la otra punta; al empezar de nuevo la vuelta, ya en su puesto, mira otra vez al pasto.
    {
      target: 'face',
      prop: 'scaleX',
      from: 1,
      to: -1,
      ms: DOG_CYCLE_MS,
      loop: 'restart',
      path: 'M0 0L0.545 0L0.552 1L1 1',
    },
    ...phase.map((p, i) => trot(`leg${i}`, 'rotation', (a) => 24 * Math.sin(a + p))),
    trot('bob', 'translateY', (a) => -2.5 * Math.abs(Math.sin(a))),
    // Ladea la cabeza en su puesto, husmea el pasto en la otra punta y se asoma con curiosidad.
    track('head', 'rotation', [
      [0.1, 0],
      [0.11, 9],
      [0.19, 9],
      [0.2, 0],
      [0.5, 0],
      [0.51, -20],
      [0.52, -13],
      [0.53, -20],
      [0.545, 0],
      [0.66, 0],
      [0.67, 9],
      [0.74, 9],
      [0.75, 0],
    ]),
  ];
}

/** Triste, no pasea: se queda al lado del pasto, cabizbajo, y apenas mueve la cola. */
const gloom = (): Move[] => [
  sway('tail', 'rotation', 4, 1200),
  { target: 'eyes', prop: 'scaleY', from: 1, to: 0.08, ms: 2400, loop: 'reverse', curve: 'blink' },
  { target: 'bob', prop: 'scaleY', from: 1, to: 0.975, ms: 2400, loop: 'reverse' },
];
export const dogSadMoves = (): Move[] => [...gloom(), { target: 'head', prop: 'rotation', from: 2, to: -6, ms: 2400, loop: 'reverse' }];

/** Al tocarlo triste: levanta la cabeza, la mueve de lado a lado y la vuelve a bajar. */
export const dogSadTouchMoves = (): Move[] => [
  ...gloom(),
  ...steps('head', 'rotation', 2, 0, [
    [9, 350],
    [-3, 260],
    [9, 260],
    [-3, 260],
    [7, 260],
    [7, 900],
    [2, 700],
  ]),
];

/** Dormido solo respira. */
export const dogSleepMoves = (): Move[] => [{ target: 'bob', prop: 'scaleY', from: 1, to: 1.035, ms: 2400, loop: 'reverse' }];

const hearts = (at: number): Move[] =>
  Array.from({ length: DOG_HEARTS }, (_, i): Move[] => [
    { target: `heart${i}`, prop: 'translateX', from: 0, to: [-34, 4, 40][i], ms: 1000, at: at + i * 110, curve: 'out' },
    { target: `heart${i}`, prop: 'translateY', from: 0, to: [-24, -36, -24][i], ms: 1000, at: at + i * 110, curve: 'out' },
    ...steps(`heart${i}s`, 'fillAlpha', 0, at + i * 110, [
      [1, 100],
      [1, 350],
      [0, 550],
    ]),
  ]).flat();

/** Tres saltos, cada vez más bajos. */
const jump = (): Move[] => [
  ...steps('act', 'scaleY', 1, 0, [
    [0.84, 110],
    [1.06, 110],
    [1, 200],
    [0.88, 120],
    [1.04, 100],
    [1, 200],
    [0.92, 100],
    [1, 180],
  ]),
  ...steps('act', 'translateY', 0, 120, [
    [-26, 180, 'out'],
    [0, 180, 'in'],
    [0, 90],
    [-20, 160, 'out'],
    [0, 160, 'in'],
    [0, 80],
    [-10, 120, 'out'],
    [0, 120, 'in'],
  ]),
  ...steps('act', 'rotation', 0, 120, [
    [8, 180],
    [0, 180],
  ]),
  ...hearts(160),
];

/** Persigue su cola: dos vueltas con saltitos. */
const spin = (): Move[] => [
  ...steps('face', 'scaleX', 1, 60, [
    [-1, 200],
    [1, 200],
    [-1, 200],
    [1, 200],
  ]),
  ...steps('act', 'translateY', 0, 60, [
    [-9, 100, 'out'],
    [0, 100, 'in'],
    [-9, 100, 'out'],
    [0, 100, 'in'],
    [-9, 100, 'out'],
    [0, 100, 'in'],
    [-9, 100, 'out'],
    [0, 100, 'in'],
  ]),
  ...steps('head', 'rotation', 0, 950, [
    [10, 180],
    [10, 700],
    [0, 250],
  ]),
  ...hearts(700),
];

export const dogReactionMoves = (reaction: DogReaction): Move[] => [...calm(), ...(reaction === 'jump' ? jump() : spin())];
