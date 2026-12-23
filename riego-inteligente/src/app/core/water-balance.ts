// Balance hídrico del pasto, día a día: cuánta agua le falta al suelo (déficit, mm).
//
// Cada día cerrado guarda con cuánto déficit empezó, lo que consumió el pasto y la lluvia útil. Con eso y los riegos
// registrados, el balance se rehace completo cada vez que cambia algo de un día pasado: la lluvia que midió la
// estación, la que corrigió el usuario, un riego que se olvidó anotar o uno que se borra. Funciones puras: las usan la
// app y el worker en segundo plano.
import type { DailyWeather, DayRecord, FixedDeficit, IrrigationEvent, ISODate, LiveRain, WaterState } from './models';
import { addDays, atTime, diffDays } from './dates';

// ───────────────────────── Consumo y lluvia útil ─────────────────────────

export const MIN_EFFECTIVE_RAIN_MM = 2;
export const EFFECTIVE_RAIN_FACTOR = 0.8;

/** Kc dinámico para ballica/festuca fina, Hemisferio Sur. `date` = YYYY-MM-DD. */
export function kcForDate(date: ISODate): number {
  const month = Number(date.slice(5, 7)); // 1-12
  if (month >= 9 && month <= 11) return 0.8; // primavera
  if (month === 12 || month <= 2) return 0.85; // verano
  if (month >= 3 && month <= 5) return 0.7; // otoño
  return 0.55; // invierno (jun–ago)
}

/** Consumo del pasto (ETc, mm): ET0 × Kc de la estación del año × factor de exposición (1 a pleno sol). */
export function etc(et0Mm: number, date: ISODate, factor = 1): number {
  return et0Mm * kcForDate(date) * factor;
}

/** Chile central: con esta latitud y longitud se calcula cuándo sale y se pone el sol (de ahí sale el consumo por hora). */
const SUN_LAT = (-33.7 * Math.PI) / 180;
const SUN_LON = -70.8;

/**
 * Parte del consumo del día (0–1) que el pasto ya gastó en un instante. Lo mueve el sol: nada antes de amanecer, casi
 * todo entre media mañana y media tarde, y todo al anochecer. Por eso un riego de la noche repone el día completo y uno
 * del amanecer no. Un instante de otro día vale 0 (antes) o 1 (después).
 */
export function consumedShare(date: ISODate, at: number): number {
  const midnight = atTime(date, { hour: 0, minute: 0 });
  const hour = (at - midnight.getTime()) / 3_600_000;
  if (hour <= 0) return 0;
  if (hour >= 24) return 1;
  const dayOfYear = diffDays(date, `${date.slice(0, 4)}-01-01`) + 1;
  const declination = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + dayOfYear)) / 365);
  const halfDay = (Math.acos(-Math.tan(SUN_LAT) * Math.tan(declination)) * 12) / Math.PI;
  const noon = 12 - midnight.getTimezoneOffset() / 60 - SUN_LON / 15;
  const t = Math.min(1, Math.max(0, (hour - (noon - halfDay)) / (2 * halfDay)));
  return (1 - Math.cos(Math.PI * t)) / 2;
}

/** 80 % de la lluvia si supera 2 mm; lluvias menores se descuentan como 0. */
export function effectiveRain(precipitationMm: number): number {
  return precipitationMm > MIN_EFFECTIVE_RAIN_MM ? precipitationMm * EFFECTIVE_RAIN_FACTOR : 0;
}

// ───────────────────────── Lluvia de un día ─────────────────────────

/** Hora local con fracción (13:30 → 13,5). */
const hourOf = (ms: number) => {
  const d = new Date(ms);
  return d.getHours() + d.getMinutes() / 60;
};

/** Lluvia pronosticada entre dos horas locales del día (con fracción), según el pronóstico por hora. */
function forecastBetween(hourly: number[], from: number, to: number): number {
  let mm = 0;
  for (let h = 0; h < 24; h++) mm += (hourly[h] ?? 0) * Math.max(0, Math.min(h + 1, to) - Math.max(h, from));
  return mm;
}

/**
 * Lo que falta de hoy según el pronóstico por hora, desde la última lectura de la estación (null si no hay
 * lecturas de hoy o no hay pronóstico por hora). La probabilidad del día solo cuenta si aún se espera ≥ 1 mm.
 * `fraction` es la parte de la lluvia del día que cae en las horas que faltan (si no se pronostica lluvia, la parte
 * del día que falta): sirve para llevar los escenarios de los ensambles, que son del día completo, a lo que falta.
 */
