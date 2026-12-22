// El perrito del jardín: un solo dibujo para la app (dog.component) y para el widget de Android (android-art.ts).
// Mira hacia la izquierda. Sus piezas llevan nombre para que las animaciones las muevan.
import type { DogMood } from '../../core/dog';
import type { DogCoat } from '../../core/models';
import { ellipsePath } from '../mascot/mascot-art';
import type { Group, Path } from '../mascot/android-art';

/** Lienzo: las patas se apoyan en `ground`. */
export const DOG_BOX = { w: 130, h: 112, cx: 65, ground: 108 } as const;

interface Coat {
  fur: string;
  /** Orejas y patas del otro lado. */
  dark: string;
  /** Hocico, pecho y puntas de las patas. */
  light: string;
  /** Manchas del lomo y del ojo. */
  patch?: string;
  collar?: string;
  /** Bulldog francés: cabeza ancha con franja blanca, orejas paradas y cola corta. */
  bulldog?: boolean;
}

export const COATS: Record<DogCoat, Coat> = {
  bulldog: { fur: '#fbf6ec', dark: '#dccfb8', light: '#ffffff', bulldog: true },
  brown: { fur: '#b8763f', dark: '#87502a', light: '#f7e3c6', collar: '#e5484d' },
  golden: { fur: '#efb75a', dark: '#cc8c31', light: '#fff1d3', collar: '#2f7fe0' },
  black: { fur: '#4a4c57', dark: '#32343d', light: '#d9a066', collar: '#e5484d' },
  white: { fur: '#fbf6ec', dark: '#dccfb8', light: '#ffffff', collar: '#2f7fe0' },
  spotted: { fur: '#fbf6ec', dark: '#8a5530', light: '#ffffff', patch: '#a9683a', collar: '#e5484d' },
};

const INK = '#2a2320';
const LEG_TOP = 76;
/** Patas: las del otro lado se ven detrás y más oscuras. */
export const LEGS = [
  { x: 61, far: true },
  { x: 99, far: true },
  { x: 47, far: false },
  { x: 86, far: false },
] as const;

const TAIL = 'M99 58 C110 58 115 48 113 35 C112 27 122 25 124 34 C127 52 118 70 101 71 Z';
/** Entre las patas, cuando está triste. */
const TAIL_DOWN = 'M98 58 C110 58 118 69 117 84 C117 92 107 92 106 84 C106 76 104 72 97 72 Z';
const STUB = 'M101 55 C108 50 116 52 116 59 C116 66 108 70 101 70 Z';
const BODY = 'M34 68 C34 54 46 51 64 53 C86 55 105 50 108 68 C110 83 102 91 88 90 L52 91 C39 91 34 82 34 68 Z';
const HEAD = 'M9 45 C9 24 21 14 37 14 C54 14 65 25 65 43 C65 60 53 69 37 69 C20 69 9 62 9 45 Z';
const EAR_NEAR = 'M48 17 C61 10 75 21 76 40 C77 53 67 57 62 48 C58 39 51 33 48 17 Z';
const EAR_FAR = 'M23 18 C12 12 2 22 2 39 C2 50 10 52 14 44 C17 36 23 31 23 18 Z';

function leg(x: number, i: number, coat: Coat): Group {
  const far = LEGS[i].far;
  const paw = 100;
  return {
    name: `leg${i}`,
    pivot: [x, LEG_TOP],
    children: [
      {
        d: `M${x - 7} ${LEG_TOP} L${x + 7} ${LEG_TOP} L${x + 6} 102 C${x + 6} 107 ${x + 3} 108 ${x} 108 L${x - 7} 108 C${x - 13} 108 ${x - 12} 100 ${x - 6} 99 Z`,
        fill: far ? (coat.patch ? '#dccfb8' : coat.dark) : coat.fur,
      },
      ...(far
        ? []
        : [
            {
              d: `M${x - 6} ${paw - 1} L${x + 6} ${paw} L${x + 6} 102 C${x + 6} 107 ${x + 3} 108 ${x} 108 L${x - 7} 108 C${x - 13} 108 ${x - 12} 100 ${x - 6} 99 Z`,
              fill: coat.light,
            },
          ]),
    ],
  };
}

