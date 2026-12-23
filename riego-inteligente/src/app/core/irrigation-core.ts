// Núcleo agronómico: funciones puras sin dependencias de Angular/Capacitor.
// Se usa tanto desde la app (IrrigationEngineService) como desde el worker en segundo plano.
import type { ChartDay, DailyWeather, DayRecord, Evaluation, IrrigationEvent, ISODate, OverseedArea, Settings, WaterState } from './models';
import { addDays, diffDays } from './dates';
import { rainChancePct, scaleMembers } from './rain-chance';
import { DEFAULT_USEFUL_MM, baseThreshold, deficitCap, usefulWaterMm } from './soil-water';
import {
  EFFECTIVE_RAIN_FACTOR,
  consumedShare,
  dayRain,
  effectiveRain,
  etc,
  forecastLeft,
  kcForDate,
  measuredRain,
  nextDeficit,
  projectDeficit,
} from './water-balance';
import { exposureFactor, wateringRate, zoneText } from './zones';

// Las fechas y el balance son parte de la API del núcleo: quien lo usa no necesita saber que viven en otro módulo.
export { addDays, atTime, diffDays, longDateEs, toISODate, weekdayEs } from './dates';
export { distanceKm } from './geo';
export * from './water-balance';

export const DEFAULT_SETTINGS: Settings = {
  thresholdMm: 8.0,
  sprinklerRateMmMin: 0.6,
  latitude: -33.59,
  longitude: -70.7,
  useGps: false,
  locationSet: false,
};

/** Si te mueves más de esto, el clima de la ubicación anterior ya no vale. */
export const MOVED_THRESHOLD_KM = 10;

export const THRESHOLD_MIN_MM = 6;
export const THRESHOLD_MAX_MM = 12;

/**
 * Pausa por pronóstico: con los ensambles, si al menos la mitad de los escenarios da 4 mm o más. Sin ensambles, con
 * la regla de los modelos: probabilidad de lluvia ≥ 50 % o mediana ≥ 4 mm.
 */
export const RAIN_PROB_BLOCK_PCT = 50;
export const RAIN_SUM_BLOCK_MM = 4;
/** Lluvia medida en la última hora desde la que "está lloviendo" (pausa el riego aunque el pronóstico no la vea). */
export const RAINING_NOW_MM = 0.5;
/**
 * "Espera la lluvia de mañana": solo si es muy probable (≥ 70 % de los escenarios, o de probabilidad sin ensambles) que
 * llueva lo que hace falta, al menos 5 mm…
 */
export const LOOKAHEAD_PROB_PCT = 70;
export const LOOKAHEAD_MIN_MM = 5;
/** …y el pasto aguanta un día más sin pasar 3 mm sobre el umbral. */
export const LOOKAHEAD_MAX_OVER_MM = 3;
export const WIND_WARN_KMH = 25;
export const OVERSEED_DAYS = 10;
export const OVERSEED_TEMP_C = 20;
/** Siembra de todo el jardín: se riega al llegar a 2 mm de déficit (riego corto casi a diario) para que la semilla no se seque. */
export const SEEDBED_THRESHOLD_MM = 2;
/** Riego corto de las 13:00 en días de calor (siembra de todo el jardín). */
export const SEEDBED_SPRAY_MM = 2;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

// ───────────────────────── Modelo agronómico ─────────────────────────

/**
 * ¿Conviene no regar hoy porque mañana llueve lo suficiente? La lluvia de mañana tiene que ser muy probable y, tras
 * sumar lo que el pasto gasta hoy, su parte útil debe dejar el déficit en menos de la mitad del umbral (suelo bien
 * húmedo). Además, el pasto debe aguantar un día más sin pasar 3 mm sobre el umbral (si la lluvia no llega, mañana
 * se riega). Ahorra un riego antes de un día de lluvia.
 */
