// Avisos: el de la mañana (si hay que regar y cuánto), el de las 13:00 de la Resiembra y el recordatorio de la noche
// para anotar el riego. Se dejan programados varios días de una vez, con el pronóstico de cada uno: si el teléfono
// pasa días sin dejar trabajar a la app, siguen llegando. Funciones puras: las usan la app y el worker en segundo plano.
import type { DailyWeather, Evaluation, IrrigationEvent, ISODate, LawnCare, PlannedNotification, Settings, WaterState } from './models';
import { type TimeOfDay, addDays, atTime, toISODate, weekdayEs } from './dates';
import {
  OVERSEED_TEMP_C,
  SEEDBED_SPRAY_MM,
  clamp,
  evaluate,
  forecastNextIrrigation,
  minutesFor,
  overseedActive,
  overseedArea,
  round1,
} from './irrigation-core';
import { careReminder } from './lawn-care';
import { morningAdvice, riskAlert } from './lawn-weather';
import { eveningTime } from './usual-time';
import { MIN_EFFECTIVE_RAIN_MM, measuredRain } from './water-balance';

/** Ventana permitida para el aviso de la mañana (nunca riego nocturno). */
export const MORNING: TimeOfDay = { hour: 6, minute: 30 };
export const WINDOW_END: TimeOfDay = { hour: 8, minute: 30 };
/** Riego corto o rociado de mediodía mientras germina la semilla. */
export const OVERSEED_CHECK: TimeOfDay = { hour: 13, minute: 0 };
/** Si tocaba regar y no se ha anotado nada, se pregunta a esta hora (o se avisa a la hora habitual, si es de tarde). */
export const LOG_REMINDER: TimeOfDay = { hour: 20, minute: 30 };

/** Helada o calor extremo de mañana: se avisa la noche anterior, a esta hora. */
export const WEATHER_ALERT: TimeOfDay = { hour: 20, minute: 0 };

/** Días con avisos programados, contando hoy (los que cubre el pronóstico). */
export const ALERT_DAYS = 7;

/** Canales de notificación de Android (los crea NotificationService; el worker solo los nombra). */
export const CHANNEL = {
  /** Aviso de la mañana (con sonido). */
  morning: 'riego-matutino',
  /** "Hoy no hace falta regar", sin sonido si el usuario lo pidió. */
  info: 'riego-info',
  /** Recordatorio de las 13:00 del modo Resiembra. */
  overseed: 'riego-resiembra',
  /** "¿Regaste hoy?", si tocaba regar y no se anotó. */
  reminder: 'riego-registro',
  /** Helada o calor extremo al día siguiente. */
  weather: 'riego-clima',
  /** Cronómetro de riego: cambio de parte y fin. */
  timer: 'riego-cronometro',
} as const;

/** Botones "Regar" / "Ya regué" / "Posponer" del aviso de riego. */
export const ACTION_TYPE_ID = 'RIEGO_ACTIONS';

// ───────────────────────── Identificadores ─────────────────────────

/**
 * Cada aviso tiene un id por día de la semana (1010–1016 los de la mañana…): volver a programar no borra el que ya
 * está en pantalla, porque Android reemplaza el que tenga el mismo id.
 */
const ID_BASE = { morning: 1010, overseed: 1020, reminder: 1030, weather: 1050 } as const;
export type AlertKind = keyof typeof ID_BASE;

export function alertId(kind: AlertKind, date: ISODate): number {
  return ID_BASE[kind] + atTime(date, { hour: 12, minute: 0 }).getDay();
}

/** Los avisos de un día. */
export function alertIdsOf(date: ISODate): number[] {
  return (Object.keys(ID_BASE) as AlertKind[]).map((kind) => alertId(kind, date));
}

/** Los de versiones anteriores, con un id fijo por aviso. */
export const LEGACY_ALERT_IDS = [1001, 1002];

/** Los del cronómetro: el fin del riego (1040) y cada cambio de parte (1042, 1043…). */
export const TIMER_ALERT_ID = 1040;

// ───────────────────────── Aviso de la mañana ─────────────────────────

/** Horas elegibles para el aviso matutino: cada 15 min dentro de la ventana 06:30–08:30. */
export const MORNING_TIME_OPTIONS = ['06:30', '06:45', '07:00', '07:15', '07:30', '07:45', '08:00', '08:15', '08:30'];