const line = (d: string, width = 2.6): Path => ({ d, stroke: INK, width });

const BULL = { fur: '#33343d', ear: '#26272e', inner: '#6d5a63', muzzle: '#8f8b92', nose: '#1d1c20' } as const;
const EYES_SHUT = 'M14 39 C16 43 23 43 25 39 M40 39 C42 43 49 43 51 39';

function tongue(d: string): Group {
  return { name: 'tongue', pivot: [28, 60], children: [{ d, fill: '#ff8296' }] };
}

/** Gira una pieza (grados) alrededor de un punto, sin animarla. */
function turned([x, y]: [number, number], degrees: number, children: Group['children']): Group {
  const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
  return { translate: [x - x * cos + y * sin, y - x * sin - y * cos], rotate: degrees, children };
}

/** Cabeza negra con la franja blanca, el hocico canoso, y una oreja con la punta doblada. */
function bulldogHead(mood: DogMood): Group {
  const sad = mood === 'sad';
  // Tristes, las orejas caen hacia los lados.
  const ears = (at: [number, number], degrees: number, children: Path[]) => (sad ? [turned(at, degrees, children)] : children);
  const eye = (x: number): Path[] => [
    { d: ellipsePath(x, 41, 6.6, 6.8), fill: '#ffffff' },
    { d: ellipsePath(x - 0.4, 41.4, 5, 5.6), fill: '#4a2f22' },
    { d: ellipsePath(x - 0.4, 41.6, 3.2, 3.8), fill: BULL.nose },
    { d: ellipsePath(x - 1.8, 40, 1.7), fill: '#ffffff' },
    // El párpado: mirada tranquila.
    { d: `M${x - 8.5} 41 C${x - 8} 31 ${x + 8} 31 ${x + 8.5} 41 C${x + 4} 36.5 ${x - 4} 36.5 ${x - 8.5} 41 Z`, fill: BULL.fur },
  ];
  return {
    name: 'head',
    pivot: [58, 62],
    children: [
      {
        name: 'earFar',
        pivot: [18, 26],
        children: ears([18, 28], -34, [
          { d: 'M9 34 C5 24 4 13 6 5 L25 5 C28 12 30 20 29 28 Z', fill: BULL.ear },
          // La punta doblada hacia adelante.
          { d: 'M5 6 C8 0 22 -1 26 5 C26 12 21 17 15 16 C9 15 4 11 5 6 Z', fill: '#4a4b56' },
        ]),
      },
      {
        name: 'earNear',
        pivot: [56, 26],
        children: ears([56, 28], 42, [
          { d: 'M43 25 C40 9 46 -7 55 -8 C66 -8 73 14 66 36 Z', fill: BULL.ear },
          { d: 'M49 20 C47 9 50 0 55 -1 C62 0 66 14 62 28 Z', fill: BULL.inner },
        ]),
      },
      { d: 'M6 46 C5 27 17 17 37 17 C57 17 69 28 68 47 C67 62 55 70 37 70 C19 70 7 62 6 46 Z', fill: BULL.fur },
      { d: 'M25 18 C31 16.5 40 16.5 45 18 C40 25 38 34 42 48 L22 48 C27 35 28 26 25 18 Z', fill: '#fbf6ec' },
      { d: ellipsePath(34, 21, 3.4, 2.4), fill: BULL.fur },
      ...(mood !== 'happy' ? [] : [tongue('M24 62 L35 62 C36 71 33 75 29.5 75 C26 75 23 71 24 62 Z')]),
      { d: 'M10 58 C10 48 20 45 31 45 C42 45 53 48 53 58 C53 67 44 70 38 67 C34 65 28 65 24 67 C18 70 10 67 10 58 Z', fill: BULL.muzzle },
      line(
        sad ? 'M31 54 L31 60 M15 66 C19 59 27 59 31 60 C35 59 43 59 47 66' : 'M31 54 L31 59 C27 65 19 66 14 62 M31 59 C35 65 43 66 49 62',
      ),
      { d: 'M22 50 C22 46 26 45 31 45 C36 45 40 46 40 50 C40 54 35 55 31 55 C27 55 22 54 22 50 Z', fill: BULL.nose },
      {
        name: 'eyes',
        pivot: [32, 41],
        children:
          mood === 'sleep'
            ? [{ ...line(EYES_SHUT, 3), stroke: '#c9c5cc' }]
            : [...eye(16), ...eye(51), ...(sad ? [{ ...line('M9 35 L23 28 M44 28 L58 35', 3.4), stroke: BULL.muzzle }] : [])],
      },
    ],
  };
}

