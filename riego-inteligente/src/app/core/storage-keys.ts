/** Claves del almacenamiento local de la app (Capacitor Preferences), en el teléfono. */
export const STORAGE = {
  settings: 'settings',
  state: 'state',
  /** Balance de los días ya cerrados (30 días). */
  history: 'history',
  irrigations: 'irrigations',
  /** Riego en curso con el cronómetro (sigue aunque se cierre la app). También lo escribe el widget (WidgetTimer.java). */
  timer: 'timer',
  /** Riegos que se empezaron desde el widget y terminaron sin que se abriera la app: se anotan al abrirla. */
  timersDone: 'timersDone',
  rainOverrides: 'rainOverrides',
  /** Cortes y abonos del pasto. */
  care: 'care',
  /** Racha y logros. */
  progress: 'progress',
  /** Logros que el pasto ya celebró. */
  celebrated: 'celebrated',
  weatherCache: 'weatherCache',
  /** Lecturas de la estación DMC elegida y de la de respaldo. */
  dmcStore: 'dmcStore',
  dmcStoreBackup: 'dmcStoreBackup',
  sensorHistory: 'sensorHistory',
  tuyaToken: 'tuyaToken',
  updateCheck: 'updateCheck',
  /** Última entrega cuyas novedades se mostraron (changelog.ts). */
  newsSeen: 'newsSeen',
} as const;
