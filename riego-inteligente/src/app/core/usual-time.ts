// La hora a la que se suele regar, deducida de los riegos anotados. Función pura: la usan la app y el worker.
import type { TimeOfDay } from './dates';
import type { IrrigationEvent } from './models';

/** Cuántos riegos recientes se miran. */
const RECENT = 5;
/** Dos riegos son "a la misma hora" si no los separan más que estos minutos. */
const SAME_MIN = 90;
/** Se redondea a este paso. */
const STEP_MIN = 15;

/**
 * La hora que más se repite en los últimos riegos (a igual número, la del más reciente). Los anotados sin hora o desde un
 * aviso no cuentan: ahí se sabe cuándo se tocó el botón, no cuándo se regó. null si no hay ninguno.
 */
export function usualTime(irrigations: Partial<IrrigationEvent>[]): TimeOfDay | null {
  const minutes = irrigations
    .flatMap((e) => (e.at && !e.dayOnly && !e.guessed && e.source !== 'notification' ? [new Date(e.at)] : []))
    .sort((a, b) => b.getTime() - a.getTime())
    .slice(0, RECENT)
    .map((d) => d.getHours() * 60 + d.getMinutes());
  let best: number[] = [];
  for (const m of minutes) {
    const same = minutes.filter((x) => Math.abs(x - m) <= SAME_MIN);
    if (same.length > best.length) best = same;
  }
  if (!best.length) return null;
  const mean = best.reduce((sum, m) => sum + m, 0) / best.length;
  const at = Math.min(24 * 60 - STEP_MIN, Math.round(mean / STEP_MIN) * STEP_MIN);
  return { hour: Math.floor(at / 60), minute: at % 60 };
}

/** Desde esta hora, una hora habitual cuenta como de la tarde o la noche. */
const EVENING_HOUR = 18;

/** La hora habitual, si es de la tarde o la noche: a esa hora se recuerda regar. */
export function eveningTime(irrigations: Partial<IrrigationEvent>[]): TimeOfDay | null {
  const usual = usualTime(irrigations);
  return usual && usual.hour >= EVENING_HOUR ? usual : null;
}
