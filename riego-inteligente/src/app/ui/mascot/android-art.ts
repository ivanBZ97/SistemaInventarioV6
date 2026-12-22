// Los dibujos de Android: el pasto mascota del widget, sus íconos y fondos, el ícono de la app y la pantalla de inicio.
// Funciones puras que producen SVG (para mirarlos y para los PNG) y VectorDrawables de Android con la misma geometría de
// la app (mascot-art.ts). `npm run android:art` escribe los archivos en android/app/src/main/res y una prueba avisa si
// quedaron desactualizados.
import { DOG_COATS, type DogMood } from '../../core/dog';
import type { DogCoat } from '../../core/models';
import type { WidgetIcon, WidgetMascot, WidgetTone } from '../../core/widget';
import { dogTree } from '../dog/dog-art';
import {
  DOG_HOME,
  DOG_LANE,
  DOG_REACTIONS,
  dogIdleMoves,
  dogReactionMoves,
  dogSadMoves,
  dogSadTouchMoves,
  dogSleepMoves,
} from '../dog/dog-motion';
import {
  ARM_ANGLE,
  ARM_AT,
  ARM_PATH,
  BODY_PATH,
  DAISY_AT,
  DAISY_PETALS,
  type FaceShape,
  type MascotMood,
  MASCOT_BOX,
  PALETTES,
  ellipsePath,
  faceOf,
  layoutHair,
} from './mascot-art';
import {
  REACTIONS,
  SPARKS,
  TOUCH_MOODS,
  animatedVector,
  dogLayout,
  frontLayout,
  grassMoves,
  idleMoves,
  mascotLayout,
  reactionMoves,
  skyLayout,
} from './widget-motion';
import {
  BACK_BOX,
  FRONT_BOX,
  LAND_BOX,
  RAINFALL_BOX,
  SCENES,
  SKY_BOX,
  SOIL_BOX,
  backGrassTree,
  frontGrassTree,
  landTree,
  rainCloudsTree,
  rainfallTree,
  skyTree,
  soilTree,
  starsTree,
} from './widget-scene';

const WHITE = '#ffffff';

// ───────────── Figuras ─────────────

type Stop = [offset: number, color: string, alpha?: number];
/** Relleno: un color o un degradado, en las coordenadas de la figura. */
type Fill =
  | string
  | { from: [x: number, y: number]; to: [x: number, y: number]; stops: Stop[] }
  | { center: [x: number, y: number]; radius: number; stops: Stop[] };

export interface Path {
  /** Para que una animación la encuentre. */
  name?: string;
  d: string;
  fill?: Fill;
  alpha?: number;
  stroke?: string;
  width?: number;
  /** Las figuras de adentro del trazado son agujeros. */
  evenOdd?: boolean;
}

/** Grupo con la transformación de un VectorDrawable: escala y giro alrededor del origen, luego traslación. */
export interface Group {
  /** Para que una animación lo encuentre; gira y crece alrededor de `pivot`. */
  name?: string;
  pivot?: [number, number];
  translate?: [number, number];
  rotate?: number;
  scale?: [number, number];
  children: (Path | Group)[];
}

const isGroup = (n: Path | Group): n is Group => 'children' in n;

/** Número corto: dos decimales como máximo y sin ceros de relleno. */
const num = (v: number) => String(Math.round(v * 100) / 100);

// ───────────── La mascota ─────────────

interface MascotOptions {
  /** Largo de las hojas respecto de la app. */
  hair?: number;
  face?: FaceShape[];
  /** Con las chispas que saltan al tocarla (solo el widget). */
  sparks?: boolean;
}

