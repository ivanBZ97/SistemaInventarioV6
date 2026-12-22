import { Injectable, computed, inject, signal } from '@angular/core';
import { IrrigationEngineService } from '../../core/irrigation-engine.service';
import { NotificationService } from '../../core/notification.service';
import { BackgroundService } from '../../core/background.service';
import { MORNING } from '../../core/alerts';
import { DEFAULT_SETTINGS, THRESHOLD_MAX_MM, THRESHOLD_MIN_MM, clamp, minutesFor } from '../../core/irrigation-core';
import { pad2 } from '../../core/format';
import { DEFAULT_COAT, dogOf } from '../../core/dog';
import { calibrationPoints } from '../../core/soil-sensor';
import { DEFAULT_STAGE, type ThresholdSettings, baseThreshold } from '../../core/soil-water';
import type {
  AgrometConfig,
  DmcAuth,
  DmcConfig,
  DogCoat,
  DogSettings,
  Exposure,
  LawnStage,
  LawnZone,
  Settings,
  SoilInfo,
  SoilSensorConfig,
  TuyaRegion,
} from '../../core/models';
import { EXPOSURE_NAME, wateringRate, zoneText } from '../../core/zones';
import { SnackbarService } from '../../ui/snackbar.service';

const DEFAULT_MORNING_TIME = `${pad2(MORNING.hour)}:${pad2(MORNING.minute)}`;

/**
 * Borrador de los ajustes mientras se editan. Las secciones de la pantalla leen y escriben aquí; nada se aplica
 * hasta "Guardar cambios" (`save`), salvo el sensor de suelo, cuya calibración se guarda al marcarla (`saveSensor`).
 * Vive lo que vive la pantalla de Ajustes (se provee en SettingsPage).
 */
@Injectable()
export class SettingsForm {
  private engine = inject(IrrigationEngineService);
  private notifications = inject(NotificationService);
  private background = inject(BackgroundService);
  private snackbar = inject(SnackbarService);

  // ───────────── Riego ─────────────
  /** Umbral manual (se usa mientras el automático esté apagado). */
  readonly threshold = signal(DEFAULT_SETTINGS.thresholdMm);
  /** Umbral automático: según el suelo, las raíces y el consumo del día. */
  readonly thresholdAuto = signal(false);
  readonly soil = signal<SoilInfo | undefined>(undefined);
  readonly lawnStage = signal<LawnStage>(DEFAULT_STAGE);
  /** Sol directo sobre el pasto (a la sombra consume menos). */
  readonly exposure = signal<Exposure>('sun');
  /** Zonas del pasto con distinto sol; vacío: todo se riega por igual. */
  readonly zones = signal<LawnZone[]>([]);
  /** Ajustes del umbral tal como están en pantalla. */
  readonly thresholdSettings = computed<ThresholdSettings>(() => ({
    thresholdMm: this.threshold(),
    thresholdAuto: this.thresholdAuto(),
    soil: this.soil(),
    lawnStage: this.lawnStage(),
  }));
  /** Umbral que rige con lo que está en pantalla (el automático, sin la corrección por el consumo de cada día). */
  readonly effectiveThreshold = computed(() => baseThreshold(this.thresholdSettings()));
  /** Tasa del aspersor (mm/min); NaN mientras el campo está vacío. */
  readonly rate = signal(DEFAULT_SETTINGS.sprinklerRateMmMin);
  readonly area = signal<number | null>(null);
  /** Lo que define cuánta agua lleva cada zona, tal como está en pantalla. */
  private readonly watering = computed(() => ({ exposure: this.exposure(), zones: this.zones(), sprinklerRateMmMin: this.rate() }));

  /** Los minutos de cada zona en un riego normal: "Sol 8 min · Sombra 4 min". */
  readonly zoneMinutes = computed(() => zoneText(this.watering(), this.minutesFor(this.effectiveThreshold())));
  /** Minutos que reponen `mm` con lo que está en pantalla (o con otra tasa). */
  minutesFor(mm: number, sprinklerRateMmMin = this.rate()): number {
    return minutesFor(mm, wateringRate({ ...this.watering(), sprinklerRateMmMin }));
  }
  /** Precio del agua ($ por m³), para ver cuánto cuesta cada mes. */
  readonly waterPrice = signal<number | null>(null);

  // ───────────── Ubicación ─────────────
  readonly lat = signal(DEFAULT_SETTINGS.latitude);
  readonly lon = signal(DEFAULT_SETTINGS.longitude);
  readonly placeName = signal<string | undefined>(undefined);
  /** Altura del lugar según el pronóstico (m); null si aún no se conoce (ubicación recién cambiada). */
  readonly elevation = signal<number | null>(null);
  /** Actualizar la ubicación sola si el teléfono se mueve más de 10 km. */
  readonly autoLocation = signal(false);

