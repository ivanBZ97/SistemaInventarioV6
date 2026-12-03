// Arte del widget de la pantalla de inicio (Android): el mismo pasto mascota del panel, asomándose desde el borde
// inferior, más los iconos y fondos de cada estado. Funciones puras que producen SVG (maqueta y pruebas) y los
// VectorDrawables de Android con la misma geometría (pet-motion.ts). `npm run widget:art` escribe los XML en
// android/app/src/main/res y una prueba avisa si quedaron desactualizados.
import type { WidgetIcon, WidgetMascot, WidgetTone } from '../../core/widget';
import { BODY, layoutBlades } from './pet-motion';

// ───────────── Colores ─────────────

/** Fondo de cada estado (degradado de arriba hacia abajo): texto blanco encima. */
export const TONE_COLORS: Record<WidgetTone, { top: string; bottom: string }> = {
  water: { top: '#e3365f', bottom: '#b8164b' },
  soon: { top: '#ef8a22', bottom: '#cf5f0b' },
  ok: { top: '#3497e8', bottom: '#1f6fc6' },
  rain: { top: '#607389', bottom: '#3f4f63' },
  idle: { top: '#3a4660', bottom: '#232c3f' },
};

/** Colores del pasto por ánimo: los de lawn-hero.component.scss (tema claro). Dormido: como "content". */
const PALETTE: Record<WidgetMascot, { body: string; blade1: string; blade2: string }> = {
  happy: { body: '#4cb877', blade1: '#2e9c5c', blade2: '#63cf8d' },
  content: { body: '#47ad70', blade1: '#2d9157', blade2: '#5cc485' },
  thirsty: { body: '#b3bc54', blade1: '#949f3c', blade2: '#c5cd69' },
  wilted: { body: '#b19a5e', blade1: '#8c7845', blade2: '#a68e55' },
  sleep: { body: '#47ad70', blade1: '#2d9157', blade2: '#5cc485' },
};
const INK = '#173a26';
const WHITE = '#ffffff';

// ───────────── Figuras ─────────────

interface Path {
  d: string;
  fill?: string;
  fillAlpha?: number;
  stroke?: string;
  strokeWidth?: number;
}

/** Grupo con la transformación de un VectorDrawable: escala y giro alrededor de `pivot`, luego traslación. */
interface Group {
  translate?: [number, number];
  rotate?: number;
  scale?: [number, number];
  pivot?: [number, number];
  children: (Path | Group)[];
}

const isGroup = (n: Path | Group): n is Group => 'children' in n;

/** Número corto: dos decimales como máximo y sin ceros de relleno. */
const num = (v: number) => String(Math.round(v * 100) / 100);

/** Trazado con sus números acortados (las hojas traen decimales largos de pet-motion). */
const tidy = (d: string) => d.replace(/-?\d*\.?\d+/g, (m) => num(Number(m)));

/** Elipse (o círculo) como trazado: dos arcos. */
function ellipse(cx: number, cy: number, rx: number, ry = rx): string {
  return `M${num(cx - rx)} ${num(cy)} a${num(rx)} ${num(ry)} 0 1 0 ${num(2 * rx)} 0 a${num(rx)} ${num(ry)} 0 1 0 ${num(-2 * rx)} 0 Z`;
}

const stroke = (d: string, width = 3.5): Path => ({ d, stroke: INK, strokeWidth: width });
const dot = (cx: number, cy: number, r: number, fill = INK, fillAlpha?: number): Path => ({ d: ellipse(cx, cy, r), fill, fillAlpha });

/** La cara de cada ánimo, como en el panel (lawn-hero.component.html), más la del pasto dormido. */
function face(mood: WidgetMascot): Path[] {
  switch (mood) {
    case 'happy':
      return [
        stroke('M131 148 Q138 141 145 148 M175 148 Q182 141 189 148'),
        stroke('M148 162 Q160 172 172 162'),
        dot(124, 160, 6, '#ff9aa9', 0.35),
        dot(196, 160, 6, '#ff9aa9', 0.35),
      ];
    case 'content':
      return [dot(138, 148, 4.5), dot(182, 148, 4.5), stroke('M150 162 Q160 168 170 162')];
    case 'thirsty':
      return [
        dot(138, 150, 4.5),
        dot(182, 150, 4.5),
        stroke('M130 139 L145 142 M190 139 L175 142', 2.5),
        stroke('M151 166 L169 166'),
        { d: 'M202 130 q-5 8 0 11 q5 -3 0 -11 Z', fill: '#7cc4f5' },
      ];
    case 'wilted':
      return [stroke('M131 150 Q138 154 145 150 M175 150 Q182 154 189 150'), stroke('M150 170 Q160 163 170 170')];
    case 'sleep':
      return [stroke('M131 151 Q138 155 145 151 M175 151 Q182 155 189 151'), dot(160, 166, 3.2)];
  }
}

