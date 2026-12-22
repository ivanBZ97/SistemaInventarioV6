import { Injectable, inject, signal } from '@angular/core';
import type { UserData } from './backup';
import { StorageService } from './storage.service';
import { STORAGE } from './storage-keys';
import { NO_WEATHER, STATION_LIVE_MAX_AGE_MS, WeatherService, type WeatherResult } from './weather.service';
import type { StationSource } from './dmc';
import { tuyaErrorText } from './tuya';
import { applySensorReading } from './soil-sensor';
import { baseThreshold, deficitCap } from './soil-water';
import { LocationService } from './location.service';
import { SOIL_SENSOR_PROVIDER } from './soil-sensor.provider';
import { type Plan, planNotifications } from './alerts';
import { addDays, atTime, toISODate } from './dates';
import {
  DEFAULT_SETTINGS,
  type MonthSummary,
  type NextIrrigation,
  buildChart,
  evaluate,
  forecastNextIrrigation,
  minutesFor,
  monthSummary,
  overseedDaysLeft,
  round1,
  startOverseed,
} from './irrigation-core';
import { type MeasuredDays, measuredFor } from './measured-days';
import {
  HISTORY_DAYS,
  type RainOverrides,
  applyRainOverrides,
  exposureFactor,
  fixDeficit,
  pastDeficit,
  replayBalance,
  settleBalance,
  sortIrrigations,
  weatherNeededFrom,
} from './water-balance';
import type { RunnerSnapshot } from './runner-protocol';
import type {
  CareKind,
  CareTask,
  ChartDay,
  DayRecord,
  Evaluation,
  IrrigationEvent,
  ISODate,
  LawnCare,
  LiveRain,
  OverseedArea,
  Settings,
  SoilReading,
  StationStatus,
  WaterState,
} from './models';

/** Todo lo que muestra la interfaz, calculado en un instante. */
export interface Snapshot {
  settings: Settings;
  state: WaterState;
  today: ISODate;
  evaluation: Evaluation | null;
  /** Próximo riego estimado con el pronóstico. */
  next: NextIrrigation | null;
  /** Lluvia corregida por el usuario, por día. */
  rainOverrides: RainOverrides;
  chart: ChartDay[];
  /** Balance de los días ya cerrados (hasta 30), del más antiguo al más nuevo. */
  history: DayRecord[];
  /** Riegos registrados, del más antiguo al más nuevo. */
  irrigations: IrrigationEvent[];
  /** Últimos 30 días: riegos, agua y lluvia. */
  month: MonthSummary;
  /** Cortes y abonos del pasto. */
  care: LawnCare;
  overseedDaysLeft: number;
  staleWeather: boolean;
  elevationM: number | null;
  /** Estación que aportó la lluvia observada, o null si se usa el modelo. */
  rainSource: string | null;
  /** Estación que aportó la ET0 medida (días pasados) y la corrección aplicada al pronóstico de ET0. */
  et0Source: string | null;
  et0Ratio: number | null;
  /** Lluvia de hoy medida por la estación hasta su última lectura (se actualiza cada 10 min con la app abierta). */
  liveRain: LiveRain | null;
  /** Última consulta a la estación: si no trae lecturas nuevas, el panel explica por qué. */
  station: StationStatus | null;
  /** Estación de respaldo en uso porque la elegida lleva más de 3 h sin publicar. */
  backup: StationSource | null;
  /** La pausa por lluvia usa la probabilidad de lluvia útil de los ensambles (si no, la regla de los modelos). */
  ensemble: boolean;
  /** Última lectura del sensor de suelo (si hay uno configurado) y, si falló, por qué. */
  sensor: SoilReading | null;
  sensorError: string | null;
  error: string | null;
}

/** Riegos registrados que se conservan (varios años). */
const MAX_IRRIGATIONS = 1000;
/** Hora que se anota a un riego de otro día: solo sirve para ordenarlo (ver `IrrigationEvent.dayOnly`). */
const DAY_ONLY_TIME = { hour: 8, minute: 0 };

/** Lo que se sabe de un riego al anotarlo. Sin minutos ni milímetros, repuso todo lo que faltaba. */
export interface IrrigationInput {
  /** Día del riego (sin dato: hoy). */
  date?: ISODate;
  minutes?: number;
  /** Agua aplicada, si ya se calculó (la que recomendó el aviso). */
  mm?: number;
  /** Instante en que terminó (ms), si se conoce (cronómetro). */
  at?: number;
  source?: IrrigationEvent['source'];
}

