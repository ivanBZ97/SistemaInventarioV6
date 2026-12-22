// El movimiento del widget de Android. Un widget no puede correr código en la pantalla de inicio, pero sí mostrar dibujos
// que se animan solos: un ProgressBar "indeterminado" echa a andar su AnimatedVectorDrawable (la mascota y el pasto) y un
// layoutAnimation mueve capas enteras (nubes, lluvia, sol, estrellas). Android los pausa cuando no están a la vista.
// Aquí se describe qué mueve cada animación; las figuras y sus nombres salen de android-art.ts y widget-scene.ts.
import type { WidgetTone } from '../../core/widget';
import { ARM_ANGLE, type MascotMood, layoutHair } from './mascot-art';
import { FRONT_BOX, TUFTS } from './widget-scene';

/** Los que saltan y se ríen al tocarlos. Dormido no: ahí un toque abre la app. */
export type TouchMood = Exclude<MascotMood, 'sleep'>;
export const TOUCH_MOODS: TouchMood[] = ['happy', 'content', 'thirsty', 'wilted'];
export type Reaction = 'jump' | 'wiggle';
export const REACTIONS: Reaction[] = ['jump', 'wiggle'];

/**
 * Lo que dura una vuelta completa de todos los vaivenes (ms): al volver de una reacción, el widget redibuja la mascota
 * justo entonces y no se nota (REACTION_MS en RiegoWidget.java).
 */
export const LOOP_MS = 4800;

export interface Move {
  target: string;
  prop: 'rotation' | 'scaleX' | 'scaleY' | 'translateX' | 'translateY' | 'fillAlpha' | 'strokeAlpha';
  from: number;
  to: number;
  ms: number;
  /** Cuándo parte (ms). */
  at?: number;
  /** Sin fin: ida y vuelta, o desde el principio cada vez. */
  loop?: 'reverse' | 'restart';
  /** Curva: por defecto parte y termina suave. */
  curve?: 'linear' | 'in' | 'out' | 'blink';
  /** Una curva a medida, en vez de `curve`. */
  path?: string;
}

const CURVES: Record<NonNullable<Move['curve']>, string> = {
  linear: 'M0 0L1 1',
  in: 'M0 0C0.5 0 0.9 0.6 1 1',
  out: 'M0 0C0.1 0.6 0.5 1 1 1',
  // Quieto casi todo el tiempo y al final un cierre rápido: ida y vuelta, es un pestañeo.
  blink: 'M0 0L0.955 0L1 1',
};

/** Vaivén parejo entre −`a` y `a`. */
export const sway = (target: string, prop: Move['prop'], a: number, ms: number): Move => ({
  target,
  prop,
  from: -a,
  to: a,
  ms,
  loop: 'reverse',
});

// ───────────── La mascota, tranquila ─────────────

/** Cuánto se mueve cada ánimo: feliz, harto; marchito, apenas. */
const ENERGY: Record<MascotMood, number> = { happy: 1, content: 0.8, thirsty: 0.55, wilted: 0.35, sleep: 0.45 };

