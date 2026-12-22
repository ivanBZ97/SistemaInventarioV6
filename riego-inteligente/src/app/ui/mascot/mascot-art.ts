// El pasto mascota: su forma, sus colores y su cara en cada ánimo. Es un solo dibujo para la app (mascot.component) y
// para Android: el widget, el ícono y la pantalla de inicio (android-art.ts). Funciones puras: geometría en un lienzo de
// 240 × 250.
import type { Mood } from '../../core/lawn-mood';

/** Los ánimos del pasto y, sin datos frescos (widget), dormido. */
export type MascotMood = Mood | 'sleep';

/** Lienzo: el cuerpo se apoya en `ground` y la melena llega casi hasta arriba. */
export const MASCOT_BOX = { w: 240, h: 250, cx: 120, ground: 236 } as const;

/** Cuerpo: una gota ancha y baja, como una champa de pasto recién sacada. */
export const BODY_PATH = 'M120 110 C160 110 192 146 192 188 C192 221 163 236 120 236 C77 236 48 221 48 188 C48 146 80 110 120 110 Z';

// ───────────── Colores ─────────────

export interface MascotPalette {
  /** Volumen del cuerpo: luz, base y sombra. */
  body: [light: string, base: string, deep: string];
  /** Hojas de atrás, del medio y de adelante: de la base a la punta. */
  hair: [back: Tip, mid: Tip, front: Tip];
}
type Tip = [root: string, tip: string];

const GREEN: MascotPalette = {
  body: ['#b4f3b4', '#5ccb7f', '#2a9a5b'],
  hair: [
    ['#1c7a47', '#3aa862'],
    ['#2f9f5d', '#7bdc92'],
    ['#57c47b', '#b6f3b4'],
  ],
};

export const PALETTES: Record<MascotMood, MascotPalette> = {
  happy: GREEN,
  content: {
    body: ['#a6e9ad', '#52bd77', '#278f56'],
    hair: [
      ['#1b7244', '#369a5b'],
      ['#2c9357', '#6fcd88'],
      ['#4fb673', '#a6e6a9'],
    ],
  },
  thirsty: {
    body: ['#f3f2ad', '#d2d066', '#a09a3d'],
    hair: [
      ['#7d7f31', '#a9a946'],
      ['#a8a944', '#dcdb7f'],
      ['#c6c55b', '#f0efab'],
    ],
  },
  wilted: {
    body: ['#f3e4b6', '#d3b876', '#a1854a'],
    hair: [
      ['#7f6838', '#a88d50'],
      ['#a58a4d', '#d3ba7f'],
      ['#c3a767', '#ecd9a6'],
    ],
  },
  sleep: GREEN,
};