export interface IrrigationResult {
  /** El riego anotado; null si no faltaba agua que reponer. */
  event: IrrigationEvent | null;
  /** Déficit que queda ahora (mm). */
  deficitMm: number;
}

/**
 * Orquesta el motor agronómico (reglas puras en irrigation-core.ts) con persistencia, clima y sensor. Es la única
 * clase que modifica el balance hídrico guardado.
 *
 * Todas las operaciones públicas pasan por una fila (`exclusive`): cada una lee el estado, puede esperar a la red
 * y vuelve a escribirlo, así que dos a la vez (p. ej. el refresco automático y "Ya regué") se pisarían.
 */
@Injectable({ providedIn: 'root' })
export class IrrigationEngineService {
  private storage = inject(StorageService);
  private weather = inject(WeatherService);
  private location = inject(LocationService);
  private sensor = inject(SOIL_SENSOR_PROVIDER);

  /** Último cálculo; null hasta el primero (ver `ready`). */
  readonly snapshot = signal<Snapshot | null>(null);

  private queue: Promise<unknown> = Promise.resolve();
  private first: Promise<Snapshot> | null = null;
  /** El último riego anotado y si ese día estaba pospuesto, para "Deshacer" (solo en esta sesión). */
  private lastRegistered: { at: string; snoozedDate?: ISODate } | null = null;
  /** Días medidos por la estación que recogió el worker con la app cerrada. */
  private measured: MeasuredDays | null = null;
  /** Riego en curso (cronómetro), como quedará al terminar. */
  private underway: IrrigationInput | null = null;

  /** Ejecuta `task` cuando terminen las operaciones anteriores (una a la vez, en orden de llegada). */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** El snapshot actual o, si aún no hay, el del primer cálculo (compartido por quienes lo pidan a la vez). */
  ready(): Promise<Snapshot> {
    const snap = this.snapshot();
    if (snap) return Promise.resolve(snap);
    this.first ??= this.refresh().finally(() => (this.first = null));
    return this.first;
  }

  /**
   * Recalcula todo: avanza el balance hasta hoy, aplica el sensor (si hay), evalúa y publica el snapshot.
   * `forceWeather` (deslizar para actualizar) vuelve a pedir el pronóstico, la estación y el sensor.
   */
  refresh(forceWeather = false): Promise<Snapshot> {
    return this.exclusive(() => this.recalculate(forceWeather));
  }

  // ───────────── Acciones del usuario ─────────────

  /**
   * "Corregir lluvia": mm realmente caídos un día pasado (INIA, pluviómetro…), o null para volver al dato de la
   * estación o del modelo. Rehace el balance desde ese día.
   */
  correctRain(date: ISODate, observedMm: number | null): Promise<Snapshot> {
    return this.exclusive(async () => {
      const { rainOverrides, history } = await this.load();
      const overrides = { ...rainOverrides };
      if (observedMm === null) {
        delete overrides[date];
        // Se vuelve a pedir el clima de ese día.
        await this.storage.set(
          STORAGE.history,
          history.map((h) => (h.date === date ? { ...h, provisional: true } : h)),
        );
      } else overrides[date] = Math.max(0, observedMm);
      await this.storage.set(STORAGE.rainOverrides, overrides);
      return this.recalculate();
    });
  }

  /**
   * Anota un riego de hoy ("Ya regué", "Registrar riego", cronómetro) o de un día pasado, y rehace el balance desde
   * ese día. Con minutos, el agua es minutos × tasa del aspersor (si fue menos de lo que faltaba, queda déficit).
   */
  registerIrrigation(input: IrrigationInput = {}): Promise<IrrigationResult> {
    return this.exclusive(async () => {
      const snap = await this.recalculate();
      const { settings, state, history, irrigations } = await this.load();
      // Un riego con su hora ya anotado (la app se cerró justo al terminar el cronómetro) no se repite.
      const repeated = irrigations.find((e) => Date.parse(e.at) === input.at);
      if (repeated) return { event: repeated, deficitMm: deficitNow(snap) };

      const now = new Date();
      const today = toISODate(now);
      const date = input.date && input.date < today ? input.date : today;
      // Lo que faltaba reponer: hoy, el déficit actual (ya descuenta la lluvia caída); otro día, el que tenía.
      const missing =
        date === today ? (snap.evaluation?.deficitMm ?? state.deficitMm) : (pastDeficit(history, irrigations, date) ?? state.deficitMm);
      const rate = settings.sprinklerRateMmMin;
      const mm = round1(input.mm ?? (input.minutes === undefined ? missing : Math.max(0, input.minutes) * rate));
      if (mm <= 0) return { event: null, deficitMm: missing };

      const event = eventFrom({ ...input, date, mm }, rate, now, irrigations);
      this.lastRegistered = { at: event.at, snoozedDate: state.snoozedDate };
      await this.saveIrrigations([...irrigations, event]);
      if (date === today) await this.storage.set(STORAGE.state, { ...state, snoozedDate: undefined });
      return { event, deficitMm: deficitNow(await this.recalculate()) };
    });
  }

