// Copia de seguridad: todo lo que el usuario ha ido juntando (ajustes, balance, riegos, cuidados, sensor) en un archivo
// JSON, para volver a tenerlo si cambia o pierde el teléfono. Las claves de la estación y del sensor no van en el archivo:
// puede terminar en un correo o en la nube. Al restaurar se conservan las que ya tenga el teléfono. Funciones puras.
import { toISODate } from './dates';
import type { SensorSample } from './sensor-history';
import type { DayRecord, IrrigationEvent, ISODate, LawnCare, Settings, SoilSensorConfig, WaterState } from './models';
import type { Progress } from './progress';
import type { RainOverrides } from './water-balance';

/** Los datos del usuario, tal como los guarda la app. */
export interface UserData {
  settings: Settings;
  state: WaterState;
  history: DayRecord[];
  irrigations: IrrigationEvent[];
  rainOverrides: RainOverrides;
  care: LawnCare;
  progress: Progress;
}

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  /** Cuándo se hizo (ISO). */
  createdAt: string;
  data: Omit<UserData, 'settings'> & { settings: Partial<Settings>; sensorHistory: SensorSample[] };
}

const BACKUP_APP = 'riego-inteligente';
/** Sube si cambia el formato de forma que una versión anterior de la app no lo entienda. */
const BACKUP_VERSION = 1;

/** El archivo no sirve; el mensaje se le muestra al usuario. */
export class BackupError extends Error {}

export function backupFileName(now: Date): string {
  return `${BACKUP_APP}-${toISODate(now)}.json`;
}

// ───────────── Crear ─────────────

/** Ajustes sin las claves de los servicios (la calibración del sensor y la estación elegida sí van). */
function withoutKeys({ dmcAuth: _, agromet, soilSensor, ...settings }: Settings): Partial<Settings> {
  return {
    ...settings,
    ...(agromet ? { agromet: { ...agromet, apiKey: '' } } : {}),
    ...(soilSensor ? { soilSensor: { ...soilSensor, accessId: '', accessSecret: '', deviceId: '' } } : {}),
  };
}

export function createBackup({ settings, state, ...data }: UserData, sensorHistory: SensorSample[], now: Date): Backup {
  // Los avisos ya programados son de este teléfono.
  const { lastMorningScheduledFor: _, ...balance } = state;
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    createdAt: now.toISOString(),
    data: { ...data, settings: withoutKeys(settings), state: balance, sensorHistory },
  };
}

// ───────────── Leer ─────────────

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isDay = (v: unknown): v is ISODate => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isInstant = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** Los elementos de una lista que tienen lo mínimo para que la app los entienda. */
function listOf<T>(value: unknown, valid: (item: Json) => boolean): T[] {
  return Array.isArray(value) ? (value.filter((item) => isObject(item) && valid(item)) as T[]) : [];
}

/** Ajustes sin números inservibles (dejarían la app sin poder calcular): esos quedan con su valor por defecto. */
function validSettings(value: unknown): Partial<Settings> {
  const settings = isObject(value) ? { ...value } : {};
  for (const key of ['thresholdMm', 'sprinklerRateMmMin', 'latitude', 'longitude', 'lawnAreaM2', 'waterPriceM3']) {
    const positive = key !== 'latitude' && key !== 'longitude';
    if (key in settings && !(isNumber(settings[key]) && (!positive || settings[key] > 0))) delete settings[key];
  }
  if ('zones' in settings) settings['zones'] = listOf(settings['zones'], (z) => typeof z['name'] === 'string' && isNumber(z['areaM2']));
  const dog = settings['dog'];
  if ('dog' in settings && !(isObject(dog) && ['string', 'undefined'].includes(typeof dog['name']))) delete settings['dog'];
  return settings;
}

/** Racha y logros; las copias de versiones anteriores no los traen (se vuelven a deducir de los registros). */
function validProgress(value: unknown): Progress {
  const { from, dry, earned } = isObject(value) ? value : {};
  return {
    ...(isDay(from) ? { from } : {}),
    dry: Array.isArray(dry) ? dry.filter(isDay) : [],
    earned: isObject(earned) ? Object.fromEntries(Object.entries(earned).filter(([, day]) => isDay(day))) : {},
  };
}

/** Lee el archivo. Lanza `BackupError` si no es una copia de esta app o está dañada. */
export function parseBackup(text: string): Backup {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (!isObject(json) || json['app'] !== BACKUP_APP) throw new BackupError('Ese archivo no es una copia de Riego Inteligente.');
  if (!isNumber(json['version']) || json['version'] > BACKUP_VERSION) {
    throw new BackupError('Esa copia es de una versión más nueva de la app: actualízala primero.');
  }
  const data = json['data'];
  const state = isObject(data) ? data['state'] : null;
  if (!isObject(data) || !isObject(state) || !isNumber(state['deficitMm']) || !isDay(state['asOf']) || !isInstant(json['createdAt'])) {
    throw new BackupError('La copia está incompleta o dañada.');
  }
  const rain = isObject(data['rainOverrides']) ? data['rainOverrides'] : {};
  const care = isObject(data['care']) ? data['care'] : {};
  return {
    app: BACKUP_APP,
    version: json['version'],
    createdAt: json['createdAt'],
    data: {
      settings: validSettings(data['settings']),
      state: state as unknown as WaterState,
      history: listOf<DayRecord>(data['history'], (d) => isDay(d['date']) && isNumber(d['etcMm']) && isNumber(d['effectiveRainMm'])),
      irrigations: listOf<IrrigationEvent>(data['irrigations'], (e) => isDay(e['date']) && isInstant(e['at']) && isNumber(e['mm'])),
      rainOverrides: Object.fromEntries(Object.entries(rain).filter(([day, mm]) => isDay(day) && isNumber(mm))) as RainOverrides,
      care: Object.fromEntries(
        Object.entries(care).filter(([, task]) => isObject(task) && Array.isArray(task['done']) && task['done'].every(isDay)),
      ),
      progress: validProgress(data['progress']),
      sensorHistory: listOf<SensorSample>(data['sensorHistory'], (s) => isNumber(s['t'])),
    },
  };
}

// ───────────── Restaurar ─────────────

/** El sensor de la copia con las claves de este teléfono (vacías si no las tiene: hay que volver a escribirlas). */
function sensorWithKeys(saved: SoilSensorConfig, current: SoilSensorConfig | undefined): SoilSensorConfig {
  const { accessId = '', accessSecret = '', deviceId = '' } = current ?? {};
  return { ...saved, accessId, accessSecret, deviceId };
}

/** Lo que queda en la app al restaurar: todo lo de la copia, salvo las claves, que son las de este teléfono. */
export function restoredData({ data }: Backup, current: Settings, defaults: Settings): UserData {
  const { settings, state, history, irrigations, rainOverrides, care, progress } = data;
  const { dmcAuth, agromet, soilSensor } = current;
  return {
    settings: {
      ...defaults,
      ...settings,
      dmcAuth,
      // Sin su clave, la estación INIA no se puede consultar.
      agromet: settings.agromet && agromet?.apiKey ? { ...settings.agromet, apiKey: agromet.apiKey } : agromet,
      soilSensor: settings.soilSensor ? sensorWithKeys(settings.soilSensor, soilSensor) : soilSensor,
    },
    state,
    history,
    irrigations,
    rainOverrides,
    care,
    progress,
  };
}
