// Registro de riegos: qué proponer al anotar uno (de hoy o de otro día), cómo queda el suelo y la lista por mes con su
// agua y su costo. Funciones puras: las pantallas solo las muestran.
import { type ISODate, addDays, atTime, diffDays, longDateEs, monthEs, toISODate, weekdayEs } from './dates';
import { capitalize, clock, fmt, pad2 } from './format';
import { litersFor, minutesFor, round1 } from './irrigation-core';
import type { Snapshot } from './irrigation-engine.service';
import type { IrrigationEvent, Settings } from './models';
import { usualTime } from './usual-time';
import { consumedShare, pastDeficit } from './water-balance';
import { wateringArea, wateringRate } from './zones';

// ───────────── Anotar un riego ─────────────

/** Hora que se anota a un riego de otro día: solo sirve para ordenarlo (ver `IrrigationEvent.dayOnly`). */
const DAY_ONLY_TIME = { hour: 8, minute: 0 };

/** Lo que se sabe de un riego al anotarlo. Sin minutos ni milímetros, repuso todo lo que faltaba. */
export interface IrrigationInput {
  /** Día del riego (sin dato: hoy). */
  date?: ISODate;
  minutes?: number;
  /** Agua aplicada, si ya se calculó (la que recomendó el aviso). */
  mm?: number;
  /** Instante en que terminó (ms), si se conoce (cronómetro o la hora elegida). Sin él: hoy, recién. */
  at?: number;
  source?: IrrigationEvent['source'];
}

/**
 * El riego tal como se guarda. A uno de otro día sin hora conocida se le pone la habitual; si no hay, queda marcado:
 * solo cuenta el día.
 */
export function eventFrom(input: IrrigationInput, rateMmMin: number, now: Date, events: IrrigationEvent[]): IrrigationEvent {
  const today = toISODate(now);
  const date = input.date ?? today;
  const mm = round1(input.mm ?? (input.minutes ?? 0) * rateMmMin);
  const unknown = date < today && input.at === undefined;
  const usual = unknown ? usualTime(events) : null;
  const dayOnly = unknown && !usual;
  const at = input.at ?? (unknown ? atTime(date, usual ?? DAY_ONLY_TIME).getTime() : now.getTime());
  return {
    date,
    at: uniqueInstant(events, at),
    mm,
    minutes: Math.max(1, Math.round(input.minutes ?? minutesFor(mm, rateMmMin))),
    source: input.source ?? 'manual',
    ...(dayOnly ? { dayOnly: true } : {}),
    ...(usual ? { guessed: true } : {}),
  };
}

/** El instante de un riego lo identifica: si ya hay uno igual, se corre un milisegundo. */
function uniqueInstant(events: IrrigationEvent[], ms: number): string {
  const taken = new Set(events.map((e) => Date.parse(e.at)));
  while (taken.has(ms)) ms++;
  return new Date(ms).toISOString();
}

/** Tope habitual del selector de minutos (sube si lo recomendado es más largo). */
export const MAX_IRRIGATION_MINUTES = 40;

/** La hora habitual de regar, como "22:00"; sin riegos con hora conocida, null. */
export function usualClock(events: IrrigationEvent[]): string | null {
  const t = usualTime(events);
  return t && `${pad2(t.hour)}:${pad2(t.minute)}`;
}

/** Hasta cuántos días atrás se puede anotar un riego: los que recuerda el balance. */
export const LOG_DAYS_BACK = 30;

export interface IrrigationOption {
  min: number;
  label: string;
  /** "Lo recomendado": repone todo el déficit (no los minutos redondeados). */
  full: boolean;
}

/** Minutos para elegir con un toque: los que reponen lo que falta (o faltaba, otro día) y algunos redondos. */
export function irrigationOptions(recommended: number | null, today = true): IrrigationOption[] {
  const options: IrrigationOption[] = recommended
    ? [{ min: recommended, label: `${today ? 'Lo recomendado' : 'Lo que faltaba'} (${recommended} min)`, full: true }]
    : [];
  for (const min of [5, 10, 15, 20]) if (min !== recommended) options.push({ min, label: `${min} min`, full: false });
  return options;
}

