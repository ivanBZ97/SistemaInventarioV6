import { ChangeDetectionStrategy, Component, type OnDestroy, type OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AlertController,
  IonButton,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonToggle,
  IonToolbar,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  partlySunnyOutline,
  checkmarkOutline,
  chevronForwardOutline,
  cloudOfflineOutline,
  createOutline,
  cutOutline,
  downloadOutline,
  flowerOutline,
  leafOutline,
  location,
  optionsOutline,
  play,
  rainy,
  rainyOutline,
  settingsOutline,
  sunnyOutline,
  thermometerOutline,
  timeOutline,
  trendingUpOutline,
  water,
  waterOutline,
} from 'ionicons/icons';
import type { ISODate } from '../../core/dates';
import { fmt } from '../../core/format';
import { IrrigationEngineService } from '../../core/irrigation-engine.service';
import { CARE_KINDS, careView } from '../../core/lawn-care';
import { lawnMessages } from '../../core/lawn-mood';
import { lawnWeatherView } from '../../core/lawn-weather';
import { LocationService } from '../../core/location.service';
import type { CareKind, OverseedArea } from '../../core/models';
import { dogOf } from '../../core/dog';
import { flowersFor, progressView } from '../../core/progress';
import { deficitOf, humidityOf, normalThresholdOf, thresholdOf } from '../../core/soil-status';
import { APK_URL } from '../../core/update';
import { UpdateService } from '../../core/update.service';
import { wateringRate } from '../../core/zones';
import { AchievementsService } from '../../ui/achievements.service';
import { BalanceChangesService } from '../../ui/balance-changes.service';
import { CareSheetComponent } from '../../ui/care-sheet/care-sheet.component';
import { GardenService } from '../../ui/garden.service';
import { GluePipe } from '../../ui/glue.pipe';
import { windOutline } from '../../ui/icons';
import { InViewDirective } from '../../ui/in-view.directive';
import { inputChecked } from '../../ui/ion-events';
import { IrrigateSheetComponent } from '../../ui/irrigate-sheet/irrigate-sheet.component';
import { LawnHeroComponent } from '../../ui/lawn-hero/lawn-hero.component';
import { SkyBackdropComponent } from '../../ui/sky-backdrop/sky-backdrop.component';
import { SnackbarService } from '../../ui/snackbar.service';
import { SoilTankComponent } from '../../ui/soil-tank/soil-tank.component';
import { WateringBarComponent } from '../../ui/watering-bar/watering-bar.component';
import { WateringService } from '../../ui/watering-bar/watering.service';
import { AdjustSheetComponent } from './adjust-sheet/adjust-sheet.component';
import { BalanceCardComponent } from './cards/balance-card.component';
import { ForecastCardComponent } from './cards/forecast-card.component';
import { RainCardComponent } from './cards/rain-card.component';
import { StreakCardComponent } from './cards/streak-card.component';
import { WeatherCardComponent } from './cards/weather-card.component';
import {
  dataSources,
  deficitWhileWatering,
  headline,
  humidityNote,
  liveRainView,
  longDate,
  monthFigures,
  overseedText,
  placeLabel,
  sensorTag,
  todayTiles,
  tomorrowView,
  wateringHeadline,
} from './dashboard.view';

/**
 * Con la app abierta: lluvia de la estación cada 10 min. Publica con ~25–30 min de atraso y cada consulta pesa
 * ~0,5 MB (12 h de lecturas), así que consultar más seguido gasta datos sin ganar mucho.
 */
const LIVE_REFRESH_MS = 10 * 60_000;

/**
 * Pantalla principal: la respuesta de hoy sobre el jardín (con el agua que le queda al suelo) y, abajo, la lluvia medida,
 * los próximos días, los cuidados y el balance de la semana.
 * Los textos y cifras salen de funciones puras (dashboard.view.ts); aquí solo hay estado de la pantalla y acciones.
 */