export function forecastLeft(w: DailyWeather): { mm: number; probPct: number; fraction: number } | null {
  const live = w.live && w.live.date === w.date && w.live.sinceMs !== null ? w.live : null;
  if (!live || !w.hourlyRainMm) return null;
  const from = hourOf(live.lastAtMs);
  const left = forecastBetween(w.hourlyRainMm, from, 24);
  const total = forecastBetween(w.hourlyRainMm, 0, 24);
  const mm = Math.round(left * 10) / 10;
  return { mm, probPct: mm >= 1 ? w.precipitationProbMax : 0, fraction: total > 0 ? left / total : Math.max(0, 24 - from) / 24 };
}

/**
 * Lluvia del día. Hoy, con estación: lo medido hasta la última lectura + lo pronosticado para las horas que faltan
 * (y para las de la madrugada sin lecturas, si las hay): así una lluvia pronosticada que no cayó deja de contar.
 * Sin pronóstico por hora, la medida manda si supera a la pronosticada.
 */
export function dayRain(w: DailyWeather): number {
  const live = w.live && w.live.date === w.date && w.live.sinceMs !== null ? w.live : null;
  if (!live) return w.precipitationMm;
  if (!w.hourlyRainMm) return Math.max(w.precipitationMm, live.mm);
  const midnight = new Date(live.sinceMs!);
  midnight.setHours(0, 0, 0, 0);
  const unmeasured = live.sinceMs! - midnight.getTime() > 10 * 60_000 ? forecastBetween(w.hourlyRainMm, 0, hourOf(live.sinceMs!)) : 0;
  return Math.round((unmeasured + live.mm + forecastBetween(w.hourlyRainMm, hourOf(live.lastAtMs), 24)) * 10) / 10;
}

/**
 * Lluvia medida ese día por la estación. `sinceFixed` es la que aún no está en el déficit: toda o, si ese día se fijó
 * a mano o con el sensor, la caída después (la de antes, `beforeFixed`, ya viene incluida en el ajuste).
 */
export function measuredRain(state: Pick<WaterState, 'fixed'>, w: DailyWeather) {
  const live = w.live && w.live.date === w.date ? w.live : null;
  if (!live) return { measured: null, sinceFixed: 0, beforeFixed: 0, rainingNow: false };
  const fixedAt = state.fixed?.date === w.date ? state.fixed.at : -Infinity;
  const measured = live.sinceMs !== null ? live.mm : null;
  const sinceFixed = Math.round(live.steps.reduce((s, [t, mm]) => (t > fixedAt ? s + mm : s), 0) * 10) / 10;
  return { measured, sinceFixed, beforeFixed: Math.max(0, (measured ?? 0) - sinceFixed), rainingNow: live.rainingNow };
}

/** Lluvia medida por el usuario (mm por día). Reemplaza al modelo/estación en días ya pasados. */
export type RainOverrides = Record<ISODate, number>;

export function applyRainOverrides(days: DailyWeather[], overrides: RainOverrides | undefined, today: ISODate): DailyWeather[] {
  if (!overrides) return days;
  return days.map((d) => (d.date < today && overrides[d.date] !== undefined ? { ...d, precipitationMm: overrides[d.date] } : d));
}

// ───────────────────────── De un día al siguiente ─────────────────────────

/**
 * Déficit al empezar el día siguiente: el de hoy + lo que consumió el pasto − la lluvia útil. Nunca baja de 0 (el agua
 * que sobra se va al fondo) ni pasa de `capMm`: un suelo ya seco no puede perder más agua de la que guarda.
 */
export function nextDeficit(deficitMm: number, etcMm: number, effectiveRainMm: number, capMm = Infinity): number {
  return Math.min(capMm, Math.max(0, deficitMm + etcMm - effectiveRainMm));
}

/** Consumo promedio de los días conocidos (para los que no tienen clima). */
function averageEtc(days: DailyWeather[], factor: number): number {
  return days.length ? days.reduce((s, w) => s + etc(w.et0Mm, w.date, factor), 0) / days.length : 0;
}

/**
 * Déficit previsto al empezar `date`, partiendo del actual (`state`) y con el clima de los días que faltan. Si no hay
 * clima de alguno, se usa el consumo promedio y nada de lluvia. `factor` es el de exposición (ver `exposureFactor`).
 */
