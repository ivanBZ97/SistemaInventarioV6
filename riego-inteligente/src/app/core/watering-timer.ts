// Cronómetro «Regar ahora»: cuenta los minutos, se puede pausar y, al terminar, el riego se anota solo (también si la
// app se cerró: se anota al volver a abrirla, con la hora en que terminó). Funciones puras: sin reloj propio.
import { HOUR_MS, MINUTE_MS, toISODate } from './dates';
import { clock, decimal, pad2 } from './format';
import type { IrrigationInput } from './irrigation-engine.service';

export interface WateringTimer {
  /** Instante en que se empezó (ms). */
  startedAt: number;
  targetMin: number;
  /** Agua (mm) que repone el riego completo, si se eligió lo recomendado (los minutos van redondeados). */
  mm?: number;
  /** Partes en que se divide el pasto: avisa cuándo pasar a la siguiente (1: sin partes). */
  parts: number;
  /** Tiempo regado hasta la última pausa (ms). */
  elapsedMs: number;
  /** Desde cuándo corre (ms); null en pausa. */
  runningSince: number | null;
  /** Desde cuándo está en pausa (ms). */
  pausedAt?: number;
}

/** Lo que se elige al empezar. */
export type WateringPlan = Pick<WateringTimer, 'targetMin' | 'mm' | 'parts'>;

/** Al regar a mano, el pasto se divide en esta cantidad de partes iguales. */
export const HAND_PARTS = 4;

/** Con menos que esto no se anota nada: fue un toque por error. */
const MIN_LOGGED_MS = 30_000;
/** En pausa por más que esto, se da por terminado con lo que se alcanzó a regar. */
const FORGOTTEN_PAUSE_MS = 2 * HOUR_MS;

const targetMs = (t: WateringTimer) => t.targetMin * MINUTE_MS;

export function startTimer(now: number, plan: WateringPlan): WateringTimer {
  return { ...plan, startedAt: now, elapsedMs: 0, runningSince: now };
}

export function elapsedOf(t: WateringTimer, now: number): number {
  const running = t.runningSince === null ? 0 : Math.max(0, now - t.runningSince);
  return Math.min(targetMs(t), t.elapsedMs + running);
}

export function pauseTimer(t: WateringTimer, now: number): WateringTimer {
  return t.runningSince === null ? t : { ...t, elapsedMs: elapsedOf(t, now), runningSince: null, pausedAt: now };
}

export function resumeTimer(t: WateringTimer, now: number): WateringTimer {
  return t.runningSince === null ? { ...t, runningSince: now, pausedAt: undefined } : t;
}

const isComplete = (t: WateringTimer, now: number) => elapsedOf(t, now) >= targetMs(t);

/** Ya hay que anotarlo: se completó o quedó en pausa hace rato. */
export function isDone(t: WateringTimer, now: number): boolean {
  return isComplete(t, now) || (t.pausedAt !== undefined && now - t.pausedAt >= FORGOTTEN_PAUSE_MS);
}

/** Instante en que se llega a `elapsed` ms regados si no se pausa más; null en pausa. */
const reachesAt = (t: WateringTimer, elapsed: number) => (t.runningSince === null ? null : t.runningSince + elapsed - t.elapsedMs);

/** Cuándo termina (ms); null en pausa. */
export const endsAt = (t: WateringTimer) => reachesAt(t, targetMs(t));

/** Avisos que faltan: en qué momento empieza cada parte (desde la segunda). */
export function partChanges(t: WateringTimer, now: number): { part: number; at: number }[] {
  const out: { part: number; at: number }[] = [];
  for (let part = 2; part <= t.parts; part++) {
    const at = reachesAt(t, ((part - 1) * targetMs(t)) / t.parts);
    if (at !== null && at > now) out.push({ part, at });
  }
  return out;
}

const inputOf = (at: number, minutes: number, mm: number | undefined): IrrigationInput => ({
  date: toISODate(new Date(at)),
  at,
  minutes,
  ...(mm !== undefined ? { mm } : {}),
  source: 'timer',
});

/** El riego para anotar con lo regado hasta `now` (completo si ya terminó); null si no alcanzó a regar nada. */
export function wateredSoFar(t: WateringTimer, now: number): IrrigationInput | null {
  if (isComplete(t, now)) return inputOf(endsAt(t) ?? t.pausedAt ?? now, t.targetMin, t.mm);
  const elapsed = elapsedOf(t, now);
  return elapsed < MIN_LOGGED_MS ? null : inputOf(t.pausedAt ?? now, elapsed / MINUTE_MS, undefined);
}

/**
 * Lo que ya se da por regado en los avisos y en la revisión en segundo plano: el riego completo mientras corre (así no
 * llega un "toca regar" justo después de cerrar la llave) o, en pausa, lo que se alcanzó a regar.
 */
export function wateringUnderway(t: WateringTimer, now: number): IrrigationInput | null {
  const end = endsAt(t);
  return end === null ? wateredSoFar(t, now) : inputOf(end, t.targetMin, t.mm);
}

/** Avisos del cronómetro: cuándo cambiar de parte y cuándo cerrar la llave. */
export interface WateringAlert {
  /** Parte que empieza; null: terminó. */
  part: number | null;
  at: number;
  title: string;
  body: string;
}

export function wateringAlerts(t: WateringTimer, now: number): WateringAlert[] {
  const end = endsAt(t);
  if (end === null) return [];
  const changes = partChanges(t, now).map(({ part, at }) => ({
    part,
    at,
    title: `🔄 Cambia de parte: ${part} de ${t.parts}`,
    body: `Riega ahora la siguiente zona del pasto (${partLength(t.targetMin, t.parts)} cada una).`,
  }));
  const minutes = `${t.targetMin} min${t.mm !== undefined ? ` (${decimal(t.mm)} mm)` : ''}`;
  return [...changes, { part: null, at: end, title: '✅ Riego listo: cierra la llave', body: `Regaste ${minutes}. Queda anotado solo.` }];
}

export interface TimerView {
  /** Lo que falta: "07:32". */
  left: string;
  /** Avance (0–100). */
  pct: number;
  paused: boolean;
  /** "Termina a las 07:41" o "En pausa · van 4 min". */
  detail: string;
  /** "Parte 2 de 4", si se riega por partes. */
  part: string | null;
}

export function timerView(t: WateringTimer, now: number): TimerView {
  const elapsed = elapsedOf(t, now);
  const seconds = Math.ceil((targetMs(t) - elapsed) / 1000);
  const end = endsAt(t);
  const part = Math.min(t.parts, Math.floor((elapsed / targetMs(t)) * t.parts) + 1);
  return {
    left: `${pad2(Math.floor(seconds / 60))}:${pad2(seconds % 60)}`,
    pct: (elapsed / targetMs(t)) * 100,
    paused: end === null,
    detail: end === null ? `En pausa · van ${Math.floor(elapsed / MINUTE_MS)} min` : `Termina a las ${clock(end)}`,
    part: t.parts > 1 ? `Parte ${part} de ${t.parts}` : null,
  };
}

/** "2 min 45 s": cuánto dura cada parte. */
export function partLength(targetMin: number, parts: number): string {
  const seconds = Math.round((targetMin * 60) / parts);
  const min = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return [min ? `${min} min` : '', rest ? `${rest} s` : ''].filter(Boolean).join(' ');
}