/** La mascota completa, en su lienzo de 240 × 250. */
function mascotTree(mood: MascotMood, { hair = 1, face = faceOf(mood), sparks = false }: MascotOptions = {}): Group {
  const colors = PALETTES[mood];
  const locks = layoutHair(mood);
  // Cada mechón se mece alrededor del centro del cuerpo.
  const hairOf = (rows: number[]) =>
    locks.flatMap((lock, i): Group[] => {
      if (!rows.includes(lock.row)) return [];
      const [root, tip] = colors.hair[lock.row];
      // El flequillo nace transparente: se funde con el cuerpo.
      const stops: Stop[] =
        lock.row === 2
          ? [
              [0, root, 0],
              [0.35, root, 0.9],
              [1, tip],
            ]
          : [
              [0, root],
              [1, tip],
            ];
      return [
        {
          name: `hair${i}`,
          pivot: [MASCOT_BOX.cx, 180],
          children: lock.blades.map((b): Group => ({
            translate: [b.x, b.y],
            rotate: b.rot,
            scale: [1, hair],
            children: [{ d: b.d, fill: { from: [0, 0], to: [0, -bladeLength(b.d)], stops } }],
          })),
        },
      ];
    });
  const [light, base, deep] = colors.body;
  const armShape = (side: -1 | 1): Group => ({
    translate: [MASCOT_BOX.cx + side * ARM_AT.dx, ARM_AT.y],
    rotate: side * ARM_ANGLE[mood],
    scale: [side, 1],
    children: [
      {
        d: ARM_PATH,
        fill: {
          from: [-6, 0],
          to: [22, 6],
          stops: [
            [0, deep],
            [0.6, base],
          ],
        },
      },
    ],
  });
  // Dos giros en el hombro: el vaivén de siempre y, al tocarla, los brazos arriba.
  const arm = (side: -1 | 1): Group => {
    const i = side < 0 ? 0 : 1;
    const pivot: [number, number] = [MASCOT_BOX.cx + side * ARM_AT.dx, ARM_AT.y];
    return { name: `lift${i}`, pivot, children: [{ name: `arm${i}`, pivot, children: [armShape(side)] }] };
  };
  const [eyes, sweat, rest] = [
    face.filter((f) => f.part === 'eye' || f.part === 'glint' || f.part === 'lid'),
    face.filter((f) => f.part === 'sweat'),
    face.filter((f) => !['eye', 'glint', 'lid', 'sweat'].includes(f.part)),
  ];
  const ground: [number, number] = [MASCOT_BOX.cx, MASCOT_BOX.ground];
  const breathing: Group = {
    name: 'breath',
    pivot: ground,
    children: [
      ...hairOf([0, 1]),
      arm(-1),
      arm(1),
      {
        d: BODY_PATH,
        fill: {
          center: [100, 140],
          radius: 115,
          stops: [
            [0, light],
            [0.45, base],
            [1, deep],
          ],
        },
      },
      { translate: [86, 150], rotate: -38, children: [{ d: ellipsePath(0, 0, 17, 7.5), fill: WHITE, alpha: 0.3 }] },
      ...hairOf([2]),
      ...(mood === 'happy' ? [DAISY] : []),
      ...rest,
      { name: 'eyes', pivot: [MASCOT_BOX.cx, 184], children: eyes },
      ...(sweat.length ? [{ name: 'sweat', children: sweat.map((f, i) => ({ ...f, name: `sweat${i}` })) }] : []),
    ],
  };
  return {
    children: [
      { name: 'act', pivot: ground, children: [breathing] },
      ...(mood === 'sleep' ? SLEEP_Z : []),
      ...(sparks ? sparkTree(mood) : []),
    ],
  };
}

const HEART = 'M0 5C-9 -2 -6 -9 -1.5 -7.5C-0.6 -7.2 0 -6.4 0 -5.6C0 -6.4 0.6 -7.2 1.5 -7.5C6 -9 9 -2 0 5Z';
const DROP = 'M0 -8C-3 -3 -5 0 -5 2.5A5 5 0 0 0 5 2.5C5 0 3 -3 0 -8Z';

/** Corazones o gotas que saltan al tocarla; mientras tanto, invisibles. */
function sparkTree(mood: MascotMood): Group[] {
  const thirsty = mood === 'thirsty' || mood === 'wilted';
  return SPARKS.map((_, i) => ({
    name: `spark${i}`,
    children: [
      {
        translate: [MASCOT_BOX.cx, 118],
        scale: [1.5, 1.5],
        children: [{ name: `spark${i}s`, d: thirsty ? DROP : HEART, fill: thirsty ? '#8fd3ff' : i % 2 ? '#ffd1dc' : '#ff7d95', alpha: 0 }],
      },
    ],
  }));
}