export function idleMoves(mood: MascotMood): Move[] {
  const e = ENERGY[mood];
  const slow = mood === 'wilted' || mood === 'sleep';
  const breath = slow ? 2400 : 1200;
  const depth = mood === 'sleep' ? 0.05 : mood === 'wilted' ? -0.03 : 0.028;
  const moves: Move[] = [
    { target: 'breath', prop: 'scaleY', from: 1, to: 1 + depth, ms: breath, loop: 'reverse' },
    { target: 'breath', prop: 'scaleX', from: 1, to: 1 - depth * 0.55, ms: breath, loop: 'reverse' },
    // Mechones con ritmos y sentidos distintos: así no se mueven todos a la vez.
    ...layoutHair(mood).map((lock, i) =>
      sway(`hair${i}`, 'rotation', (i % 2 ? -1 : 1) * (1.4 + 2.2 * e) * lock.k, slow || i % 3 === 0 ? 1200 : 800),
    ),
  ];
  if (mood === 'happy') moves.push(sway('arm0', 'rotation', 13, 400), sway('arm1', 'rotation', -13, 400));
  else moves.push(sway('arm0', 'rotation', 5 * e + 2, breath), sway('arm1', 'rotation', -5 * e - 2, breath));
  if (mood !== 'happy' && mood !== 'sleep')
    moves.push({ target: 'eyes', prop: 'scaleY', from: 1, to: 0.08, ms: 2400, loop: 'reverse', curve: 'blink' });
  if (mood === 'thirsty') {
    // La gota resbala, se apaga y vuelve a salir.
    moves.push({ target: 'sweat', prop: 'translateY', from: -4, to: 26, ms: 2400, loop: 'restart', curve: 'in' });
    moves.push({ target: 'sweat0', prop: 'fillAlpha', from: 1, to: 0, ms: 2400, loop: 'restart', curve: 'in' });
    moves.push({ target: 'sweat1', prop: 'strokeAlpha', from: 0.8, to: 0, ms: 2400, loop: 'restart', curve: 'in' });
  }
  if (mood === 'sleep') {
    for (const i of [0, 1]) {
      const ms = i ? 2400 : 4800;
      moves.push({ target: `z${i}`, prop: 'translateY', from: 6, to: -14, ms, loop: 'restart', curve: 'linear' });
      moves.push({ target: `z${i}`, prop: 'translateX', from: -3, to: 5, ms, loop: 'restart', curve: 'linear' });
      moves.push({ target: `z${i}s`, prop: 'strokeAlpha', from: 1, to: 0, ms, loop: 'restart', curve: 'in' });
    }
  }
  return moves;
}

// ───────────── La mascota, al tocarla ─────────────

/** Cuántas chispas saltan (corazones o gotas) y hacia dónde vuela cada una. */
export const SPARKS = [
  { dx: -78, dy: -58 },
  { dx: -44, dy: -84 },
  { dx: 0, dy: -92 },
  { dx: 44, dy: -84 },
  { dx: 78, dy: -58 },
] as const;

/** Una propiedad que pasa por varios valores: [valor, ms, curva], partiendo de `start` en el momento `at`. */
export function steps(
  target: string,
  prop: Move['prop'],
  start: number,
  at: number,
  list: [to: number, ms: number, curve?: Move['curve']][],
): Move[] {
  let [from, t] = [start, at];
  return list.map(([to, ms, curve]) => {
    const move: Move = { target, prop, from, to, ms, at: t, curve };
    from = to;
    t += ms;
    return move;
  });
}

const sparks = (at: number, size: number): Move[] =>
  SPARKS.flatMap(({ dx, dy }, i): Move[] => [
    { target: `spark${i}`, prop: 'translateX', from: 0, to: dx * size, ms: 950, at: at + i * 30, curve: 'out' },
    { target: `spark${i}`, prop: 'translateY', from: 0, to: dy * size, ms: 950, at: at + i * 30, curve: 'out' },
    ...steps(`spark${i}s`, 'fillAlpha', 0, at + i * 30, [
      [1, 90],
      [0, 860, 'in'],
    ]),
  ]);

/** Se encoge, salta con los brazos arriba, cae, rebota chico y se calma. Con sed, salta menos. */
function jump(mood: TouchMood): Move[] {
  const e = Math.max(0.42, ENERGY[mood]);
  const squash = (k: number) => 1 - k * e;
  const wide = (k: number) => 1 + k * e;
  // Hasta dejar los brazos en alto, partiendo de donde cuelgan.
  const lift = (ARM_ANGLE[mood] + 52) * e;
  return [
    ...steps('act', 'scaleY', 1, 0, [
      [squash(0.17), 130],
      [wide(0.07), 130],
      [1, 260],
      [1, 70],
      [squash(0.16), 90, 'out'],
      [1, 180],
      [1, 260],
      [squash(0.08), 80, 'out'],
      [1, 220],
    ]),
    ...steps('act', 'scaleX', 1, 0, [
      [wide(0.13), 130],
      [squash(0.05), 130],
      [1, 260],
      [1, 70],
      [wide(0.13), 90, 'out'],
      [1, 180],
      [1, 260],
      [wide(0.06), 80, 'out'],
      [1, 220],
    ]),
    ...steps('act', 'translateY', 0, 150, [
      [-34 * e, 220, 'out'],
      [0, 220, 'in'],
      [0, 220],
      [-15 * e, 150, 'out'],
      [0, 150, 'in'],
    ]),
    ...steps('act', 'rotation', 0, 150, [
      [7 * e, 220],
      [0, 220],
      [0, 220],
      [-5 * e, 150],
      [0, 150],
    ]),
    ...steps('lift0', 'rotation', 0, 120, [
      [lift, 180, 'out'],
      [lift, 500],
      [0, 320],
    ]),
    ...steps('lift1', 'rotation', 0, 120, [
      [-lift, 180, 'out'],
      [-lift, 500],
      [0, 320],
    ]),
    ...sparks(170, 0.75 + 0.25 * e),
  ];
}

