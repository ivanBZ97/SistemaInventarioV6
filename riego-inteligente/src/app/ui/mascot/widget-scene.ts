// El paisaje del widget de Android: el mismo jardín de la app (cordillera, colinas, pasto y tierra) teñido según lo que
// pide el pasto ese día. Va en tres capas detrás y delante de la mascota: cielo (arriba), cerros (al fondo) y pasto con
// tierra (adelante). Funciones puras que producen figuras; android-art.ts las convierte en SVG y en VectorDrawables.
import type { WidgetTone } from '../../core/widget';
import {
  ANDES,
  ANDES_SHADE,
  ANDES_SNOW,
  CLOUDS,
  FOOTHILLS,
  FRINGE,
  GRASS_W,
  HILL,
  POPLARS,
  RANGE_BOX,
  ROOTS,
  grassRow,
  noise,
  poplarPath,
} from '../landscape/landscape-art';
import type { Group, Path } from './android-art';
import { ellipsePath } from './mascot-art';

/** Degradado de arriba al horizonte: `top` y `mid` van detrás de los textos blancos; `low`, detrás de la cordillera. */
export interface SkyColors {
  top: string;
  mid: string;
  low: string;
}

interface SceneColors {
  sky: SkyColors;
  rock: [far: string, near: string];
  snow: string;
  foothill: string;
  hill: string;
  tree: string;
  /** Pasto: hilera de atrás, hoja oscura, hoja clara y borde. */
  grass: [back: string, dark: string, light: string, base: string];
}

/** Tierra: el fondo de la franja del agua. */
export const SOIL_COLORS = { top: '#5f4130', bottom: '#4a3225' } as const;

export const SCENES: Record<WidgetTone, SceneColors> = {
  // Atardecer caluroso: el pasto tiene sed.
  water: {
    sky: { top: '#b51d4e', mid: '#cc3049', low: '#ffb27a' },
    rock: ['#a8486e', '#7d3566'],
    snow: '#ffd3c2',
    foothill: '#b56a63',
    hill: '#a98b4c',
    tree: '#6f6a3c',
    grass: ['#93903f', '#7f7d36', '#b9b45a', '#6f7033'],
  },
  // Arrebol: mañana toca.
  soon: {
    sky: { top: '#a8440f', mid: '#bd560c', low: '#ffd48a' },
    rock: ['#a86a52', '#84504a'],
    snow: '#ffe6c4',
    foothill: '#ad8a5c',
    hill: '#94a34f',
    tree: '#567040',
    grass: ['#6f9a45', '#5c883d', '#a5c661', '#517a38'],
  },
  ok: {
    sky: { top: '#1259bf', mid: '#1c69c9', low: '#b9e0fb' },
    rock: ['#8ea6d0', '#6f86b6'],
    snow: '#ffffff',
    foothill: '#8dc0a6',
    hill: '#6fbf69',
    tree: '#2f8a4e',
    grass: ['#46a855', '#2d8a45', '#79d070', '#2b8443'],
  },
  rain: {
    sky: { top: '#26364a', mid: '#43586f', low: '#9fb0c0' },
    rock: ['#6d8097', '#55677f'],
    snow: '#c8d4e0',
    foothill: '#66857f',
    hill: '#4d8a5c',
    tree: '#2a5c44',
    grass: ['#3c7f51', '#2c6a45', '#62a56a', '#2b6643'],
  },
  // Noche: también cuando no hay datos recientes y el pasto duerme.
  idle: {
    sky: { top: '#0a1233', mid: '#16245a', low: '#3f5f9c' },
    rock: ['#34477a', '#27345f'],
    snow: '#a9bbe6',
    foothill: '#2c4a66',
    hill: '#24505a',
    tree: '#173a45',
    grass: ['#235a56', '#1b4a4a', '#3b7c6c', '#1a4645'],
  },
};

// ───────────── Cielo ─────────────

/** Lienzo del cielo. En un widget cuadrado se ve el centro; en uno ancho, entero. */
export const SKY_BOX = { w: 340, h: 112 } as const;

const WHITE = '#ffffff';