export function rainTomorrowCovers(deficitNow: number, etcToday: number, tomorrow: DailyWeather | undefined, thresholdMm: number): boolean {
  const tomorrowStart = deficitNow + etcToday;
  if (tomorrowStart > thresholdMm + LOOKAHEAD_MAX_OVER_MM) return false;
  return rainWillCover(tomorrowStart, tomorrow, thresholdMm);
}

/** Lluvia (mm) que deja el déficit `startMm` bajo la mitad del umbral, contando solo su parte útil (al menos 5 mm). */
export function coverNeedMm(startMm: number, thresholdMm: number): number {
  return Math.max(LOOKAHEAD_MIN_MM, (startMm - thresholdMm / 2) / EFFECTIVE_RAIN_FACTOR);
}

/**
 * Lluvia casi segura que deja el déficit `startMm` bajo la mitad del umbral: con ensambles, ≥ 70 % de los escenarios
 * dan lo necesario; sin ellos, probabilidad ≥ 70 % y la mediana de los modelos alcanza (y es de al menos 5 mm).
 */
function rainWillCover(startMm: number, w: DailyWeather | undefined, thresholdMm: number): boolean {
  if (!w) return false;
  const need = coverNeedMm(startMm, thresholdMm);
  const chance = rainChancePct(w, need);
  if (chance !== null) return chance >= LOOKAHEAD_PROB_PCT;
  return w.precipitationProbMax >= LOOKAHEAD_PROB_PCT && w.precipitationMm >= need;
}

/**
 * ¿El pronóstico del día pausa el riego? Con ensambles, si al menos la mitad de los escenarios da 4 mm o más; sin
 * ellos, con probabilidad ≥ 50 % o ≥ 4 mm. Con el pasto más de 3 mm sobre el umbral ya no basta cualquier pronóstico
 * (si la lluvia no llega, se secaría de más): solo pausa una lluvia casi segura y abundante que, sumando el consumo
 * del día (`etcMm`), deje el suelo bien húmedo. La lluvia medida o que cae pausa siempre.
 */
export function forecastPauses(w: DailyWeather, deficitMm: number, thresholdMm: number, etcMm = etc(w.et0Mm, w.date)): boolean {
  if (deficitMm > thresholdMm + LOOKAHEAD_MAX_OVER_MM) return rainWillCover(deficitMm + etcMm, w, thresholdMm);
  const chance = rainChancePct(w, RAIN_SUM_BLOCK_MM);
  if (chance !== null) return chance >= RAIN_PROB_BLOCK_PCT;
  return w.precipitationProbMax >= RAIN_PROB_BLOCK_PCT || w.precipitationMm >= RAIN_SUM_BLOCK_MM;
}

/** El pronóstico de hoy que sirve para decidir: con estación, solo lo que falta del día (también en los escenarios). */
function forecastToday(w: DailyWeather): DailyWeather {
  const left = forecastLeft(w);
  if (!left) return w;
  return {
    ...w,
    precipitationMm: left.mm,
    precipitationProbMax: left.probPct,
    ...(w.rainMembers ? { rainMembers: scaleMembers(w.rainMembers, left.fraction) } : {}),
  };
}

export function minutesFor(deficitMm: number, rateMmMin: number): number {
  return Math.round(deficitMm / rateMmMin);
}

/**
 * Tasa (mm/min) al regar a mano con manguera o pistola: el caudal (balde de `liters` llenado en `seconds`) repartido
 * en todo el pasto. Los minutos recomendados son entonces el tiempo total paseando el chorro parejo por el jardín.
 */
export function rateFromBucket(liters: number, seconds: number, areaM2: number): number | null {
  if (!(liters > 0) || !(seconds > 0) || !(areaM2 > 0)) return null;
  const rate = liters / (seconds / 60) / areaM2;
  return Math.max(0.01, Math.round(rate * 100) / 100);
}

