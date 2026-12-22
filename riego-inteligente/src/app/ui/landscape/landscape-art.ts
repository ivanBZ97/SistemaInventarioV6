// Las formas del paisaje: nubes, cordillera, colinas, álamos, pasto y olas. Son trazados SVG que se calculan una vez
// (siempre iguales: el "azar" sale de una semilla), así no hay imágenes que descargar y los colores los pone el CSS.
// Funciones puras: se prueban sin Angular.
import { bladePath } from '../mascot/mascot-art';

type Point = [x: number, y: number];

const n1 = (v: number) => String(Math.round(v * 10) / 10);

/** Número entre 0 y 1 que depende solo de `n`: parece azar, pero el dibujo sale igual cada vez. */
export function noise(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

// ───────────── Nubes ─────────────

export interface Cloud {
  w: number;
  h: number;
  /** Silueta completa: una base recta con redondos encima, en un solo trazado. */
  d: string;
  /** Redondos de más arriba: dan volumen con un blanco más puro. */
  top: string;
}

/** Círculo en el mismo sentido que la base: así las figuras se suman y no se agujerean donde se cruzan. */
const circle = (cx: number, cy: number, r: number) =>
  `M${n1(cx - r)} ${n1(cy)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0Z`;

function cloud(w: number, h: number, base: number, puffs: [cx: number, cy: number, r: number][]): Cloud {
  const r = base / 2;
  const y = h - base;
  const foot = `M${n1(r)} ${n1(y)}a${n1(r)} ${n1(r)} 0 0 0 0 ${n1(base)}h${n1(w - base)}a${n1(r)} ${n1(r)} 0 0 0 0 ${n1(-base)}Z`;
  return {
    w,
    h,
    d: foot + puffs.map((p) => circle(...p)).join(''),
    top: puffs.map(([cx, cy, pr]) => circle(cx - pr * 0.08, cy - pr * 0.1, pr * 0.8)).join(''),
  };
}

/** Tres siluetas distintas; cada nube del cielo usa una. */
export const CLOUDS: Cloud[] = [
  cloud(170, 72, 34, [
    [44, 46, 22],
    [80, 32, 31],
    [120, 42, 25],
  ]),
  cloud(210, 84, 38, [
    [46, 54, 23],
    [84, 42, 30],
    [126, 34, 33],
    [166, 52, 24],
  ]),
  cloud(120, 48, 24, [
    [36, 30, 16],
    [62, 22, 21],
    [88, 31, 15],
  ]),
];

// ───────────── Cordillera ─────────────

/** Lienzo de la cordillera y las colinas. */
export const RANGE_BOX = { w: 800, h: 220 } as const;

/** Cumbres y portezuelos de la línea de la cordillera, de izquierda a derecha (y hacia abajo). */
const RIDGE: Point[] = [
  [0, 120],
  [52, 78],
  [92, 104],
  [150, 46],
  [186, 74],
  [214, 60],
  [262, 112],
  [318, 66],
  [352, 88],
  [414, 24],
  [452, 62],
  [486, 48],
  [536, 104],
  [588, 58],
  [628, 86],
  [676, 40],
  [716, 78],
  [752, 64],
  [800, 112],
];

/** Hasta qué altura baja la nieve (y del lienzo). */
const SNOW_LINE = 88;

/** La línea de cumbres con quiebres intermedios, como una cordillera de verdad y no como un zigzag parejo. */
function jagged(points: Point[], steps: number, amount: number): Point[] {
  const out: Point[] = [];
  points.forEach((p, i) => {
    out.push(p);
    const next = points[i + 1];
    if (!next) return;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const dy = (noise(i * 10 + s) - 0.5) * amount * (1 - Math.abs(t - 0.5));
      out.push([p[0] + (next[0] - p[0]) * t, p[1] + (next[1] - p[1]) * t + dy]);
    }
  });
  return out;
}

