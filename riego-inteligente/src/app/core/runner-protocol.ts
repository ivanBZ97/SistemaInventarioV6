// Contrato entre la app y el worker en segundo plano (runner/background.ts): nombres de eventos, claves de su
// almacén propio (CapacitorKV, distinto del de la app) y forma de los datos que se intercambian.
import type { MeasuredDays } from './measured-days';
import type { SensorSample } from './sensor-history';
import type { DayRecord, IrrigationEvent, ISODate, LawnCare, Settings, WaterState } from './models';
import type { RainOverrides } from './water-balance';

/** Etiqueta del worker: debe coincidir con `BackgroundRunner.label` en capacitor.config.ts. */
export const RUNNER_LABEL = 'cl.riego.inteligente.check';

export const RUNNER_EVENT = {
  /** Lo dispara Android (~cada 15 min): baja el clima y reprograma los avisos. */
  refresh: 'refreshIrrigation',
  /** La app entrega su estado y ajustes. */
  syncState: 'syncState',
  /** La app pregunta cómo le fue a la última ejecución. */
  getStatus: 'getStatus',
  /** La app recoge las lecturas del sensor que hizo el worker. */
  getSensorHistory: 'getSensorHistory',
  /** La app recoge los días medidos por la estación que juntó el worker. */
  getMeasured: 'getMeasured',
} as const;

/** Claves del almacén del worker. */
export const RUNNER_KV = {
  snapshot: 'snapshot',
  status: 'status',
  dmcStore: 'dmcStore',
  dmcStoreBackup: 'dmcStoreBackup',
  sensorReading: 'sensorReading',
  sensorHistory: 'sensorHistory',
  tuyaToken: 'tuyaToken',
  /** Pronóstico de los modelos (se pide cada 3 h) y para qué lugar es. */
  forecast: 'forecast',
  /** Escenarios de lluvia de los ensambles (se piden cada 3 h). */
  ensemble: 'ensemble',
  /** Lluvia y ET0 medidas por la estación, por día. */
  measured: 'measured',
  /** Último día con el aviso de la mañana ya programado por el worker. */
  morningUntil: 'morningUntil',
  /** Avisos por programar: Android los toma apenas cambia esta clave (alerts/RiegoAlerts.java la lee con este nombre). */
  alerts: 'alerts',
  /** Lo que muestra el widget de la pantalla de inicio (lo lee widget/WidgetFrames.java con esta misma clave). */
  widget: 'widget',
  /** Riegos del cronómetro que la app aún no anota (WateringTimer[]): los deja widget/WidgetTimer.java. */
  timers: 'timers',
} as const;

/** Lo que la app le entrega al worker para evaluar con la app cerrada. */
export interface RunnerSnapshot {
  settings: Settings;
  state: WaterState;
  rainOverrides?: RainOverrides;
  history?: DayRecord[];
  /** Los riegos de los últimos 30 días. */
  irrigations?: IrrigationEvent[];
  /** Cortes y abonos: se recuerdan en el aviso de la mañana. */
  care?: LawnCare;
}

export interface RunnerMeasured {
  measured: MeasuredDays | null;
}

export interface RunnerSensorHistory {
  samples: SensorSample[];
}

/** Avisos que el worker deja por programar: los toma RiegoAlerts.java (mismos nombres de campos). */
export interface RunnerAlerts {
  /** Instante del cálculo (ms). */
  at: number;
  /** Avisos que se quitan. */
  cancel: number[];
  notifications: {
    id: number;
    title: string;
    body: string;
    channelId: string;
    /** Hora del aviso (ms). */
    at: number;
    actionTypeId: string | null;
    extra: AlertExtra;
  }[];
}

/** Lo que acompaña al aviso: "Ya regué" anota esa agua en ese día, aunque se toque después. */
export interface AlertExtra {
  date: ISODate;
  mm?: number;
}
