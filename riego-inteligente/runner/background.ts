// Worker en segundo plano (@capacitor/background-runner). Corre en un motor JS aislado, sin DOM: solo dispone de
// fetch y CapacitorKV. Se empaqueta con esbuild en un único archivo (runner/dist/background.js →
// www/runners/background.js) e incluye el mismo motor agronómico que usa la app.
import { ACTION_TYPE_ID, type PlanInput, morningTimeOf, planNotifications } from '../src/app/core/alerts';
import { evaluate, forecastNextIrrigation, toISODate } from '../src/app/core/irrigation-core';
import { type ModelForecast, fetchForecast, forecastIsFresh } from '../src/app/core/open-meteo';
import { ENSEMBLE_MAX_AGE_MS, ENSEMBLE_MAX_STALE_MS, type EnsembleRain, fetchEnsemble, withEnsemble } from '../src/app/core/rain-chance';
import { baseThreshold, deficitCap } from '../src/app/core/soil-water';
import { applyObservedRain, mergeObservedRain } from '../src/app/core/agromet';
import { type DmcStore, backgroundStationMaxAgeMs, loadStationData, storeChanged, withLiveRain, withStationEt0 } from '../src/app/core/dmc';
import { type MeasuredDays, addMeasured, measuredFor } from '../src/app/core/measured-days';
import { type TuyaToken, readTuyaSoil } from '../src/app/core/tuya';
import { type SensorReport, applySensorReading } from '../src/app/core/soil-sensor';
import { RUNNER_HISTORY_KEEP_DAYS, type SensorSample, mergeSamples } from '../src/app/core/sensor-history';
import { applyRainOverrides, settleBalance, weatherNeededFrom } from '../src/app/core/water-balance';
import { type WateringTimer, withTimers } from '../src/app/core/watering-timer';
import { widgetData } from '../src/app/core/widget';
import { exposureFactor, wateringRate } from '../src/app/core/zones';
import {
  RUNNER_EVENT,
  RUNNER_KV,
  type RunnerAlerts,
  type RunnerMeasured,
  type RunnerSensorHistory,
  type RunnerSnapshot,
} from '../src/app/core/runner-protocol';
import type { DailyWeather, DmcConfig, IrrigationEvent, ISODate, RunnerStatus, Settings, WaterState } from '../src/app/core/models';

// ───────────── API del motor del worker ─────────────

declare const CapacitorKV: {
  get(key: string): { value: string } | null;
  set(key: string, value: string): void;
};
declare function addEventListener(
  name: string,
  cb: (resolve: (value?: unknown) => void, reject: (reason?: unknown) => void, args: unknown) => void,
): void;

type KvKey = (typeof RUNNER_KV)[keyof typeof RUNNER_KV];

