// Textos y cifras del Dashboard a partir del snapshot del motor. Funciones puras (sin Angular): la pantalla solo
// las muestra, y se pueden probar sin levantar la app.
import { DAY_MS, type ISODate, MINUTE_MS, atTime, longDateEs, toISODate, weekdayEs } from '../../core/dates';
import { LIVE_FRESH_MS } from '../../core/dmc';
import { capitalize, clock, fmt, pad2 } from '../../core/format';
import type { Snapshot } from '../../core/irrigation-engine.service';
import { type ForecastDay, type MonthSummary, litersFor, minutesFor } from '../../core/irrigation-core';
import type { ChartDay, Evaluation, OverseedArea } from '../../core/models';
import { humidityOf, thresholdOf } from '../../core/soil-status';
import { type WateringTimer, elapsedOf } from '../../core/watering-timer';
import { wateringArea, wateringRate } from '../../core/zones';

/** Ventana en que se recomienda regar (nunca de noche). */
const WINDOW = 'entre 06:30 y 08:30';

/** "Buin · 458 m" */
export function placeLabel(snap: Snapshot | null): string {
  if (!snap) return '';
  const { placeName, latitude, longitude } = snap.settings;
  const name = (placeName ?? `${latitude}, ${longitude}`).split(',')[0];
  return snap.elevationM !== null ? `${name} · ${Math.round(snap.elevationM)} m` : name;
}

/** Lo que marca el sensor de suelo y si se está usando en el balance. */
export function sensorTag(snap: Snapshot | null, now: number): string | null {
  if (!snap) return null;
  if (snap.sensorError) return 'Sensor de suelo sin conexión';
  const inUse = snap.state.source === 'sensor';
  const r = snap.sensor;
  if (!r) return inUse ? 'Dato de sensor' : null;
  const min = Math.max(0, Math.round((now - r.at) / 60_000));
  const ago = min < 90 ? `hace ${min} min` : `hace ${Math.round(min / 60)} h`;
  // Termómetro: la humedad del sensor no se toma en cuenta.
  if (snap.settings.soilSensor?.tempOnly) return r.tempC === null ? null : `Patio (sombra): ${fmt(r.tempC)} °C (${ago})`;
  const used = inUse
    ? ' · en uso'
    : r.deficitMm === null
      ? ' · sin calibrar'
      : !snap.settings.soilSensor?.enabled
        ? ' · solo informativo'
        : '';
  return `Sensor: ${fmt(r.soilPct)} % (${ago})${used}`;
}

/** De dónde sale la humedad del suelo, si no es del cálculo de siempre. */
export function humidityNote(snap: Snapshot | null): string | null {
  return snap?.state.source === 'manual' ? 'ajustada por ti' : snap?.state.source === 'sensor' ? 'según el sensor' : null;
}

/** Mediciones reales que reemplazan al pronóstico: "Lluvia medida en El Milagro · ET0 medida en…". */
export function dataSources(snap: Snapshot | null): string | null {
  if (!snap) return null;
  const parts = [
    ...(snap.rainSource ? [`Lluvia medida en ${snap.rainSource}`] : []),
    ...(snap.et0Source ? [`ET0 medida en ${snap.et0Source}` + (snap.et0Ratio ? ` (pronóstico ×${fmt(snap.et0Ratio, 2)})` : '')] : []),
  ];
  return parts.length ? parts.join(' · ') : null;
}

// ───────────── La respuesta del día ─────────────

/** Lo primero que se ve: qué hacer hoy, con un número (o una palabra) en grande. */
export interface Headline {
  /** Qué tipo de respuesta es: regar, no hace falta, lluvia, esperar o sin datos. */
  tone: 'water' | 'ok' | 'rain' | 'wait' | 'none';
  /** "Hoy toca regar" */
  kicker: string;
  /** "11" "min", "3" "días" o "Mañana" (sin unidad). */
  value: string;
  unit: string;
  /** "≈ 245 litros · entre 06:30 y 08:30" */
  sub: string;
  /** Avisos cortos: viento, parches sembrados, lluvia que ya cayó. */
  notes: { icon: string; text: string }[];
  /** En pocas palabras, para la barra de arriba al bajar por la pantalla. */
  short: string;
}

const plain = (kicker: string, sub: string): Headline => ({ tone: 'none', kicker, value: '', unit: '', sub, notes: [], short: kicker });