/** Cosquillas: se sacude de lado a lado, cada vez menos. */
function wiggle(mood: TouchMood): Move[] {
  const a = 11 * Math.max(0.5, ENERGY[mood]);
  return [
    ...steps('act', 'rotation', 0, 0, [
      [-a, 80],
      [a, 140],
      [-a * 0.85, 140],
      [a * 0.7, 130],
      [-a * 0.5, 130],
      [a * 0.3, 130],
      [0, 120],
    ]),
    ...steps('act', 'scaleY', 1, 0, [
      [0.92, 110],
      [1.04, 160],
      [0.95, 150],
      [1.02, 150],
      [1, 200],
    ]),
    ...steps('act', 'scaleX', 1, 0, [
      [1.07, 110],
      [0.98, 160],
      [1.04, 150],
      [0.99, 150],
      [1, 200],
    ]),
    ...steps('lift0', 'rotation', 0, 40, [
      [34, 120],
      [6, 120],
      [34, 120],
      [6, 120],
      [28, 120],
      [0, 200],
    ]),
    ...steps('lift1', 'rotation', 0, 40, [
      [-6, 120],
      [-34, 120],
      [-6, 120],
      [-34, 120],
      [-6, 120],
      [0, 200],
    ]),
    ...sparks(240, 0.9),
  ];
}

export const reactionMoves = (mood: TouchMood, reaction: Reaction): Move[] => [
  ...idleMoves(mood),
  ...(reaction === 'jump' ? jump(mood) : wiggle(mood)),
];

// ───────────── El pasto de adelante ─────────────

export const grassMoves = (): Move[] =>
  Array.from({ length: TUFTS }, (_, i) => sway(`tuft${i}`, 'rotation', (i % 2 ? -1 : 1) * (3 + ((i * 5) % 4)), [1200, 1600, 800][i % 3]));

// ───────────── XML ─────────────

const NS = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const XML = '<?xml version="1.0" encoding="utf-8"?>';
const GENERATED = '<!-- Generado por `npm run android:art` (src/app/ui/mascot/widget-motion.ts). No editar a mano. -->';
const num = (v: number) => String(Math.round(v * 1000) / 1000);

function animator(m: Move, indent: string): string {
  const attrs = [
    `android:propertyName="${m.prop}"`,
    'android:valueType="floatType"',
    `android:valueFrom="${num(m.from)}"`,
    `android:valueTo="${num(m.to)}"`,
    `android:duration="${m.ms}"`,
  ];
  if (m.at) attrs.push(`android:startOffset="${m.at}"`);
  if (m.loop) attrs.push('android:repeatCount="infinite"', `android:repeatMode="${m.loop}"`);
  const open = `${indent}<objectAnimator ${attrs.join(' ')}`;
  const path = m.path ?? (m.curve && CURVES[m.curve]);
  if (!path) return `${open} />`;
  return [
    `${open}>`,
    `${indent}    <aapt:attr name="android:interpolator">`,
    `${indent}        <pathInterpolator android:pathData="${path}" />`,
    `${indent}    </aapt:attr>`,
    `${indent}</objectAnimator>`,
  ].join('\n');
}

/** Un dibujo fijo (`drawable`) más los movimientos de sus piezas. */
export function animatedVector(drawable: string, moves: Move[]): string {
  const targets = [...new Set(moves.map((m) => m.target))];
  return [
    XML,
    GENERATED,
    `<animated-vector ${NS}`,
    '    xmlns:aapt="http://schemas.android.com/aapt"',
    `    android:drawable="@drawable/${drawable}">`,
    ...targets.flatMap((t) => [
      `    <target android:name="${t}">`,
      '        <aapt:attr name="android:animation">',
      '            <set>',
      ...moves.filter((m) => m.target === t).map((m) => animator(m, '                ')),
      '            </set>',
      '        </aapt:attr>',
      '    </target>',
    ]),
    '</animated-vector>',
    '',
  ].join('\n');
}