  /** "Deshacer": quita el último riego anotado y rehace el balance. */
  undoIrrigation(): Promise<boolean> {
    return this.exclusive(async () => {
      const last = this.lastRegistered;
      if (!last) return false;
      this.lastRegistered = null;
      const { state, irrigations } = await this.load();
      await this.saveIrrigations(irrigations.filter((e) => e.at !== last.at));
      await this.storage.set(STORAGE.state, { ...state, snoozedDate: last.snoozedDate });
      await this.recalculate();
      return true;
    });
  }

  /** Borra un riego (`at` lo identifica) y rehace el balance. Lo devuelve, para poder recuperarlo. */
  removeIrrigation(at: string): Promise<IrrigationEvent | null> {
    return this.exclusive(async () => {
      const { irrigations } = await this.load();
      const event = irrigations.find((e) => e.at === at);
      if (!event) return null;
      await this.saveIrrigations(irrigations.filter((e) => e !== event));
      await this.recalculate();
      return event;
    });
  }

  /** Devuelve un riego recién borrado. */
  restoreIrrigation(event: IrrigationEvent): Promise<Snapshot> {
    return this.exclusive(async () => {
      const { irrigations } = await this.load();
      if (!irrigations.some((e) => e.at === event.at)) await this.saveIrrigations([...irrigations, event]);
      return this.recalculate();
    });
  }

  /** "Ajustar humedad manualmente": fija el déficit a un valor (0 = muy húmedo, 12+ = muy seco). */
  setDeficit(mm: number): Promise<Snapshot> {
    const now = new Date();
    const live = this.snapshot()?.liveRain;
    return this.updateState((state) =>
      fixDeficit(state, { date: toISODate(now), at: now.getTime(), mm: Math.max(0, mm), source: 'manual' }, live),
    );
  }

  /** "Posponer a mañana": mantiene el déficit y silencia las alertas de hoy. */
  snoozeToday(): Promise<Snapshot> {
    return this.updateState((state) => ({ ...state, snoozedDate: toISODate(new Date()) }));
  }

  /** Modo Resiembra por 10 días, en todo el jardín o solo en parches (cambia cómo se riega). */
  setOverseed(active: boolean, area: OverseedArea = 'patches'): Promise<Snapshot> {
    return this.updateState((state) =>
      active ? startOverseed(state, toISODate(new Date()), area) : { ...state, overseedUntil: undefined, overseedArea: undefined },
    );
  }

  /** Cambia dónde se sembró sin reiniciar los días del modo Resiembra. */
  setOverseedArea(area: OverseedArea): Promise<Snapshot> {
    return this.updateState((state) => ({ ...state, overseedArea: area }));
  }

  /** Anota o cambia un cuidado del pasto (corte o abono). No afecta el balance: no hace falta recalcular. */
  updateCare(kind: CareKind, change: (task: CareTask | undefined) => CareTask): Promise<void> {
    return this.exclusive(async () => {
      const { care: before } = await this.load();
      const care = { ...before, [kind]: change(before[kind]) };
      await this.storage.set(STORAGE.care, care);
      this.snapshot.update((snap) => snap && { ...snap, care });
    });
  }

  /**
   * Guarda ajustes y recalcula. No fuerza el pronóstico: si cambió la ubicación o la estación, sus datos guardados
   * ya no corresponden y se vuelven a pedir solos.
   */
  saveSettings(partial: Partial<Settings>): Promise<Snapshot> {
    return this.exclusive(async () => {
      const { settings } = await this.load();
      await this.storage.set(STORAGE.settings, { ...settings, ...partial });
      return this.recalculate();
    });
  }

  /** Si el usuario se movió > 10 km (y activó la ubicación automática), actualiza sin pedir permisos. */
  async updateLocationIfMoved(): Promise<boolean> {
    const { settings } = await this.load();
    const moved = await this.location.detectIfMoved(settings);
    if (!moved) return false;
    await this.saveSettings(moved);
    return true;
  }

  // ───────────── Copia de seguridad ─────────────

  /** Todos los datos del usuario, con las claves de los servicios. */
  exportData(): Promise<UserData> {
    return this.exclusive(() => this.load());
  }

