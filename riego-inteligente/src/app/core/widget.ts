// Widget de la pantalla de inicio (Android): qué muestra cada día. Como el de una racha, va un número grande (los
// minutos de riego, los días que faltan o la probabilidad de lluvia), una frase del pasto con tu nombre ("Tic tac,
// Camila.") y el pasto mascota con su ánimo. Funciones puras: las usan la app y el worker en segundo plano, y el
// widget nativo (android/.../widget) solo dibuja lo que reciba.
import { alertId } from './alerts';
import { dogLines, dogMood, dogOf } from './dog';
import type { DogCoat, Evaluation, IrrigationEvent, ISODate, Settings, WaterState } from './models';
import type { NextIrrigation } from './irrigation-core';
import { humidityPct, minutesFor, round1 } from './irrigation-core';
import { addDays, diffDays, weekdayEs } from './dates';
import { decimal } from './format';
import { type Mood, lawnMood } from './lawn-mood';
import { type ThresholdSettings, usefulWaterMm } from './soil-water';
import { type WateringTimer, partsOf, startTimer } from './watering-timer';
import { wateringRate } from './zones';

/** Color de fondo según lo que pide el pasto: regar, pronto, todo bien, lluvia o sin datos frescos. */
export type WidgetTone = 'water' | 'soon' | 'ok' | 'rain' | 'idle';
export type WidgetIcon = 'drop' | 'rain' | 'calendar' | 'clock' | 'moon';
/** El ánimo del pasto mascota o, sin datos frescos, dormido. */
export type WidgetMascot = Mood | 'sleep';

/** Lo que muestra el widget un día. */
export interface WidgetFrame {
  /** Día al que corresponde ('' en el de reserva, que sirve cualquier día). */
  date: ISODate;
  tone: WidgetTone;
  icon: WidgetIcon;
  /** El número grande ("16") y su unidad ("min"). */
  value: string;
  unit: string;
  /** Lo que dice el pasto ("Tic tac, Camila."). */
  phrase: string;
  mascot: WidgetMascot;
  /** Lo mismo en palabras, para el lector de pantalla. */
  label: string;
  /** Agua que queda en el suelo (%), la misma de la pantalla principal; falta si no hay datos. */
  soil?: number;
  /** Lo que responde el pasto al tocarlo (una por toque, en orden). Dormido no lleva: ahí un toque abre la app. */
  touch?: string[];
  /** Si toca regar: lo que hace falta para empezar el cronómetro con el botón «Regar» del widget, sin abrir la app. */
  start?: WidgetStart;
  /** El perrito y lo que contesta al tocarlo; falta si se quitó en Ajustes. */
  dog?: { coat: DogCoat; sad: boolean; touch: string[] };
  /** Lo que cambia de noche (NIGHT_FROM en sky-theme.ts): el widget lo pone encima cuando oscurece y lo quita al amanecer. */
  night?: Partial<Pick<WidgetFrame, 'tone' | 'phrase' | 'mascot' | 'touch' | 'dog'>>;
}

export interface WidgetStart {
  /** El cronómetro listo para partir: el widget le pone la hora y lo guarda donde lo lee la app. */
  timer: WateringTimer;
  /** Avisos que ya no hacen falta al empezar («¿Regaste hoy?»). */
  cancel: number[];
}

/** Lo que la app y el worker le entregan al widget (JSON). */
export interface WidgetData {
  /** Versión del formato: el widget ignora otras. */
  v: 1;
  /** Instante del cálculo (ms): de lo que escriben la app y el worker, el widget usa lo más nuevo. */
  at: number;
  /**
   * Hoy y, si se puede prever, mañana: si nadie actualiza el widget después de medianoche (teléfono en reposo),
   * no queda mostrando lo de ayer.
   */
  frames: WidgetFrame[];
  /** Para cuando ninguno corresponde a hoy (datos de hace días): el pasto dormido pide abrir la app. */
  idle: WidgetFrame;
  /** Con el cronómetro andando, en pausa y recién terminado: el widget pone lo que falta y hasta qué hora. */
  timer: Record<'running' | 'paused' | 'done', WidgetFrame>;
}

export const WIDGET_DATA_VERSION = 1;

export interface WidgetInput {
  evaluation: Evaluation | null;
  next: NextIrrigation | null;
  state: Pick<WaterState, 'snoozedDate'>;
  /** Riegos anotados: el día que se regó, el pasto agradece. */
  irrigations: Pick<IrrigationEvent, 'date'>[];
  settings: Pick<Settings, 'dog' | 'exposure' | 'sprinklerRateMmMin' | 'userName' | 'waterByParts' | 'zones'> & ThresholdSettings;
  today: ISODate;
  now: Date;
}

// ───────────── Frases ─────────────