/** Lee un valor JSON del almacén del worker (null si no existe o está dañado). */
function kvGet<T>(key: KvKey): T | null {
  const raw = CapacitorKV.get(key)?.value;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function kvSet(key: KvKey, value: unknown): void {
  CapacitorKV.set(key, JSON.stringify(value));
}

/** Registra cómo terminó la ejecución: la app lo muestra en Ajustes → Estado del sistema. */
function saveStatus(status: Omit<RunnerStatus, 'lastRunAt'>): void {
  kvSet(RUNNER_KV.status, { lastRunAt: Date.now(), ...status });
}

// ───────────── Estación meteorológica ─────────────

/**
 * Datos medidos por la estación DMC (cada consulta trae ~12 h y se acumulan): lluvia y ET0 FAO-56 de los días
 * cerrados, corrección del pronóstico de ET0 y lluvia de hoy hasta la última lectura; si la elegida no publica,
 * de la de respaldo. Consulta cada 30 min si llueve, si se pronostica lluvia o antes del aviso; si no, cada 3 h.
 */
async function stationData(cfg: DmcConfig, settings: Settings, today: ISODate, modelDays: DailyWeather[]) {
  const primaryPrev = kvGet<DmcStore>(RUNNER_KV.dmcStore);
  const backupPrev = kvGet<DmcStore>(RUNNER_KV.dmcStoreBackup);
  const now = Date.now();
  const base = {
    cfg,
    auth: settings.dmcAuth,
    lat: settings.latitude,
    lon: settings.longitude,
    elevationM: null,
    modelDays,
    today,
    now,
    primaryPrev,
    backupPrev,
  };
  // Para decidir cada cuánto consultar: la lluvia de hoy según lo guardado, con la misma regla de respaldo.
  const liveNow = (await loadStationData({ ...base, maxAgeMs: 0, fetch: false })).live;
  const maxAgeMs = backgroundStationMaxAgeMs(
    now,
    liveNow,
    modelDays.find((d) => d.date === today),
    morningTimeOf(settings),
  );
  const data = await loadStationData({ ...base, maxAgeMs });
  if (storeChanged(data.primary, primaryPrev)) kvSet(RUNNER_KV.dmcStore, data.primary);
  if (storeChanged(data.backupStore, backupPrev)) kvSet(RUNNER_KV.dmcStoreBackup, data.backupStore);
  return data;
}

// ───────────── Pronóstico ─────────────

interface CachedForecast extends ModelForecast {
  lat: number;
  lon: number;
}

/**
 * Pronóstico de los modelos: se pide cada 3 h, como en la app (el worker corre cada ~15 min), con los días pasados que
 * falten en el balance desde `from`. Sin red sirve el guardado; si no hay, lanza.
 */
async function modelForecast(settings: Settings, from: ISODate, now: number): Promise<ModelForecast> {
  const { latitude: lat, longitude: lon } = settings;
  const prev = kvGet<CachedForecast>(RUNNER_KV.forecast);
  const cached = prev && prev.lat === lat && prev.lon === lon ? prev : null;
  if (cached && forecastIsFresh(cached, from, now)) return cached;
  try {
    const model = await fetchForecast(lat, lon, from);
    kvSet(RUNNER_KV.forecast, { ...model, lat, lon } satisfies CachedForecast);
    return model;
  } catch (e) {
    if (!cached) throw e;
    return cached;
  }
}

// ───────────── Escenarios de lluvia (ensambles) ─────────────

interface CachedEnsemble {
  fetchedAt: number;
  lat: number;
  lon: number;
  rain: EnsembleRain;
}

/**
 * Escenarios de lluvia para la probabilidad de lluvia útil: se piden cada 3 h, como en la app (el worker corre cada
 * ~15 min). Si fallan, sirven los guardados de hasta un día; si no hay, la pausa usa la regla de los modelos.
 */
async function ensembleRain(settings: Settings, now: number): Promise<EnsembleRain | null> {
  const prev = kvGet<CachedEnsemble>(RUNNER_KV.ensemble);
  const cached = prev && prev.lat === settings.latitude && prev.lon === settings.longitude ? prev : null;
  const age = cached ? now - cached.fetchedAt : Infinity;
  if (cached && age < ENSEMBLE_MAX_AGE_MS) return cached.rain;
  try {
    const rain = await fetchEnsemble(settings.latitude, settings.longitude);
    kvSet(RUNNER_KV.ensemble, { fetchedAt: now, lat: settings.latitude, lon: settings.longitude, rain } satisfies CachedEnsemble);
    return rain;
  } catch {
    return cached && age < ENSEMBLE_MAX_STALE_MS ? cached.rain : null;
  }
}

// ───────────── Sensor de suelo ─────────────

const SENSOR_EVERY_MS = 60 * 60_000;

interface CachedReading {
  /** Cuándo se consultó a Tuya. */
  at: number;
  soilPct: number;
  /** Cuándo informó el sensor. */
  updatedAt: number;
}

/** Las lecturas del worker quedan aquí (dos semanas) hasta que la app las recoja para su historial. */
function saveSensorSample(sample: SensorSample, now: number): void {
  const prev = kvGet<SensorSample[]>(RUNNER_KV.sensorHistory) ?? [];
  kvSet(RUNNER_KV.sensorHistory, mergeSamples(prev, [sample], now, RUNNER_HISTORY_KEEP_DAYS));
}

/** Última lectura del sensor de suelo (se consulta a Tuya como máximo cada hora y queda en el historial), o null. */
async function sensorReport(settings: Settings, now: number): Promise<SensorReport | null> {
  const cfg = settings.soilSensor;
  if (!cfg?.accessId || !cfg.accessSecret || !cfg.deviceId) return null;
  let cached = kvGet<CachedReading>(RUNNER_KV.sensorReading);
  if (!cached || now - cached.at > SENSOR_EVERY_MS) {
    const token = kvGet<TuyaToken>(RUNNER_KV.tuyaToken);
    const r = await readTuyaSoil(cfg, now, token);
    if (r.token !== token) kvSet(RUNNER_KV.tuyaToken, r.token);
    if (r.status.soilPct === null) return null;
    cached = { at: now, soilPct: r.status.soilPct, updatedAt: r.status.updatedAt ?? now };
    kvSet(RUNNER_KV.sensorReading, cached);
    saveSensorSample({ t: cached.updatedAt, soil: cached.soilPct, tempC: r.status.tempC, battery: r.status.battery }, now);
  }
  return { soilPct: cached.soilPct, at: cached.updatedAt };
}

// ───────────── Widget de la pantalla de inicio ─────────────

/**
 * Deja lo que debe mostrar el widget. Android lo redibuja apenas cambia esta clave (RiegoApplication.java): así se
 * mantiene al día con la app cerrada. Un error aquí nunca impide los avisos.
 */
function saveWidget(
  state: WaterState,
  weather: DailyWeather[],
  settings: Settings,
  irrigations: IrrigationEvent[],
  today: ISODate,
  now: Date,
): void {
  try {
    const evaluation = evaluate(state, weather, settings, today, now);
    const next = forecastNextIrrigation(state, weather, settings, today);
    kvSet(RUNNER_KV.widget, widgetData({ evaluation, next, state, irrigations, settings, today, now }));
  } catch {
    /* el widget queda con lo anterior */
  }
}

// ───────────── Avisos ─────────────

/**
 * Deja los avisos por programar. Lo hace el código nativo de la app (RiegoAlerts.java) apenas cambia esta clave: el
 * `CapacitorNotifications` del worker entiende la hora como si fuera UTC (en Chile saldrían 3 h tarde) y no maneja
 * canales, botones ni texto largo.
 */
function saveAlerts(input: PlanInput): void {
  const { state, now } = input;
  const saved = kvGet<ISODate>(RUNNER_KV.morningUntil);
  const until = [state.lastMorningScheduledFor, saved].filter((d): d is ISODate => !!d).sort();
  const plan = planNotifications({ ...input, state: { ...state, lastMorningScheduledFor: until.pop() } });
  const alerts: RunnerAlerts = {
    at: now.getTime(),
    cancel: plan.cancel,
    notifications: plan.notifications.map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      channelId: n.channelId,
      at: n.at.getTime(),
      actionTypeId: n.actions ? ACTION_TYPE_ID : null,
      extra: { date: n.date, mm: n.mm },
    })),
  };
  kvSet(RUNNER_KV.alerts, alerts);
  if (plan.morningUntil) kvSet(RUNNER_KV.morningUntil, plan.morningUntil);
}

