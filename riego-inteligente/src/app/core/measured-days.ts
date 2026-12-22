// Lluvia y ET0 medidas por las estaciones, por día cerrado. La DMC solo entrega las últimas ~12 h: la app abierta un
// rato al día no alcanza a armar días completos, pero el worker sí (consulta todo el día). Él los junta aquí y la app
// los recoge al abrirse para corregir su balance.
import { addDays } from './dates';
import type { ISODate, Settings } from './models';
import { HISTORY_DAYS } from './water-balance';

export interface MeasuredDays {
  /** Estación elegida cuando se midieron: si se cambia, lo de la anterior ya no sirve. */
  source: string;
  rain: Record<ISODate, number>;
  et0: Record<ISODate, number>;
}

export function measuredSource(settings: Pick<Settings, 'dmc' | 'agromet'>): string {
  return settings.dmc?.code ?? settings.agromet?.stationId ?? '';
}

/** Lo ya medido por la misma fuente (nada, si se cambió de estación). */
export function measuredFor(saved: MeasuredDays | null | undefined, settings: Pick<Settings, 'dmc' | 'agromet'>): MeasuredDays {
  const source = measuredSource(settings);
  return saved?.source === source ? saved : { source, rain: {}, et0: {} };
}

/** Agrega lo medido ahora (manda sobre lo anterior del mismo día) y olvida lo de hace más de un mes. */
export function addMeasured(
  saved: MeasuredDays,
  rain: Iterable<[ISODate, number]>,
  et0: Iterable<[ISODate, number]>,
  today: ISODate,
): MeasuredDays {
  const from = addDays(today, -HISTORY_DAYS);
  const merge = (prev: Record<ISODate, number>, next: Iterable<[ISODate, number]>) =>
    Object.fromEntries(Object.entries({ ...prev, ...Object.fromEntries(next) }).filter(([date]) => date >= from && date < today));
  return { source: saved.source, rain: merge(saved.rain, rain), et0: merge(saved.et0, et0) };
}