/** `{n}` se reemplaza por ", Nombre" (o nada si no se indicó): "Tic tac{n}." → "Tic tac, Camila." */
const LINES = {
  waterMorning: ['Hoy me toca agua{n}.', '¿Me riegas hoy{n}?', 'Tengo sed{n}.'],
  waterLate: ['Tic tac{n}.'],
  wilted: ['¡Agua, por favor{n}!', 'Me estoy secando{n}.'],
  seed: ['La semilla tiene sed{n}.'],
  snoozed: ['Mañana sin falta{n}.'],
  measured: ['Ya me llovió{n}.', 'Hoy me regó la lluvia{n}.'],
  raining: ['¡Qué rica la lluvia{n}!', 'Está lloviendo{n}.'],
  rainToday: ['Hoy riega el cielo{n}.', 'Viene lluvia{n}.'],
  rainTomorrow: ['Mañana llueve{n}.', 'Esperemos la lluvia{n}.'],
  soon: ['Mañana me toca{n}.', 'Mañana tendré sed{n}.'],
  watered: ['¡Qué rico{n}!', '¡Gracias por el agua{n}!'],
  okFar: ['Todo verde{n}.', 'Estoy feliz{n}.'],
  idle: ['Toca para despertarme{n}.'],
  night: ['Buenas noches{n}.', 'Dulces sueños{n}.'],
  nightThirsty: ['Riégame tempranito{n}.'],
  running: ['¡Qué rica el agua{n}!'],
  paused: ['¿Seguimos{n}?'],
  done: ['¡Gracias{n}! Cierra la llave.'],
} as const;

/** Lo que dice al tocarlo, según su ánimo. Cortas: caben en una línea con el nombre. */
const TOUCH: Record<Mood, readonly string[]> = {
  happy: ['¡Yupi{n}!', '¡Jaja, cosquillas!', '¡Otra vez{n}!'],
  content: ['¡Hola{n}!', '¡Jiji, cosquillas!', '¡Arriba{n}!'],
  thirsty: ['¡Agüita{n}!', 'Jeje… tengo sed.', 'Con agua salto más.'],
  wilted: ['Agua{n}…', 'No tengo fuerzas.', 'Un poquito de agua…'],
};

/** Desde esta hora, si aún no se riega, el pasto apura: "Tic tac". */
export const WATER_LATE_HOUR = 12;

/** Nombre para las frases: sin espacios de más (máx. 16 letras) y, si se escribió todo en mayúsculas, "CAMILA" → "Camila". */
export function widgetName(settings: Pick<Settings, 'userName'>): string {
  const name = (settings.userName ?? '').trim().replace(/\s+/g, ' ').slice(0, 16).trim();
  // Las iniciales ("JP") quedan como están.
  const shouted = name.length > 2 && name === name.toLocaleUpperCase('es');
  return shouted
    ? name.toLocaleLowerCase('es').replace(/(^|[ -])(\p{L})/gu, (_, gap: string, c: string) => gap + c.toLocaleUpperCase('es'))
    : name;
}

/** Una frase de la lista: cambia de un día a otro, pero no durante el día (el widget se redibuja seguido). */
function line(list: readonly string[], date: ISODate, name: string): string {
  const i = date ? Math.abs(diffDays(date, '2000-01-01')) % list.length : 0;
  return list[i].replace('{n}', name ? `, ${name}` : '');
}

// ───────────── Cuadros ─────────────

const mm = (v: number) => decimal(v, v >= 10 ? 0 : 1);
const pct = (v: number) => String(Math.round(v));
const days = (n: number) => (n === 1 ? 'día' : 'días');

function idleFrame(name: string): WidgetFrame {
  return {
    date: '',
    tone: 'idle',
    icon: 'moon',
    value: 'Zzz',
    unit: '',
    phrase: line(LINES.idle, '', name),
    mascot: 'sleep',
    label: 'Sin datos recientes del riego. Toca para abrir la app.',
  };
}

function waterFrame(date: ISODate, minutes: number, mood: Mood, lines: readonly string[], name: string, label: string): WidgetFrame {
  return { date, tone: 'water', icon: 'drop', value: String(minutes), unit: 'min', phrase: line(lines, date, name), mascot: mood, label };
}

/** Días hasta el próximo riego: mañana ("1 día", naranja) o más adelante (azul, "Hasta el sábado"). */
function waitFrame(date: ISODate, daysAhead: number, nextDate: ISODate, mood: Mood, name: string, watered: boolean): WidgetFrame {
  const soon = daysAhead <= 1;
  const lines = watered ? LINES.watered : soon ? LINES.soon : null;
  const phrase = lines
    ? line(lines, date, name)
    : daysAhead <= 6
      ? `Hasta el ${weekdayEs(nextDate)}${name ? `, ${name}` : ''}.`
      : line(LINES.okFar, date, name);
  return {
    date,
    tone: soon ? 'soon' : 'ok',
    icon: 'calendar',
    value: String(Math.max(1, daysAhead)),
    unit: days(Math.max(1, daysAhead)),
    phrase,
    mascot: mood,
    label: soon ? 'Próximo riego: mañana.' : `Próximo riego en ${daysAhead} días, el ${weekdayEs(nextDate)}.`,
  };
}