/** Largo de una hoja: la altura de su punta (el sexto punto de su primera curva). */
function bladeLength(d: string): number {
  const n = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  return Math.max(1, -n[7]);
}

const DAISY: Group = {
  translate: [DAISY_AT.x, DAISY_AT.y],
  children: [
    ...DAISY_PETALS.map((a): Group => ({ rotate: a, children: [{ d: ellipsePath(0, -9, 4.6, 7.4), fill: WHITE }] })),
    { d: ellipsePath(0, 0, 5.4), fill: '#ffc93c' },
  ],
};

/** Las "z" del pasto dormido, arriba a la derecha (blancas: van sobre un fondo oscuro). */
const SLEEP_Z: Group[] = [
  { name: 'z0', children: [{ name: 'z0s', d: 'M192 90 L205 90 L192 104 L205 104', stroke: WHITE, width: 4 }] },
  { name: 'z1', children: [{ name: 'z1s', d: 'M209 66 L219 66 L209 77 L219 77', stroke: WHITE, width: 3.4 }] },
];

// ───────────── Widget ─────────────

/** En el widget la melena va más corta: así la cara se ve más grande y el pasto cabe bajo el texto. */
export const WIDGET_HAIR = 0.58;
/**
 * Recorte de la mascota en el widget: simétrico y cortado casi donde se apoya (el pasto de adelante tapa el borde), con
 * espacio arriba y a los lados para que salte. Es el mismo para todos los ánimos: no se mueve de lugar al cambiar de cara.
 */
export const MASCOT_VIEW = { x: 2, y: 10, w: 236, h: 218 } as const;

// ───────────── Iconos (Ionicons, licencia MIT) ─────────────

const ION = {
  water:
    'M265.12 60.12a12 12 0 0 0-18.23 0C215.23 97.15 112 225.17 112 320c0 88.37 55.64 144 144 144s144-55.63 144-144c0-94.83-103.23-222.85-134.88-259.88M272 412a12 12 0 0 1-11.34-16 11.89 11.89 0 0 1 11.41-8A60.06 60.06 0 0 0 332 328.07a11.89 11.89 0 0 1 8-11.41A12 12 0 0 1 356 328a84.09 84.09 0 0 1-84 84',
  rainy:
    'M456.26 139.37c-16.77-16.73-39.17-28.41-65.17-34a16 16 0 0 1-11.19-9 142.24 142.24 0 0 0-42.19-53.21C314.48 25.39 286.23 16 256 16a140.24 140.24 0 0 0-93.5 35.32c-24.2 21.56-40.91 51.34-48.43 85.83a16.05 16.05 0 0 1-11.72 12.18c-25 6.3-35.71 12.54-49.21 24.56C34 190.93 24 214.14 24 240.8c0 30.55 11.23 55.64 32.47 72.56C75.08 328.17 100.5 336 130 336h234c33.2 0 64.11-11.46 87-32.28 23.84-21.65 37-51.67 37-84.52 0-31.49-11-59.09-31.74-79.83M112 448a16 16 0 0 1-13.3-24.88l32-48a16 16 0 0 1 26.62 17.76l-32 48A16 16 0 0 1 112 448M160 496a16 16 0 0 1-13.29-24.88l64-96a16 16 0 0 1 26.62 17.76l-64 96A16 16 0 0 1 160 496M272 448a16 16 0 0 1-13.3-24.88l32-48a16 16 0 0 1 26.62 17.76l-32 48A16 16 0 0 1 272 448M320 496a16 16 0 0 1-13.3-24.88l64-96a16 16 0 0 1 26.62 17.76l-64 96A16 16 0 0 1 320 496',
  calendar:
    'M480 128a64 64 0 0 0-64-64h-16V48.45c0-8.61-6.62-16-15.23-16.43A16 16 0 0 0 368 48v16H144V48.45c0-8.61-6.62-16-15.23-16.43A16 16 0 0 0 112 48v16H96a64 64 0 0 0-64 64v12a4 4 0 0 0 4 4h440a4 4 0 0 0 4-4ZM32 416a64 64 0 0 0 64 64h320a64 64 0 0 0 64-64V179a3 3 0 0 0-3-3H35a3 3 0 0 0-3 3Zm344-208a24 24 0 1 1-24 24 24 24 0 0 1 24-24m0 80a24 24 0 1 1-24 24 24 24 0 0 1 24-24m-80-80a24 24 0 1 1-24 24 24 24 0 0 1 24-24m0 80a24 24 0 1 1-24 24 24 24 0 0 1 24-24m0 80a24 24 0 1 1-24 24 24 24 0 0 1 24-24m-80-80a24 24 0 1 1-24 24 24 24 0 0 1 24-24m0 80a24 24 0 1 1-24 24 24 24 0 0 1 24-24m-80-80a24 24 0 1 1-24 24 24 24 0 0 1 24-24m0 80a24 24 0 1 1-24 24 24 24 0 0 1 24-24',
  time: 'M256 48C141.13 48 48 141.13 48 256s93.13 208 208 208 208-93.13 208-208S370.87 48 256 48m96 240h-96a16 16 0 0 1-16-16V128a16 16 0 0 1 32 0v128h80a16 16 0 0 1 0 32',
  moon: 'M264 480A232 232 0 0 1 32 248c0-94 54-178.28 137.61-214.67a16 16 0 0 1 21.06 21.06C181.07 76.43 176 104.66 176 136c0 110.28 89.72 200 200 200 31.34 0 59.57-5.07 81.61-14.67a16 16 0 0 1 21.06 21.06C442.28 426 358 480 264 480',
} as const;

