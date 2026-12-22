// El clima visto desde el pasto: a qué hora conviene regar, si viene una helada o un calor extremo y el riesgo de
// hongos. Usa el mismo pronóstico del riego. Funciones puras: las usan la app y el worker en segundo plano.
import { type ISODate, addDays, diffDays, weekdayEs } from './dates';
import { capitalize, pad2 } from './format';
import type { DailyWeather } from './models';

// ───────────── Mejor hora para regar ─────────────

/** Horas en que se puede regar: con luz y con tiempo para que la hoja se seque antes de la noche. */
export const FIRST_HOUR = 6;
export const LAST_HOUR = 18;
/** Más frío que esto puede haber escarcha; más calor o viento, buena parte del agua se pierde. */
const MIN_TEMP_C = 4;
const MAX_TEMP_C = 28;
const MAX_WIND_KMH = 20;

export type HourQuality = 'good' | 'fair' | 'bad';

export interface WateringHour {
  hour: number;
  tempC: number;
  windKmh: number;
  quality: HourQuality;
}

/**
 * Qué tanto conviene evitar una hora: el viento desvía el agua y el calor la evapora. Desde media mañana y sobre todo en
 * la tarde pesa algo más, porque la hoja mojada de noche favorece los hongos (UC IPM recomienda regar entre las 2 y las 8).
 */
const penalty = (hour: number, tempC: number, windKmh: number) =>
  windKmh + 1.5 * Math.max(0, tempC - 16) + (hour >= 16 ? 8 : hour > 9 ? 3 : 0);

function qualityOf(hour: number, tempC: number, windKmh: number): HourQuality {
  if (tempC < MIN_TEMP_C || tempC > MAX_TEMP_C || windKmh > MAX_WIND_KMH) return 'bad';
  const p = penalty(hour, tempC, windKmh);
  return p <= 14 ? 'good' : p <= 24 ? 'fair' : 'bad';
}

/** Las horas de luz de un día, cada una con lo buena que es para regar. Vacío sin pronóstico por hora. */
export function wateringHours(day: DailyWeather | undefined): WateringHour[] {
  const out: WateringHour[] = [];
  for (let hour = FIRST_HOUR; hour <= LAST_HOUR; hour++) {
    const tempC = day?.hourly?.tempC[hour] ?? null;
    const windKmh = day?.hourly?.windKmh[hour] ?? null;
    if (tempC !== null && windKmh !== null) out.push({ hour, tempC, windKmh, quality: qualityOf(hour, tempC, windKmh) });
  }
  return out;
}

/** La mejor hora desde `from`, si queda alguna que sirva; entre iguales, la más temprana. */
export function bestHour(day: DailyWeather | undefined, from = FIRST_HOUR): WateringHour | null {
  return wateringHours(day)
    .filter((h) => h.hour >= from && h.quality !== 'bad')
    .reduce<WateringHour | null>(
      (best, h) => (!best || penalty(h.hour, h.tempC, h.windKmh) < penalty(best.hour, best.tempC, best.windKmh) ? h : best),
      null,
    );
}

// ───────────── Helada y calor ─────────────

/**
 * La mínima del pronóstico es a 2 m: en una noche despejada el pasto queda varios grados más frío, así que con 3 °C ya
 * puede escarchar.
 */
export const FROST_RISK_C = 3;
export const FROST_C = 0;
/** Festuca y ballica son de clima templado: con esta máxima el pasto se estresa aunque tenga agua. */
export const HEAT_C = 35;

export type WeatherRisk = 'frost' | 'heat';

export function riskOf(day: Pick<DailyWeather, 'tempMinC' | 'tempMaxC'> | undefined): WeatherRisk | null {
  if (!day) return null;
  if (day.tempMinC !== undefined && day.tempMinC <= FROST_RISK_C) return 'frost';
  return day.tempMaxC >= HEAT_C ? 'heat' : null;
}

/** Aviso de la noche anterior a `date`: solo el primer día de una racha, para no repetirlo cada noche. */
export function riskAlert(weather: DailyWeather[], date: ISODate): { title: string; body: string } | null {
  const day = weather.find((w) => w.date === date);
  const risk = riskOf(day);
  if (!day || !risk || riskOf(weather.find((w) => w.date === addDays(date, -1))) === risk) return null;
  if (risk === 'heat') {
    return {
      title: `🔥 Mañana, calor extremo: hasta ${Math.round(day.tempMaxC)}°`,
      body: 'Si toca regar, hazlo temprano. No cortes ni abones el pasto y evita que lo pisen a pleno sol.',
    };
  }
  const min = Math.round(day.tempMinC ?? 0);
  return {
    title: min <= FROST_C ? `❄️ Mañana hiela: mínima de ${min}°` : `❄️ Mañana puede helar: mínima de ${min}°`,
    body: 'No pises ni cortes el pasto con escarcha: la hoja congelada se quiebra. Si toca regar, espera a que se derrita.',
  };
}

/** Lo que se suma al aviso de riego de la mañana: con helada, a qué hora regar. */
export function morningAdvice(day: DailyWeather | undefined): string {
  if (riskOf(day) !== 'frost') return '';
  const best = bestHour(day);
  return ` ❄️ Puede amanecer con escarcha: riega ${best ? `desde las ${clockHour(best.hour)}` : 'cuando se derrita'}.`;
}

// ───────────── Hongos ─────────────

/**
 * Riesgo de mancha dólar (%), el hongo más estudiado del pasto: modelo Smith-Kerns (Smith y otros, PLoS ONE 2018,
 * Universidad de Wisconsin), con la humedad y la temperatura medias de cinco días. Sirve entre 10 y 35 °C de media; fuera
 * de ahí el hongo no está activo.
 */
