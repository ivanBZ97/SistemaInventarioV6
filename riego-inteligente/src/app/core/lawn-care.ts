// Cuidados del pasto además del riego: corte y abono. Con el último día en que se hicieron, la app dice cuándo toca de
// nuevo y lo suma al aviso de la mañana. Funciones puras: también las usa el worker en segundo plano.
//
// Frecuencias (pasto de clima templado, zona central de Chile):
//  - Corte: cada 1–2 semanas en primavera y verano, 2–3 en otoño y menos en invierno; a unos 5 cm y sin quitar nunca
//    más de un tercio de la hoja (guías chilenas de jardinería y extensiones de Illinois, Maine y Ohio State).
//  - Abono: en los meses en que crece, primavera y otoño, repartido en 3 o 4 veces al año; no en el calor del verano
//    (Universidad de California, con clima parecido, y Universidad de Arizona).
import type { CareKind, CareTask, ISODate, LawnCare } from './models';
import { addDays, diffDays, monthEs, weekdayEs } from './dates';

export const CARE_KINDS: CareKind[] = ['mow', 'feed'];

/** Días entre un corte y el siguiente, según el mes del último (1–12). */
export function mowDaysFor(date: ISODate): number {
  const month = Number(date.slice(5, 7));
  if (month >= 9 && month <= 11) return 7; // primavera: es cuando más crece
  if (month === 12 || month <= 2) return 10; // verano
  if (month >= 3 && month <= 5) return 14; // otoño
  return 21; // invierno
}

/** Días entre un abono y el siguiente, dentro de los meses para abonar. */
export const FEED_DAYS = 56;
/** Meses para abonar: otoño y primavera. */
const FEED_MONTHS = [3, 4, 5, 9, 10, 11];

/** Cada cuánto se puede elegir recordarlo (además de "según la estación"). */
export const CARE_INTERVALS: Record<CareKind, { days: number; label: string }[]> = {
  mow: [7, 10, 14, 21].map((days) => ({ days, label: `${days} días` })),
  feed: [6, 8, 12].map((weeks) => ({ days: weeks * 7, label: `${weeks} semanas` })),
};

/** Registros que se conservan de cada cuidado. */
const MAX_DONE = 100;

/** Si ese día se repite el recordatorio: el día que toca y después cada tantos días, hasta anotarlo. */
const REPEAT_DAYS: Record<CareKind, number> = { mow: 2, feed: 7 };

const inFeedSeason = (date: ISODate) => FEED_MONTHS.includes(Number(date.slice(5, 7)));

/** El primer día para abonar desde `date`: ese mismo o el 1 de marzo o de septiembre siguiente. */
function nextFeedDay(date: ISODate): ISODate {
  if (inFeedSeason(date)) return date;
  const [year, month] = date.split('-').map(Number);
  if (month < 3) return `${year}-03-01`;
  return month < 9 ? `${year}-09-01` : `${year + 1}-03-01`;
}

export const lastDone = (task: CareTask | undefined): ISODate | null => task?.done.at(-1) ?? null;

/** Cuándo toca de nuevo; null si aún no se ha anotado ninguna vez. */
export function nextCare(kind: CareKind, task: CareTask | undefined): ISODate | null {
  const last = lastDone(task);
  if (!last) return null;
  if (task?.everyDays) return addDays(last, task.everyDays);
  return kind === 'mow' ? addDays(last, mowDaysFor(last)) : nextFeedDay(addDays(last, FEED_DAYS));
}

/** Anota un día (una sola vez, en orden). */
export function markDone(task: CareTask | undefined, date: ISODate): CareTask {
  const done = [...new Set([...(task?.done ?? []), date])].sort();
  return { ...task, done: done.slice(-MAX_DONE) };
}

export function unmarkDone(task: CareTask | undefined, date: ISODate): CareTask {
  return { ...task, done: (task?.done ?? []).filter((d) => d !== date) };
}

/**
 * Lo que se suma al aviso de la mañana de `date`. Con la resiembra en curso no se manda a cortar: el pasto nuevo aún no
 * tiene la altura.
 */
export function careReminder(care: LawnCare | undefined, date: ISODate, overseeding: boolean): string {
  const due = CARE_KINDS.filter((kind) => {
    const task = care?.[kind];
    const next = nextCare(kind, task);
    if (!next || task?.remind === false || (kind === 'mow' && overseeding)) return false;
    const late = diffDays(date, next);
    return late >= 0 && late % REPEAT_DAYS[kind] === 0;
  });
  const text: Record<CareKind, string> = { mow: '✂️ Toca cortar el pasto.', feed: '🌿 Toca abonar el pasto (y regar después).' };
  return due.map((kind) => ` ${text[kind]}`).join('');
}

/** "hoy", "ayer", "hace 9 días" o "hace 8 semanas" */
function ago(date: ISODate, today: ISODate): string {
  const days = diffDays(today, date);
  if (days <= 0) return 'hoy';
  if (days === 1) return 'ayer';
  return days < 21 ? `hace ${days} días` : `hace ${Math.round(days / 7)} semanas`;
}

/** "mañana", "el lunes 28" o "en marzo" */
function when(date: ISODate, today: ISODate): string {
  const days = diffDays(date, today);
  if (days === 1) return 'mañana';
  return days <= 21 ? `el ${weekdayEs(date)} ${Number(date.slice(8))}` : `en ${monthEs(date)}`;
}

const NAMES: Record<CareKind, { title: string; last: string; verb: string }> = {
  mow: { title: 'Cortar el pasto', last: 'corte', verb: 'cortar' },
  feed: { title: 'Abonar', last: 'abono', verb: 'abonar' },
};

export interface CareView {
  kind: CareKind;
  title: string;
  detail: string;
  /** Toca hoy o está atrasado. */
  due: boolean;
}

export function careView(kind: CareKind, care: LawnCare | undefined, today: ISODate, overseeding: boolean): CareView {
  const { title, last: noun, verb } = NAMES[kind];
  const task = care?.[kind];
  const last = lastDone(task);
  const next = nextCare(kind, task);
  if (kind === 'mow' && overseeding) {
    return { kind, title, detail: 'En resiembra: córtalo cuando el pasto nuevo mida unos 8 cm.', due: false };
  }
  if (!last || !next) return { kind, title, detail: `Anota el último ${noun} y te aviso cuándo toca el siguiente.`, due: false };
  const due = next <= today;
  return {
    kind,
    title,
    detail: due
      ? `Toca ${verb}: el último ${noun} fue ${ago(last, today)}.`
      : `Último ${noun}: ${ago(last, today)}. El próximo, ${when(next, today)}.`,
    due,
  };
}

/** Cómo hacerlo, en pocas palabras. */
export const CARE_TIPS: Record<CareKind, string> = {
  mow: 'Déjalo en unos 5 cm (un poco más alto en verano) y no cortes más de un tercio de la hoja de una vez. Con el pasto seco queda más parejo.',
  feed: 'Usa la dosis del envase, repartida pareja, y riega después. Que no entren mascotas ni niños hasta que el abono se disuelva y el pasto esté seco.',
};

/** "Según la estación": qué significa para cada cuidado. */
export const CARE_SEASONAL: Record<CareKind, string> = {
  mow: 'Cada 7 días en primavera, 10 en verano, 14 en otoño y 21 en invierno.',
  feed: 'Cada 8 semanas en primavera y otoño; en verano e invierno se espera.',
};
