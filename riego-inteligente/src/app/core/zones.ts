// Zonas del pasto: las partes al sol y a la sombra, regadas a mano una tras otra, cada una con sus minutos. El balance
// sigue a la zona que más agua consume; las demás reciben la proporción que les corresponde. Funciones puras.
import type { Exposure, LawnZone, Settings } from './models';

/**
 * Consumo relativo del pasto según el sol directo que recibe (factor de microclima de WUCOLS; a la sombra el pasto
 * consume un 20–35 % menos).
 */
export const EXPOSURE_FACTOR: Record<Exposure, number> = { sun: 1, partial: 0.8, shade: 0.65 };

/** Cómo se llama una zona si no se le pone nombre. */
export const EXPOSURE_NAME: Record<Exposure, string> = { sun: 'Sol', partial: 'Media sombra', shade: 'Sombra' };

export const MIN_ZONES = 2;
/** El cronómetro reserva avisos para ocho partes (`MAX_PARTS`); con más de seis zonas ya no es cómodo. */
export const MAX_ZONES = 6;

type ZoneSettings = Pick<Settings, 'exposure' | 'zones'>;

/** Las zonas en uso; vacío si el pasto se riega todo por igual. */
export function zonesOf(settings: ZoneSettings): LawnZone[] {
  const zones = (settings.zones ?? []).filter((z) => z.areaM2 > 0 && z.exposure in EXPOSURE_FACTOR).slice(0, MAX_ZONES);
  return zones.length >= MIN_ZONES ? zones : [];
}

/** Factor de consumo con que se lleva el balance: el del pasto o, con zonas, el de la que más consume. */
export function exposureFactor(settings: ZoneSettings): number {
  const zones = zonesOf(settings);
  if (zones.length) return Math.max(...zones.map((z) => EXPOSURE_FACTOR[z.exposure]));
  return EXPOSURE_FACTOR[settings.exposure ?? 'sun'] ?? 1;
}

/** Agua de cada zona respecto de regar todo el pasto como la que más consume (suman 1 si no hay diferencias). */
function waterShares(settings: ZoneSettings): { name: string; share: number }[] {
  const zones = zonesOf(settings);
  const area = zones.reduce((sum, z) => sum + z.areaM2, 0);
  const top = exposureFactor(settings);
  return zones.map((z) => ({
    name: z.name.trim() || EXPOSURE_NAME[z.exposure],
    share: ((z.areaM2 / area) * EXPOSURE_FACTOR[z.exposure]) / top,
  }));
}

/** Parte del agua que se usa al regar por zonas (1: sin zonas). */
function waterFactor(settings: ZoneSettings): number {
  const shares = waterShares(settings);
  return shares.length ? shares.reduce((sum, z) => sum + z.share, 0) : 1;
}

/** Tasa (mm/min) para pasar entre minutos y agua: con zonas a la sombra, el mismo caudal repone el déficit antes. */
export function wateringRate(settings: ZoneSettings & Pick<Settings, 'sprinklerRateMmMin'>): number {
  return settings.sprinklerRateMmMin / waterFactor(settings);
}

/** Superficie (m²) para pasar de mm a litros: la del pasto, descontando el agua que se ahorra a la sombra. */
export function wateringArea(settings: ZoneSettings & Pick<Settings, 'lawnAreaM2'>): number | undefined {
  return settings.lawnAreaM2 && settings.lawnAreaM2 * waterFactor(settings);
}

export interface ZoneShare {
  name: string;
  /** Parte del tiempo de riego que le toca (suman 1). */
  share: number;
}

export function zoneShares(settings: ZoneSettings): ZoneShare[] {
  const total = waterFactor(settings);
  return waterShares(settings).map(({ name, share }) => ({ name, share: share / total }));
}

/** "Sol 8 min · Sombra 4 min"; null sin zonas. */
export function zoneText(settings: ZoneSettings, minutes: number): string | null {
  const shares = zoneShares(settings);
  return shares.length ? shares.map((z) => `${z.name} ${Math.max(1, Math.round(z.share * minutes))} min`).join(' · ') : null;
}