// ───────────── Evaluación periódica ─────────────

/**
 * Baja el clima, pone el balance al día con lo medido (estación, INIA, sensor) y deja listos el widget y los avisos de
 * los próximos días. El balance no se guarda: la app lo rehace al abrirse, con los días medidos que se juntan aquí.
 */
async function refreshIrrigation(): Promise<void> {
  const before = kvGet<RunnerSnapshot>(RUNNER_KV.snapshot);
  if (!before) {
    saveStatus({ ok: false, error: 'la app aún no le ha entregado su estado (ábrela una vez)' });
    return;
  }
  const { settings } = before;
  const from = weatherNeededFrom(before.state, before.history ?? []);
  const [model, ensemble] = await Promise.all([modelForecast(settings, from, Date.now()), ensembleRain(settings, Date.now())]);
  const today = toISODate(new Date());

  // Lluvia medida en días pasados: estación DMC y, si no hay, INIA Agromet.
  const dmc = settings.dmc ? await stationData(settings.dmc, settings, today, model.days).catch(() => null) : null;
  let measured = model.days;
  let rain = new Map<ISODate, number>();
  if (dmc?.rain.size) {
    measured = mergeObservedRain(model.days, dmc.rain, today);
    rain = dmc.rain;
  } else {
    const inia = await applyObservedRain(model.days, settings.agromet, today);
    measured = inia.days;
    rain = inia.observed;
  }
  const saved = measuredFor(kvGet<MeasuredDays>(RUNNER_KV.measured), settings);
  const observed = addMeasured(saved, rain, dmc?.et0 ?? [], today);
  if (JSON.stringify(observed) !== JSON.stringify(saved)) kvSet(RUNNER_KV.measured, observed);
  const report = await sensorReport(settings, Date.now()).catch(() => null);

  // Mientras se esperaba a la red, la app pudo cambiar algo (p. ej. se anotó un riego): desde aquí se usa lo último y
  // no se vuelve a esperar. Si cambió de lugar o de estación, ese clima ya no sirve.
  const snap = kvGet<RunnerSnapshot>(RUNNER_KV.snapshot) ?? before;
  if (placeOf(snap.settings) !== placeOf(settings)) return;

  let weather = applyRainOverrides(measured, snap.rainOverrides, today);
  // ET0 medida y, para hoy, la lluvia que ya cayó (pausa o descuenta el riego del aviso de la mañana).
  if (dmc) weather = withLiveRain(withStationEt0(weather, dmc.et0, dmc.correction, today), dmc.live, today);
  // Probabilidad de lluvia útil de hoy en adelante.
  weather = withEnsemble(weather, ensemble, today);

  // Con los que se empezaron desde el widget sin abrir la app.
  const timers = kvGet<WateringTimer[]>(RUNNER_KV.timers) ?? [];
  const irrigations = withTimers(snap.irrigations ?? [], timers, wateringRate(snap.settings), Date.now());
  const settled = settleBalance({
    state: snap.state,
    history: snap.history ?? [],
    irrigations,
    weather,
    weatherFrom: toISODate(new Date(model.fetchedAt)),
    today,
    factor: exposureFactor(snap.settings),
    capMm: deficitCap(snap.settings),
    observedRain: observed.rain,
    observedEt0: observed.et0,
    rainOverrides: snap.rainOverrides,
  });
  const now = new Date();
  const threshold = baseThreshold(snap.settings);
  const state = applySensorReading(settled.state, snap.settings.soilSensor, report, threshold, today, now.getTime(), dmc?.live);

  saveWidget(state, weather, snap.settings, irrigations, today, now);
  saveAlerts({ state, weather, settings: snap.settings, irrigations, care: snap.care, now });
  saveStatus({ ok: true, backup: dmc?.backup?.name ?? null });
}