@Component({
  selector: 'app-dashboard',
  imports: [
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButton,
    IonIcon,
    IonContent,
    IonFooter,
    IonToggle,
    IonRefresher,
    IonRefresherContent,
    AdjustSheetComponent,
    BalanceCardComponent,
    CareSheetComponent,
    ForecastCardComponent,
    GluePipe,
    InViewDirective,
    IrrigateSheetComponent,
    LawnHeroComponent,
    RainCardComponent,
    SkyBackdropComponent,
    SoilTankComponent,
    StreakCardComponent,
    WateringBarComponent,
    WeatherCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.page.html',
  styleUrls: ['../../ui/list.scss', './dashboard.page.scss'],
  // El paisaje toma sus colores de estas clases (ui/landscape): cambian con la hora y el clima.
  host: { '[class]': 'garden.skyClasses()' },
})
export class DashboardPage implements OnInit, OnDestroy {
  private engine = inject(IrrigationEngineService);
  private achievements = inject(AchievementsService);
  private changes = inject(BalanceChangesService);
  private location = inject(LocationService);
  private alerts = inject(AlertController);
  private snackbar = inject(SnackbarService);
  private router = inject(Router);

  /** El cielo, el clima y el reloj de la pantalla. */
  readonly garden = inject(GardenService);
  readonly updates = inject(UpdateService);
  /** Riego en curso con el cronómetro. */
  readonly watering = inject(WateringService);
  readonly snap = this.engine.snapshot;
  readonly hero = viewChild(LawnHeroComponent);
  private readonly content = viewChild(IonContent);
  readonly apkUrl = APK_URL;
  readonly round = Math.round;

  private readonly now = this.garden.now;
  private liveTimer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    addIcons({
      partlySunnyOutline,
      checkmarkOutline,
      chevronForwardOutline,
      cloudOfflineOutline,
      createOutline,
      cutOutline,
      downloadOutline,
      flowerOutline,
      leafOutline,
      location,
      optionsOutline,
      play,
      rainy,
      rainyOutline,
      settingsOutline,
      sunnyOutline,
      thermometerOutline,
      timeOutline,
      trendingUpOutline,
      water,
      waterOutline,
      windOutline,
    });
  }

  // ───────────── La respuesta del día ─────────────
  readonly placeLabel = computed(() => placeLabel(this.snap()));
  readonly answer = computed(() => {
    const timer = this.watering.timer();
    return timer ? wateringHeadline(timer, this.now()) : headline(this.snap());
  });
  readonly canSnooze = computed(() => {
    const s = this.snap();
    return s?.evaluation?.status === 'irrigate' && s.state.snoozedDate !== s.today && !this.watering.timer();
  });
  /** Al bajar, la barra de arriba muestra la respuesta en pocas palabras y el jardín descansa. */
  readonly answerVisible = signal(true);
  readonly gardenVisible = signal(true);

  // ───────────── El jardín ─────────────
  /** Déficit de ahora: mientras se riega, baja. */
  private readonly deficit = computed(() => {
    const s = this.snap();
    return deficitWhileWatering(deficitOf(s), this.watering.timer(), this.now(), s ? wateringRate(s.settings) : 0);
  });
  readonly humidity = computed(() => humidityOf(this.snap(), this.deficit()));
  readonly humidityNote = computed(() => humidityNote(this.snap()));
  /** Humedad a la que toca regar. */
  readonly thresholdPct = computed(() => humidityOf(this.snap(), thresholdOf(this.snap())));
  readonly mood = computed(() => this.garden.moodAt(this.deficit()));
  readonly messages = computed(() => {
    const news = this.achievements.news();
    return [...(news ? [news] : []), ...lawnMessages(this.mood(), this.garden.scene(), this.garden.evaluation())];
  });
  readonly streak = computed(() => {
    const s = this.snap();
    return s && progressView(s.progress, { ...s, thresholdMm: normalThresholdOf(s) });
  });
  /** Las flores de la racha. */
  readonly dog = computed(() => {
    const snap = this.snap();
    return snap && dogOf(snap.settings);
  });
  readonly flowers = computed(() => flowersFor(this.streak()?.days ?? 0));

  // ───────────── Tarjetas ─────────────
  readonly live = computed(() => liveRainView(this.snap(), this.now()));
  readonly lawnWeather = computed(() => {
    const s = this.snap();
    return s && lawnWeatherView(s.weather, s.today, this.now());
  });
  readonly tiles = computed(() => todayTiles(this.snap()?.evaluation));
  readonly tomorrow = computed(() => tomorrowView(this.snap()?.evaluation));
  readonly sensorTag = computed(() => sensorTag(this.snap(), this.now()));
  readonly sources = computed(() => dataSources(this.snap()));
  readonly month = computed(() => monthFigures(this.snap()?.month));

  // ───────────── Corte, abono y resiembra ─────────────
  readonly care = computed(() => {
    const snap = this.snap();
    return snap ? CARE_KINDS.map((kind) => careView(kind, snap.care, snap.today, snap.overseedDaysLeft > 0)) : [];
  });
  readonly careIcon: Record<CareKind, string> = { mow: 'cut-outline', feed: 'leaf-outline' };
  readonly overseedOn = computed(() => (this.snap()?.overseedDaysLeft ?? 0) > 0);
  readonly overseedArea = computed<OverseedArea>(() => this.snap()?.state.overseedArea ?? 'patches');
  readonly overseedText = computed(() => overseedText(this.snap()?.overseedDaysLeft ?? 0, this.overseedArea()));
  readonly seedAreas: { id: OverseedArea; label: string }[] = [
    { id: 'full', label: 'Todo el jardín' },
    { id: 'patches', label: 'Por sectores' },
  ];

  // ───────────── Ciclo de vida ─────────────

  async ngOnInit(): Promise<void> {
    this.liveTimer = setInterval(() => void this.liveRefresh(), LIVE_REFRESH_MS);
    const snap = await this.engine.ready();
    if (!snap.settings.locationSet) await this.askLocation();
  }

  ngOnDestroy(): void {
    clearInterval(this.liveTimer);
  }

  /** Lluvia nueva de la estación: si cambia la decisión, se reprograman los avisos. */
  private async liveRefresh(): Promise<void> {
    if (document.visibilityState !== 'visible') return;
    try {
      const before = this.snap()?.evaluation;
      const after = (await this.engine.refresh()).evaluation;
      this.garden.tick();
      if (before?.status !== after?.status || before?.rainMeasuredMm !== after?.rainMeasuredMm) await this.changes.sync();
    } catch (e) {
      console.warn('No se pudo refrescar la lluvia de la estación', e);
    }
  }

  /** Deslizar para actualizar: vuelve a pedir el pronóstico, la estación y el sensor. */
  async refresh(ev?: Event): Promise<void> {
    try {
      await this.engine.refresh(true);
      await this.changes.sync();
    } finally {
      this.garden.tick();
      void (ev?.target as HTMLIonRefresherElement | undefined)?.complete();
    }
  }

  toTop(): void {
    void this.content()?.scrollToTop(400);
  }

  /** Hoy no se puede regar: se silencia el aviso de hoy y se recalcula para mañana. */
  async snooze(): Promise<void> {
    await this.engine.snoozeToday();
    await this.changes.done('Riego pospuesto para mañana');
  }

  // ───────────── Correcciones manuales ─────────────

  /** Corrige la lluvia de un día pasado con lo realmente medido (INIA, pluviómetro). */
  async correctRain(date: ISODate): Promise<void> {
    const corrected = this.snap()?.rainOverrides[date];
    const alert = await this.alerts.create({
      header: 'Corregir lluvia',
      subHeader: longDate(date),
      message: 'Ingresa los milímetros que realmente cayeron, por ejemplo los de agrometeorologia.cl o tu pluviómetro.',
      inputs: [{ name: 'mm', type: 'number', min: 0, max: 200, placeholder: 'mm de lluvia', value: corrected ?? '' }],
      buttons: [
        ...(corrected === undefined ? [] : [{ text: 'Quitar corrección', role: 'destructive' }]),
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Guardar', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values?: { mm?: string | number } }>();
    if (role === 'destructive') {
      await this.engine.correctRain(date, null);
      return this.changes.done('Corrección quitada: vuelve a contar la lluvia medida o pronosticada.');
    }
    if (role !== 'confirm') return;
    const mm = parseFloat(String(data?.values?.mm ?? '').replace(',', '.'));
    if (!Number.isFinite(mm) || mm < 0) return this.snackbar.show('Ingresa los milímetros como un número (0 o más).');
    await this.engine.correctRain(date, mm);
    await this.changes.done(`Lluvia corregida a ${fmt(mm)} mm. Balance recalculado.`);
  }

  // ───────────── Modo Resiembra ─────────────

  async toggleOverseed(ev: Event): Promise<void> {
    if (!inputChecked(ev)) {
      await this.engine.setOverseed(false);
      return this.changes.done('Modo Resiembra desactivado');
    }
    const area = await this.askSeedArea();
    if (!area) {
      (ev.target as HTMLIonToggleElement).checked = false;
      return;
    }
    await this.engine.setOverseed(true, area);
    await this.changes.done(area === 'full' ? 'Resiembra de todo el jardín por 10 días' : 'Resiembra por sectores por 10 días');
  }

  /** Dónde se sembró: cambia cómo se riega mientras dura el modo Resiembra. */
  private async askSeedArea(): Promise<OverseedArea | null> {
    const alert = await this.alerts.create({
      header: 'Modo Resiembra',
      message:
        '¿Dónde sembraste? Todo el jardín: riego corto cada mañana para todo el pasto, y otro a las 13:00 si hace calor. ' +
        'Por sectores: el pasto se riega normal y tú rocías lo sembrado.',
      inputs: [
        { type: 'radio', label: 'Todo el jardín', value: 'full' },
        { type: 'radio', label: 'Por sectores (parches)', value: 'patches', checked: true },
      ],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Activar', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values?: OverseedArea }>();
    return role === 'confirm' ? (data?.values ?? 'patches') : null;
  }

  async setOverseedArea(area: OverseedArea): Promise<void> {
    if (area === this.overseedArea()) return;
    await this.engine.setOverseedArea(area);
    await this.changes.done(area === 'full' ? 'Resiembra: todo el jardín' : 'Resiembra: por sectores');
  }

  // ───────────── Ubicación (primer arranque) ─────────────

  /** Sin esto el clima sería el de Santiago (coordenadas por defecto). */
  private async askLocation(): Promise<void> {
    const alert = await this.alerts.create({
      header: '¿Dónde está tu jardín?',
      message:
        'El riego se calcula con el clima de tu ubicación. Por ahora se usa Santiago de Chile. Solo se usa una ubicación aproximada (~1 km).',
      backdropDismiss: false,
      buttons: [
        { text: 'Mantener Santiago', role: 'keep' },
        { text: 'Buscar ciudad', role: 'search' },
        { text: 'Usar ubicación', role: 'gps' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role === 'search') await this.router.navigateByUrl('/settings');
    else if (role === 'gps') await this.useGps();
    else await this.engine.saveSettings({ locationSet: true });
  }

  private async useGps(): Promise<void> {
    const fix = await this.location.detect();
    if (!fix) return this.snackbar.show('No se pudo obtener la ubicación. Búscala por ciudad en Ajustes.');
    await this.engine.saveSettings({
      latitude: fix.latitude,
      longitude: fix.longitude,
      placeName: fix.placeName ?? undefined,
      useGps: true,
      locationSet: true,
    });
    await this.changes.sync();
  }
}
