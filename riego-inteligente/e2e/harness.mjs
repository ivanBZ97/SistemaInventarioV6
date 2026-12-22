// Navegador y servidor para las pruebas de extremo a extremo: la app compilada (www/) en un Chromium real, con el
// reloj fijo, datos sembrados y la red simulada. Cada archivo de pruebas corre en su propio proceso, en paralelo.
import assert from 'node:assert/strict';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { ENSEMBLE, NOW, mockNetwork, seed } from './fixtures.mjs';

const ROOT = fileURLToPath(new URL('../www', import.meta.url));
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };

let server;
let browser;
export let origin;

before(async () => {
  assert.ok(existsSync(join(ROOT, 'index.html')), 'falta www/: ejecuta `npm run build` antes');
  server = createServer((req, res) => {
    let file = join(ROOT, decodeURIComponent(req.url.split('?')[0]));
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(ROOT, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, resolve));
  origin = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** Abre una pantalla de la app con los datos sembrados. Falla si la página lanza errores. */
export async function open(path, { height = 1000, data = seed(), ensemble = ENSEMBLE } = {}) {
  const context = await browser.newContext({
    viewport: { width: 400, height },
    timezoneId: 'America/Santiago',
    locale: 'es-CL',
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(NOW) });
  await mockNetwork(page, { ensemble });
  // Solo la primera carga siembra los datos: al navegar dentro de la app se conserva lo que ella guardó.
  await page.addInitScript((stored) => {
    if (sessionStorage.getItem('seeded')) return;
    for (const [key, value] of Object.entries(stored)) localStorage.setItem(`CapacitorStorage.${key}`, JSON.stringify(value));
    sessionStorage.setItem('seeded', '1');
  }, data);
  await page.goto(`${origin}/#${path}`);
  const app = {
    page,
    data,
    /** Deja pasar el tiempo de la app (consultas, animaciones) y espera a que termine de dibujar. */
    settle: async () => {
      await page.clock.runFor(2500);
      await page.waitForTimeout(600);
    },
    /** Texto visible de la pantalla (o de `selector`); los espacios duros entre cifra y unidad cuentan como espacios. */
    text: async (selector = 'ion-content') => (await page.locator(selector).first().innerText()).replaceAll('\u00a0', ' '),
    /** Salta `ms` en el reloj de la app sin esperarlos. */
    skip: async (ms) => {
      await page.clock.fastForward(ms);
      await app.settle();
    },
    /** Toca "Deshacer" en el aviso que sale abajo. */
    undo: async () => {
      await page.locator('ion-toast').getByRole('button', { name: 'Deshacer' }).click();
      await app.settle();
    },
    /** Valor guardado por la app bajo una clave. */
    stored: (key) => page.evaluate((k) => JSON.parse(localStorage.getItem(`CapacitorStorage.${k}`) ?? 'null'), key),
    close: async () => {
      await context.close();
      assert.deepEqual(errors, [], 'la página lanzó errores');
    },
  };
  await app.settle();
  return app;
}
