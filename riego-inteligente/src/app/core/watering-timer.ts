// Cronómetro «Regar ahora»: cuenta los minutos, se puede pausar y, al terminar, el riego se anota solo (también si la
// app se cerró: se anota al volver a abrirla, con la hora en que terminó). También se puede empezar y pausar desde el
// widget (android/.../widget/WidgetTimer.java), que guarda este mismo objeto. Funciones puras: sin reloj propio.
import { HOUR_MS, MINUTE_MS, toISODate } from './dates';
import { clock, decimal, pad2 } from './format';
import { type IrrigationInput, eventFrom } from './irrigation-log';
import type { IrrigationEvent } from './models';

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
  /** Avisos que da: los programa quien lo empieza o lo sigue, la app o el widget. */
  alerts?: TimerAlert[];
}

/** Aviso del cronómetro, cuando se llevan `afterMs` regados. */
export interface TimerAlert {
  /** Parte que empieza; null: terminó. */
  part: number | null;
  afterMs: number;
  title: string;
  body: string;
}

/** Lo que se elige al empezar. */
export type WateringPlan = Pick<WateringTimer, 'targetMin' | 'mm' | 'parts'>;

/** Al regar a mano, el pasto se divide en esta cantidad de partes iguales. */
export const HAND_PARTS = 4;
/** Tope de partes: cuántos avisos se reservan (WidgetTimer.java usa el mismo). */
export const MAX_PARTS = 8;

/** Con menos que esto no se anota nada: fue un toque por error. */
const MIN_LOGGED_MS = 30_000;
/** En pausa por más que esto, se da por terminado con lo que se alcanzó a regar. */
const FORGOTTEN_PAUSE_MS = 2 * HOUR_MS;

const targetMs = (t: WateringPlan) => t.targetMin * MINUTE_MS;

export function startTimer(now: number, plan: WateringPlan): WateringTimer {
  return { ...plan, startedAt: now, elapsedMs: 0, runningSince: now, alerts: alertsOf(plan) };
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

/** Todos los avisos de un riego: cuándo cambiar de parte (desde la segunda) y cuándo cerrar la llave. */
function alertsOf(plan: WateringPlan): TimerAlert[] {
  const changes = Array.from({ length: plan.parts - 1 }, (_, i) => ({
    part: i + 2,
    afterMs: ((i + 1) * targetMs(plan)) / plan.parts,
    title: `🔄 Cambia de parte: ${i + 2} de ${plan.parts}`,
    body: `Riega ahora la siguiente zona del pasto (${partLength(plan.targetMin, plan.parts)} cada una).`,
  }));
  const minutes = `${plan.targetMin} min${plan.mm !== undefined ? ` (${decimal(plan.mm)} mm)` : ''}`;
  return [
    ...changes,
    {
      part: null,
      afterMs: targetMs(plan),
      title: '✅ Riego listo: cierra la llave',
      body: `Regaste ${minutes}. Queda anotado solo.`,
    },
  ];
}

export type WateringAlert = Omit<TimerAlert, 'afterMs'> & { at: number };

/** Los avisos que faltan, con su hora (ninguno en pausa). */
export function wateringAlerts(t: WateringTimer, now: number): WateringAlert[] {
  return (t.alerts ?? alertsOf(t)).flatMap(({ afterMs, ...alert }) => {
    const at = reachesAt(t, afterMs);
    return at === null || (alert.part !== null && at <= now) ? [] : [{ ...alert, at }];
  });
}

/**
 * Los riegos anotados más los del cronómetro que la app todavía no anota (los empezó el widget, con la app cerrada): los
 * terminados y el que está en curso, como quedará. `events` puede traer una versión anterior del mismo riego: se cambia.
 */
export function withTimers(events: IrrigationEvent[], timers: WateringTimer[], rateMmMin: number, now: number): IrrigationEvent[] {
  let out = events;
  for (const t of timers) {
    out = out.filter((e) => e.source !== 'timer' || Date.parse(e.at) < t.startedAt);
    const input = isDone(t, now) ? wateredSoFar(t, now) : wateringUnderway(t, now);
    if (input) out = [...out, eventFrom(input, rateMmMin, new Date(now), out)];
  }
  return out;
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