const poly = (points: Point[]) => 'M' + points.map(([x, y]) => `${n1(x)} ${n1(y)}`).join('L') + 'Z';

const ridge = jagged(RIDGE, 5, 12);

/** Silueta de la cordillera. */
export const ANDES = poly([...ridge, [RANGE_BOX.w, RANGE_BOX.h], [0, RANGE_BOX.h]]);

/** Nieve: entre la línea de cumbres y un borde irregular que baja más por las quebradas. */
export const ANDES_SNOW = (() => {
  const parts: string[] = [];
  let run: Point[] = [];
  const close = () => {
    if (run.length > 2) {
      const under = run.map(([x, y], i): Point => {
        // En las puntas del tramo la nieve se afina hasta desaparecer; en el medio baja en lenguas.
        const edge = Math.min(1, Math.min(i, run.length - 1 - i) / 2);
        const tongue = (i % 2 ? 7 : 26) + noise(x) * 12;
        return [x + 2, Math.min(SNOW_LINE + 22, y + tongue * edge + (SNOW_LINE - y) * 0.35 * edge)];
      });
      parts.push(poly([...run, ...under.reverse()]));
    }
    run = [];
  };
  for (const p of ridge) {
    if (p[1] < SNOW_LINE) run.push(p);
    else close();
  }
  close();
  return parts.join('');
})();

/** Ladera en sombra de cada cumbre: el sol viene del costado y la montaña toma volumen. */
export const ANDES_SHADE = RIDGE.map((p, i): string | null => {
  const [prev, next] = [RIDGE[i - 1], RIDGE[i + 1]];
  if (!prev || !next || p[1] >= prev[1] || p[1] >= next[1]) return null;
  const side = ridge.filter(([x]) => x >= p[0] && x <= next[0]);
  return poly([...side, [next[0] + 14, RANGE_BOX.h], [p[0] + 18, RANGE_BOX.h], [p[0] + 26, p[1] + 74], [p[0] + 8, p[1] + 38]]);
})
  .filter((d) => d !== null)
  .join('');

/** Precordillera y colina cercana: lomas suaves. */
export const FOOTHILLS =
  'M0 150C60 132 110 128 170 142C230 156 270 126 340 124C410 122 450 150 520 146C590 142 640 118 700 124C750 129 780 142 800 146V220H0Z';
export const HILL = 'M0 186C90 160 190 164 290 180C390 196 470 176 570 166C660 157 740 164 800 178V220H0Z';

/** Álamos, como los del valle central: cada uno con su pie en (x, y) y su alto. */
export const POPLARS: { x: number; y: number; h: number }[] = [
  { x: 176, y: 165, h: 38 },
  { x: 187, y: 165, h: 48 },
  { x: 199, y: 166, h: 41 },
  { x: 436, y: 185, h: 40 },
  { x: 447, y: 184, h: 52 },
  { x: 459, y: 183, h: 46 },
  { x: 470, y: 181, h: 36 },
  { x: 578, y: 167, h: 40 },
  { x: 589, y: 166, h: 50 },
  { x: 601, y: 166, h: 38 },
];

/** Contorno de un álamo de alto `h`, con el pie en (0, 0). */
export function poplarPath(h: number): string {
  const w = h * 0.17;
  return `M0 0C${n1(-w * 1.5)} ${n1(-h * 0.1)} ${n1(-w)} ${n1(-h * 0.72)} 0 ${n1(-h)}C${n1(w)} ${n1(-h * 0.72)} ${n1(w * 1.5)} ${n1(-h * 0.1)} 0 0Z`;
}

// ───────────── Pasto ─────────────

/** Ancho del lienzo de cada hilera de pasto. */
export const GRASS_W = 440;

export interface GrassRow {
  /** Alto del lienzo de la hilera. */
  h: number;
  /** Hojas oscuras y claras: dos trazados. */
  dark: string;
  light: string;
}