/** Las "z" del pasto dormido, arriba a la derecha (blancas: van sobre el fondo oscuro). */
const SLEEP_Z: Path[] = [
  { d: 'M204 96 L215 96 L204 107 L215 107', stroke: WHITE, strokeWidth: 3 },
  { d: 'M221 80 L228 80 L221 88 L228 88', stroke: WHITE, strokeWidth: 2.5 },
];

/**
 * En el widget la cara va más grande que en el panel (así se le ven los ojos en un tercio del tamaño) y las hojas
 * más cortas (así el pasto cabe bajo el texto sin achicarse).
 */
export const FACE_SCALE = 1.35;
const FACE_PIVOT: [number, number] = [160, 154];
export const BLADE_SCALE = 0.75;
/** El borde inferior del widget corta el cuerpo un poco más abajo de la boca: el pasto se asoma. */
const MASCOT_BOTTOM = BODY.cy + 32;

function bladesOf(mood: WidgetMascot) {
  return layoutBlades(mood === 'sleep' ? 'content' : mood);
}

function mascotTree(mood: WidgetMascot): Group {
  const colors = PALETTE[mood];
  const blades = bladesOf(mood).map<Group>((b) => ({
    translate: [b.x, b.y],
    rotate: b.rot,
    scale: [1, BLADE_SCALE],
    children: [{ d: tidy(b.d), fill: b.tone === 1 ? colors.blade1 : colors.blade2 }],
  }));
  return {
    children: [
      ...blades,
      { d: ellipse(BODY.cx, BODY.cy, BODY.rx, BODY.ry), fill: colors.body },
      { d: ellipse(132, 128, 14, 6), fill: WHITE, fillAlpha: 0.22 },
      { scale: [FACE_SCALE, FACE_SCALE], pivot: FACE_PIVOT, children: face(mood) },
      ...(mood === 'sleep' ? SLEEP_Z : []),
    ],
  };
}

/** Puntos de control de un trazado con coordenadas absolutas (rectas y cuadráticas): la curva queda dentro de ellos. */
function controlPoints(d: string): [number, number][] {
  const n = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]]);
  return out;
}

/**
 * Recorte de la mascota (coordenadas del panel): de la punta más alta de las hojas, en cualquier ánimo, al corte
 * del cuerpo, y simétrico respecto del centro. Es el mismo para todos los ánimos: así el pasto no salta de lugar
 * cuando cambia de cara.
 */
function mascotView() {
  const pts: [number, number][] = [
    [BODY.cx - BODY.rx, BODY.cy],
    [BODY.cx + BODY.rx, BODY.cy - BODY.ry],
  ];
  for (const mood of ['happy', 'content', 'thirsty', 'wilted', 'sleep'] as const) {
    for (const b of bladesOf(mood)) {
      const rad = (b.rot * Math.PI) / 180;
      for (const [x, y0] of controlPoints(b.d)) {
        const y = y0 * BLADE_SCALE;
        pts.push([b.x + x * Math.cos(rad) - y * Math.sin(rad), b.y + x * Math.sin(rad) + y * Math.cos(rad)]);
      }
    }
  }
  SLEEP_Z.forEach((z) => pts.push(...controlPoints(z.d)));
  const half = Math.ceil(Math.max(...pts.map(([x]) => Math.abs(x - BODY.cx))) + 4);
  const top = Math.floor(Math.min(...pts.map(([, y]) => y)) - 4);
  return { x: BODY.cx - half, y: top, w: 2 * half, h: MASCOT_BOTTOM - top };
}

export const MASCOT_VIEW = mascotView();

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
          { d: ellipse(386, 392, 98), fill: TONE_COLORS.water.top, stroke: WHITE, strokeWidth: 26 },
          { d: 'M386 338 v58', stroke: WHITE, strokeWidth: 30 },
          dot(386, 444, 17, WHITE),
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

// ───────────── SVG ─────────────

function svgTransform(g: Group): string {
  const parts: string[] = [];
  if (g.translate) parts.push(`translate(${num(g.translate[0])} ${num(g.translate[1])})`);
  const [px, py] = g.pivot ?? [0, 0];
  if (g.pivot) parts.push(`translate(${num(px)} ${num(py)})`);
  if (g.rotate) parts.push(`rotate(${num(g.rotate)})`);
  if (g.scale && (g.scale[0] !== 1 || g.scale[1] !== 1)) parts.push(`scale(${num(g.scale[0])} ${num(g.scale[1])})`);
  if (g.pivot) parts.push(`translate(${num(-px)} ${num(-py)})`);
  return parts.join(' ');
}

function svgNode(n: Path | Group): string {
  if (isGroup(n)) {
    const t = svgTransform(n);
    const inner = n.children.map(svgNode).join('');
    return t ? `<g transform="${t}">${inner}</g>` : `<g>${inner}</g>`;
  }
  const attrs = [`d="${n.d}"`, `fill="${n.fill ?? 'none'}"`];
  if (n.fillAlpha !== undefined) attrs.push(`fill-opacity="${n.fillAlpha}"`);
  if (n.stroke) attrs.push(`stroke="${n.stroke}"`, `stroke-width="${n.strokeWidth}"`, 'stroke-linecap="round"', 'stroke-linejoin="round"');
  return `<path ${attrs.join(' ')}/>`;
}