/** Iconos blancos (lienzo 512 × 512). La gota de "hay que regar" lleva una insignia "!", como un aviso. */
function iconTree(icon: WidgetIcon): Group {
  switch (icon) {
    case 'drop':
      return {
        children: [
          { translate: [-34, -26], children: [{ d: ION.water, fill: WHITE }] },
          { d: ellipsePath(386, 392, 98), fill: SCENES.water.sky.top, stroke: WHITE, width: 26 },
          { d: 'M386 338 v58', stroke: WHITE, width: 30 },
          { d: ellipsePath(386, 444, 17), fill: WHITE },
        ],
      };
    case 'rain':
      return { children: [{ d: ION.rainy, fill: WHITE }] };
    case 'calendar':
      return { children: [{ d: ION.calendar, fill: WHITE }] };
    case 'clock':
      return { children: [{ d: ION.time, fill: WHITE }] };
    case 'moon':
      return { children: [{ d: ION.moon, fill: WHITE }] };
  }
}

// ───────────── Ícono de la app y pantalla de inicio ─────────────

/** Lienzo de un ícono adaptable: Android recorta el centro (72 de 108) con la forma que use el teléfono. */
export const ICON_SIZE = 108;

/** Los ojos abiertos de "content" con la sonrisa de "happy": se reconoce hasta en chiquito. */
const ICON_FACE: FaceShape[] = [
  ...faceOf('happy').filter((f) => f.part === 'cheek' || f.part === 'mouth' || f.part === 'tongue'),
  ...faceOf('content').filter((f) => f.part === 'eye' || f.part === 'glint'),
];

/** La mascota en el centro del lienzo de un ícono. */
const iconMascot = (scale: number, y: number, children: (Path | Group)[]): Group => ({
  translate: [ICON_SIZE / 2 - MASCOT_BOX.cx * scale, y],
  scale: [scale, scale],
  children,
});

const ICON_SCALE = 0.4;
const ICON_Y = -2;
const ICON_HAIR = 0.64;

const launcherForeground = (): Group => iconMascot(ICON_SCALE, ICON_Y, [mascotTree('content', { hair: ICON_HAIR, face: ICON_FACE })]);

/** El cielo del día con un resplandor detrás de la melena, y una loma de pasto. */
const launcherBackground = (): Group => ({
  children: [
    {
      d: `M0 0H${ICON_SIZE}V${ICON_SIZE}H0Z`,
      fill: {
        from: [0, 12],
        to: [0, 96],
        stops: [
          [0, '#2f86ee'],
          [1, '#a9ddff'],
        ],
      },
    },
    {
      d: ellipsePath(54, 50, 46),
      fill: {
        center: [54, 50],
        radius: 46,
        stops: [
          [0, '#ffffff', 0.75],
          [1, '#ffffff', 0],
        ],
      },
    },
    {
      d: 'M0 82 Q54 68 108 82 V108 H0 Z',
      fill: {
        from: [0, 74],
        to: [0, 96],
        stops: [
          [0, '#2f9a55'],
          [1, '#17683a'],
        ],
      },
    },
  ],
});