export function maxMinutesFor(recommendedMinutes: number | null): number {
  return Math.max(MAX_IRRIGATION_MINUTES, Math.ceil((recommendedMinutes ?? 0) / 10) * 10);
}

/** Horas para elegir con un toque. */
export const LOG_TIMES = [
  { label: 'Temprano', time: '07:00' },
  { label: 'Mediodía', time: '13:00' },
  { label: 'Tarde', time: '19:00' },
  { label: 'Noche', time: '22:00' },
] as const;

/** Instante (ms) de una hora "22:00" de ese día. */
export function instantOf(date: ISODate, time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return atTime(date, { hour, minute }).getTime();
}

/**
 * Agua (mm) que faltaba reponer ese día a esa hora (`at`, ms; sin ella: hoy, ahora; otro día, al amanecer). Mientras más
 * tarde, más alcanzó a consumir el pasto. null si no se sabe.
 */
export function missingOn(snap: Snapshot | null, date: ISODate, at?: number): number | null {
  if (!snap) return null;
  if (date !== snap.today) return pastDeficit(snap.history, snap.irrigations, date, at);
  const ev = snap.evaluation;
  if (!ev) return snap.state.deficitMm;
  if (at === undefined) return ev.deficitMm;
  // El déficit de ahora, sin lo que se consumió después de esa hora.
  const usedBy = ev.etcTodayMm * Math.max(snap.state.usedShare ?? 0, consumedShare(date, at));
  return Math.max(0, ev.deficitMm - Math.max(0, ev.etcTodayMm - ev.etcLeftMm - usedBy));
}

/** "A esa hora el pasto ya había gastado 4,9 de los 5,1 mm de ese día": por qué importa la hora. null si no se sabe. */
export function consumedNote(snap: Snapshot | null, date: ISODate, at: number): string | null {
  const today = date === snap?.today;
  const etcMm = today ? snap?.evaluation?.etcTodayMm : snap?.history.find((h) => h.date === date)?.etcMm;
  if (!etcMm || etcMm < 0.5) return null;
  const share = consumedShare(date, at);
  const day = today ? 'hoy' : 'ese día';
  if (share < 0.05) return `A esa hora el pasto aún no gastaba agua: el consumo de ${day} se descuenta después del riego.`;
  if (share > 0.95)
    return `A esa hora el pasto ya había gastado toda el agua de ${day} (${fmt(etcMm)} mm): después del riego no se descuenta más.`;
  return `A esa hora el pasto ya había gastado ${fmt(etcMm * share)} de los ${fmt(etcMm)} mm de ${day}: después del riego se descuenta solo el resto.`;
}

/** Minutos que reponen lo que faltaba ese día; null si no faltaba nada o no se sabe. */
export function recommendedMinutes(snap: Snapshot | null, date: ISODate, at?: number): number | null {
  const missing = missingOn(snap, date, at);
  const minutes = snap && missing !== null ? minutesFor(missing, wateringRate(snap.settings)) : 0;
  return minutes > 0 ? minutes : null;
}

export interface IrrigationPreview {
  water: string;
  left: string;
}

/** Cuánta agua es el riego que se va a anotar y cómo queda el suelo. */
export function irrigationPreview(snap: Snapshot | null, date: ISODate, minutes: number, full: boolean, at?: number): IrrigationPreview {
  const missing = missingOn(snap, date, at);
  const mm = full && missing !== null ? missing : minutes * (snap ? wateringRate(snap.settings) : 0);
  const liters = litersFor(mm, snap ? wateringArea(snap.settings) : undefined);
  const water = `≈ ${fmt(mm)} mm de agua${liters ? ` · ${fmt(liters, 0)} L` : ''}`;
  if (missing === null) return { water, left: 'Queda en el registro; de ese día no hay datos para corregir el cálculo.' };
  const left = Math.max(0, missing - mm);
  if (snap && date !== snap.today) return { water, left: `El cálculo se rehace desde ${sinceDay(date, snap.today)}.` };
  return {
    water,
    left: left >= 0.05 ? `El déficit queda en ${fmt(left)} mm.` : 'Repone todo el déficit: el suelo queda en capacidad de campo.',
  };
}