/** Lluvia: la que ya cayó (mm) o la probabilidad de que llueva lo suficiente (%). */
function rainFrame(ev: Evaluation, mood: Mood, name: string): WidgetFrame {
  const base = { date: ev.date, tone: 'rain' as const, icon: 'rain' as const, mascot: mood };
  const measured = ev.rainMeasuredMm ?? 0;
  if (ev.rainingNow) {
    return {
      ...base,
      value: mm(measured),
      unit: 'mm',
      phrase: line(LINES.raining, ev.date, name),
      label: `Está lloviendo: ${mm(measured)} milímetros hasta ahora.`,
    };
  }
  if (ev.rainBlockReason === 'measured') {
    return {
      ...base,
      value: mm(measured),
      unit: 'mm',
      phrase: line(LINES.measured, ev.date, name),
      label: `Riego en pausa: hoy ya llovieron ${mm(measured)} milímetros.`,
    };
  }
  if (ev.rainBlockReason === 'tomorrow') {
    const p = pct(ev.rainTomorrowCoverProbPct ?? ev.rainTomorrowProbPct);
    return {
      ...base,
      value: p,
      unit: '%',
      phrase: line(LINES.rainTomorrow, ev.date, name),
      label: `Hoy no riegues: mañana llueve, con ${p} % de probabilidad de que alcance.`,
    };
  }
  const p = pct(ev.rainUsefulProbPct ?? ev.rainProbPct);
  return {
    ...base,
    value: p,
    unit: '%',
    phrase: line(LINES.rainToday, ev.date, name),
    label: `Riego en pausa: ${p} % de probabilidad de lluvia hoy.`,
  };
}

function todayFrame(input: WidgetInput, name: string): WidgetFrame {
  const { evaluation: ev, next, state, irrigations, now } = input;
  if (!ev) return { ...idleFrame(name), date: input.today };
  const mood = lawnMood(ev.dawnDeficitMm, ev.baseThresholdMm, ev.status);
  if (ev.rainingNow || ev.status === 'paused_rain') return rainFrame(ev, mood, name);
  if (ev.status === 'irrigate') {
    const label = `Hoy toca regar: ${ev.minutes} minutos.`;
    if (state.snoozedDate === ev.date) {
      return {
        date: ev.date,
        tone: 'soon',
        icon: 'clock',
        value: String(ev.minutes),
        unit: 'min',
        phrase: line(LINES.snoozed, ev.date, name),
        mascot: mood,
        label: `Riego pospuesto para mañana: ${ev.minutes} minutos.`,
      };
    }
    const lines =
      ev.overseed === 'full'
        ? LINES.seed
        : mood === 'wilted'
          ? LINES.wilted
          : now.getHours() >= WATER_LATE_HOUR
            ? LINES.waterLate
            : LINES.waterMorning;
    return waterFrame(ev.date, ev.minutes, mood, lines, name, label);
  }
  const watered = irrigations.some((e) => e.date === ev.date);
  const daysAhead = next ? diffDays(next.date, ev.date) : null;
  if (!next || daysAhead === null || daysAhead < 1) return { ...idleFrame(name), date: ev.date };
  return waitFrame(ev.date, daysAhead, next.date, mood, name, watered);
}

/**
 * Mañana, con el pronóstico de hoy: si hoy toca regar (y no se pospuso), mañana también, con el déficit que
 * quedaría sin riego (si se riega, la app lo recalcula todo); si no, lo que diga la proyección del próximo riego.
 */
