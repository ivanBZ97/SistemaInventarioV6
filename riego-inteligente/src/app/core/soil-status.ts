// El agua del suelo según el último cálculo del motor: déficit, humedad útil y umbral de riego. Funciones puras que
// comparten las pantallas.
import type { Snapshot } from './irrigation-engine.service';
import { humidityPct } from './irrigation-core';
import type { Evaluation } from './models';
import { baseThreshold, deficitCap, usefulWaterMm } from './soil-water';

/** Umbral de riego usado si aún no hay ajustes cargados. */
const DEFAULT_THRESHOLD_MM = 8;

/** Déficit actual (mm): el evaluado hoy o, sin clima, el último guardado. */
export function deficitOf(snap: Snapshot | null): number {
  return snap?.evaluation?.deficitMm ?? snap?.state.deficitMm ?? 0;
}

/** Umbral de hoy: el de Ajustes (fijo o automático), o el de siembra (2 mm) si hay Resiembra de todo el jardín. */
export function thresholdOf(snap: Snapshot | null): number {
  return snap?.evaluation?.thresholdMm ?? (snap ? baseThreshold(snap.settings) : DEFAULT_THRESHOLD_MM);
}

/** Umbral normal del jardín, sin el de siembra: con él se miden el color y el ánimo del pasto. */
export function normalThresholdOf(snap: Snapshot | null): number {
  return snap?.evaluation?.baseThresholdMm ?? (snap ? baseThreshold(snap.settings) : DEFAULT_THRESHOLD_MM);
}

/** Humedad útil (%) que corresponde a un déficit, según el suelo y las raíces de Ajustes. */
export function humidityOf(snap: Snapshot | null, deficitMm: number): number {
  return humidityPct(deficitMm, snap ? usefulWaterMm(snap.settings) : undefined);
}

/** Hasta dónde llega el control de "Ajustar humedad": suelo sin agua útil (o el déficit actual, si es mayor). */
export function adjustMax(snap: Snapshot | null): number {
  const dry = snap ? Math.min(usefulWaterMm(snap.settings), deficitCap(snap.settings)) : 15;
  return Math.ceil(Math.max(dry, deficitOf(snap)) * 2) / 2;
}

/** La evaluación con el pronóstico de lluvia de lo que queda de hoy (si la estación ya midió parte del día). */
export function evaluationNow(ev: Evaluation | null | undefined): Evaluation | null {
  if (!ev || ev.rainForecastLeftMm === null) return ev ?? null;
  return { ...ev, rainForecastMm: ev.rainForecastLeftMm, rainProbPct: ev.rainForecastLeftMm >= 1 ? ev.rainProbPct : 0 };
}