/** Hora del aviso elegida por el usuario, limitada a la ventana (jamás nocturna). */
export function morningTimeOf(settings: Pick<Settings, 'morningTime'>): TimeOfDay {
  const m = /^(\d{1,2}):(\d{2})$/.exec(settings.morningTime ?? '');
  const mins = m ? Number(m[1]) * 60 + Number(m[2]) : MORNING.hour * 60 + MORNING.minute;
  const lo = MORNING.hour * 60 + MORNING.minute;
  const hi = WINDOW_END.hour * 60 + WINDOW_END.minute;
  const c = clamp(mins, lo, hi);
  return { hour: Math.floor(c / 60), minute: c % 60 };
}

/** Fuerza una hora de alerta de riego dentro de 06:30–08:30 (jamás riego nocturno). */
export function clampToIrrigationWindow(at: Date): Date {
  const start = atTime(toISODate(at), MORNING);
  const end = atTime(toISODate(at), WINDOW_END);
  return new Date(clamp(at.getTime(), start.getTime(), end.getTime()));
}

export function morningNotification(ev: Evaluation, at: Date): PlannedNotification {
  const wind = ev.windWarning ? ` 💨 Viento fuerte (${Math.round(ev.windMaxKmh)} km/h): riega temprano, antes de que suba el viento.` : '';
  const base = {
    id: alertId('morning', ev.date),
    date: ev.date,
    channelId: CHANNEL.morning,
    at: clampToIrrigationWindow(at),
    ...(ev.status === 'irrigate' ? { mm: ev.deficitMm } : {}),
  };
  // Siembra por parches: el pasto se riega normal y los parches se rocían a mano todos los días.
  const patches = ev.overseed === 'patches' ? ' 🌱 Rocía también los parches sembrados unos 30 segundos.' : '';
  if (ev.status === 'irrigate' && ev.overseed === 'full') {
    return {
      ...base,
      title: `🌱 Riego de siembra: ${ev.minutes} min en todo el jardín`,
      body:
        `Riego corto para mantener húmeda la semilla. Déficit: ${round1(ev.deficitMm)} mm | ` +
        `Temp máx hoy: ${Math.round(ev.tempMaxC)}°C.${wind}`,
      actions: true,
    };
  }
  if (ev.status === 'irrigate') {
    return {
      ...base,
      title: `💧 Hoy toca regar el pasto (${ev.minutes} min)`,
      body:
        `Déficit acumulado: ${round1(ev.deficitMm)} mm | ETc ayer: ${round1(ev.etcYesterdayMm)} mm | ` +
        `Temp máx hoy: ${Math.round(ev.tempMaxC)}°C.${wind}${patches}`,
      actions: true,
    };
  }
  const measured = ev.rainMeasuredMm ?? 0;
  if (ev.status === 'paused_rain' && ev.rainBlockReason === 'raining') {
    return {
      ...base,
      title: '🌧️ Riego pausado: está lloviendo',
      body: `Déficit de ${round1(ev.deficitMm)} mm, pero está lloviendo en tu sector${measured > 0 ? ` (${round1(measured)} mm hasta ahora)` : ''}.`,
      actions: false,
    };
  }
  if (ev.status === 'paused_rain' && ev.rainBlockReason === 'tomorrow') {
    const cover = ev.rainTomorrowCoverProbPct;
    return {
      ...base,
      title: '🌧️ Hoy no riegues: mañana llueve',
      body:
        `Déficit de ${round1(ev.deficitMm)} mm, pero mañana se esperan ${round1(ev.rainTomorrowMm)} mm ` +
        (cover !== null && cover !== undefined
          ? `(${cover}% de prob. de que basten para reponerlo).`
          : `(${Math.round(ev.rainTomorrowProbPct)}% de prob.), suficientes para reponerlo.`) +
        ' Si no llueve, se riega mañana.',
      actions: false,
    };
  }
  if (ev.status === 'paused_rain' && ev.rainBlockReason === 'measured') {
    return {
      ...base,
      title: '🌧️ Riego pausado por lluvia',
      body: `Déficit de ${round1(ev.deficitMm)} mm, pero hoy ya llovieron ${round1(measured)} mm en tu sector.`,
      actions: false,
    };
  }
  if (ev.status === 'paused_rain') {
    const useful = ev.rainUsefulProbPct;
    return {
      ...base,
      title: '🌧️ Riego pausado por pronóstico de lluvia',
      body:
        useful !== null && useful !== undefined
          ? `Déficit de ${round1(ev.deficitMm)} mm, pero hay ${useful}% de prob. de 4 mm o más de lluvia hoy.`
          : `Déficit de ${round1(ev.deficitMm)} mm, pero hay ${Math.round(ev.rainProbPct)}% de prob. de lluvia hoy.`,
      actions: false,
    };
  }
  return {
    ...base,
    title: '✅ Hoy no hace falta regar',
    body:
      `Suelo con humedad suficiente (${Math.round(ev.humidityPct)}%). Déficit: ${round1(ev.deficitMm)} mm.` +
      (measured > 0 ? ` Hoy ya llovieron ${round1(measured)} mm.` : '') +
      patches,
    actions: false,
  };
}