const live = (id: string, drawable: string, size: string, indent = '') =>
  [
    `<ProgressBar${indent ? '' : ` ${NS}`}`,
    `    android:id="@+id/${id}"`,
    '    style="@style/WidgetLive"',
    ...size.split('\n').map((l) => `    ${l}`),
    `    android:indeterminateDrawable="@drawable/${drawable}" />`,
  ]
    .map((l) => indent + l)
    .join('\n');

const file = (body: string) => [XML, GENERATED, body, ''].join('\n');

/** Capa que se mueve entera: su `layoutAnimation` parte apenas aparece. */
const moving = (anim: string, drawable: string, size: string, scale = 'centerCrop') => `    <FrameLayout
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:layoutAnimation="@anim/${anim}">

        <ImageView
${size
  .split('\n')
  .map((l) => `            ${l}`)
  .join('\n')}
            android:importantForAccessibility="no"
            android:scaleType="${scale}"
            android:src="@drawable/${drawable}" />
    </FrameLayout>`;

const FILL = 'android:layout_width="match_parent"\nandroid:layout_height="match_parent"';
/** La lluvia mide cuatro veces lo que baja en cada vuelta: así no se le ve el borde. */
const RAIN =
  'android:layout_width="480dp"\nandroid:layout_height="448dp"\nandroid:layout_gravity="top|center_horizontal"\nandroid:layout_marginTop="-112dp"';

/** El color del día o, con el cronómetro andando, el cielo despejado con agua cayendo sobre el pasto. */
export type LiveScene = WidgetTone | 'watering';

function skyLayers(tone: LiveScene): string[] {
  const still = (drawable: string) => `    <ImageView
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:importantForAccessibility="no"
        android:scaleType="centerCrop"
        android:src="@drawable/${drawable}" />`;
  switch (tone) {
    case 'watering':
      return [...skyLayers('ok'), moving('widget_rain_far', 'widget_rainfall', RAIN)];
    case 'rain':
      return [still('widget_clouds_rain'), moving('widget_rain_far', 'widget_rainfall', RAIN)];
    case 'idle':
      return [still('widget_sky_idle'), moving('widget_twinkle', 'widget_stars', FILL)];
    case 'ok':
      return [moving('widget_clouds', 'widget_sky_ok', `${FILL}\nandroid:layout_marginStart="-28dp"\nandroid:layout_marginEnd="-28dp"`)];
    default:
      return [moving('widget_sun', `widget_sky_${tone}`, FILL)];
  }
}

const group = (layers: string[]) =>
  file(`<FrameLayout ${NS}
    android:layout_width="match_parent"
    android:layout_height="match_parent">

${layers.join('\n\n')}
</FrameLayout>`);

export const skyLayout = (tone: LiveScene) => group(skyLayers(tone));

/** El pasto de adelante (y la lluvia que cae más cerca). */
export const frontLayout = (tone: LiveScene) =>
  group([
    live(
      'widget_grass',
      `widget_grass_live_${tone === 'watering' ? 'ok' : tone}`,
      `android:layout_width="${FRONT_BOX.w}dp"\nandroid:layout_height="${FRONT_BOX.h}dp"\nandroid:layout_gravity="bottom|center_horizontal"`,
      '    ',
    ),
    ...(tone === 'rain' || tone === 'watering' ? [moving('widget_rain_near', 'widget_rainfall', RAIN)] : []),
  ]);

export const mascotLayout = (drawable: string) =>
  file(
    live(
      'widget_mascot_live',
      drawable,
      'android:layout_width="@dimen/widget_mascot_width"\nandroid:layout_height="@dimen/widget_mascot_height"',
    ),
  );

/** El perrito: el widget fija el tamaño de su franja. */
export const dogLayout = (drawable: string) =>
  file(
    live('widget_dog_live', drawable, 'android:layout_width="@dimen/widget_dog_width"\nandroid:layout_height="@dimen/widget_dog_height"'),
  );