  /** Reemplaza todos los datos del usuario y recalcula. */
  importData({ settings, state, history, irrigations, rainOverrides, care }: UserData): Promise<Snapshot> {
    return this.exclusive(async () => {
      this.lastRegistered = null;
      await Promise.all([
        this.storage.set(STORAGE.settings, settings),
        this.storage.set(STORAGE.state, state),
        this.storage.set(STORAGE.history, history),
        this.saveIrrigations(irrigations),
        this.storage.set(STORAGE.rainOverrides, rainOverrides),
        this.storage.set(STORAGE.care, care),
      ]);
      return this.recalculate();
    });
  }

  // ───────────── Avisos y worker ─────────────

  /**
   * Avisos que deben quedar programados según el estado y pronóstico actuales. Con `preview` solo se consultan
   * (panel de estado): no se pide nada a la estación ni se anota lo que se programó.
   */
  plan(preview = false): Promise<Plan> {
    return this.exclusive(async () => {
      const { settings, state, history, rainOverrides, irrigations, care } = await this.load();
      const forecast = await this.weather.getForecast(settings, { offline: preview });
      const now = new Date();
      const weather = applyRainOverrides(forecast.days, rainOverrides, toISODate(now));
      const all = this.withUnderway(irrigations, settings, now);
      const ledger = replayBalance({ state, history, irrigations: all }, deficitCap(settings));
      const plan = planNotifications({ state: ledger.state, weather, settings, irrigations: all, care, now });
      if (!preview && plan.morningUntil && plan.morningUntil !== state.lastMorningScheduledFor) {
        await this.storage.set(STORAGE.state, { ...state, lastMorningScheduledFor: plan.morningUntil });
      }
      return plan;
    });
  }

  /** Estado + ajustes que necesita el worker en segundo plano para evaluar sin la app abierta. */
  async exportForRunner(): Promise<Required<RunnerSnapshot>> {
    const { settings, state, rainOverrides, history, irrigations, care } = await this.load();
    const now = new Date();
    const from = addDays(toISODate(now), -HISTORY_DAYS);
    const recent = this.withUnderway(irrigations, settings, now).filter((e) => e.date >= from);
    return { settings, state, rainOverrides, history, irrigations: recent, care };
  }

  /** Riego en curso con el cronómetro (null: ninguno): los avisos y el worker lo dan por hecho. */
  setUnderway(input: IrrigationInput | null): void {
    this.underway = input;
  }

  private withUnderway(irrigations: IrrigationEvent[], settings: Settings, now: Date): IrrigationEvent[] {
    if (!this.underway) return irrigations;
    const mm = round1(this.underway.mm ?? (this.underway.minutes ?? 0) * settings.sprinklerRateMmMin);
    return [...irrigations, eventFrom({ ...this.underway, mm }, settings.sprinklerRateMmMin, now, irrigations)];
  }

  /** Días medidos por la estación que juntó el worker con la app cerrada: corrigen el balance. */
  async addMeasured(measured: MeasuredDays): Promise<void> {
    if (JSON.stringify(measured) === JSON.stringify(this.measured)) return;
    this.measured = measured;
    await this.refresh();
  }

  // ───────────── Implementación ─────────────

  private async load(): Promise<UserData> {
    const [settings, state, history, irrigations, rainOverrides, care] = await Promise.all([
      this.storage.get<Partial<Settings>>(STORAGE.settings, {}),
      this.storage.get<WaterState>(STORAGE.state, {
        deficitMm: 0, // suelo en capacidad de campo tras un riego profundo
        asOf: toISODate(new Date()),
        source: 'model',
      }),
      this.storage.get<DayRecord[]>(STORAGE.history, []),
      this.storage.get<IrrigationEvent[]>(STORAGE.irrigations, []),
      this.storage.get<RainOverrides>(STORAGE.rainOverrides, {}),
      this.storage.get<LawnCare>(STORAGE.care, {}),
    ]);
    return { settings: { ...DEFAULT_SETTINGS, ...settings }, state, history, irrigations, rainOverrides, care };
  }

  private async saveIrrigations(irrigations: IrrigationEvent[]): Promise<void> {
    await this.storage.set(STORAGE.irrigations, sortIrrigations(irrigations).slice(-MAX_IRRIGATIONS));
  }

  /** Aplica un cambio al balance guardado y recalcula. */
  private updateState(change: (state: WaterState) => WaterState): Promise<Snapshot> {
    return this.exclusive(async () => {
      const { state } = await this.load();
      await this.storage.set(STORAGE.state, change(state));
      return this.recalculate();
    });
  }