/** "Ese día ya hay un riego anotado (11 min)": para no anotarlo dos veces. null si no hay. */
export function alreadyWatered(snap: Snapshot | null, date: ISODate): string | null {
  const events = snap?.irrigations.filter((e) => e.date === date) ?? [];
  if (!snap || !events.length) return null;
  const minutes = events.reduce((sum, e) => sum + minutesOf(e, snap.settings), 0);
  const count = events.length === 1 ? 'un riego anotado' : `${events.length} riegos anotados`;
  return `${date === snap.today ? 'Hoy' : 'Ese día'} ya hay ${count} (${minutes} min).`;
}

/** Días que se pueden elegir con un toque: hoy, ayer y antes de ayer. */
export function logDayOptions(today: ISODate): { date: ISODate; label: string }[] {
  return [
    { date: today, label: 'Hoy' },
    { date: addDays(today, -1), label: 'Ayer' },
    { date: addDays(today, -2), label: 'Anteayer' },
  ];
}

/** "Mar 3/11" */
export function shortDay(date: ISODate): string {
  return `${capitalize(weekdayEs(date).slice(0, 3))} ${Number(date.slice(8))}/${Number(date.slice(5, 7))}`;
}

/** "ayer", "anteayer" o "el lunes 7" */
function sinceDay(date: ISODate, today: ISODate): string {
  if (date === addDays(today, -1)) return 'ayer';
  return date === addDays(today, -2) ? 'anteayer' : `el ${weekdayEs(date)} ${Number(date.slice(8))}`;
}

/** "de hoy", "de ayer" o "del lunes 7" (para los avisos tras anotar o borrar un riego). */
export function ofDay(date: ISODate, today: ISODate): string {
  if (date === today) return 'de hoy';
  if (date === addDays(today, -1)) return 'de ayer';
  return `del ${weekdayEs(date)} ${Number(date.slice(8))}`;
}

/** Lo que dice el pasto en la pantalla de riegos: "Me regaste ayer 💧". */
export function lastWateredText(snap: Snapshot | null): string {
  const last = snap?.irrigations.at(-1);
  if (!snap || !last) return 'Aún no anotas ningún riego 🌱';
  const days = Math.max(0, diffDays(snap.today, last.date));
  if (days === 0) return 'Hoy ya me regaste 💧';
  return days === 1 ? 'Me regaste ayer 💧' : `Me regaste hace ${days} días 💧`;
}

// ───────────── Lista por mes ─────────────

export interface IrrigationRow {
  at: string;
  date: ISODate;
  /** "Hoy", "Ayer" o "Lunes 7". */
  day: string;
  /** "07:12 · cronómetro" */
  detail: string;
  minutes: number;
  /** "10,2 mm · 246 L" */
  water: string;
}

export interface IrrigationMonth {
  /** "2026-12" */
  key: string;
  label: string;
  /** "8 riegos · 82 min" */
  summary: string;
  /** "76 mm · 1.830 L · $ 2.196" */
  water: string;
  rows: IrrigationRow[];
}

type LogSettings = Pick<Settings, 'exposure' | 'lawnAreaM2' | 'sprinklerRateMmMin' | 'waterPriceM3' | 'zones'>;

/** Minutos de un riego: los anotados o, en los registros antiguos, los que corresponden a su agua. */
export function minutesOf(event: IrrigationEvent, settings: Pick<Settings, 'exposure' | 'sprinklerRateMmMin' | 'zones'>): number {
  return event.minutes ?? Math.max(1, minutesFor(event.mm, wateringRate(settings)));
}