/** Íconos con el color del tema (Android 13+): la silueta, con los ojos y la boca calados. */
function launcherMonochrome(): Group {
  const hair = layoutHair('content').filter((l) => l.row < 2);
  const holes = ICON_FACE.filter((f) => f.part === 'eye' || f.part === 'mouth').map((f) => f.d);
  return iconMascot(ICON_SCALE, ICON_Y, [
    ...hair.flatMap((l) =>
      l.blades.map((b): Group => ({
        translate: [b.x, b.y],
        rotate: b.rot,
        scale: [1, ICON_HAIR],
        children: [{ d: b.d, fill: WHITE, alpha: l.row === 0 ? 0.55 : 0.8 }],
      })),
    ),
    { d: [BODY_PATH, ...holes].join(' '), fill: WHITE, evenOdd: true },
  ]);
}

/** Pantalla de inicio (lienzo 288 × 288; Android muestra un círculo de 192 en el centro). */
const splashTree = (): Group => ({
  translate: [144 - MASCOT_BOX.cx * 0.74, 48],
  scale: [0.74, 0.74],
  children: [mascotTree('content', { hair: 0.82, face: ICON_FACE })],
});

// ───────────── SVG ─────────────

/** Convierte un árbol en SVG; los degradados se juntan en `defs`. */
export function svgOf(tree: Group, view: { x: number; y: number; w: number; h: number }, id: string, extra = ''): string {
  const defs: string[] = [];
  const stopsOf = (stops: Stop[]) =>
    stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a === undefined ? '' : ` stop-opacity="${a}"`}/>`).join('');
  const paint = (fill: Fill | undefined): string => {
    if (!fill || typeof fill === 'string') return fill ?? 'none';
    const ref = `${id}${defs.length}`;
    defs.push(
      'center' in fill
        ? `<radialGradient id="${ref}" gradientUnits="userSpaceOnUse" cx="${num(fill.center[0])}" cy="${num(fill.center[1])}" r="${num(fill.radius)}">${stopsOf(fill.stops)}</radialGradient>`
        : `<linearGradient id="${ref}" gradientUnits="userSpaceOnUse" x1="${num(fill.from[0])}" y1="${num(fill.from[1])}" x2="${num(fill.to[0])}" y2="${num(fill.to[1])}">${stopsOf(fill.stops)}</linearGradient>`,
    );
    return `url(#${ref})`;
  };
  const node = (n: Path | Group): string => {
    if (isGroup(n)) {
      const parts: string[] = [];
      if (n.translate) parts.push(`translate(${num(n.translate[0])} ${num(n.translate[1])})`);
      if (n.rotate) parts.push(`rotate(${num(n.rotate)})`);
      if (n.scale) parts.push(`scale(${num(n.scale[0])} ${num(n.scale[1])})`);
      return `<g${parts.length ? ` transform="${parts.join(' ')}"` : ''}>${n.children.map(node).join('')}</g>`;
    }
    const attrs = [`d="${n.d}"`, `fill="${paint(n.fill)}"`];
    if (n.evenOdd) attrs.push('fill-rule="evenodd"');
    if (n.alpha !== undefined) attrs.push(`opacity="${n.alpha}"`);
    if (n.stroke) attrs.push(`stroke="${n.stroke}"`, `stroke-width="${n.width}"`, 'stroke-linecap="round"', 'stroke-linejoin="round"');
    return `<path ${attrs.join(' ')}/>`;
  };
  const body = node(tree);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.x} ${view.y} ${view.w} ${view.h}"${extra}><defs>${defs.join('')}</defs>${body}</svg>`;
}

/** La mascota del widget como SVG, con el mismo recorte que el VectorDrawable. */
export function mascotSvg(mood: WidgetMascot): string {
  return svgOf(mascotTree(mood, { hair: WIDGET_HAIR, sparks: mood !== 'sleep' }), MASCOT_VIEW, `m-${mood}-`);
}

