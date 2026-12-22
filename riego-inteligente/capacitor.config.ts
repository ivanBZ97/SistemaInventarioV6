/// <reference types="@capacitor/background-runner" />
/// <reference types="@capacitor/local-notifications" />
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cl.riego.inteligente',
  appName: 'Riego Inteligente',
  webDir: 'www',
  plugins: {
    // fetch nativo: evita bloqueos CORS al llamar a la API de INIA Agromet desde el WebView
    CapacitorHttp: { enabled: true },
    // Worker nativo (WorkManager) que ejecuta runner/background.ts (compilado a runners/background.js)
    BackgroundRunner: {
      label: 'cl.riego.inteligente.check',
      src: 'runners/background.js',
      event: 'refreshIrrigation',
      repeat: true,
      interval: 15,
      autoStart: true,
    },
    // Íconos claros en las barras del teléfono: al abrir, detrás está el cielo (después las ajusta system-bars.service.ts)
    SystemBars: { style: 'DARK' },
    LocalNotifications: {
      smallIcon: 'ic_stat_riego',
      iconColor: '#2f80ed',
    },
  },
};

export default config;