/** Humedad útil (%): cuánta queda del agua que el pasto puede aprovechar (`usefulMm`, según el suelo y las raíces). */
export function humidityPct(deficitMm: number, usefulMm = DEFAULT_USEFUL_MM): number {
  return clamp(100 * (1 - deficitMm / usefulMm), 0, 100);
}

/**
 * El día en curso visto desde el amanecer. `dawnMm`: el déficit con que se decide si toca regar, sin lo que el pasto
 * consumió desde entonces (se riega temprano: lo de hoy se repone mañana). `aheadMm`: lo que se suma desde ahí hasta la
 * noche. Tras un ajuste a mano o del sensor se decide con ese valor. Para otros días, `startMm` y el consumo completo.
 */
function fromDawn(
  state: WaterState,
  date: ISODate,
  startMm: number,
  etcMm: number,
): { dawnMm: number; aheadMm: number; usedShare: number } {
  if (date !== state.asOf || !state.usedShare) return { dawnMm: startMm, aheadMm: etcMm, usedShare: 0 };
  const { usedShare, fixed } = state;
  const base = fixed?.date === date ? consumedShare(date, fixed.at) : 0;
  const dawnMm = Math.max(0, startMm - etcMm * Math.max(0, usedShare - base));
  return { dawnMm, aheadMm: startMm + etcMm * (1 - usedShare) - dawnMm, usedShare };
}

/**
 * Evalúa un día. Con `now` (solo hoy), el déficit, los minutos y la humedad son los de este momento: incluyen lo que el
 * pasto ya consumió hoy. La decisión de regar no cambia con la hora.
 */
export function evaluate(state: WaterState, weather: DailyWeather[], settings: Settings, date: ISODate, now?: Date): Evaluation | null {
  const today = weather.find((w) => w.date === date);
  if (!today) return null;
  const factor = exposureFactor(settings);
  const yesterday = weather.find((w) => w.date === addDays(date, -1));
  const capMm = deficitCap(settings);
  const start = projectDeficit(state, weather, date, factor, capMm);
  const m = measuredRain(state, today);
  // La lluvia que ya cayó hoy está en el suelo: baja el déficit actual y el riego que corresponde.
  const etcToday = etc(today.et0Mm, date, factor);
  const { dawnMm, aheadMm, usedShare } = fromDawn(state, date, start, etcToday);
  const rainFallen = effectiveRain(m.sinceFixed);
  const deficit = Math.max(0, dawnMm - rainFallen);
  const nowShare = now ? Math.max(usedShare, consumedShare(date, now.getTime())) : usedShare;
  const deficitNow = now ? Math.min(capMm, Math.max(0, start + etcToday * (nowShare - usedShare) - rainFallen)) : deficit;
  const minutes = minutesFor(deficitNow, wateringRate(settings));
  const threshold = thresholdFor(state, settings, date, etcToday);
  const left = forecastLeft(today);
  const todayForecast = forecastToday(today);
  const forecastBlock = forecastPauses(todayForecast, deficit, threshold, aheadMm);
  const measuredBlock = (m.measured ?? 0) >= RAIN_SUM_BLOCK_MM;
  const needs = deficit >= threshold;
  const tomorrow = weather.find((w) => w.date === addDays(date, 1));
  // Mañana llueve lo suficiente: hoy no se riega (salvo siembra de todo el jardín: la semilla no puede secarse).
  const seedbed = overseedActive(state, date) && overseedArea(state) === 'full';
  const waitBlock =
    needs && !forecastBlock && !measuredBlock && !m.rainingNow && !seedbed && rainTomorrowCovers(deficit, aheadMm, tomorrow, threshold);
  const rainBlock = forecastBlock || measuredBlock || m.rainingNow || waitBlock;
  // Para mañana cuenta la lluvia de todo el día, salvo la caída antes de un ajuste de hoy.
  const rainToday = effectiveRain(Math.max(0, dayRain(today) - m.beforeFixed));
  return {
    date,
    status: !needs ? 'ok' : rainBlock ? 'paused_rain' : 'irrigate',
    deficitMm: deficitNow,
    dawnDeficitMm: deficit,
    minutes,
    etcYesterdayMm: yesterday ? etc(yesterday.et0Mm, yesterday.date, factor) : 0,
    kc: kcForDate(date),
    tempMaxC: today.tempMaxC,
    rainProbPct: today.precipitationProbMax,
    rainForecastMm: today.precipitationMm,
    rainForecastLeftMm: left?.mm ?? null,
    rainMeasuredMm: m.measured,
    rainingNow: m.rainingNow,
    rainBlockReason: measuredBlock ? 'measured' : m.rainingNow ? 'raining' : forecastBlock ? 'forecast' : waitBlock ? 'tomorrow' : null,
    rainUsefulProbPct: rainChancePct(todayForecast, RAIN_SUM_BLOCK_MM),
    rainTomorrowMm: tomorrow?.precipitationMm ?? 0,
    rainTomorrowProbPct: tomorrow?.precipitationProbMax ?? 0,
    rainTomorrowCoverProbPct: rainChancePct(tomorrow, coverNeedMm(deficit + aheadMm, threshold)),
    overseed: overseedActive(state, date) ? overseedArea(state) : null,
    thresholdMm: threshold,
    baseThresholdMm: baseThreshold(settings, etcToday),
    effectiveRainTodayMm: rainToday,
    etcTodayMm: etcToday,
    etcLeftMm: etcToday * (1 - nowShare),
    exposureFactor: factor,
    zones: zoneText(settings, minutes),
    projectedDeficitMm: nextDeficit(dawnMm, aheadMm, rainToday, capMm),
    windMaxKmh: today.windMaxKmh,
    windWarning: today.windMaxKmh > WIND_WARN_KMH,
    rainBlock,
    humidityPct: humidityPct(deficitNow, usefulWaterMm(settings)),
  };
}