export function projectDeficit(state: WaterState, weather: DailyWeather[], date: ISODate, factor = 1, capMm = Infinity): number {
  const byDate = new Map(weather.map((w) => [w.date, w]));
  const average = averageEtc(
    weather.filter((w) => w.date < date),
    factor,
  );
  let deficit = Math.min(capMm, state.deficitMm);
  for (let d = state.asOf; d < date; d = addDays(d, 1)) {
    const w = byDate.get(d);
    // Del día en curso falta solo lo que se consume después del último riego o ajuste.
    const left = d === state.asOf ? 1 - (state.usedShare ?? 0) : 1;
    deficit = w
      ? nextDeficit(
          deficit,
          left * etc(w.et0Mm, d, factor),
          effectiveRain(Math.max(0, dayRain(w) - measuredRain(state, w).beforeFixed)),
          capMm,
        )
      : nextDeficit(deficit, left * average, 0, capMm);
  }
  return deficit;
}

// ───────────────────────── El libro de días ─────────────────────────

/** Días de balance cerrado que se conservan. */
export const HISTORY_DAYS = 30;

/** Restos de redondeo: menos que esto es "repuesto por completo" (los riegos se anotan con un decimal). */
const ROUNDING_MM = 0.05;

/** Lo que define el balance: el día en curso, los días cerrados (del más antiguo al más nuevo) y los riegos. */
export interface Ledger {
  state: WaterState;
  history: DayRecord[];
  irrigations: IrrigationEvent[];
}

/** Un día tras sus riegos: el déficit que quedó y qué parte del consumo del día ya viene incluida en él. */
export interface DayBalance {
  mm: number;
  usedShare: number;
}

/** Con qué parte el día: su déficit inicial, el ajuste (si hubo) y sus riegos en orden. */
interface DayInput {
  date: ISODate;
  startMm: number;
  fixed: FixedDeficit | undefined;
  irrigations?: IrrigationEvent[];
  /** Consumo del día completo (mm). */
  etcMm: number;
  capMm?: number;
}

/**
 * Déficit de un día tras sus riegos: parte del inicial o, si ese día se fijó (a mano o con el sensor), del valor
 * fijado; en ese caso los riegos de antes ya vienen incluidos. Cada riego repone también lo que el pasto alcanzó a
 * consumir ese día hasta esa hora.
 */
export function dayBalance({ date, startMm, fixed, irrigations = [], etcMm, capMm = Infinity }: DayInput): DayBalance {
  let mm = fixed ? fixed.mm : startMm;
  let usedShare = fixed ? consumedShare(date, fixed.at) : 0;
  for (const e of irrigations) {
    const at = Date.parse(e.at);
    if (fixed && at <= fixed.at) continue;
    // Sin hora conocida cuenta como regado al amanecer.
    const share = Math.max(usedShare, e.dayOnly ? 0 : consumedShare(date, at));
    mm = Math.min(capMm, mm + etcMm * (share - usedShare)) - e.mm;
    usedShare = share;
    if (mm < ROUNDING_MM) mm = 0;
  }
  return { mm, usedShare };
}

/**
 * Fija el déficit a mano o con una lectura del sensor: desde ese instante el balance parte de ahí. La lluvia que la
 * estación midió ese día hasta entonces (`live`) ya está en ese valor.
 */
export function fixDeficit(
  state: WaterState,
  fix: { date: ISODate; at: number; mm: number; source: 'manual' | 'sensor' },
  live?: LiveRain | null,
): WaterState {
  const { date, at, mm, source } = fix;
  const before = live?.date === date ? live.steps.reduce((sum, [t, v]) => (t <= at ? sum + v : sum), 0) : 0;
  const rainMm = Math.round(before * 10) / 10;
  return {
    ...state,
    deficitMm: mm,
    usedShare: consumedShare(date, at),
    fixed: { date, at, mm, ...(rainMm > 0 ? { rainMm } : {}) },
    source,
    resetDate: date,
    resetAt: at,
  };
}

/** Lluvia útil que cuenta al cerrar el día: la medida antes de un ajuste de ese día ya viene incluida en él. */
function countedRain(rec: DayRecord): number {
  if (!rec.fixed?.rainMm) return rec.effectiveRainMm;
  return effectiveRain(rec.effectiveRainMm / EFFECTIVE_RAIN_FACTOR - rec.fixed.rainMm);
}