export function iconSvg(icon: WidgetIcon): string {
  return svgOf(iconTree(icon), { x: 0, y: 0, w: 512, h: 512 }, `i-${icon}-`);
}

/** El ícono de la app ya recortado (72 de 108), para los PNG de Android 7. */
export function launcherSvg(): string {
  const tree: Group = { children: [launcherBackground(), launcherForeground()] };
  return svgOf(tree, { x: 18, y: 18, w: 72, h: 72 }, 'l-');
}

export function monochromeSvg(): string {
  return svgOf(launcherMonochrome(), { x: 18, y: 18, w: 72, h: 72 }, 'n-');
}

export function splashSvg(): string {
  return svgOf(splashTree(), { x: 0, y: 0, w: 288, h: 288 }, 's-');
}

// ───────────── VectorDrawable (Android) ─────────────

const GENERATED = '<!-- Generado por `npm run android:art` (src/app/ui/mascot/android-art.ts). No editar a mano. -->';

/** "#rrggbb" y su opacidad → "#aarrggbb" */
const argb = (color: string, alpha = 1) =>
  alpha === 1
    ? color
    : `#${Math.round(alpha * 255)
        .toString(16)
        .padStart(2, '0')}${color.slice(1)}`;

function gradientXml(fill: Exclude<Fill, string>, indent: string): string {
  const shape =
    'center' in fill
      ? `android:type="radial" android:centerX="${num(fill.center[0])}" android:centerY="${num(fill.center[1])}" android:gradientRadius="${num(fill.radius)}"`
      : `android:type="linear" android:startX="${num(fill.from[0])}" android:startY="${num(fill.from[1])}" android:endX="${num(fill.to[0])}" android:endY="${num(fill.to[1])}"`;
  return [
    `${indent}<aapt:attr name="android:fillColor">`,
    `${indent}    <gradient ${shape}>`,
    ...fill.stops.map(([o, c, a]) => `${indent}        <item android:offset="${o}" android:color="${argb(c, a)}" />`),
    `${indent}    </gradient>`,
    `${indent}</aapt:attr>`,
  ].join('\n');
}

function vectorNode(n: Path | Group, indent: string): string {
  if (isGroup(n)) {
    const attrs: string[] = [];
    if (n.name) attrs.push(`android:name="${n.name}"`);
    if (n.pivot) attrs.push(`android:pivotX="${num(n.pivot[0])}"`, `android:pivotY="${num(n.pivot[1])}"`);
    if (n.translate) attrs.push(`android:translateX="${num(n.translate[0])}"`, `android:translateY="${num(n.translate[1])}"`);
    if (n.rotate) attrs.push(`android:rotation="${num(n.rotate)}"`);
    if (n.scale && n.scale[0] !== 1) attrs.push(`android:scaleX="${num(n.scale[0])}"`);
    if (n.scale && n.scale[1] !== 1) attrs.push(`android:scaleY="${num(n.scale[1])}"`);
    const inner = n.children.map((c) => vectorNode(c, indent + '    ')).join('\n');
    return `${indent}<group${attrs.map((a) => ` ${a}`).join('')}>\n${inner}\n${indent}</group>`;
  }
  const attrs = [...(n.name ? [`android:name="${n.name}"`] : []), `android:pathData="${n.d}"`];
  if (typeof n.fill === 'string') attrs.push(`android:fillColor="${n.fill}"`);
  if (n.evenOdd) attrs.push('android:fillType="evenOdd"');
  if (n.alpha !== undefined) attrs.push(`android:${n.stroke ? 'stroke' : 'fill'}Alpha="${n.alpha}"`);
  if (n.stroke) {
    attrs.push(
      `android:strokeColor="${n.stroke}"`,
      `android:strokeWidth="${num(n.width ?? 1)}"`,
      'android:strokeLineCap="round"',
      'android:strokeLineJoin="round"',
    );
  }
  const open = `${indent}<path ${attrs.join(`\n${indent}    `)}`;
  return n.fill && typeof n.fill !== 'string' ? `${open}>\n${gradientXml(n.fill, indent + '    ')}\n${indent}</path>` : `${open} />`;
}