/** "jueves 24" o, si es de otro mes, "jueves 1 de enero" */
function dayText(date: ISODate, today: ISODate): string {
  return date.slice(0, 7) === today.slice(0, 7) ? `${weekdayEs(date)} ${Number(date.slice(8))}` : longDateEs(date);
}

export function headline(snap: Snapshot | null): Headline {
  const ev = snap?.evaluation;
  if (!snap) return plain('Un momento…', 'Calculando el agua del suelo');
  if (!ev) return plain('Sin datos del clima', snap.error ?? 'Cargando…');
  if (ev.status === 'irrigate') return snap.state.snoozedDate === snap.today ? snoozedHeadline(ev) : waterHeadline(ev, snap);
  const station = snap.backup?.name ?? snap.settings.dmc?.name ?? 'la estación';
  return ev.status === 'paused_rain' ? rainHeadline(ev, station) : okHeadline(ev, snap, station);
}

const patchesNote = (ev: Evaluation) =>
  ev.overseed === 'patches' ? [{ icon: 'flower-outline', text: 'Rocía los parches sembrados unos 30 s' }] : [];

function waterHeadline(ev: Evaluation, snap: Snapshot): Headline {
  const seed = ev.overseed === 'full';
  const liters = litersFor(ev.deficitMm, wateringArea(snap.settings));
  return {
    tone: 'water',
    kicker: seed ? 'Hoy toca riego de siembra' : 'Hoy toca regar',
    value: String(ev.minutes),
    unit: 'min',
    sub: seed
      ? 'Corto, para mantener húmeda la semilla. Si hace calor, repite a las 13:00'
      : `${liters ? `≈ ${fmt(liters, 0)} litros` : `${fmt(ev.deficitMm)} mm`} · ${WINDOW}`,
    notes: [
      ...(ev.zones ? [{ icon: 'partly-sunny-outline', text: ev.zones }] : []),
      ...(ev.windWarning ? [{ icon: 'wind-outline', text: `Viento de ${Math.round(ev.windMaxKmh)} km/h: riega temprano` }] : []),
      ...patchesNote(ev),
    ],
    short: `Hoy: ${ev.minutes} min de riego`,
  };
}

function snoozedHeadline(ev: Evaluation): Headline {
  return {
    tone: 'wait',
    kicker: 'Riego pospuesto para',
    value: 'Mañana',
    unit: '',
    sub: `Se vuelve a calcular en la mañana (hoy eran ${ev.minutes} min)`,
    notes: [],
    short: 'Riego pospuesto para mañana',
  };
}

/** Sin riego por lluvia: la que ya cayó (mm) o la probabilidad de que llueva lo suficiente (%). */
function rainHeadline(ev: Evaluation, station: string): Headline {
  const fell = fmt(ev.rainMeasuredMm ?? 0);
  const rain = (kicker: string, value: string, unit: string, sub: string): Headline => ({
    tone: 'rain',
    kicker,
    value,
    unit,
    sub,
    notes: patchesNote(ev),
    short: kicker,
  });
  switch (ev.rainBlockReason) {
    case 'tomorrow': {
      const cover = ev.rainTomorrowCoverProbPct;
      const chance =
        cover !== null && cover !== undefined
          ? `${cover} % de probabilidad de que basten`
          : `${Math.round(ev.rainTomorrowProbPct)} % de probabilidad`;
      return rain('Espera la lluvia de mañana', fmt(ev.rainTomorrowMm), 'mm', `previstos, con ${chance}. Si no llueve, se riega mañana`);
    }
    case 'raining':
      return rain('Está lloviendo en tu sector', fell, 'mm', `hoy en ${station}. Espera a que pare`);
    case 'measured':
      return rain('Riego en pausa por lluvia', fell, 'mm', `ya cayeron hoy en ${station}`);
    default: {
      const useful = ev.rainUsefulProbPct;
      const [chance, of] = useful !== null && useful !== undefined ? [useful, 'de 4 mm o más'] : [ev.rainProbPct, 'de lluvia'];
      const expected =
        ev.rainForecastLeftMm !== null
          ? `${fmt(ev.rainForecastLeftMm)} mm previstos para lo que queda de hoy`
          : `${fmt(ev.rainForecastMm)} mm previstos hoy`;
      return rain('Riego en pausa por lluvia', String(Math.round(chance)), '%', `de probabilidad ${of} · ${expected}`);
    }
  }
}