/** Lugar y estación a los que corresponde el clima. */
function placeOf({ latitude, longitude, dmc, agromet }: Settings): string {
  return JSON.stringify([latitude, longitude, dmc?.code, agromet?.stationId]);
}

// ───────────── Eventos ─────────────

addEventListener(RUNNER_EVENT.refresh, (resolve, reject) => {
  refreshIrrigation().then(
    () => resolve(),
    (e: unknown) => {
      try {
        saveStatus({ ok: false, error: e instanceof Error ? e.message : String(e) });
      } catch {
        /* sin almacenamiento: solo se informa el error */
      }
      reject(e);
    },
  );
});

/** La app envía aquí su estado cada vez que cambia (ver BackgroundService.sync). */
addEventListener(RUNNER_EVENT.syncState, (resolve, reject, args) => {
  try {
    const snap = args as Partial<RunnerSnapshot> | null;
    if (snap?.settings && snap.state) {
      const stored: RunnerSnapshot = {
        settings: snap.settings,
        state: snap.state,
        rainOverrides: snap.rainOverrides ?? {},
        history: snap.history ?? [],
        irrigations: snap.irrigations ?? [],
        care: snap.care ?? {},
      };
      kvSet(RUNNER_KV.snapshot, stored);
    }
    resolve();
  } catch (e) {
    reject(e);
  }
});

/** La app pregunta cómo le fue a la última ejecución (Ajustes → Estado del sistema). */
addEventListener(RUNNER_EVENT.getStatus, (resolve) => {
  resolve(kvGet<RunnerStatus>(RUNNER_KV.status) ?? ({ lastRunAt: null } satisfies RunnerStatus));
});

/** La app recoge las lecturas del sensor que hizo el worker (para el historial). */
addEventListener(RUNNER_EVENT.getSensorHistory, (resolve) => {
  resolve({ samples: kvGet<SensorSample[]>(RUNNER_KV.sensorHistory) ?? [] } satisfies RunnerSensorHistory);
});

/** La app recoge los días medidos por la estación: ella sola, abierta un rato al día, no alcanza a armarlos. */
addEventListener(RUNNER_EVENT.getMeasured, (resolve) => {
  resolve({ measured: kvGet<MeasuredDays>(RUNNER_KV.measured) } satisfies RunnerMeasured);
});