function head(coat: Coat, mood: DogMood): Group {
  if (coat.bulldog) return bulldogHead(mood);
  const sad = mood === 'sad';
  const eye = (x: number): Path[] => [
    { d: ellipsePath(x, 38, 4.6, 5.6), fill: INK },
    { d: ellipsePath(x - 1.4, 35.8, 1.8), fill: '#ffffff' },
  ];
  // En pelajes oscuros, un halo claro para que se vean los ojos.
  const halo: Path[] = coat === COATS.black && !sad ? [20, 45].map((x) => ({ d: ellipsePath(x, 29, 4, 2.6), fill: coat.light })) : [];
  return {
    name: 'head',
    pivot: [58, 62],
    children: [
      { name: 'earFar', pivot: [21, 20], children: [{ d: EAR_FAR, fill: coat.dark }] },
      { d: HEAD, fill: coat.fur },
      ...(coat.patch ? [{ d: 'M37 15 C54 14 65 26 64 45 C58 55 40 53 36 41 C33 32 35 24 37 15 Z', fill: coat.patch }] : []),
      ...halo,
      { d: ellipsePath(27, 55, 16, 12), fill: coat.light },
      ...(mood !== 'happy' ? [] : [tongue('M23 60 L34 60 C35 71 32 74 28.5 74 C25 74 22 71 23 60 Z')]),
      line(
        sad ? 'M26 51 L26 57 M15 63 C18 57 23 57 26 57 C29 57 35 57 38 63' : 'M26 51 L26 57 C23 62 16 62 14 58 M26 57 C29 63 37 62 39 57',
      ),
      { d: 'M18 47 C18 43 34 43 34 47 C34 51 29 53 26 53 C23 53 18 51 18 47 Z', fill: INK },
      {
        name: 'eyes',
        pivot: [32, 39],
        children:
          mood === 'sleep'
            ? [line(EYES_SHUT, 3)]
            : [
                ...eye(20),
                ...eye(45),
                ...(sad ? [{ ...line('M12 32 L24 26 M41 26 L53 32', 3), stroke: coat === COATS.black ? coat.light : INK }] : []),
              ],
      },
      { name: 'earNear', pivot: [52, 20], children: [{ d: EAR_NEAR, fill: coat.dark }] },
    ],
  };
}

const FLECKS = [
  [80, 59, 2.2, 3.6],
  [86, 62, 1.5, 2.6],
  [91, 58, 2, 3],
  [78, 68, 1.3, 1.6],
  [96, 72, 1.4, 1.6],
] as const;

const HEART = 'M0 5C-9 -2 -6 -9 -1.5 -7.5C-0.6 -7.2 0 -6.4 0 -5.6C0 -6.4 0.6 -7.2 1.5 -7.5C6 -9 9 -2 0 5Z';
/** Corazones que saltan al tocarlo, en el widget (en la app los pone el componente). */
export const DOG_HEARTS = 3;