export function dollarSpotPct(meanRhPct: number, meanTempC: number): number {
  if (meanTempC < 10 || meanTempC > 35) return 0;
  const logit = -11.4041 + 0.0894 * meanRhPct + 0.1932 * meanTempC;
  return 100 / (1 + Math.exp(-logit));
}

const FUNGUS_DAYS = 5;
/** Con menos días el promedio no representa nada. */
const FUNGUS_MIN_DAYS = 3;
/** Desde aquí se recomienda actuar (umbral validado del modelo). */
export const FUNGUS_ACT_PCT = 20;
const FUNGUS_HIGH_PCT = 35;

const mean = (values: (number | null)[]): number | null => {
  const v = values.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/** Riesgo de hongos (%) al empezar `date`, con los cinco días anteriores; null si faltan datos. */
export function fungusPct(weather: DailyWeather[], date: ISODate): number | null {
  const days = weather.filter((w) => w.hourly && w.date < date && diffDays(date, w.date) <= FUNGUS_DAYS);
  const rh = days.map((d) => mean(d.hourly?.rhPct ?? [])).filter((x) => x !== null);
  const temp = days.map((d) => mean(d.hourly?.tempC ?? [])).filter((x) => x !== null);
  if (rh.length < FUNGUS_MIN_DAYS || temp.length < FUNGUS_MIN_DAYS) return null;
  return dollarSpotPct(mean(rh) ?? 0, mean(temp) ?? 0);
}

// ───────────── Para mostrar ─────────────

const clockHour = (h: number) => `${pad2(h)}:00`;

export interface LawnWeatherView {
  /** "Mejor hora para regar", con su hora ("07:00") y por qué. Null si no hay pronóstico por hora. */
  best: { title: string; value: string; note: string } | null;
  hours: (WateringHour & { past: boolean; best: boolean; label: string })[];
  /** Helada o calor de la semana, o que no viene ninguno. */
  risk: { kind: WeatherRisk | null; title: string; note: string };
  fungus: { level: 'low' | 'medium' | 'high'; title: string; note: string } | null;
}

const QUALITY: Record<HourQuality, string> = { good: 'buena', fair: 'regular', bad: 'mala' };

export function lawnWeatherView(weather: DailyWeather[], today: ISODate, now: number): LawnWeatherView | null {
  const day = weather.find((w) => w.date === today);
  if (!day?.hourly) return null;
  const from = Math.max(FIRST_HOUR, new Date(now).getHours());
  const todayBest = bestHour(day, from);
  const tomorrow = weather.find((w) => w.date === addDays(today, 1));
  const best = todayBest ?? bestHour(tomorrow);
  const shown = todayBest ? day : (tomorrow ?? day);
  return {
    best: best && {
      title: todayBest ? 'Mejor hora para regar hoy' : 'Mejor hora para regar mañana',
      value: clockHour(best.hour),
      note: `${Math.round(best.tempC)}° y viento de ${Math.round(best.windKmh)} km/h`,
    },
    hours: wateringHours(shown).map((h) => ({
      ...h,
      past: shown === day && h.hour < from,
      best: h.hour === best?.hour,
      label: `${clockHour(h.hour)}: hora ${QUALITY[h.quality]}, ${Math.round(h.tempC)}° y viento de ${Math.round(h.windKmh)} km/h`,
    })),
    risk: weekRisk(weather, today),
    fungus: fungusView(weather, today),
  };
}

const dayName = (date: ISODate, today: ISODate) =>
  date === today ? 'Hoy' : diffDays(date, today) === 1 ? 'Mañana' : capitalize(weekdayEs(date));

function weekRisk(weather: DailyWeather[], today: ISODate): LawnWeatherView['risk'] {
  const week = weather.filter((w) => w.date >= today && diffDays(w.date, today) < 7);
  const day = week.find((w) => riskOf(w));
  if (!day) return { kind: null, title: 'Sin heladas ni calor extremo', note: 'en los próximos 7 días' };
  const name = dayName(day.date, today);
  const more = week.filter((w) => riskOf(w) === riskOf(day)).length - 1;
  const also = more > 0 ? ` y ${more} ${more === 1 ? 'día' : 'días'} más` : '';
  if (riskOf(day) === 'heat') {
    return {
      kind: 'heat',
      title: `${name}${also}: calor extremo`,
      note: `Hasta ${Math.round(day.tempMaxC)}°. Riega temprano y no cortes ni abones.`,
    };
  }
  return {
    kind: 'frost',
    title: `${name}${also}: posible helada`,
    note: `Mínima de ${Math.round(day.tempMinC ?? 0)}°. No pises el pasto con escarcha.`,
  };
}

function fungusView(weather: DailyWeather[], today: ISODate): LawnWeatherView['fungus'] {
  // Lo peor entre hoy y los próximos dos días: da tiempo de cambiar la hora del riego.
  const risks = [0, 1, 2].map((n) => fungusPct(weather, addDays(today, n))).filter((r) => r !== null);
  if (!risks.length) return null;
  const pct = Math.max(...risks);
  const level = pct >= FUNGUS_HIGH_PCT ? 'high' : pct >= FUNGUS_ACT_PCT ? 'medium' : 'low';
  const text = {
    low: ['bajo', 'El aire está seco o fresco para ellos.'],
    medium: ['medio', 'Riega solo de mañana, para que la hoja se seque.'],
    high: ['alto', 'Riega solo de mañana, corta en seco y busca manchas color paja.'],
  }[level];
  return { level, title: `Riesgo de hongos: ${text[0]} (${Math.round(pct)} %)`, note: text[1] };
}