  // ───────────── Estaciones ─────────────
  readonly dmc = signal<DmcConfig | undefined>(undefined);
  readonly dmcUser = signal('');
  readonly dmcToken = signal('');
  /** Credenciales de la DMC escritas en pantalla (aunque aún no se hayan guardado). */
  readonly dmcAuth = computed<DmcAuth | undefined>(() => {
    const user = this.dmcUser().trim();
    const token = this.dmcToken().trim();
    return user && token ? { user, token } : undefined;
  });
  readonly agromet = signal<AgrometConfig | undefined>(undefined);
  readonly agrometKey = signal('');

  // ───────────── Sensor de suelo ─────────────
  readonly tuyaRegion = signal<TuyaRegion>('us');
  readonly tuyaId = signal('');
  readonly tuyaSecret = signal('');
  readonly tuyaDevice = signal('');
  readonly wetPct = signal<number | undefined>(undefined);
  readonly dryPct = signal<number | undefined>(undefined);
  readonly sensorOn = signal(false);
  /** El sensor solo se usa como termómetro (la humedad no sirve): no se calibra ni entra en el balance. */
  readonly tempOnly = signal(false);
  /** Puntos de calibración en uso (con uno solo marcado, el otro es provisional); null si falta calibrar. */
  readonly calibration = computed(() => calibrationPoints({ wetPct: this.wetPct(), dryPct: this.dryPct() }));
  /** Sensor tal como está escrito en pantalla; undefined mientras falte alguna de sus tres claves. */
  readonly sensor = computed<SoilSensorConfig | undefined>(() => {
    const accessId = this.tuyaId().trim();
    const accessSecret = this.tuyaSecret().trim();
    const deviceId = this.tuyaDevice().trim();
    if (!accessId || !accessSecret || !deviceId) return undefined;
    return {
      region: this.tuyaRegion(),
      accessId,
      accessSecret,
      deviceId,
      wetPct: this.wetPct(),
      dryPct: this.dryPct(),
      enabled: this.sensorOn() && this.calibration() !== null && !this.tempOnly(),
      // Solo se guarda cuando está activo: los ajustes de quien no lo usa quedan como antes.
      ...(this.tempOnly() ? { tempOnly: true } : {}),
    };
  });

  // ───────────── Notificaciones ─────────────
  readonly morningTime = signal(DEFAULT_MORNING_TIME);
  readonly quietOk = signal(false);
  /** Preguntar a las 20:30 si se regó, cuando tocaba y no se anotó nada. */
  readonly logReminder = signal(true);
  readonly weatherAlerts = signal(true);

  // ───────────── Widget ─────────────
  /** Cómo te llama el pasto en el widget ("Tic tac, Camila."). */
  readonly userName = signal('');

  // ───────────── Perrito ─────────────
  readonly dogOn = signal(true);
  readonly dogName = signal('');
  readonly dogCoat = signal<DogCoat>(DEFAULT_COAT);

  /** Ajustes en uso (los últimos guardados). */
  get saved(): Settings {
    return this.engine.snapshot()?.settings ?? DEFAULT_SETTINGS;
  }

  /** Carga en el borrador los ajustes guardados (al abrir la pantalla o al restaurar una copia). */
  async load(): Promise<void> {
    const { settings: s, elevationM } = await this.engine.ready();
    this.threshold.set(s.thresholdMm);
    this.thresholdAuto.set(!!s.thresholdAuto);
    this.soil.set(s.soil);
    this.lawnStage.set(s.lawnStage ?? DEFAULT_STAGE);
    this.exposure.set(s.exposure ?? 'sun');
    this.zones.set(s.zones ?? []);
    this.rate.set(s.sprinklerRateMmMin);
    this.area.set(s.lawnAreaM2 ?? null);
    this.waterPrice.set(s.waterPriceM3 ?? null);
    this.lat.set(s.latitude);
    this.lon.set(s.longitude);
    this.placeName.set(s.placeName);
    this.elevation.set(elevationM !== null ? Math.round(elevationM) : null);
    this.autoLocation.set(s.useGps);
    this.dmc.set(s.dmc);
    this.dmcUser.set(s.dmcAuth?.user ?? '');
    this.dmcToken.set(s.dmcAuth?.token ?? '');
    this.agromet.set(s.agromet);
    this.agrometKey.set(s.agromet?.apiKey ?? '');
    const sensor = s.soilSensor;
    this.tuyaRegion.set(sensor?.region ?? 'us');
    this.tuyaId.set(sensor?.accessId ?? '');
    this.tuyaSecret.set(sensor?.accessSecret ?? '');
    this.tuyaDevice.set(sensor?.deviceId ?? '');
    this.wetPct.set(sensor?.wetPct);
    this.dryPct.set(sensor?.dryPct);
    this.sensorOn.set(!!sensor?.enabled);
    this.tempOnly.set(!!sensor?.tempOnly);
    this.morningTime.set(s.morningTime ?? DEFAULT_MORNING_TIME);
    this.quietOk.set(!!s.quietOkAlerts);
    this.logReminder.set(s.logReminder !== false);
    this.weatherAlerts.set(s.weatherAlerts !== false);
    this.userName.set(s.userName ?? '');
    this.dogOn.set(!s.dog?.hidden);
    const dog = dogOf({ dog: { ...s.dog, hidden: false } });
    this.dogName.set(dog?.name ?? '');
    this.dogCoat.set(dog?.coat ?? DEFAULT_COAT);
  }