// ───────────────────────── Resiembra y recordatorio ─────────────────────────

export const OVERSEED_MESSAGE =
  '🌱 Modo Resiembra: Rocía solo los parches sembrados durante 30 segundos para mantener la semilla húmeda sin encharcar el resto del pasto';

/**
 * Aviso de las 13:00 en días de calor: rociar los parches o, si se sembró todo el jardín, un riego corto para
 * todo. Si la estación ya midió lluvia hoy (o está lloviendo), la semilla está húmeda y no hace falta.
 */
export function overseedMessage(state: WaterState, w: DailyWeather, settings: Settings): string {
  const m = measuredRain(state, w);
  if (m.rainingNow || (m.measured ?? 0) > MIN_EFFECTIVE_RAIN_MM) {
    return '🌱 Modo Resiembra: la lluvia de hoy mantiene húmeda la semilla. No hace falta regar a mediodía.';
  }
  if (overseedArea(state) === 'full') {
    const min = Math.max(1, minutesFor(SEEDBED_SPRAY_MM, settings.sprinklerRateMmMin));
    return `🌱 Modo Resiembra: Riega todo el jardín ${min} min (riego corto) para que la semilla no se seque con el calor.`;
  }
  return OVERSEED_MESSAGE;
}

/** "¿Regaste hoy?": tocaba regar y nadie lo ha anotado. Sin ese dato, mañana se recomendaría regar de más. */
function logReminder(ev: Evaluation): PlannedNotification {
  return {
    id: alertId('reminder', ev.date),
    date: ev.date,
    mm: ev.deficitMm,
    channelId: CHANNEL.reminder,
    title: '💧 ¿Regaste hoy?',
    body: `Tocaba regar ${ev.minutes} min y no hay ningún riego anotado. Si ya regaste, toca «Ya regué» y el cálculo de mañana sale bien.`,
    at: atTime(ev.date, LOG_REMINDER),
    actions: true,
  };
}

/** A quien riega de tarde o de noche se le avisa a su hora: con «Regar» corre el cronómetro y el riego se anota solo. */
function usualTimeReminder(ev: Evaluation, at: Date): PlannedNotification {
  return {
    ...logReminder(ev),
    title: `💧 Es tu hora de regar (${ev.minutes} min)`,
    body: 'Toca «Regar»: te aviso cuándo cerrar la llave y se anota solo, con su hora. Si ya regaste, toca «Ya regué».',
    at,
  };
}

// ───────────────────────── Plan ─────────────────────────

export interface PlanInput {
  state: WaterState;
  weather: DailyWeather[];
  settings: Settings;
  /** Riegos registrados: el día que ya se regó no se recuerda anotarlo, y de ellos sale la hora habitual. */
  irrigations?: (Pick<IrrigationEvent, 'date'> & Partial<IrrigationEvent>)[];
  /** Cortes y abonos: si toca alguno, se suma al aviso de la mañana. */
  care?: LawnCare;
  now: Date;
}

export interface Plan {
  notifications: PlannedNotification[];
  /** Ids de avisos que ya no corresponden (de un plan anterior o de hoy, si ya se regó o se pospuso). */
  cancel: number[];
  /** Último día con aviso de la mañana programado (null: ninguno). */
  morningUntil: ISODate | null;
}

/** Hora del aviso de la mañana de hoy, o null si ya pasó (o ya salió). */
function morningToday({ state, settings, now }: PlanInput, today: ISODate): Date | null {
  const at = atTime(today, morningTimeOf(settings));
  if (now < at) return at;
  // Dentro de la ventana y sin nada programado para hoy (p. ej. recién instalada): sale enseguida.
  const planned = !!state.lastMorningScheduledFor && state.lastMorningScheduledFor >= today;
  return now < atTime(today, WINDOW_END) && !planned ? new Date(now.getTime() + 5_000) : null;
}

/**
 * Qué avisos dejar programados desde hoy, mientras haya pronóstico:
 *  - Mañana (06:30 por defecto): hay que regar y cuánto, espera la lluvia o no hace falta.
 *  - Resiembra (13:00) si el modo está activo y la máxima es ≥ 20 °C: rociar los parches o un riego corto para todo.
 *  - Recordatorio los días de riego sin nada anotado: a la hora habitual, si es de tarde o de noche, o a las 20:30.
 *  - Helada o calor extremo (20:00 del día anterior).
 * Cada día se calcula como si no se hubiera regado: al anotar un riego, todo se vuelve a programar.
 */