/** Hoy no se riega: cuánto falta para el próximo riego. */
function okHeadline(ev: Evaluation, snap: Snapshot, station: string): Headline {
  const fell = ev.rainMeasuredMm ?? 0;
  const base = {
    tone: 'ok' as const,
    kicker: 'Hoy no hace falta regar',
    notes: [...(fell > 0 ? [{ icon: 'rainy-outline', text: `Hoy ya llovieron ${fmt(fell)} mm en ${station}` }] : []), ...patchesNote(ev)],
  };
  const next = snap.next;
  if (!next || next.daysAhead < 1) {
    return { ...base, value: '', unit: '', sub: 'El suelo tiene humedad suficiente', short: base.kicker };
  }
  if (next.daysAhead === 1) {
    return { ...base, value: 'Mañana', unit: '', sub: `toca regar: unos ${next.minutes} min, ${WINDOW}`, short: 'Próximo riego: mañana' };
  }
  const day = dayText(next.date, snap.today);
  return {
    ...base,
    value: String(next.daysAhead),
    unit: 'días',
    sub: `Próximo riego: ${day}, unos ${next.minutes} min`,
    short: `Próximo riego: ${day}`,
  };
}

/** Con el cronómetro en marcha, la respuesta es cuánto falta para cerrar la llave. */
export function wateringHeadline(timer: WateringTimer, now: number): Headline {
  const paused = timer.runningSince === null;
  const left = Math.max(1, Math.ceil(timer.targetMin - elapsedOf(timer, now) / MINUTE_MS));
  return {
    tone: 'water',
    kicker: paused ? 'Riego en pausa' : 'Regando ahora',
    value: String(left),
    unit: 'min',
    sub: paused ? 'quedan por regar' : 'para cerrar la llave: el teléfono te avisa',
    notes: [],
    short: paused ? 'Riego en pausa' : `Regando: quedan ${left} min`,
  };
}

/** Déficit (mm) descontando lo que ya cayó con el cronómetro: el agua del suelo sube mientras se riega. */
export function deficitWhileWatering(deficitMm: number, timer: WateringTimer | null, now: number, rateMmMin: number): number {
  if (!timer) return deficitMm;
  const share = elapsedOf(timer, now) / (timer.targetMin * MINUTE_MS);
  return Math.max(0, deficitMm - share * (timer.mm ?? timer.targetMin * rateMmMin));
}

// ───────────── Lluvia en tu sector (casi en tiempo real) ─────────────

export interface LiveRainView {
  station: string;
  /** La elegida no publica: se muestra la de respaldo y se explica por qué. */
  backupNote: string | null;
  mm: string;
  /** Hay lecturas de hoy. */
  hasToday: boolean;
  anyRain: boolean;
  /** "las 18:45", "ayer a las 16:00"… */
  until: string;
  ago: string;
  chip: 'raining' | 'live' | 'stale';
  /** Con datos viejos: qué pasó en la última consulta. */
  check: string | null;
  /** Desde qué hora hay lecturas, si no es desde la medianoche. */
  since: string | null;
  lastHour: string | null;
  forecast: string | null;
  bars: { h: number; mm: number; pct: number; future: boolean }[];
}

/** Por qué no llegan lecturas nuevas, según el resultado de la última consulta. */
function staleReason(station: NonNullable<Snapshot['station']>): string {
  if (station.ok) return 'la DMC no tiene lecturas más nuevas de la estación';
  switch (station.error) {
    case 'sin lecturas':
      return 'la DMC no entregó lecturas de la estación';
    case 'sin conexión':
      return 'no se pudo conectar con la DMC';
    case 'sin campo de lluvia':
      return 'la respuesta no trae el dato de lluvia';
    default:
      return `la DMC respondió con error (${station.error ?? 'desconocido'})`;
  }
}

/** "hace 12 min", "hace 3 h 20 min" o "hace 2 días" */
function agoPrecise(min: number): string {
  if (min < 60) return `hace ${min} min`;
  if (min < 24 * 60) return `hace ${Math.floor(min / 60)} h ${min % 60} min`;
  const days = Math.floor(min / 1440);
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
}