function tomorrowFrame(input: WidgetInput, name: string): WidgetFrame | null {
  const { evaluation: ev, next, state, settings } = input;
  if (!ev || !next) return null;
  const date = addDays(ev.date, 1);
  const soilAt = (deficitMm: number) => Math.round(humidityPct(deficitMm, usefulWaterMm(settings)));
  if (ev.status === 'irrigate' && state.snoozedDate !== ev.date) {
    const minutes = minutesFor(ev.projectedDeficitMm, wateringRate(settings));
    const mood = lawnMood(ev.projectedDeficitMm, ev.baseThresholdMm, 'irrigate');
    return {
      ...waterFrame(
        date,
        minutes,
        mood,
        mood === 'wilted' ? LINES.wilted : LINES.waterMorning,
        name,
        `Hoy toca regar: ${minutes} minutos.`,
      ),
      soil: soilAt(ev.projectedDeficitMm),
      ...(minutes > 0 ? { start: startOf(date, minutes, ev.projectedDeficitMm, settings) } : {}),
    };
  }
  const day = next.timeline.find((d) => d.date === date);
  if (!day) return null;
  const mood = lawnMood(day.deficitMm, ev.baseThresholdMm, day.irrigate ? 'irrigate' : 'ok');
  if (next.date === date) {
    return {
      ...waterFrame(
        date,
        next.minutes,
        mood,
        mood === 'wilted' ? LINES.wilted : LINES.waterMorning,
        name,
        `Hoy toca regar: ${next.minutes} minutos.`,
      ),
      soil: soilAt(day.deficitMm),
      ...(next.minutes > 0 ? { start: startOf(date, next.minutes, day.deficitMm, settings) } : {}),
    };
  }
  const daysAhead = diffDays(next.date, date);
  return daysAhead >= 1 ? { ...waitFrame(date, daysAhead, next.date, mood, name, false), soil: soilAt(day.deficitMm) } : null;
}

/** El botón «Regar»: el mismo riego que propone la app. */
function startOf(date: ISODate, minutes: number, deficitMm: number, settings: WidgetInput['settings']): WidgetStart {
  const plan = { targetMin: minutes, mm: round1(deficitMm), ...partsOf(settings) };
  return { timer: startTimer(0, plan), cancel: [alertId('reminder', date)] };
}

function timerFrames(name: string): WidgetData['timer'] {
  const base = { date: '', tone: 'ok' as const, icon: 'clock' as const, unit: '', mascot: 'happy' as const };
  return {
    running: { ...base, value: '', phrase: line(LINES.running, '', name), label: 'Regando el pasto.' },
    paused: { ...base, value: '', phrase: line(LINES.paused, '', name), mascot: 'content', label: 'Riego en pausa.' },
    done: { ...base, value: '¡Listo!', phrase: line(LINES.done, '', name), label: 'Riego terminado: cierra la llave.', soil: 100 },
  };
}

/**
 * El mismo cuadro de noche, como en la app: cielo con luna y, si está bien, todos duermen (un toque abre la app). Con sed
 * sigue despierto, pero ya no apura: se riega al amanecer. La lluvia conserva su cielo y su frase.
 */
function nightOf(frame: WidgetFrame, name: string, settings: Pick<Settings, 'dog'>): WidgetFrame['night'] {
  const awake = frame.mascot === 'thirsty' || frame.mascot === 'wilted';
  const pet = dogOf(settings);
  const phrase = line(awake ? LINES.nightThirsty : LINES.night, frame.date, name);
  return {
    // Pospuesto ya dice «Mañana sin falta».
    ...(frame.tone === 'rain' ? {} : { tone: 'idle', ...(frame.icon === 'clock' ? {} : { phrase }) }),
    ...(awake ? {} : { mascot: 'sleep', touch: [], ...(pet ? { dog: { coat: pet.coat, sad: false, touch: [] } } : {}) }),
  };
}

/** Lo que contestan el pasto y el perrito al tocarlos. */
function withTouch(frame: WidgetFrame, name: string, settings: Pick<Settings, 'dog'>): WidgetFrame {
  const pet = dogOf(settings);
  const mood = dogMood(frame.mascot);
  const dog = pet && { coat: pet.coat, sad: mood === 'sad', touch: dogLines(pet, mood) };
  return {
    ...frame,
    ...(frame.mascot === 'sleep' ? {} : { touch: TOUCH[frame.mascot].map((t) => t.replace('{n}', name ? `, ${name}` : '')) }),
    ...(dog ? { dog } : {}),
  };
}

/** Lo que se le entrega al widget: hoy, mañana (si se puede prever) y el cuadro de reserva. */
export function widgetData(input: WidgetInput): WidgetData {
  const name = widgetName(input.settings);
  const today = todayFrame(input, name);
  const ev = input.evaluation;
  if (ev) today.soil = Math.round(ev.humidityPct);
  if (ev && today.tone === 'water' && ev.minutes > 0) today.start = startOf(ev.date, ev.minutes, ev.deficitMm, input.settings);
  const tomorrow = tomorrowFrame(input, name);
  const timer = timerFrames(name);
  const alive = (frame: WidgetFrame) => withTouch(frame, name, input.settings);
  return {
    v: WIDGET_DATA_VERSION,
    at: input.now.getTime(),
    frames: (tomorrow ? [today, tomorrow] : [today]).map((f) => ({ ...alive(f), night: nightOf(f, name, input.settings) })),
    idle: alive(idleFrame(name)),
    timer: {
      running: alive(timer.running),
      paused: alive(timer.paused),
      done: alive(timer.done),
    },
  };
}
