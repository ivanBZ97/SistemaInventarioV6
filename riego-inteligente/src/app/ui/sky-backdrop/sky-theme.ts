// Qué cielo dibujar: depende del clima (el mismo que ve el pasto) y de la hora del día.
// Funciones puras: se prueban sin Angular.
import type { Scene } from '../../core/lawn-mood';

/** Momento del día. En Chile central, en primavera, amanece cerca de las 6:30 y anochece cerca de las 20:30. */
export type DayPhase = 'night' | 'dawn' | 'day' | 'dusk';

/** Límites de cada tramo, en horas locales (con fracción). La noche es la misma del widget (WidgetFrames.java). */
export const DAWN_FROM = 6.5;
const DAY_FROM = 8;
const DUSK_FROM = 19.5;
export const NIGHT_FROM = 21;

/** Momento del día para una hora local con fracción (13,5 = 13:30). */
export function dayPhase(hour: number): DayPhase {
  if (hour >= NIGHT_FROM || hour < DAWN_FROM) return 'night';
  if (hour < DAY_FROM) return 'dawn';
  if (hour < DUSK_FROM) return 'day';
  return 'dusk';
}

/** Hora local con fracción de un instante (ms). */
export function hourOfDay(ms: number): number {
  const d = new Date(ms);
  return d.getHours() + d.getMinutes() / 60;
}

export interface SkyTheme {
  phase: DayPhase;
  scene: Scene;
  /** Se ven estrellas (y la luna): noche sin lluvia ni nubes. */
  stars: boolean;
  /** Dónde va el sol, o null si no se ve (de noche, nublado o cuando ya se escondió). */
  sun: SkyPoint | null;
}

/** Posición en la pantalla, en porcentaje del ancho y del alto. */
export interface SkyPoint {
  x: number;
  y: number;
}

/** Alturas del sol: al asomarse sobre las cumbres, ya arriba y al mediodía. Tarda tres horas en subir. */
const SUN = { low: 37, high: 16, noon: 14, riseHours: 3 };

/**
 * El sol sale tras la cordillera, sube rápido y pasa el día arriba a la derecha, junto al número grande: ahí no tapa ni
 * complica ningún texto. Al atardecer ya no se ve (se pone a espaldas de quien mira los cerros): queda el arrebol.
 */
export function sunPosition(hour: number): SkyPoint | null {
  if (hour < DAWN_FROM || hour >= DUSK_FROM) return null;
  const rise = Math.min(1, (hour - DAWN_FROM) / SUN.riseHours);
  const up = 1 - (1 - rise) ** 2;
  const arc = Math.sin((Math.PI * (hour - DAWN_FROM)) / (DUSK_FROM - DAWN_FROM));
  const round = (v: number) => Math.round(v * 10) / 10;
  return { x: round(90 - 6 * up), y: round(SUN.low - (SUN.low - SUN.high) * up - (SUN.high - SUN.noon) * arc * up) };
}

export function skyTheme(scene: Scene, hour: number): SkyTheme {
  const phase = dayPhase(hour);
  const clear = scene === 'sun' || scene === 'wind';
  return { phase, scene, stars: phase === 'night' && clear, sun: clear ? sunPosition(hour) : null };
}

/** Clases CSS del paisaje (ver _landscape-colors.scss): una por momento del día y una por clima. */
export function skyClasses(theme: SkyTheme): string {
  return `land phase-${theme.phase} scene-${theme.scene}`;
}

// ───────────── Luna ─────────────

/** De luna nueva a luna nueva (días) y una luna nueva conocida: 6 de enero de 2000, 18:14 UTC. */
const LUNAR_MONTH_DAYS = 29.530588853;
const NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14);

/** Cerca de la luna nueva no se ve nada que dibujar. */
export const moonVisible = (phase: number) => phase > 0.04 && phase < 0.96;

/** Fase de la luna en un instante: 0 nueva, 0,25 cuarto creciente, 0,5 llena, 0,75 cuarto menguante. */
export function moonPhase(ms: number): number {
  const months = (ms - NEW_MOON_MS) / 86_400_000 / LUNAR_MONTH_DAYS;
  return months - Math.floor(months);
}

/**
 * La parte iluminada de la luna, de radio `r` y centrada en (0, 0), como se ve desde el hemisferio sur: la creciente
 * se ilumina por la izquierda.
 */
export function moonPath(phase: number, r: number): string {
  const waxing = phase < 0.5;
  // Del borde (nueva) al borde contrario (llena): el límite de la sombra es media elipse que cambia de lado.
  const k = Math.cos(2 * Math.PI * phase);
  const rx = Math.round(Math.abs(k) * r * 100) / 100;
  const outer = waxing ? 0 : 1;
  const inner = k > 0 ? 1 - outer : outer;
  return `M0 ${-r}A${r} ${r} 0 0 ${outer} 0 ${r}A${rx} ${r} 0 0 ${inner} 0 ${-r}Z`;
}