/**
 * Rehace el balance: cada día empieza con lo que dejó el anterior. Un día sin el anterior en el historial parte de su
 * propio déficit inicial guardado.
 */
export function replayBalance({ state, history, irrigations }: Ledger, capMm: number): Ledger {
  const byDay = new Map<ISODate, IrrigationEvent[]>();
  for (const e of irrigations) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);

  let next: { date: ISODate; mm: number } | null = null;
  const days: DayRecord[] = [];
  for (const rec of history) {
    const startMm: number | undefined = next?.date === rec.date ? next.mm : rec.startMm;
    if (startMm === undefined) {
      next = null;
      days.push(rec);
      continue;
    }
    const { mm, usedShare } = dayBalance({ ...rec, startMm, fixed: rec.fixed, irrigations: byDay.get(rec.date), capMm });
    next = { date: addDays(rec.date, 1), mm: nextDeficit(mm, rec.etcMm * (1 - usedShare), countedRain(rec), capMm) };
    days.push(startMm === rec.startMm ? rec : { ...rec, startMm });
  }

  // El día en curso. Sin clima no se cierran días: lo que se registre después de `asOf` también cuenta.
  const startMm = next?.date === state.asOf ? next.mm : (state.startMm ?? state.deficitMm);
  const fixed = state.fixed && state.fixed.date >= state.asOf ? state.fixed : undefined;
  const { mm, usedShare } = dayBalance({
    date: state.asOf,
    startMm,
    fixed,
    irrigations: irrigations.filter((e) => e.date >= state.asOf),
    etcMm: state.etcMm ?? 0,
    capMm,
  });
  return {
    state: { ...state, startMm, deficitMm: Math.min(capMm, mm), usedShare, ...lastChange(state, history, irrigations) },
    history: days,
    irrigations,
  };
}

/** Día e instante del último riego o ajuste: una lectura del sensor anterior a él describe el suelo de antes. */
function lastChange(state: WaterState, history: DayRecord[], irrigations: IrrigationEvent[]): Pick<WaterState, 'resetDate' | 'resetAt'> {
  let last: { date: ISODate; at: number } | null = state.fixed ? { date: state.fixed.date, at: state.fixed.at } : null;
  for (const rec of history) if (rec.fixed && rec.fixed.at > (last?.at ?? 0)) last = { date: rec.date, at: rec.fixed.at };
  for (const e of irrigations) if (Date.parse(e.at) > (last?.at ?? 0)) last = { date: e.date, at: Date.parse(e.at) };
  return { resetDate: last?.date, resetAt: last?.at };
}

/**
 * Balance guardado por versiones anteriores, sin el déficit con que empezó cada día: se reconstruye hacia atrás desde
 * el actual, deshaciendo el consumo, la lluvia y los riegos, hasta el último ajuste o hasta el día que no cuadre. El
 * déficit de hoy no cambia; sirve para poder corregir esos días.
 */
function withDayStarts(ledger: Ledger): Ledger {
  const { state, history, irrigations } = ledger;
  if (state.startMm !== undefined) return ledger;
  const watered = (date: ISODate) => irrigations.reduce((s, e) => (e.date === date ? s + e.mm : s), 0);

  // Antes `resetDate`/`resetAt` marcaba tanto un riego como un ajuste: es un ajuste si no hay un riego a esa hora.
  const { resetDate, resetAt } = state;
  const byIrrigation = irrigations.some(
    (e) => e.date === resetDate && (resetAt === undefined || Math.abs(Date.parse(e.at) - resetAt) < 60_000),
  );
  const fixedOn = resetDate && !byIrrigation ? resetDate : null;
  const fixedAt = resetAt ?? (fixedOn ? atTime(addDays(fixedOn, 1), { hour: 0, minute: 0 }).getTime() - 1 : 0);

  const fixedToday = fixedOn === state.asOf;
  let startMm = fixedToday ? state.deficitMm : state.deficitMm + watered(state.asOf);
  const current: WaterState = {
    ...state,
    startMm,
    source: state.source === 'manual' && !fixedToday ? 'model' : state.source,
    ...(fixedToday ? { fixed: { date: state.asOf, at: fixedAt, mm: state.deficitMm } } : {}),
  };

  const days = [...history];
  let date = addDays(state.asOf, -1);
  for (let i = days.length - 1; i >= 0 && days[i].date === date; i--) {
    const rec = days[i];
    // Tras un ajuste solo faltaba el consumo de ahí en adelante.
    const etcMm = rec.etcMm * (rec.date === fixedOn ? 1 - consumedShare(rec.date, fixedAt) : 1);
    const mm = Math.max(0, startMm > 0 ? startMm - etcMm + rec.effectiveRainMm : rec.effectiveRainMm - etcMm);
    if (Math.abs(nextDeficit(mm, etcMm, rec.effectiveRainMm) - startMm) > ROUNDING_MM) break;
    if (rec.date === fixedOn) {
      days[i] = { ...rec, startMm: mm, fixed: { at: fixedAt, mm } };
      break;
    }
    startMm = mm + watered(rec.date);
    days[i] = { ...rec, startMm };
    date = addDays(date, -1);
  }
  return { state: current, history: days, irrigations };
}