  private async recalculate(forceWeather = false): Promise<Snapshot> {
    const today = toISODate(new Date());
    const { settings, state: stored, history: storedHistory, irrigations, rainOverrides, care } = await this.load();

    let weather: WeatherResult = NO_WEATHER;
    let error: string | null = null;
    try {
      weather = await this.weather.getForecast(settings, {
        from: weatherNeededFrom(stored, storedHistory),
        force: forceWeather,
        stationMaxAgeMs: forceWeather ? 60_000 : STATION_LIVE_MAX_AGE_MS,
      });
    } catch {
      error = 'Sin conexión y sin datos en caché. Se muestra el último balance guardado.';
    }
    // La lluvia medida por el usuario manda sobre el modelo y la estación.
    const days = applyRainOverrides(weather.days, rainOverrides, today);
    // El pasto a la sombra consume menos (factor de exposición de Ajustes).
    const factor = exposureFactor(settings);

    // 1) Balance al día: corrige los días cerrados con lo medido, cierra los que faltan y lo rehace con los riegos.
    const measured = measuredFor(this.measured, settings);
    const settled = settleBalance({
      state: stored,
      history: storedHistory,
      irrigations,
      weather: days,
      weatherFrom: toISODate(new Date(weather.fetchedAt ?? Date.now())),
      today,
      factor,
      capMm: deficitCap(settings),
      observedRain: { ...measured.rain, ...weather.observedRain },
      observedEt0: { ...measured.et0, ...weather.observedEt0 },
      rainOverrides,
    });
    const { history } = settled;
    let { state } = settled;
    if (settled.changed) await this.storage.set(STORAGE.history, history);

    // 2) Sensor de suelo: una lectura reciente, calibrada y posterior al último riego/ajuste reemplaza al cálculo.
    let sensor: SoilReading | null = null;
    let sensorError: string | null = null;
    try {
      sensor = await this.sensor.read(settings, forceWeather);
      state = applySensorReading(
        state,
        settings.soilSensor,
        sensor && { soilPct: sensor.soilPct, at: sensor.at },
        baseThreshold(settings),
        today,
        Date.now(),
        weather.liveRain,
      );
    } catch (e) {
      sensorError = tuyaErrorText(e); // sensor caído: se mantiene el balance teórico
    }
    await this.storage.set(STORAGE.state, state);

    const snap: Snapshot = {
      settings,
      state,
      today,
      evaluation: days.length ? evaluate(state, days, settings, today) : null,
      rainOverrides,
      next: days.length ? forecastNextIrrigation(state, days, settings, today) : null,
      chart: buildChart(today, history, days, irrigations, factor),
      history,
      irrigations,
      month: monthSummary(today, history, irrigations, settings.lawnAreaM2),
      care,
      overseedDaysLeft: overseedDaysLeft(state, today),
      staleWeather: weather.stale,
      elevationM: weather.elevationM,
      rainSource: weather.rainSource,
      et0Source: weather.et0Source,
      et0Ratio: weather.et0Ratio,
      liveRain: weather.liveRain,
      station: weather.station,
      backup: weather.backup,
      ensemble: weather.ensemble,
      sensor,
      sensorError,
      error,
    };
    this.snapshot.set(snap);
    return snap;
  }
}

/** Déficit actual (mm): el evaluado hoy o, sin clima, el guardado. */
function deficitNow(snap: Snapshot): number {
  return snap.evaluation?.deficitMm ?? snap.state.deficitMm;
}

/** El riego tal como se guarda. Uno de otro día sin hora conocida queda marcado: solo cuenta el día. */
function eventFrom(input: IrrigationInput & { mm: number }, rateMmMin: number, now: Date, events: IrrigationEvent[]): IrrigationEvent {
  const today = toISODate(now);
  const date = input.date ?? today;
  const dayOnly = date < today && input.at === undefined;
  const at = input.at ?? (dayOnly ? atTime(date, DAY_ONLY_TIME).getTime() : now.getTime());
  return {
    date,
    at: uniqueInstant(events, at),
    mm: input.mm,
    minutes: Math.max(1, Math.round(input.minutes ?? minutesFor(input.mm, rateMmMin))),
    source: input.source ?? 'manual',
    ...(dayOnly ? { dayOnly: true } : {}),
  };
}

/** El instante de un riego lo identifica: si ya hay uno igual, se corre un milisegundo. */
function uniqueInstant(events: IrrigationEvent[], ms: number): string {
  const taken = new Set(events.map((e) => Date.parse(e.at)));
  while (taken.has(ms)) ms++;
  return new Date(ms).toISOString();
}