/** Mezcla dos colores `#rrggbb`: `t` = 0 deja el primero, 1 el segundo. */
export function mix(a: string, b: string, t: number): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  return (
    '#' +
    [0, 1, 2]
      .map((i) =>
        Math.round(part(a, i) + (part(b, i) - part(a, i)) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

/** Los colores del ánimo; de noche, con la luz azulada de la luna. */
export function paletteOf(mood: MascotMood, night = false): MascotPalette {
  const p = PALETTES[mood];
  if (!night) return p;
  const dim = (c: string) => mix(c, '#12275a', 0.3);
  const tip = ([root, end]: Tip): Tip => [dim(root), dim(end)];
  return { body: [dim(p.body[0]), dim(p.body[1]), dim(p.body[2])], hair: [tip(p.hair[0]), tip(p.hair[1]), tip(p.hair[2])] };
}

export const INK = '#12321f';
const CHEEK = '#ff8f9f';
const TONGUE = '#ff8a97';
const MOUTH = '#5d2130';
const SWEAT = '#5bb8f7';

// ───────────── Melena ─────────────

/** Cuánto se abren las hojas hacia los lados (grados): tiesas si está bien, caídas si tiene sed. */
const DROOP: Record<MascotMood, number> = { happy: 0, content: 3, thirsty: 20, wilted: 46, sleep: 8 };
/** Las hojas secas además se acortan. */
const SHRINK: Record<MascotMood, number> = { happy: 1, content: 0.98, thirsty: 0.94, wilted: 0.88, sleep: 0.96 };

export interface HairBlade {
  /** Contorno de la hoja, con su base en el origen (0, 0). */
  d: string;
  /** Posición de la base y giro en reposo (caída según el ánimo). */
  x: number;
  y: number;
  rot: number;
}

/** Hojas que se mecen juntas. La melena se mueve por mechones: cada uno es una capa y la GPU la gira sin redibujarla. */
export interface HairLock {
  /** 0: atrás · 1: medio · 2: adelante (tapa el nacimiento de la melena). */
  row: 0 | 1 | 2;
  blades: HairBlade[];
  /** Duración del vaivén (segundos), desfase (negativo: ya va a medio camino) y cuánto se mece. */
  dur: number;
  delay: number;
  k: number;
}

interface Row {
  count: number;
  /** Radio y centro del arco donde nacen, y hasta qué ángulo (grados) llega a cada lado. */
  radius: number;
  cy: number;
  spread: number;
  length: number;
  width: number;
}

const ROWS: Row[] = [
  { count: 9, radius: 58, cy: 178, spread: 74, length: 98, width: 21 },
  { count: 8, radius: 60, cy: 182, spread: 62, length: 82, width: 21 },
  { count: 5, radius: 52, cy: 184, spread: 38, length: 46, width: 18 },
];

const n1 = (v: number) => String(Math.round(v * 10) / 10);

/** Contorno de una hoja que nace en (0, 0), mide `len` y se curva `bend` hacia un lado en la punta. */
export function bladePath(len: number, width: number, bend: number): string {
  const w = width / 2;
  return (
    `M${n1(-w)} 0 C${n1(-w * 1.15)} ${n1(-len * 0.42)} ${n1(bend * 0.3 - w * 0.75)} ${n1(-len * 0.78)} ${n1(bend)} ${n1(-len)} ` +
    `C${n1(bend * 0.42 + w * 0.8)} ${n1(-len * 0.72)} ${n1(w * 1.25)} ${n1(-len * 0.4)} ${n1(w)} 0 Z`
  );
}

function blade(row: Row, r: number, i: number, mood: MascotMood): HairBlade {
  // De −1 (izquierda) a 1 (derecha); un poco irregular, como el pasto.
  const t = (i / (row.count - 1)) * 2 - 1;
  const uneven = Math.sin(i * 12.9 + r * 7.3) * 0.5;
  const angle = t * row.spread;
  const rad = (angle * Math.PI) / 180;
  const len = row.length * (1 - 0.3 * t * t + uneven * 0.12) * SHRINK[mood];
  const bend = (t * 0.34 + uneven * 0.16) * len;
  return {
    d: bladePath(len, row.width * (1 - 0.12 * Math.abs(t)), bend),
    x: Math.round((MASCOT_BOX.cx + row.radius * Math.sin(rad)) * 10) / 10,
    y: Math.round((row.cy - row.radius * Math.cos(rad)) * 10) / 10,
    rot: Math.round(angle * 0.5 + Math.sign(t || 1) * DROOP[mood] * (0.35 + Math.abs(t))),
  };
}

/** La melena para un ánimo, de atrás hacia adelante: mechones con ritmos distintos, para que no se muevan todos a la vez. */
export function layoutHair(mood: MascotMood): HairLock[] {
  return ROWS.flatMap((row, r) => {
    const blades = Array.from({ length: row.count }, (_, i) => blade(row, r, i, mood));
    // Los de atrás y del medio se parten en izquierda, centro y derecha; el flequillo va entero.
    const parts = r < 2 ? 3 : 1;
    return Array.from({ length: parts }, (_, p): HairLock => {
      const n = r * 3 + p;
      return {
        row: r as HairLock['row'],
        blades: blades.filter((_, i) => Math.floor((i * parts) / row.count) === p),
        dur: 2.6 + ((n * 7) % 5) * 0.4,
        delay: -Math.round(((n * 13) % 9) * 0.37 * 100) / 100,
        k: [1, 0.75, 0.4][r],
      };
    });
  });
}

// ───────────── Cara ─────────────

/** Una figura simple: relleno, línea o ambos. `part` dice qué es, para animarla. */
export interface FaceShape {
  part: 'eye' | 'glint' | 'lid' | 'brow' | 'mouth' | 'tongue' | 'cheek' | 'sweat';
  d: string;
  fill?: string;
  alpha?: number;
  stroke?: string;
  width?: number;
}

/** Elipse (o círculo) como trazado: dos arcos. */
export function ellipsePath(cx: number, cy: number, rx: number, ry = rx): string {
  return `M${n1(cx - rx)} ${n1(cy)} a${n1(rx)} ${n1(ry)} 0 1 0 ${n1(2 * rx)} 0 a${n1(rx)} ${n1(ry)} 0 1 0 ${n1(-2 * rx)} 0 Z`;
}

const EYE = { dx: 27, y: 181, rx: 8.6, ry: 10.6 } as const;
const line = (part: FaceShape['part'], d: string, width = 4.4): FaceShape => ({ part, d, stroke: INK, width });
const both = (make: (side: -1 | 1) => FaceShape[]): FaceShape[] => [...make(-1), ...make(1)];

/** Ojo abierto: óvalo oscuro con dos brillos. */
const openEye = (side: -1 | 1, y: number = EYE.y): FaceShape[] => {
  const cx = MASCOT_BOX.cx + side * EYE.dx;
  return [
    { part: 'eye', d: ellipsePath(cx, y, EYE.rx, EYE.ry), fill: INK },
    { part: 'glint', d: ellipsePath(cx + 2.8, y - 3.9, 3.3), fill: '#ffffff' },
    { part: 'glint', d: ellipsePath(cx - 2.6, y + 4.2, 1.6), fill: '#ffffff', alpha: 0.85 },
  ];
};
const cheeks = (alpha: number): FaceShape[] =>
  both((s) => [{ part: 'cheek', d: ellipsePath(MASCOT_BOX.cx + s * 47, 199, 9.5, 6.5), fill: CHEEK, alpha }]);
/** Ceja: con sed sube hacia el centro (pide ayuda, no se enoja). */
const brow = (side: -1 | 1, y: number): FaceShape => {
  const x = (dx: number) => MASCOT_BOX.cx + side * dx;
  return line('brow', `M${x(38)} ${y + 5} Q${x(30)} ${y - 1} ${x(19)} ${y - 3}`, 3.6);
};

/** La cara de cada ánimo, de atrás hacia adelante. */
export function faceOf(mood: MascotMood): FaceShape[] {
  switch (mood) {
    case 'happy':
      return [
        ...cheeks(0.62),
        ...both((s) => {
          const x = (dx: number) => MASCOT_BOX.cx + s * dx;
          return [line('eye', `M${x(EYE.dx + 10)} 184 Q${x(EYE.dx)} 170 ${x(EYE.dx - 10)} 184`, 4.8)];
        }),
        { part: 'mouth', d: 'M103 195 Q120 199.5 137 195 Q135 216 120 216 Q105 216 103 195 Z', fill: MOUTH },
        { part: 'tongue', d: 'M110.5 211 Q120 202.5 129.5 211 Q126 216 120 216 Q114 216 110.5 211 Z', fill: TONGUE },
      ];
    case 'content':
      return [...cheeks(0.45), ...both((s) => openEye(s)), line('mouth', 'M110 199 Q120 208 130 199')];
    case 'thirsty':
      return [
        ...both((s) => [...openEye(s, 183), brow(s, 164)]),
        line('mouth', 'M107 201 Q113.5 196.5 120 201 Q126.5 205.5 133 201', 4),
        { part: 'tongue', d: 'M121.5 203 C123 215 135 215 133.5 202.5 Q127 205.5 121.5 203 Z', fill: TONGUE },
        { part: 'sweat', d: 'M183 133 C177 143 175 147 175 151 a8 8 0 0 0 16 0 C191 147 189 143 183 133 Z', fill: SWEAT },
        { part: 'sweat', d: 'M179.5 151 a4 4 0 0 0 3 4', stroke: '#ffffff', width: 2, alpha: 0.8 },
      ];
    case 'wilted':
      return [
        ...both((s) => {
          const x = (dx: number) => MASCOT_BOX.cx + s * dx;
          // Ojo a medio cerrar: la mitad de abajo, bajo un párpado que cae hacia afuera.
          return [
            { part: 'eye', d: `M${x(EYE.dx + 8.4)} 187 C${x(EYE.dx + 8)} 200 ${x(EYE.dx - 8)} 200 ${x(EYE.dx - 8.4)} 183 Z`, fill: INK },
            { part: 'glint', d: ellipsePath(x(EYE.dx - 2.5), 189.5, 2.2), fill: '#ffffff', alpha: 0.9 },
            line('lid', `M${x(EYE.dx + 11)} 188 L${x(EYE.dx - 10)} 181.5`, 4),
            brow(s, 167),
          ];
        }),
        line('mouth', 'M108 212 Q120 201 132 212'),
      ];
    case 'sleep':
      return [
        ...cheeks(0.45),
        ...both((s) => {
          const x = (dx: number) => MASCOT_BOX.cx + s * dx;
          return [line('eye', `M${x(EYE.dx + 9.5)} 182 Q${x(EYE.dx)} 191 ${x(EYE.dx - 9.5)} 182`)];
        }),
        { part: 'mouth', d: ellipsePath(120, 204, 5, 5.5), fill: MOUTH },
      ];
  }
}

// ───────────── Brazos y flor ─────────────

/** Brazo derecho, con el hombro en (0, 0); el izquierdo es su espejo. */
export const ARM_PATH = 'M-6 -10 C10 -14 29 -9 31 1 C32 11 13 13 -6 10 Z';
export const ARM_AT = { dx: 62, y: 196 } as const;
/** Giro de los brazos (grados, hacia abajo): en alto si está feliz, colgando si tiene sed. */
export const ARM_ANGLE: Record<MascotMood, number> = { happy: -38, content: 28, thirsty: 56, wilted: 68, sleep: 40 };

/** Margarita que florece cuando está feliz: pétalos (giros alrededor de (0, 0)) y dónde va. */
export const DAISY_PETALS = Array.from({ length: 8 }, (_, i) => i * 45);
export const DAISY_AT = { x: 166, y: 126 } as const;

// ───────────── Al tocarlo ─────────────

/** Lo que flota al tocar al pasto: cada ánimo reacciona distinto. */
const PUFFS: Record<MascotMood, string[]> = {
  happy: ['💚', '✨', '💚'],
  content: ['🌱', '✨'],
  thirsty: ['💧', '💧'],
  wilted: ['💧'],
  sleep: ['💤'],
};

/** Un efecto flotante para el toque número `n` (rota entre los del ánimo). */
export function puffFor(mood: MascotMood, n: number): string {
  const list = PUFFS[mood];
  return list[Math.abs(n) % list.length];
}

/** Posición horizontal del efecto `n` (en porcentaje del dibujo): alrededor del centro, sin repetirse seguido. */
export function puffX(n: number): number {
  return 50 + (((n * 37) % 11) - 5) * 4;
}