/** Días atrás que se piden al pronóstico: siempre los cinco últimos (el riesgo de hongos usa su promedio) y, a lo más, un mes. */
export const MIN_PAST_DAYS = 5;
export const MAX_PAST_DAYS = HISTORY_DAYS;

/**
 * Desde qué día hace falta el clima: el del último cálculo (si la app llevaba días sin abrirse, los del medio aún no
 * están en el balance) o el primero que se cerró sin datos definitivos.
 */
export function weatherNeededFrom(state: WaterState, history: DayRecord[]): ISODate {
  const provisional = history.find((h) => h.provisional && h.date < state.asOf);
  return provisional ? provisional.date : state.asOf;
}

/** Cuántos días pasados hay que pedirle al pronóstico para llegar a `from`. */
export function pastDaysFor(from: ISODate, today: ISODate): number {
  return Math.min(MAX_PAST_DAYS, Math.max(MIN_PAST_DAYS, diffDays(today, from)));
}

export interface SettleInput extends Ledger {
  /** Clima con lo medido ya aplicado: días pasados, hoy y pronóstico. Vacío si no se pudo conseguir. */
  weather: DailyWeather[];
  today: ISODate;
  /** Factor de exposición y tope del déficit. */
  factor: number;
  capMm: number;
  /**
   * Día en que los modelos entregaron ese clima: los anteriores ya habían terminado y son definitivos; los que eran
   * pronóstico (sin conexión desde entonces) quedan como provisorios y se corrigen al volver a consultarlo.
   */
  weatherFrom: ISODate;
  /** Lluvia (mm) y ET0 (mm) medidas por día: mandan sobre el modelo, también en días ya cerrados. */
  observedRain?: Record<ISODate, number>;
  observedEt0?: Record<ISODate, number>;
  /** Lluvia corregida por el usuario: manda sobre todo lo demás. */
  rainOverrides?: RainOverrides;
}

/** Lo que se sabe de la lluvia y la ET0 de un día pasado: lo medido manda sobre el modelo (`w`). */
function known(date: ISODate, input: SettleInput, w: DailyWeather | undefined) {
  const measuredRain = input.rainOverrides?.[date] ?? input.observedRain?.[date];
  const measuredEt0 = input.observedEt0?.[date];
  return {
    rainMm: measuredRain ?? (w ? dayRain(w) : undefined),
    et0Mm: measuredEt0 ?? w?.et0Mm,
    measuredEt0,
    /** Lluvia y ET0 medidas: no hace falta esperar al modelo. */
    measured: measuredRain !== undefined && measuredEt0 !== undefined,
  };
}

/**
 * El registro de un día cerrado con lo que se sabe ahora de él (el mismo objeto si no cambia nada). La ET0 medida se
 * aplica solo si es nueva: cambiar después la exposición en Ajustes no reescribe los días pasados.
 */