/** La mascota como SVG, con el mismo recorte que el VectorDrawable. */
export function mascotSvg(mood: WidgetMascot): string {
  const v = MASCOT_VIEW;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${v.x} ${v.y} ${v.w} ${v.h}">${svgNode(mascotTree(mood))}</svg>`;
}

export function iconSvg(icon: WidgetIcon): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${svgNode(iconTree(icon))}</svg>`;
}

// ───────────── VectorDrawable (Android) ─────────────

const GENERATED = '<!-- Generado por `npm run widget:art` (src/app/ui/lawn-hero/widget-art.ts). No editar a mano. -->';

function vectorNode(n: Path | Group, indent: string): string {
  if (isGroup(n)) {
    const attrs: string[] = [];
    if (n.translate) attrs.push(`android:translateX="${num(n.translate[0])}"`, `android:translateY="${num(n.translate[1])}"`);
    if (n.rotate) attrs.push(`android:rotation="${num(n.rotate)}"`);
    if (n.scale?.[0] !== undefined && n.scale[0] !== 1) attrs.push(`android:scaleX="${num(n.scale[0])}"`);
    if (n.scale?.[1] !== undefined && n.scale[1] !== 1) attrs.push(`android:scaleY="${num(n.scale[1])}"`);
    if (n.pivot) attrs.push(`android:pivotX="${num(n.pivot[0])}"`, `android:pivotY="${num(n.pivot[1])}"`);
    const inner = n.children.map((c) => vectorNode(c, indent + '    ')).join('\n');
    return `${indent}<group${attrs.map((a) => ` ${a}`).join('')}>\n${inner}\n${indent}</group>`;
  }
  const attrs = [`android:pathData="${n.d}"`];
  if (n.fill) attrs.push(`android:fillColor="${n.fill}"`);
  if (n.fillAlpha !== undefined) attrs.push(`android:fillAlpha="${n.fillAlpha}"`);
  if (n.stroke) {
    attrs.push(
      `android:strokeColor="${n.stroke}"`,
      `android:strokeWidth="${num(n.strokeWidth ?? 1)}"`,
      'android:strokeLineCap="round"',
      'android:strokeLineJoin="round"',
    );
  }
  return `${indent}<path ${attrs.join(`\n${indent}    `)} />`;
}

function vector(widthDp: number, heightDp: number, viewport: { x: number; y: number; w: number; h: number }, tree: Group): string {
  const shifted: Group = viewport.x || viewport.y ? { translate: [-viewport.x, -viewport.y], children: [tree] } : tree;
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    GENERATED,
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"',
    `    android:width="${num(widthDp)}dp"`,
    `    android:height="${num(heightDp)}dp"`,
    `    android:viewportWidth="${num(viewport.w)}"`,
    `    android:viewportHeight="${num(viewport.h)}">`,
    vectorNode(shifted, '    '),
    '</vector>',
    '',
  ].join('\n');
}

/** Mascota: 0,5 dp por unidad del lienzo (el widget fija el alto y el ancho sigue la proporción). */
export function mascotVector(mood: WidgetMascot): string {
  const v = MASCOT_VIEW;
  return vector(v.w / 2, v.h / 2, v, mascotTree(mood));
}

export function iconVector(icon: WidgetIcon): string {
  return vector(24, 24, { x: 0, y: 0, w: 512, h: 512 }, iconTree(icon));
}

/** Fondo de un estado: degradado vertical con las esquinas del sistema (ver values-v31/dimens.xml). */
export function backgroundShape(tone: WidgetTone): string {
  const c = TONE_COLORS[tone];
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    GENERATED,
    '<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">',
    `    <gradient android:angle="270" android:startColor="${c.top}" android:endColor="${c.bottom}" />`,
    '    <corners android:radius="@dimen/widget_radius" />',
    '</shape>',
    '',
  ].join('\n');
}

export const WIDGET_TONES: WidgetTone[] = ['water', 'soon', 'ok', 'rain', 'idle'];
export const WIDGET_ICONS: WidgetIcon[] = ['drop', 'rain', 'calendar', 'clock', 'moon'];
export const WIDGET_MASCOTS: WidgetMascot[] = ['happy', 'content', 'thirsty', 'wilted', 'sleep'];

/** Todos los recursos dibujables del widget: ruta dentro de `res/` → contenido. */
export function widgetDrawables(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of WIDGET_TONES) out[`drawable/widget_bg_${t}.xml`] = backgroundShape(t);
  for (const i of WIDGET_ICONS) out[`drawable/widget_ic_${i}.xml`] = iconVector(i);
  for (const m of WIDGET_MASCOTS) out[`drawable/widget_mascot_${m}.xml`] = mascotVector(m);
  return out;
}