function vector(widthDp: number, heightDp: number, viewport: { x: number; y: number; w: number; h: number }, tree: Group): string {
  const shifted: Group = viewport.x || viewport.y ? { translate: [-viewport.x, -viewport.y], children: [tree] } : tree;
  const body = vectorNode(shifted, '    ');
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    GENERATED,
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"${body.includes('<aapt:attr') ? '\n    xmlns:aapt="http://schemas.android.com/aapt"' : ''}`,
    `    android:width="${num(widthDp)}dp"`,
    `    android:height="${num(heightDp)}dp"`,
    `    android:viewportWidth="${num(viewport.w)}"`,
    `    android:viewportHeight="${num(viewport.h)}">`,
    body,
    '</vector>',
    '',
  ].join('\n');
}

/** Mascota: 0,5 dp por unidad del lienzo (el widget fija el alto y el ancho sigue la proporción). */
export function mascotVector(mood: WidgetMascot): string {
  const v = MASCOT_VIEW;
  return vector(v.w / 2, v.h / 2, v, mascotTree(mood, { hair: WIDGET_HAIR, sparks: mood !== 'sleep' }));
}

export function iconVector(icon: WidgetIcon): string {
  return vector(24, 24, { x: 0, y: 0, w: 512, h: 512 }, iconTree(icon));
}

/** El perrito en su puesto, dentro de la franja por donde pasea (el widget fija el tamaño). */
export function dogVector(coat: DogCoat, mood: DogMood): string {
  const tree: Group = { translate: [DOG_HOME.x, DOG_HOME.y], children: [dogTree(coat, { mood, hearts: mood === 'happy' })] };
  return vector(DOG_LANE.w / 2.5, DOG_LANE.h / 2.5, { x: 0, y: 0, ...DOG_LANE }, tree);
}

/** Hasta dónde llega el cielo que va detrás de los textos (del alto de la tarjeta). */
export const SKY_MID = 0.56;

/** Cielo de un estado: degradado vertical con las esquinas del sistema (ver values-v31/widget.xml). */
export function backgroundShape(tone: WidgetTone): string {
  const { top, mid, low } = SCENES[tone].sky;
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    GENERATED,
    '<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">',
    `    <gradient android:angle="270" android:startColor="${top}" android:centerColor="${mid}" android:centerY="${SKY_MID}" android:endColor="${low}" />`,
    '    <corners android:radius="@dimen/widget_radius" />',
    '</shape>',
    '',
  ].join('\n');
}

/** Las capas del paisaje, de atrás hacia adelante; la mascota va entre `back` y `front`. */
export const WIDGET_LAYERS = {
  sky: { box: SKY_BOX, tree: skyTree },
  land: { box: LAND_BOX, tree: landTree },
  back: { box: BACK_BOX, tree: backGrassTree },
  front: { box: FRONT_BOX, tree: frontGrassTree },
  soil: { box: SOIL_BOX, tree: soilTree },
} as const;
export type WidgetLayer = keyof typeof WIDGET_LAYERS;

/** Una capa del paisaje: se dibuja a 1 dp por unidad y el widget la recorta a su ancho. */
export function sceneVector(layer: WidgetLayer, tone: WidgetTone): string {
  const { box, tree } = WIDGET_LAYERS[layer];
  return vector(box.w, box.h, { x: 0, y: 0, ...box }, tree(tone));
}

export function sceneSvg(layer: WidgetLayer, tone: WidgetTone): string {
  const { box, tree } = WIDGET_LAYERS[layer];
  return svgOf(tree(tone), { x: 0, y: 0, ...box }, `w-${layer}-`, ' preserveAspectRatio="xMidYMax slice"');
}

export const WIDGET_TONES: WidgetTone[] = ['water', 'soon', 'ok', 'rain', 'idle'];
export const WIDGET_ICONS: WidgetIcon[] = ['drop', 'rain', 'calendar', 'clock', 'moon'];
export const WIDGET_MASCOTS: WidgetMascot[] = ['happy', 'content', 'thirsty', 'wilted', 'sleep'];