// ───────────────────────── Próximo riego (pronóstico) ─────────────────────────

export interface ForecastDay {
  date: ISODate;
  /** Déficit al inicio del día (mm). */
  deficitMm: number;
  etcMm: number;
  rainMm: number;
  effectiveRainMm: number;
  rainProbPct: number;
  /** Probabilidad (%) de 4 mm o más según los ensambles (hoy: en lo que falta del día); null sin ensambles. */
  usefulRainPct: number | null;
  /** El riego se bloquearía ese día por lluvia pronosticada (o porque al día siguiente llueve lo suficiente). */
  rainBlock: boolean;
  /** No se riega porque la lluvia del día siguiente repone el déficit. */
  waitForRain: boolean;
  /** Día en que tocaría regar (puede haber más de uno en la semana). */
  irrigate: boolean;
  tempMaxC: number;
}

export interface NextIrrigation {
  /** Fecha estimada del próximo riego. */
  date: ISODate;
  daysAhead: number;
  minutes: number;
  deficitMm: number;
  /** true si cae más allá de los días con pronóstico (se extrapola con el ETc promedio y sin lluvia). */
  beyondForecast: boolean;
  /** Primer día de lluvia útil que retrasa el riego, si lo hay. */
  delayedByRain: ISODate | null;
  timeline: ForecastDay[];
}

/** Si con el consumo de hoy el pasto aguantaría más que esto sin riego (pleno invierno), no se estima una fecha. */
const MAX_EXTRAPOLATED_DAYS = 90;

/**
 * Proyecta el balance con el pronóstico, día a día desde hoy, aplicando las mismas reglas que la
 * evaluación matutina (umbral + bloqueo por lluvia). Devuelve el primer día en que tocaría regar.
 */