/** Una hilera de hojas a todo el ancho, con alturas e inclinaciones irregulares. Las hojas nacen en `h`. */
export function grassRow(seed: number, count: number, minH: number, maxH: number, width: number): GrassRow {
  const h = Math.ceil(maxH * 1.05);
  const parts: [string[], string[]] = [[], []];
  for (let i = 0; i < count; i++) {
    const r = (k: number) => noise(seed * 97 + i * 7 + k);
    const x = ((i + 0.5 + (r(1) - 0.5) * 0.8) / count) * GRASS_W;
    const len = minH + (maxH - minH) * r(2);
    const bend = (r(3) - 0.5) * len * 0.75;
    const blade = bladePath(len, width * (0.8 + r(4) * 0.5), bend);
    parts[r(5) < 0.5 ? 0 : 1].push(shiftPath(blade, x, h));
  }
  return { h, dark: parts[0].join(''), light: parts[1].join('') };
}

/** Un trazado de coordenadas absolutas (M, L, C) corrido (dx, dy). */
export function shiftPath(d: string, dx: number, dy: number): string {
  let i = 0;
  return d.replace(/-?\d*\.?\d+/g, (m) => n1(Number(m) + (i++ % 2 === 0 ? dx : dy)));
}

/** El borde del pasto que cuelga sobre la tierra: ondas de distinta caída (lienzo de `GRASS_W` × 14). */
export const FRINGE = (() => {
  const steps = 26;
  const w = GRASS_W / steps;
  const lobes = Array.from({ length: steps }, (_, i) => {
    const x = GRASS_W - i * w;
    return `Q${n1(x - w / 2)} ${n1(8 + noise(i + 30) * 9)} ${n1(x - w)} ${n1(3 + noise(i + 70) * 2)}`;
  });
  return `M0 0H${GRASS_W}V4${lobes.join('')}Z`;
})();

// ───────────── Tierra ─────────────

/** Raíces finas del pasto, colgando del borde de arriba (lienzo de `GRASS_W` × 40). */
export const ROOTS = Array.from({ length: 44 }, (_, i) => {
  const x = ((i + noise(i + 900)) / 44) * GRASS_W;
  const len = 9 + noise(i + 940) * 24;
  const bend = (noise(i + 980) - 0.5) * 12;
  return `M${n1(x)} 0q${n1(bend)} ${n1(len * 0.5)} ${n1(bend * 0.3)} ${n1(len)}`;
}).join('');

/** Raíces más gruesas, bajo la mascota (centradas en 0). */
export const MAIN_ROOTS =
  'M0 0C-2 24 4 40 -4 66M0 0C12 20 22 28 30 58M0 0C-10 18 -26 26 -32 54M8 30C18 40 20 56 16 78M-10 28C-18 40 -16 54 -22 74';

/** Piedras de la tierra (en porcentaje del ancho y del alto; radios en píxeles). */
export const STONES = Array.from({ length: 11 }, (_, i) => ({
  x: 4 + ((i * 37 + noise(i + 20) * 18) % 93),
  y: 16 + noise(i + 60) * 74,
  rx: 4 + noise(i + 90) * 7,
  ry: 3 + noise(i + 120) * 3.5,
  tilt: Math.round((noise(i + 150) - 0.5) * 50),
}));

// ───────────── Agua ─────────────

/** Borde de agua: `count` ondas de ancho `w` y alto `amp` sobre un cuerpo que baja hasta `h`. Se repite sin costura. */
export function wavePath(w: number, count: number, amp: number, h: number): string {
  const half = w / 2;
  const waves = Array.from({ length: count * 2 }, (_, i) => {
    const x = i * half;
    return `Q${n1(x + half / 2)} ${n1(i % 2 ? 2 * amp : 0)} ${n1(x + half)} ${n1(amp)}`;
  });
  return `M0 ${n1(amp)}${waves.join('')}V${n1(h)}H0Z`;
}