export function planNotifications(input: PlanInput): Plan {
  const { state, weather, settings, irrigations = [], care, now } = input;
  const today = toISODate(now);
  const morning = morningTimeOf(settings);
  const evening = eveningTime(irrigations);
  const watered = (date: ISODate) => irrigations.some((e) => e.date === date);
  const notifications: PlannedNotification[] = [];
  let morningUntil: ISODate | null = null;

  for (let i = 0; i < ALERT_DAYS; i++) {
    const date = addDays(today, i);
    const ev = evaluate(state, weather, settings, date);
    if (!ev) break;
    const snoozed = state.snoozedDate === date;
    // Lejos de hoy el pronóstico es menos seguro: si llega ese aviso es porque la app no pudo ponerse al día.
    const old = i >= 2 ? ` Calculado el ${weekdayEs(today)}: abre la app para actualizarlo.` : '';

    const w = weather.find((x) => x.date === date);
    const at = i === 0 ? morningToday(input, today) : atTime(date, morning);
    if (at && !snoozed) {
      const n = morningNotification(ev, at);
      // Días sin riego: si el usuario lo pidió, por un canal sin sonido.
      if (ev.status === 'ok' && settings.quietOkAlerts) n.channelId = CHANNEL.info;
      if (ev.status === 'ok') {
        const next = forecastNextIrrigation(state, weather, settings, date);
        if (next && next.daysAhead > 0) n.body += ` Próximo riego estimado: ${weekdayEs(next.date)}.`;
      }
      if (ev.status === 'irrigate') n.body += morningAdvice(w);
      if (ev.status === 'irrigate' && ev.zones) n.body += ` ⛅ ${ev.zones}.`;
      n.body += careReminder(care, date, overseedActive(state, date)) + old;
      notifications.push(n);
      morningUntil = date;
    }

    const noon = atTime(date, OVERSEED_CHECK);
    if (w && overseedActive(state, date) && w.tempMaxC >= OVERSEED_TEMP_C && now < noon) {
      notifications.push({
        id: alertId('overseed', date),
        date,
        channelId: CHANNEL.overseed,
        title: '🌱 Modo Resiembra',
        body: overseedMessage(state, w, settings) + old,
        at: noon,
        actions: false,
      });
    }

    if (settings.logReminder !== false && ev.status === 'irrigate' && !snoozed && !watered(date)) {
      // A su hora, con los minutos de ese momento: incluyen lo que el pasto gastó en el día.
      const usualAt = evening && atTime(date, evening);
      const then = usualAt && evaluate(state, weather, settings, date, usualAt);
      const reminder = then ? usualTimeReminder(then, usualAt) : logReminder(ev);
      if (now < reminder.at) notifications.push(reminder);
    }

    const night = atTime(date, WEATHER_ALERT);
    const risk = settings.weatherAlerts !== false && now < night ? riskAlert(weather, addDays(date, 1)) : null;
    if (risk) {
      const { title, body } = risk;
      notifications.push({
        id: alertId('weather', date),
        date,
        channelId: CHANNEL.weather,
        title,
        body: body + old,
        at: night,
        actions: false,
      });
    }
  }

  // Los de hoy que ya salieron se dejan en pantalla, salvo que ya no hagan falta.
  const done = state.snoozedDate === today || watered(today);
  const shown = shownToday(settings, evening ?? LOG_REMINDER, now, today).filter((id) => !done || id === alertId('weather', today));
  const keep = new Set([...notifications.map((n) => n.id), ...shown]);
  const all = Array.from({ length: 7 }, (_, i) => alertIdsOf(addDays(today, i))).flat();
  return { notifications, cancel: [...LEGACY_ALERT_IDS, ...all.filter((id) => !keep.has(id))], morningUntil };
}

/** Los avisos de hoy cuya hora ya pasó: pueden estar en pantalla. */
function shownToday(settings: Settings, reminder: TimeOfDay, now: Date, today: ISODate): number[] {
  const times: Record<AlertKind, TimeOfDay> = {
    morning: morningTimeOf(settings),
    overseed: OVERSEED_CHECK,
    reminder,
    weather: WEATHER_ALERT,
  };
  return (Object.keys(times) as AlertKind[]).filter((kind) => now >= atTime(today, times[kind])).map((kind) => alertId(kind, today));
}