export function liveRainView(snap: Snapshot | null, now: number): LiveRainView | null {
  const rain = snap?.liveRain;
  const dmc = snap?.settings.dmc;
  if (!snap || !dmc || !rain) return null;
  const midnight = atTime(snap.today, { hour: 0, minute: 0 }).getTime();
  /** "las 18:45", "ayer a las 16:00" o "el sábado 24/10 a las 16:00" */
  const when = (t: number) => {
    if (t >= midnight) return `las ${clock(t)}`;
    if (t >= midnight - DAY_MS) return `ayer a las ${clock(t)}`;
    const d = new Date(t);
    return `el ${weekdayEs(toISODate(d))} ${d.getDate()}/${d.getMonth() + 1} a las ${clock(t)}`;
  };
  const hasToday = rain.sinceMs !== null;
  const chip = rain.rainingNow ? 'raining' : now - rain.lastAtMs <= LIVE_FRESH_MS ? 'live' : 'stale';
  const station = snap.station;
  const ev = snap.evaluation;
  const max = Math.max(1, ...rain.hourly);
  const hourNow = new Date(now).getHours();
  return {
    station: snap.backup?.name ?? dmc.name,
    backupNote: snap.backup
      ? `${dmc.name} no está publicando: se usa ${snap.backup.name} (${fmt(snap.backup.distanceKm)} km), la siguiente más cercana.`
      : null,
    mm: fmt(hasToday ? rain.mm : 0),
    hasToday,
    anyRain: hasToday && rain.mm > 0,
    until: when(rain.lastAtMs),
    ago: agoPrecise(Math.max(0, Math.round((now - rain.lastAtMs) / 60_000))),
    chip,
    // Sin datos nuevos: se explica qué pasó en la última consulta (la estación no publica, error, sin red).
    check:
      chip === 'stale' && station
        ? `Última consulta ${station.attemptAt >= midnight ? `a las ${clock(station.attemptAt)}` : when(station.attemptAt)}: ${staleReason(station)}. Mientras tanto se usa el pronóstico.`
        : null,
    since: rain.sinceMs !== null && rain.sinceMs > midnight + 10 * 60_000 ? clock(rain.sinceMs) : null,
    // Con datos viejos, "la última hora" sería la de ayer: no se muestra.
    lastHour: chip === 'stale' ? null : fmt(rain.lastHourMm),
    forecast: !ev
      ? null
      : ev.rainForecastLeftMm !== null
        ? `Pronóstico para el resto del día: ${fmt(ev.rainForecastLeftMm)} mm`
        : `Pronóstico para hoy: ${fmt(ev.rainForecastMm)} mm (${ev.rainUsefulProbPct !== null && ev.rainUsefulProbPct !== undefined ? `${ev.rainUsefulProbPct} % de 4 mm o más` : `${Math.round(ev.rainProbPct)} %`})`,
    bars: rain.hourly.map((mm, h) => ({ h, mm, pct: mm > 0 ? Math.max(8, (mm / max) * 100) : 0, future: h > hourNow })),
  };
}

/** "13:00–14:00 · 0,4 mm" */
export function hourDetail(view: LiveRainView | null, hour: number | null): string | null {
  if (hour === null || !view?.bars[hour]) return null;
  return `${pad2(hour)}:00–${pad2((hour + 1) % 24)}:00 · ${fmt(view.bars[hour].mm)} mm`;
}

// ───────────── Próximos 7 días ─────────────

export interface ForecastColumn extends ForecastDay {
  /** "Hoy", "Mar", "Mié"… */
  label: string;
  /** Humedad útil del suelo al empezar el día (0–100). */
  level: number;
  /** "6 mm" si se espera lluvia; vacío si no. */
  rain: string;
}

/** Cómo va bajando el agua del suelo en los próximos días, con los riegos y las lluvias previstas. */
export function forecastDays(snap: Snapshot | null): ForecastColumn[] {
  return (snap?.next?.timeline ?? []).slice(0, 7).map((d, i) => ({
    ...d,
    label: i === 0 ? 'Hoy' : capitalize(weekdayEs(d.date).slice(0, 3)),
    level: humidityOf(snap, d.deficitMm),
    rain: d.rainMm >= 0.5 ? `${fmt(d.rainMm, d.rainMm >= 10 ? 0 : 1)} mm` : '',
  }));
}

export interface ForecastDetail {
  /** "Hoy" o "Jueves 24 de diciembre" */
  title: string;
  /** "Toca regar unos 12 min (11,3 mm), entre 06:30 y 08:30" */
  what: string;
  /** "Máxima de 31° · sin lluvia" */
  weather: string;
}