/** Resplandor redondo que se apaga hacia afuera. */
const glow = (x: number, y: number, r: number, color: string, alpha: number): Path => ({
  d: ellipsePath(x, y, r),
  fill: {
    center: [x, y],
    radius: r,
    stops: [
      [0, color, alpha],
      [1, color, 0],
    ],
  },
});

/** Nube tenue: queda detrás de los textos, así que apenas aclara el cielo. */
const cloud = (kind: number, x: number, y: number, scale: number, alpha: number): Group => ({
  translate: [x, y],
  scale: [scale, scale],
  children: [{ d: CLOUDS[kind].d, fill: WHITE, alpha }],
});

const drops = (count: number, w: number, h: number): string[] =>
  Array.from({ length: count }, (_, i) => {
    const x = ((i + noise(i + 11)) / count) * w;
    return `M${x.toFixed(1)} ${(noise(i + 47) * h).toFixed(1)}l-2 8`;
  });

const rain = (count: number): Path => ({ d: drops(count, SKY_BOX.w, SKY_BOX.h - 12).join(''), stroke: WHITE, width: 1.2, alpha: 0.38 });

/** Lluvia que cae sin fin (widget animado): el mismo tramo repetido cuatro veces, cada uno corrido como baja la gota. */
export const RAINFALL_BOX = { w: 480, h: 448 } as const;
export const RAIN_FALL = { dx: -28, dy: 112 } as const;
export const rainfallTree = (): Group => ({
  children: [0, 1, 2, 3].map((k): Group => ({
    translate: [k * RAIN_FALL.dx, k * RAIN_FALL.dy],
    children: [{ d: drops(62, RAINFALL_BOX.w + 112, RAIN_FALL.dy).join(''), stroke: WHITE, width: 1.2, alpha: 0.38 }],
  })),
});

const starField = (count: number, seed: number, size: number): Path => ({
  d: Array.from({ length: count }, (_, i) => {
    const x = ((i + noise(i + seed)) / count) * SKY_BOX.w;
    return ellipsePath(x, 4 + noise(i + seed + 66) * (SKY_BOX.h - 30), size + noise(i + seed + 26) * 0.7);
  }).join(''),
  fill: WHITE,
  alpha: 0.8,
});

/** Las estrellas que titilan sobre las fijas (widget animado). */
export const starsTree = (): Group => ({ children: [starField(16, 205, 1)] });

const rainClouds = (): Group[] => [cloud(1, 60, -44, 0.86, 0.09), cloud(0, 196, -30, 0.8, 0.09), cloud(1, -60, -6, 0.8, 0.08)];
/** El cielo de lluvia sin las gotas: en el widget animado caen aparte. */
export const rainCloudsTree = (): Group => ({ children: rainClouds() });

const MOON = { x: 190, y: 71, r: 9 } as const;
/** Luna creciente: el borde iluminado, a la izquierda en el hemisferio sur. */
const crescent = ({ x, y, r }: typeof MOON): string =>
  `M${x + r * 0.35} ${y - r}a${r} ${r} 0 1 0 ${r * 0.5} ${r * 1.6}a${r * 0.86} ${r * 0.86} 0 0 1 ${-r * 0.5} ${-r * 1.6}z`;

export function skyTree(tone: WidgetTone): Group {
  switch (tone) {
    case 'water':
      // El sol, bajo y grande, se pone tras la cordillera: su brillo queda bajo los textos.
      return { children: [glow(210, 72, 25, '#ffc56b', 0.7), { d: ellipsePath(210, 72, 10), fill: '#fff0c2' }] };
    case 'soon':
      return { children: [glow(130, 72, 25, '#ffdf90', 0.75), { d: ellipsePath(130, 72, 10), fill: '#fff6d6' }] };
    case 'ok':
      return { children: [cloud(1, 196, -26, 0.66, 0.12), cloud(0, 28, 44, 0.6, 0.12), cloud(2, 268, 62, 0.5, 0.3)] };
    case 'rain':
      return { children: [...rainClouds(), rain(46)] };
    case 'idle':
      // La luna, donde se ve el sol en los otros cielos: bajo los textos.
      return { children: [starField(38, 5, 0.6), glow(MOON.x, MOON.y, 24, '#c9d8ff', 0.45), { d: crescent(MOON), fill: '#fff4d2' }] };
  }
}

// ───────────── Cerros ─────────────