function corrected(rec: DayRecord, input: SettleInput, final: DailyWeather | undefined): DayRecord {
  const k = known(rec.date, input, rec.provisional ? final : undefined);
  const next: DayRecord = { ...rec };
  if (k.rainMm !== undefined) {
    const rainMm = effectiveRain(Math.max(0, k.rainMm));
    if (Math.abs(rainMm - rec.effectiveRainMm) >= ROUNDING_MM) next.effectiveRainMm = rainMm;
  }
  if (k.measuredEt0 !== undefined) {
    if (rec.et0Mm === undefined || Math.abs(k.measuredEt0 - rec.et0Mm) >= ROUNDING_MM) {
      next.et0Mm = k.measuredEt0;
      next.etcMm = etc(k.measuredEt0, rec.date, input.factor);
    }
  } else if (k.et0Mm !== undefined && rec.et0Mm === undefined) {
    next.etcMm = etc(k.et0Mm, rec.date, input.factor);
  }
  if (rec.provisional && k.rainMm !== undefined && k.et0Mm !== undefined) delete next.provisional;
  const keys = ['effectiveRainMm', 'etcMm', 'et0Mm', 'provisional'] as const;
  return keys.every((key) => next[key] === rec[key]) ? rec : next;
}

/**
 * Pone el balance al día: corrige los días cerrados con lo medido, cierra los que faltan hasta ayer y lo rehace. Sin
 * clima (`weather` vacío) no cierra días: solo aplica los riegos y ajustes. `changed`: hay que guardar el historial.
 */
export function settleBalance(input: SettleInput): Ledger & { changed: boolean } {
  const { weather, today, factor, capMm } = input;
  const ledger = withDayStarts(input);
  const byDate = new Map(weather.map((w) => [w.date, w]));
  const final = (date: ISODate) => (date < input.weatherFrom ? byDate.get(date) : undefined);

  let history = ledger.history.map((rec) => corrected(rec, input, final(rec.date)));
  let state = ledger.state;
  if (weather.length && state.asOf < today) {
    const past = weather.filter((w) => w.date < today);
    const average = averageEtc(past.length ? past : weather, factor);
    const closed: DayRecord[] = [];
    for (let date = state.asOf; date < today; date = addDays(date, 1)) {
      const k = known(date, input, byDate.get(date));
      const fixed = state.fixed?.date === date ? state.fixed : null;
      closed.push({
        date,
        etcMm: k.et0Mm === undefined ? average : etc(k.et0Mm, date, factor),
        effectiveRainMm: effectiveRain(Math.max(0, k.rainMm ?? 0)),
        ...(date === state.asOf ? { startMm: state.startMm ?? state.deficitMm } : {}),
        ...(fixed ? { fixed: { at: fixed.at, mm: fixed.mm, rainMm: fixed.rainMm } } : {}),
        ...(k.measuredEt0 !== undefined ? { et0Mm: k.measuredEt0 } : {}),
        ...(k.measured || final(date) ? {} : { provisional: true }),
      });
    }
    history = [...history.filter((h) => h.date < state.asOf), ...closed];
    const fixed = state.fixed && state.fixed.date >= today ? state.fixed : undefined;
    // Un ajuste de otro día ya está en su registro: desde ahí, el déficit vuelve a ser el calculado.
    state = { ...state, asOf: today, etcMm: undefined, fixed, source: fixed ? state.source : 'model' };
  }
  const current = byDate.get(state.asOf);
  if (current) state = { ...state, etcMm: etc(current.et0Mm, state.asOf, factor) };
  const from = addDays(today, -HISTORY_DAYS);
  history = history.filter((h) => h.date >= from);

  const done = replayBalance({ state, history, irrigations: ledger.irrigations }, capMm);
  const changed = done.history.length !== input.history.length || done.history.some((rec, i) => rec !== input.history[i]);
  return { ...done, changed };
}

/**
 * Déficit (mm) de un día ya cerrado, tras los riegos anotados ese día; null si no se sabe. Con `at` (ms), suma lo que el
 * pasto alcanzó a consumir hasta esa hora.
 */
export function pastDeficit(history: DayRecord[], irrigations: IrrigationEvent[], date: ISODate, at?: number): number | null {
  const rec = history.find((h) => h.date === date);
  if (rec?.startMm === undefined) return null;
  const { mm, usedShare } = dayBalance({
    ...rec,
    startMm: rec.startMm,
    fixed: rec.fixed,
    irrigations: irrigations.filter((e) => e.date === date),
  });
  return at === undefined ? mm : mm + rec.etcMm * Math.max(0, consumedShare(date, at) - usedShare);
}

/** Los riegos en orden, del más antiguo al más nuevo (el balance los descuenta uno tras otro). */
export function sortIrrigations(events: IrrigationEvent[]): IrrigationEvent[] {
  return [...events].sort((a, b) => a.at.localeCompare(b.at));
}