/**
 * El perrito, en su lienzo de 130 × 112. De afuera hacia adentro: `walk` lo pasea, `act` salta, `face` lo da vuelta y
 * `bob` lo hace trotar.
 */
export function dogTree(coatName: DogCoat, { mood = 'happy', hearts = false }: { mood?: DogMood; hearts?: boolean } = {}): Group {
  const coat = COATS[coatName];
  const ground: [number, number] = [DOG_BOX.cx, DOG_BOX.ground];
  const tailShape: Path = { d: coat.bulldog ? STUB : mood === 'sad' ? TAIL_DOWN : TAIL, fill: coat.patch ?? coat.fur };
  const tail: Group = {
    name: 'tail',
    pivot: [103, 65],
    children: mood === 'sad' && coat.bulldog ? [turned([103, 65], 35, [tailShape])] : [tailShape],
  };
  const body: Path[] = [
    { d: BODY, fill: coat.fur },
    ...(coat.patch ? [{ d: 'M70 53 C88 54 100 52 104 60 C100 76 80 78 72 68 C68 62 68 57 70 53 Z', fill: coat.patch }] : []),
    // Las pecas negras del lomo.
    ...(coat.bulldog ? FLECKS.map(([x, y, rx, ry]) => ({ d: ellipsePath(x, y, rx, ry), fill: BULL.fur })) : []),
    { d: 'M35 66 C39 62 53 64 54 76 C55 86 50 91 45 90 C37 88 33 77 35 66 Z', fill: coat.light },
  ];
  const collar: Path[] = coat.collar
    ? [
        { d: 'M34 65 C46 72 59 68 66 57 L70 63 C62 76 46 80 34 73 Z', fill: coat.collar },
        { d: ellipsePath(48, 77, 5), fill: '#ffd34d' },
      ]
    : [];
  const standing: Group = {
    name: 'bob',
    pivot: ground,
    children: [
      tail,
      ...[0, 1].map((i) => leg(LEGS[i].x, i, coat)),
      ...[2, 3].map((i) => leg(LEGS[i].x, i, coat)),
      ...body,
      ...collar,
      // Triste, con la cabeza gacha.
      mood === 'sad' ? { translate: [-2, 9], children: [head(coat, mood)] } : head(coat, mood),
    ],
  };
  // Echado: el cuerpo en el suelo y la cabeza sobre las patas de adelante.
  const lying: Group = {
    name: 'bob',
    pivot: ground,
    children: [
      {
        d: coat.bulldog
          ? 'M100 88 C110 85 116 90 115 96 C114 102 107 104 100 102 Z'
          : 'M100 92 C114 90 125 95 127 102 C127 108 114 108 100 107 Z',
        fill: coat.patch ?? coat.fur,
      },
      { translate: [6, 17], children: [...body, { d: ellipsePath(88, 80, 17, 11), fill: coat.patch ?? coat.dark, alpha: 0.35 }] },
      { d: ellipsePath(86, 103, 13, 5), fill: coat.light },
      { d: ellipsePath(24, 103, 15, 5), fill: coat.light },
      { translate: [0, 33], children: [head(coat, 'sleep')] },
    ],
  };
  return {
    name: 'walk',
    children: [
      { name: 'act', pivot: ground, children: [{ name: 'face', pivot: ground, children: [mood === 'sleep' ? lying : standing] }] },
      ...(hearts
        ? Array.from({ length: DOG_HEARTS }, (_, i): Group => ({
            name: `heart${i}`,
            children: [
              {
                translate: [40, 24],
                scale: [1.9, 1.9],
                children: [{ name: `heart${i}s`, d: HEART, fill: i % 2 ? '#ffd1dc' : '#ff7d95', alpha: 0 }],
              },
            ],
          }))
        : []),
    ],
  };
}