export function forecastDetail(day: ForecastColumn, snap: Snapshot): ForecastDetail {
  const what = day.irrigate
    ? `Toca regar unos ${minutesFor(day.deficitMm, wateringRate(snap.settings))} min (${fmt(day.deficitMm)} mm), ${WINDOW}`
    : day.waitForRain
      ? 'Sin riego: la lluvia del día siguiente alcanza'
      : day.rainBlock
        ? 'Sin riego, por la lluvia'
        : day.deficitMm >= thresholdOf(snap)
          ? 'Riego pospuesto'
          : `Sin riego: el suelo amanece con ${Math.round(day.level)} % de humedad`;
  const chance =
    day.usefulRainPct !== null && day.usefulRainPct !== undefined
      ? `${day.usefulRainPct} % de probabilidad de 4 mm o más`
      : `${Math.round(day.rainProbPct)} % de probabilidad`;
  return {
    title: day.date === snap.today ? 'Hoy' : capitalize(longDateEs(day.date)),
    what,
    weather: `Máxima de ${Math.round(day.tempMaxC)}° · ` + (day.rain ? `lluvia de ${day.rain} (${chance})` : 'sin lluvia'),
  };
}

/** Lo que hay que saber del próximo riego: si cae más allá de la semana o si la lluvia lo atrasa. */
export function forecastNotes(snap: Snapshot | null): string[] {
  const next = snap?.next;
  if (!snap || !next) return [];
  const notes: string[] = [];
  if (next.beyondForecast) {
    notes.push(`Próximo riego: cerca del ${longDateEs(next.date)}. Está más allá del pronóstico; la fecha se irá ajustando.`);
  } else if (next.daysAhead > 6) {
    notes.push(`Próximo riego: ${longDateEs(next.date)}, unos ${next.minutes} min.`);
  }
  if (next.delayedByRain === snap.today) notes.push('La lluvia de hoy retrasa el riego.');
  else if (next.delayedByRain) notes.push(`La lluvia prevista del ${weekdayEs(next.delayedByRain)} retrasa el riego.`);
  return notes;
}

// ───────────── Mosaicos ─────────────

export interface Tile {
  icon: string;
  /** Color del ícono (`.tint-…` en global.scss). */
  tint: 'water' | 'sun' | 'leaf' | 'wind' | 'alert';
  label: string;
  value: string;
  note: string;
}

/** Hoy en el jardín: temperatura, lluvia prevista, viento y consumo del pasto. */
export function todayTiles(ev: Evaluation | null | undefined): Tile[] {
  if (!ev) return [];
  return [
    { icon: 'sunny-outline', tint: 'sun', label: 'Máxima', value: `${Math.round(ev.tempMaxC)}°`, note: 'hoy' },
    ev.rainForecastLeftMm !== null
      ? {
          icon: 'rainy-outline',
          tint: 'water',
          label: 'Lluvia prevista',
          value: `${fmt(ev.rainForecastLeftMm)} mm`,
          note: `lo que falta de hoy (el día: ${fmt(ev.rainForecastMm)} mm)`,
        }
      : {
          icon: 'rainy-outline',
          tint: 'water',
          label: 'Lluvia prevista',
          value: `${fmt(ev.rainForecastMm)} mm`,
          note:
            ev.rainUsefulProbPct !== null && ev.rainUsefulProbPct !== undefined
              ? `${ev.rainUsefulProbPct} % de prob. de 4 mm o más`
              : `${Math.round(ev.rainProbPct)} % de prob.`,
        },
    {
      icon: 'wind-outline',
      tint: ev.windWarning ? 'alert' : 'wind',
      label: 'Viento máximo',
      value: `${Math.round(ev.windMaxKmh)} km/h`,
      note: ev.windWarning ? 'fuerte: riega temprano' : 'normal',
    },
    {
      icon: 'leaf-outline',
      tint: 'leaf',
      label: 'Consumo del pasto',
      value: `${fmt(ev.etcTodayMm)} mm`,
      note: `ETc · Kc ${fmt(ev.kc, 2)}` + (ev.exposureFactor && ev.exposureFactor !== 1 ? ` · sombra ×${fmt(ev.exposureFactor, 2)}` : ''),
    },
  ];
}