/** Costo del agua en pesos; null si falta la superficie o el precio. */
export function waterCost(mm: number, settings: LogSettings): number | null {
  const liters = litersFor(mm, wateringArea(settings));
  return liters !== null && settings.waterPriceM3 ? Math.round((liters / 1000) * settings.waterPriceM3) : null;
}

/** "76 mm · 1.830 L · $ 2.196" (litros y costo, si se conocen la superficie y el precio). */
export function waterText(mm: number, settings: LogSettings): string {
  const liters = litersFor(mm, wateringArea(settings));
  const cost = waterCost(mm, settings);
  return [`${fmt(mm)} mm`, liters !== null ? `${fmt(liters, 0)} L` : '', cost !== null ? `$ ${fmt(cost, 0)}` : '']
    .filter(Boolean)
    .join(' · ');
}

const SOURCE_TEXT: Record<IrrigationEvent['source'], string> = {
  manual: '',
  notification: 'desde el aviso',
  timer: 'con el cronómetro',
};

function rowOf(e: IrrigationEvent, settings: LogSettings, today: ISODate): IrrigationRow {
  const day =
    e.date === today ? 'Hoy' : e.date === addDays(today, -1) ? 'Ayer' : capitalize(`${weekdayEs(e.date)} ${Number(e.date.slice(8))}`);
  const when = e.dayOnly ? 'anotado después' : `${e.guessed ? 'cerca de las ' : ''}${clock(Date.parse(e.at))} h`;
  return {
    at: e.at,
    date: e.date,
    day,
    detail: [when, SOURCE_TEXT[e.source]].filter(Boolean).join(' · '),
    minutes: minutesOf(e, settings),
    water: waterText(e.mm, { ...settings, waterPriceM3: undefined }),
  };
}

/** Los riegos agrupados por mes, del más nuevo al más antiguo. */
export function irrigationMonths(events: IrrigationEvent[], settings: LogSettings, today: ISODate): IrrigationMonth[] {
  const months = new Map<string, IrrigationEvent[]>();
  for (const e of [...events].sort((a, b) => b.at.localeCompare(a.at))) {
    const key = e.date.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), e]);
  }
  return [...months].map(([key, list]) => {
    const minutes = list.reduce((sum, e) => sum + minutesOf(e, settings), 0);
    const mm = list.reduce((sum, e) => sum + e.mm, 0);
    return {
      key,
      label: capitalize(`${monthEs(`${key}-01`)} ${key.slice(0, 4)}`),
      summary: `${list.length} ${list.length === 1 ? 'riego' : 'riegos'} · ${fmt(minutes, 0)} min`,
      water: waterText(mm, settings),
      rows: list.map((e) => rowOf(e, settings, today)),
    };
  });
}

/** Todos los riegos en CSV (separado por punto y coma y con coma decimal, como lo espera Excel en español). */
export function irrigationsCsv(events: IrrigationEvent[], settings: LogSettings): string {
  const num = (v: number) => String(v).replace('.', ',');
  const rows = events.map((e) => {
    const d = new Date(e.at);
    const liters = litersFor(e.mm, wateringArea(settings));
    return [
      e.date,
      e.dayOnly ? '' : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
      String(minutesOf(e, settings)),
      num(e.mm),
      liters === null ? '' : String(liters),
      e.dayOnly ? 'anotado después' : SOURCE_TEXT[e.source] || 'anotado a mano',
    ].join(';');
  });
  return ['fecha;hora;minutos;mm;litros;origen', ...rows].join('\n') + '\n';
}

/** "Lunes 7 de diciembre · 11 min (10,2 mm)": para confirmar o deshacer. */
export function irrigationTitle(event: IrrigationEvent, settings: Pick<Settings, 'exposure' | 'sprinklerRateMmMin' | 'zones'>): string {
  return `${capitalize(longDateEs(event.date))} · ${minutesOf(event, settings)} min (${fmt(event.mm)} mm)`;
}