/** Todos los recursos que se generan (dibujos, animaciones y sus vistas): ruta dentro de `res/` → contenido. */
export function androidDrawables(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of WIDGET_TONES) {
    out[`drawable/widget_bg_${t}.xml`] = backgroundShape(t);
    for (const layer of Object.keys(WIDGET_LAYERS) as WidgetLayer[]) out[`drawable/widget_${layer}_${t}.xml`] = sceneVector(layer, t);
  }
  for (const i of WIDGET_ICONS) out[`drawable/widget_ic_${i}.xml`] = iconVector(i);
  for (const m of WIDGET_MASCOTS) out[`drawable/widget_mascot_${m}.xml`] = mascotVector(m);
  // Lo que se mueve (ver widget-motion.ts).
  const layer = (box: { w: number; h: number }, tree: Group) => vector(box.w, box.h, { x: 0, y: 0, ...box }, tree);
  out['drawable/widget_clouds_rain.xml'] = layer(SKY_BOX, rainCloudsTree());
  out['drawable/widget_rainfall.xml'] = layer(RAINFALL_BOX, rainfallTree());
  out['drawable/widget_stars.xml'] = layer(SKY_BOX, starsTree());
  for (const t of WIDGET_TONES) {
    out[`drawable/widget_grass_live_${t}.xml`] = animatedVector(`widget_front_${t}`, grassMoves());
    out[`layout/widget_live_sky_${t}.xml`] = skyLayout(t);
    out[`layout/widget_live_front_${t}.xml`] = frontLayout(t);
  }
  for (const [name, layout] of [
    ['sky', skyLayout],
    ['front', frontLayout],
  ] as const) {
    out[`layout/widget_live_${name}_watering.xml`] = layout('watering');
  }
  const mascot = (name: string, mood: WidgetMascot, moves: ReturnType<typeof idleMoves>) => {
    out[`drawable/widget_live_${name}.xml`] = animatedVector(`widget_mascot_${mood}`, moves);
    out[`layout/widget_live_${name}.xml`] = mascotLayout(`widget_live_${name}`);
  };
  for (const m of WIDGET_MASCOTS) mascot(m, m, idleMoves(m));
  for (const m of TOUCH_MOODS) for (const r of REACTIONS) mascot(`${m}_${r}`, m, reactionMoves(m, r));
  // El perrito: quieto, paseando, triste, dormido y sus reacciones, en cada color.
  for (const { value: coat } of DOG_COATS) {
    out[`drawable/widget_dog_${coat}.xml`] = dogVector(coat, 'happy');
    out[`drawable/widget_dog_${coat}_sad.xml`] = dogVector(coat, 'sad');
    out[`drawable/widget_dog_${coat}_sleep.xml`] = dogVector(coat, 'sleep');
    const dog = (name: string, drawable: string, moves: ReturnType<typeof idleMoves>) => {
      out[`drawable/widget_live_dog_${name}.xml`] = animatedVector(drawable, moves);
      out[`layout/widget_live_dog_${name}.xml`] = dogLayout(`widget_live_dog_${name}`);
    };
    dog(coat, `widget_dog_${coat}`, dogIdleMoves());
    dog(`${coat}_sad`, `widget_dog_${coat}_sad`, dogSadMoves());
    dog(`${coat}_sad_touch`, `widget_dog_${coat}_sad`, dogSadTouchMoves());
    dog(`${coat}_sleep`, `widget_dog_${coat}_sleep`, dogSleepMoves());
    for (const r of DOG_REACTIONS) dog(`${coat}_${r}`, `widget_dog_${coat}`, dogReactionMoves(r));
  }
  const icon = { x: 0, y: 0, w: ICON_SIZE, h: ICON_SIZE };
  out['drawable/ic_launcher_background.xml'] = vector(ICON_SIZE, ICON_SIZE, icon, launcherBackground());
  out['drawable/ic_launcher_foreground.xml'] = vector(ICON_SIZE, ICON_SIZE, icon, launcherForeground());
  out['drawable/ic_launcher_monochrome.xml'] = vector(ICON_SIZE, ICON_SIZE, icon, launcherMonochrome());
  out['drawable/ic_splash.xml'] = vector(288, 288, { x: 0, y: 0, w: 288, h: 288 }, splashTree());
  return out;
}