  /** Fija la ubicación del jardín (GPS o búsqueda). La altura se vuelve a conocer con el próximo pronóstico. */
  setLocation(latitude: number, longitude: number, placeName: string | undefined, auto: boolean): void {
    this.lat.set(latitude);
    this.lon.set(longitude);
    this.placeName.set(placeName);
    this.autoLocation.set(auto);
    this.elevation.set(null);
  }

  /** "Guardar cambios": valida, guarda todo el borrador y reprograma los avisos. */
  async save(): Promise<void> {
    const rate = this.rate();
    if (!(rate > 0)) return this.snackbar.show('La tasa del aspersor debe ser mayor que 0');
    if (!Number.isFinite(this.lat()) || !Number.isFinite(this.lon())) return this.snackbar.show('Revisa la latitud y la longitud');
    const zones = this.zones();
    if (zones.some((z) => !(z.areaM2 > 0))) return this.snackbar.show('Indica cuántos m² tiene cada zona del pasto');
    const area = this.area();
    const waterPrice = this.waterPrice();
    const agromet = this.agromet();
    await this.apply({
      thresholdMm: clamp(this.threshold(), THRESHOLD_MIN_MM, THRESHOLD_MAX_MM),
      // Lo nuevo solo se guarda si se usa: los ajustes de quien no lo toca quedan como antes.
      thresholdAuto: this.thresholdAuto() || undefined,
      soil: this.soil(),
      lawnStage: this.lawnStage() === DEFAULT_STAGE ? undefined : this.lawnStage(),
      exposure: this.exposure() === 'sun' ? undefined : this.exposure(),
      zones: zones.length ? zones.map((z) => ({ ...z, name: z.name.trim() || EXPOSURE_NAME[z.exposure] })) : undefined,
      sprinklerRateMmMin: rate,
      lawnAreaM2: area !== null && area > 0 ? clamp(area, 1, 100_000) : undefined,
      waterPriceM3: waterPrice !== null && waterPrice > 0 ? clamp(waterPrice, 1, 100_000) : undefined,
      latitude: clamp(this.lat(), -90, 90),
      longitude: clamp(this.lon(), -180, 180),
      placeName: this.placeName(),
      useGps: this.autoLocation(),
      locationSet: true,
      dmc: this.dmc(),
      dmcAuth: this.dmcAuth(),
      agromet: agromet ? { ...agromet, apiKey: this.agrometKey().trim() || agromet.apiKey } : undefined,
      soilSensor: this.sensor(),
      morningTime: this.morningTime(),
      quietOkAlerts: this.quietOk(),
      logReminder: this.logReminder() ? undefined : false,
      weatherAlerts: this.weatherAlerts() ? undefined : false,
      userName: this.userName().trim() || undefined,
      dog: this.dog(),
    });
    this.snackbar.show('Ajustes guardados');
  }

  /**
   * Guarda solo el sensor (claves, calibración y si se usa), sin tocar el resto del borrador: es fácil olvidar
   * "Guardar cambios" después de calibrar y perder el punto recién marcado.
   */
  saveSensor(): Promise<void> {
    return this.apply({ soilSensor: this.sensor() });
  }

  /** Solo lo que cambia respecto del perrito de siempre: bulldog francés y sin nombre. */
  private dog(): DogSettings | undefined {
    const [name, coat] = [this.dogName().trim(), this.dogCoat()];
    const dog: DogSettings = {
      ...(this.dogOn() ? {} : { hidden: true }),
      ...(name ? { name } : {}),
      ...(coat === DEFAULT_COAT ? {} : { coat }),
    };
    return Object.keys(dog).length ? dog : undefined;
  }

  private async apply(settings: Partial<Settings>): Promise<void> {
    await this.engine.saveSettings(settings);
    await this.notifications.reschedule();
    await this.background.sync();
  }
}