export function forecastNextIrrigation(
  state: WaterState,
  weather: DailyWeather[],
  settings: Settings,
  today: ISODate,
): NextIrrigation | null {
  const factor = exposureFactor(settings);
  const capMm = deficitCap(settings);
  const future = weather.filter((w) => w.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!future.length) return null;

  const timeline: ForecastDay[] = [];
  let deficit = projectDeficit(state, weather, today, factor, capMm);
  let found: ForecastDay | null = null;
  let delayedByRain: ISODate | null = null;
  for (const [i, w] of future.entries()) {
    // Hoy decide igual que la evaluación: déficit actual con la lluvia ya medida y pausa si llovió o llueve.
    const m = w.date === today ? measuredRain(state, w) : null;
    const snoozed = state.snoozedDate === w.date;
    const rainMm = m ? Math.max(0, dayRain(w) - m.beforeFixed) : w.precipitationMm;
    const etcMm = etc(w.et0Mm, w.date, factor);
    const { dawnMm, aheadMm } = fromDawn(state, w.date, deficit, etcMm);
    const current = m ? Math.max(0, dawnMm - effectiveRain(m.sinceFixed)) : dawnMm;
    const threshold = thresholdFor(state, settings, w.date, etcMm);
    const dayForecast = m ? forecastToday(w) : w;
    let rainBlock =
      forecastPauses(dayForecast, current, threshold, aheadMm) || (!!m && ((m.measured ?? 0) >= RAIN_SUM_BLOCK_MM || m.rainingNow));
    const seedbed = overseedActive(state, w.date) && overseedArea(state) === 'full';
    const waitForRain = !rainBlock && !seedbed && current >= threshold && rainTomorrowCovers(current, aheadMm, future[i + 1], threshold);
    rainBlock ||= waitForRain;
    const day: ForecastDay = {
      date: w.date,
      deficitMm: current,
      etcMm,
      rainMm,
      effectiveRainMm: effectiveRain(rainMm),
      rainProbPct: w.precipitationProbMax,
      usefulRainPct: rainChancePct(dayForecast, RAIN_SUM_BLOCK_MM),
      rainBlock,
      waitForRain,
      irrigate: current >= threshold && !rainBlock && !snoozed,
      tempMaxC: w.tempMaxC,
    };
    if (day.irrigate) found ??= day;
    if (!found && !delayedByRain && day.effectiveRainMm > 0) delayedByRain = w.date;
    timeline.push(day);
    // Ese día se riega: se repone todo el déficit que haya en ese momento.
    deficit = nextDeficit(day.irrigate ? dawnMm - current : dawnMm, aheadMm, day.effectiveRainMm, capMm);
  }

  if (found) {
    return {
      date: found.date,
      daysAhead: diffDays(found.date, today),
      minutes: minutesFor(found.deficitMm, wateringRate(settings)),
      deficitMm: found.deficitMm,
      beyondForecast: false,
      delayedByRain,
      timeline,
    };
  }

  // Más allá del pronóstico: se avanza con el consumo promedio y sin lluvia hasta el día en que se llega al umbral.
  const avgEtc = timeline.reduce((s, d) => s + d.etcMm, 0) / timeline.length;
  let date = addDays(timeline[timeline.length - 1].date, 1);
  for (let i = 0; deficit < thresholdFor(state, settings, date, avgEtc); i++) {
    if (avgEtc <= 0 || i >= MAX_EXTRAPOLATED_DAYS) return null;
    deficit = nextDeficit(deficit, avgEtc, 0, capMm);
    date = addDays(date, 1);
  }
  return {
    date,
    daysAhead: diffDays(date, today),
    minutes: minutesFor(deficit, wateringRate(settings)),
    deficitMm: deficit,
    beyondForecast: true,
    delayedByRain,
    timeline,
  };
}

// ───────────────────────── Modo resiembra ─────────────────────────

export function overseedActive(state: WaterState, date: ISODate): boolean {
  return !!state.overseedUntil && date <= state.overseedUntil;
}

export function overseedDaysLeft(state: WaterState, date: ISODate): number {
  return state.overseedUntil && date <= state.overseedUntil ? diffDays(state.overseedUntil, date) + 1 : 0;
}