const LAND_SCALE = 0.425;
/** Lienzo de la cordillera y las colinas, con el pasto de atrás al pie. */
export const LAND_BOX = { w: 340, h: 94 } as const;

const back = grassRow(3, 74, 12, 24, 9);
const front = grassRow(8, 64, 9, 17, 9);

export function landTree(tone: WidgetTone): Group {
  const c = SCENES[tone];
  return {
    children: [
      {
        scale: [LAND_SCALE, LAND_SCALE],
        children: [
          {
            d: ANDES,
            fill: {
              from: [0, 30],
              to: [0, RANGE_BOX.h],
              stops: [
                [0, c.rock[1]],
                [1, c.rock[0]],
              ],
            },
          },
          { d: ANDES_SNOW, fill: c.snow },
          { d: ANDES_SHADE, fill: c.rock[1], alpha: 0.35 },
          { d: FOOTHILLS, fill: c.foothill },
          { d: HILL, fill: c.hill },
          ...POPLARS.map((p): Group => ({ translate: [p.x, p.y], children: [{ d: poplarPath(p.h), fill: c.tree }] })),
        ],
      },
    ],
  };
}

// ───────────── Pasto y tierra ─────────────

/** Lienzo de cada hilera de pasto. Las de adelante son bajas: no le tapan la boca a la mascota. */
export const BACK_BOX = { w: 340, h: 30 } as const;
export const FRONT_BOX = { w: 340, h: 20 } as const;
/** Dónde nacen las hojas de adelante: bajo esa línea sigue el césped hasta el borde. */
const ROOT_LINE = 17;

export function backGrassTree(tone: WidgetTone): Group {
  const c = SCENES[tone].grass;
  const scale = BACK_BOX.w / GRASS_W;
  return {
    children: [
      { translate: [0, 24 - back.h * scale], scale: [scale, scale], children: [{ d: back.dark + back.light, fill: c[0] }] },
      { d: `M0 22H${BACK_BOX.w}V${BACK_BOX.h}H0Z`, fill: c[0] },
    ],
  };
}

/** Matas del pasto de adelante: cada una se mece por su cuenta en el widget animado. */
export const TUFTS = 17;

export function frontGrassTree(tone: WidgetTone): Group {
  const [, dark, light, base] = SCENES[tone].grass;
  const scale = FRONT_BOX.w / GRASS_W;
  const tuftW = GRASS_W / TUFTS;
  // Cada hoja va a la mata donde nace (la primera coordenada de su trazado).
  const blades = (d: string, i: number) =>
    d
      .split(/(?=M)/)
      .filter((b) => Math.max(0, Math.min(TUFTS - 1, Math.floor(parseFloat(b.slice(1)) / tuftW))) === i)
      .join('');
  return {
    children: [
      {
        translate: [0, ROOT_LINE - front.h * scale],
        scale: [scale, scale],
        children: Array.from({ length: TUFTS }, (_, i): Group => ({
          name: `tuft${i}`,
          pivot: [(i + 0.5) * tuftW, front.h],
          children: [
            { d: blades(front.dark, i), fill: dark },
            { d: blades(front.light, i), fill: light },
          ].filter((b) => b.d),
        })),
      },
      { d: `M0 ${ROOT_LINE - 2}H${FRONT_BOX.w}V${FRONT_BOX.h}H0Z`, fill: base },
    ],
  };
}

// ───────────── Tierra ─────────────

/** Lienzo de la tierra, con el borde del pasto colgando y raíces finas. */
export const SOIL_BOX = { w: 340, h: 28 } as const;

export function soilTree(tone: WidgetTone): Group {
  const scale = SOIL_BOX.w / GRASS_W;
  return {
    children: [
      {
        d: `M0 0H${SOIL_BOX.w}V${SOIL_BOX.h}H0Z`,
        fill: {
          from: [0, 0],
          to: [0, SOIL_BOX.h],
          stops: [
            [0, SOIL_COLORS.top],
            [1, SOIL_COLORS.bottom],
          ],
        },
      },
      {
        scale: [scale, scale],
        children: [
          { d: ROOTS, stroke: '#a98468', width: 1.3, alpha: 0.35 },
          { d: FRINGE, fill: SCENES[tone].grass[3] },
        ],
      },
    ],
  };
}