/** Déficit estimado para mañana. */
export function tomorrowView(ev: Evaluation | null | undefined): { value: string; note: string } | null {
  if (!ev) return null;
  return {
    value: `${fmt(ev.projectedDeficitMm)} mm`,
    note: `Hoy aún consumirá ${fmt(ev.etcLeftMm)} mm y la lluvia aporta ${fmt(ev.effectiveRainTodayMm)} mm`,
  };
}

/** Últimos 30 días, en cifras (null si aún no hay días ni riegos registrados). */
export function monthFigures(month: MonthSummary | undefined): { label: string; value: string; note: string }[] | null {
  if (!month || (!month.days && !month.irrigations)) return null;
  return [
    { label: 'Riegos', value: String(month.irrigations), note: month.irrigations === 1 ? 'vez' : 'veces' },
    {
      label: 'Agua de riego',
      value: `${fmt(month.irrigationMm, 0)} mm`,
      note: month.liters !== null ? `≈ ${fmt(month.liters, 0)} litros` : 'indica la superficie en Ajustes para ver litros',
    },
    {
      label: 'Lluvia útil',
      value: `${fmt(month.rainMm, 0)} mm`,
      note: `en ${month.days} ${month.days === 1 ? 'día registrado' : 'días registrados'}`,
    },
    { label: 'Consumo del pasto', value: `${fmt(month.etcMm, 0)} mm`, note: 'evapotranspiración (ETc)' },
  ];
}

// ───────────── Modo Resiembra ─────────────

export function overseedText(daysLeft: number, area: OverseedArea): string {
  if (daysLeft <= 0) return 'Riego especial mientras germina la semilla nueva (10 días)';
  const days = `quedan ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'}`;
  return area === 'full'
    ? `Todo el jardín · ${days}. Riego corto cada mañana y otro a las 13:00 si hace ≥ 20 °C.`
    : `Por sectores · ${days}. El pasto se riega normal; rocía lo sembrado 30 s cada día.`;
}

// ───────────── Balance de 7 días ─────────────

/** Fecha larga con mayúscula inicial: "Lunes, 9 de noviembre". */
export function longDate(date: ISODate): string {
  return capitalize(atTime(date, { hour: 12, minute: 0 }).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }));
}

/** Un día del gráfico: alto de sus dos barras, en porcentaje del área. */
export interface WeekBar {
  day: ChartDay;
  label: string;
  /** Lo que gastó el pasto (ETc) y lo que recibió (riego + lluvia). */
  loss: number;
  gain: number;
}

export interface WeekChart {
  bars: WeekBar[];
  /** Líneas de la escala: cifra (mm) y altura (%). */
  ticks: { label: string; at: number }[];
}

/** Escala con números redondos: a lo más tres líneas sobre el cero. */
export function weekChart(days: ChartDay[]): WeekChart {
  const max = Math.max(4, ...days.map((d) => Math.max(d.etcMm, d.replenishedMm)));
  const step = [2, 4, 5, 10, 20, 50].find((v) => max / v <= 3) ?? 100;
  const top = Math.ceil(max / step) * step;
  const pct = (mm: number) => (mm > 0 ? Math.max(2.5, (mm / top) * 100) : 0);
  return {
    bars: days.map((day) => ({
      day,
      label: capitalize(weekdayEs(day.date).slice(0, 3)),
      loss: pct(day.etcMm),
      gain: pct(day.replenishedMm),
    })),
    ticks: Array.from({ length: top / step }, (_, i) => ({ label: String((i + 1) * step), at: (((i + 1) * step) / top) * 100 })),
  };
}

export interface SelectedDay {
  date: ISODate;
  title: string;
  loss: string;
  gain: string;
  detail: string;
  /** Se puede corregir la lluvia (solo días ya pasados). */
  canCorrect: boolean;
}

export function selectedDayView(day: ChartDay, snap: Snapshot | null): SelectedDay {
  const corrected = snap?.rainOverrides[day.date];
  return {
    date: day.date,
    title: longDate(day.date) + (day.estimated ? ' · estimado' : ''),
    loss: fmt(day.etcMm),
    gain: fmt(day.replenishedMm),
    detail:
      `Lluvia útil ${fmt(day.rainMm)} mm · Riego ${fmt(day.irrigationMm)} mm` +
      (corrected !== undefined ? ` · lluvia medida: ${fmt(corrected)} mm` : ''),
    canCorrect: !!snap && day.date < snap.today,
  };
}