export function startOverseed(state: WaterState, today: ISODate, area: OverseedArea = 'patches'): WaterState {
  return { ...state, overseedUntil: addDays(today, OVERSEED_DAYS - 1), overseedArea: area };
}

/** Dónde se sembró (los estados guardados antes de poder elegirlo eran de parches). */
export function overseedArea(state: WaterState): OverseedArea {
  return state.overseedArea ?? 'patches';
}

/**
 * Umbral de riego del día: el de Ajustes (fijo, o automático según el suelo y el consumo del día `etcMm`). Mientras
 * germina una siembra de todo el jardín, el suelo de la superficie no puede secarse: se riega corto y seguido
 * (umbral de 2 mm). Con parches el pasto sigue su umbral normal.
 */
export function thresholdFor(state: WaterState, settings: Settings, date: ISODate, etcMm?: number): number {
  const base = baseThreshold(settings, etcMm);
  return overseedActive(state, date) && overseedArea(state) === 'full' ? Math.min(base, SEEDBED_THRESHOLD_MM) : base;
}

// ───────────────────────── Agua usada ─────────────────────────

/** Litros de agua: 1 mm sobre 1 m² es 1 litro. null si no se indicó la superficie. */
export function litersFor(mm: number, areaM2: number | undefined): number | null {
  return areaM2 && areaM2 > 0 ? Math.round(mm * areaM2) : null;
}

export interface MonthSummary {
  /** Días con balance registrado en el periodo (de los últimos 30). */
  days: number;
  irrigations: number;
  irrigationMm: number;
  /** Lluvia útil (80 % de la que supera 2 mm). */
  rainMm: number;
  /** Lo que consumió el pasto (ETc). */
  etcMm: number;
  liters: number | null;
}

/**
 * Resumen de los últimos 30 días (de hace 29 días a hoy): cuántas veces se regó, cuánta agua se puso y cuánta aportó
 * la lluvia. Lluvia y consumo vienen de los días ya cerrados; los riegos incluyen los de hoy.
 */
export function monthSummary(today: ISODate, history: DayRecord[], irrigations: IrrigationEvent[], areaM2?: number): MonthSummary {
  const from = addDays(today, -29);
  const days = history.filter((h) => h.date >= from && h.date < today);
  const irr = irrigations.filter((e) => e.date >= from && e.date <= today);
  const irrigationMm = irr.reduce((s, e) => s + e.mm, 0);
  return {
    days: days.length,
    irrigations: irr.length,
    irrigationMm,
    rainMm: days.reduce((s, d) => s + d.effectiveRainMm, 0),
    etcMm: days.reduce((s, d) => s + d.etcMm, 0),
    liters: litersFor(irrigationMm, areaM2),
  };
}

// ───────────────────────── Gráfico de 7 días ─────────────────────────

/** Últimos 7 días: lo registrado en el historial o, si falta, lo estimado con el clima (`factor`: el de exposición). */
export function buildChart(
  today: ISODate,
  history: DayRecord[],
  weather: DailyWeather[],
  irrigations: IrrigationEvent[],
  factor = 1,
): ChartDay[] {
  const hist = new Map(history.map((h) => [h.date, h]));
  const wx = new Map(weather.map((w) => [w.date, w]));
  const out: ChartDay[] = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(today, -i);
    const h = hist.get(date);
    const w = wx.get(date);
    const dayEtc = h ? h.etcMm : w ? etc(w.et0Mm, date, factor) : 0;
    const rain = h ? h.effectiveRainMm : w ? effectiveRain(dayRain(w)) : 0;
    const irr = irrigations.filter((e) => e.date === date).reduce((s, e) => s + e.mm, 0);
    out.push({
      date,
      etcMm: dayEtc,
      rainMm: rain,
      irrigationMm: irr,
      replenishedMm: rain + irr,
      estimated: !h,
    });
  }
  return out;
}
