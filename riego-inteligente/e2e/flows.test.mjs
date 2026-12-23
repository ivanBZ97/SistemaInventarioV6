// Recorridos principales del panel, los ajustes y el historial del sensor. Uso: `npm run e2e`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TODAY, day, seed } from './fixtures.mjs';
import { open, origin } from './harness.mjs';

test('panel: muestra la respuesta del día, el agua del suelo y la lluvia medida', async () => {
  const app = await open('/dashboard', { height: 3400 });
  const text = await app.text();
  assert.match(text, /54\s*%/); // 6,4 mm de déficit y lo gastado hasta las 10:00, menos la lluvia de hoy
  assert.match(text, /Hoy no hace falta regar\s+Mañana\s+toca regar: unos \d+ min, entre 06:30 y 08:30/);
  assert.match(text, /Hoy ya llovieron 0,6 mm en El Milagro/);
  assert.match(text, /Sensor: 92 % \(hace 20 min\) · solo informativo/);
  assert.match(text, /Lluvia en tu sector[\s\S]*Hasta las 09:30 \(hace 30 min\)/);
  assert.match(text, /Últimos 30 días[\s\S]*Riegos\s+3/);
  await app.close();
});

test('panel: una llovizna probable ya no pausa el riego (ensambles); sin ellos, sí', async () => {
  /** 9,5 mm de déficit y, hoy, 80 % de probabilidad de "lluvia" pero solo 1,2 mm. */
  const drizzle = () => {
    const data = seed();
    data.state = { ...data.state, deficitMm: 9.5 };
    data.weatherCache.modelDays = data.weatherCache.modelDays.map((d) =>
      d.date === TODAY ? { ...d, precipitationMm: 1.2, precipitationProbMax: 80 } : d,
    );
    return data;
  };
  const app = await open('/dashboard', { height: 3400, data: drizzle(), ensemble: { 0: [10, 5], 2: [80, 8] } });
  const text = await app.text();
  assert.match(text, /Hoy toca regar\s+17\s+min\s+≈ 239 litros · entre 06:30 y 08:30/);
  assert.match(text, /10 % de prob\. de 4 mm o más/);
  assert.ok((await app.stored('weatherCache')).ensemble?.rain[TODAY], 'guarda los escenarios de lluvia');
  await app.close();

  const without = await open('/dashboard', { height: 3400, data: drizzle(), ensemble: null });
  assert.match(await without.text(), /Riego en pausa por lluvia\s+80\s+%\s+de probabilidad de lluvia/);
  await without.close();
});

test('panel: registrar un riego repone el déficit y se puede deshacer', async () => {
  const app = await open('/dashboard');
  const { page, data } = app;
  await page.getByText('Registrar riego').click();
  await app.settle();
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await app.settle();
  assert.equal((await app.stored('state')).deficitMm, 0);
  assert.equal((await app.stored('irrigations')).length, data.irrigations.length + 1);

  await app.undo();
  assert.equal((await app.stored('state')).deficitMm, data.state.deficitMm);
  assert.equal((await app.stored('irrigations')).length, data.irrigations.length);
  await app.close();
});

test('panel: el modo Resiembra pregunta dónde se sembró y dura 10 días', async () => {
  const app = await open('/dashboard', { height: 3400 });
  await app.page.locator('ion-toggle[aria-label="Modo Resiembra"]').click();
  await app.settle();
  await app.page.getByRole('button', { name: 'Activar' }).click();
  await app.settle();
  const state = await app.stored('state');
  assert.equal(state.overseedArea, 'patches');
  assert.equal(state.overseedUntil, day(9));
  await app.close();
});

test('ajustes: guardar sin tocar nada conserva todo; la hora del aviso se guarda', async () => {
  const app = await open('/settings', { height: 5200 });
  const { page, data } = app;
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  assert.deepEqual(await app.stored('settings'), data.settings);

  await page.getByRole('radio', { name: '07:30' }).click();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  assert.equal((await app.stored('settings')).morningTime, '07:30');
  await app.close();
});

test('ajustes: el nombre para las frases del widget se guarda limpio; en la web se explica cómo agregarlo', async () => {
  const app = await open('/settings', { height: 5600 });
  const { page } = app;
  const section = page.locator('app-widget-section');
  assert.match(
    await section.innerText(),
    /Solo en el teléfono\. Mantén presionado un espacio libre de la pantalla de inicio → Widgets → Riego Inteligente\./,
  );
  assert.equal(await section.getByText('Agregar a la pantalla de inicio').count(), 0); // solo donde Android lo permite

  await page.locator('ion-input[label="Tu nombre (opcional)"] input').fill('  Camila ');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  assert.equal((await app.stored('settings')).userName, 'Camila');

  await page.locator('ion-input[label="Tu nombre (opcional)"] input').fill(' ');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  assert.equal('userName' in (await app.stored('settings')), false); // sin nombre: «Tic tac.»
  await app.close();
});

test('el perrito: contesta al tocarlo, y en Ajustes se le pone nombre y color o se quita', async () => {
  const app = await open('/settings', { height: 5600 });
  const { page } = app;
  await page.getByRole('radio', { name: 'Negro' }).click();
  await page.locator('ion-input[label="Cómo se llama (opcional)"] input').fill('Luna');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  const settings = await app.stored('settings');
  assert.deepEqual(settings.dog, { name: 'Luna', coat: 'black' });
  await app.close();

  const home = await open('/dashboard', { data: { ...seed(), settings } });
  const dog = home.page.getByRole('button', { name: 'Luna, tu perrito' });
  await dog.click({ force: true });
  assert.match(await home.page.locator('app-dog .says').innerText(), /Guau/);
  await home.close();

  // Con el pasto seco está triste: pide agua en vez de jugar.
  const thirsty = seed();
  thirsty.state.deficitMm = 14;
  const sad = await open('/dashboard', { data: thirsty });
  await sad.page.getByRole('button', { name: 'Tu perrito' }).click({ force: true });
  assert.match(await sad.page.locator('app-dog .says').innerText(), /tiene sed/);
  await sad.close();

  const off = await open('/dashboard', { data: { ...seed(), settings: { ...settings, dog: { hidden: true } } } });
  assert.equal(await off.page.locator('app-dog').count(), 0);
  await off.close();
});

test('ajustes: la calculadora del balde propone la tasa y una latitud vacía no se guarda', async () => {
  const app = await open('/settings', { height: 5200 });
  const { page, data } = app;
  await page.getByText('Riego a mano: calcular').click();
  await page.locator('ion-input[label="Se llenó en"] input').fill('54');
  await app.settle();
  assert.match(await app.text('app-irrigation-section'), /22,2 L\/min en 24 m² = 0,93 mm\/min\. Un riego de 8 mm serían unos 9 min/);
  await page.getByText('Usar 0,93 mm/min').click();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  assert.equal((await app.stored('settings')).sprinklerRateMmMin, 0.93);

  await page.locator('ion-input[label="Latitud"] input').fill('');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  assert.equal((await app.stored('settings')).latitude, data.settings.latitude);
  await app.close();
});

test('ajustes: umbral automático con el suelo de SoilGrids y pasto a la sombra', async () => {
  const app = await open('/settings', { height: 5200 });
  const { page } = app;
  await page.locator('app-irrigation-section ion-toggle[aria-label="Calcular el umbral según el suelo"]').click();
  await app.settle();
  await page.getByText('Detectar el suelo de mi zona').click();
  await app.settle();
  const section = await app.text('app-irrigation-section');
  assert.match(section, /Según SoilGrids: 57 % de arena y 18 % de arcilla en los primeros 30 cm → franco arenoso, con 15 % de agua útil\./);
  assert.match(section, /Agua útil: 15 % × 15 cm de raíces = 22,5 mm\. Se riega al gastar el 40 % \(9 mm\)/);
  await page.getByRole('radio', { name: 'Sombra', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  const settings = await app.stored('settings');
  assert.equal(settings.thresholdAuto, true);
  assert.equal(settings.exposure, 'shade');
  assert.deepEqual(settings.soil, { texture: 'sandyLoam', awcPct: 15, source: 'soilgrids', sandPct: 56.5, clayPct: 17.9 });
  assert.equal(settings.thresholdMm, 8); // el umbral manual queda para cuando se apague el automático

  // En el panel, el umbral de hoy: 4,6 mm de ET0 × 0,8 × 0,65 (sombra) = 2,4 mm de consumo → p = 0,50 → 11,3 mm.
  await page.goto(`${origin}/#/dashboard`);
  await app.settle();
  const panel = await app.text();
  assert.match(panel, /Se riega al 50 %/); // 11,3 de los 22,5 mm que guarda el suelo
  assert.match(panel, /Consumo del pasto\s+2,4 mm\s+ETc · Kc 0,8 · sombra ×0,65/);
  await app.close();
});

test('ajustes: probar el sensor, calibrarlo (se guarda al tiro) y usarlo en el balance', async () => {
  const app = await open('/settings', { height: 5200 });
  const { page } = app;
  await page.getByText('Probar sensor').click();
  await app.settle();
  const report = await app.text('app-sensor-section .report');
  assert.match(report, /SRW-PM01: humedad del suelo 92 % · 25,4 °C · batería 100 %/);
  assert.match(report, /Con tu calibración equivale a 1,3 mm de déficit/);

  await page.getByText('Ahora está recién regado').click();
  await app.settle();
  assert.equal((await app.stored('settings')).soilSensor.wetPct, 92);

  await page.locator('app-sensor-section ion-toggle[aria-label="Usar el sensor en el balance"]').click();
  await app.settle();
  assert.equal((await app.stored('settings')).soilSensor.enabled, true);
  const state = await app.stored('state');
  assert.equal(state.source, 'sensor');
  assert.equal(state.deficitMm, 0); // 92 % es ahora el punto "húmedo"
  assert.equal(state.asOf, TODAY);
  await app.close();
});

test('historial del sensor: periodos, gráfico con calibración y copia en CSV', async () => {
  const app = await open('/sensor', { height: 1700 });
  const { page } = app;
  const week = await app.text();
  assert.match(week, /Ahora\s+92 %/);
  assert.match(week, /húmedo 100 %[\s\S]*toca regar 52 %/);
  assert.match(week, /Por día · 7 días/);

  await page.getByRole('radio', { name: '24 h' }).click();
  await app.settle();
  assert.match(await app.text(), /Por día · 24 h/);

  await page.getByText('Copiar CSV').click();
  await app.settle();
  const csv = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(csv, /^fecha_hora;humedad_suelo_pct;temperatura_c;bateria_pct\n/);
  await app.close();
});

test('sensor dañado: "solo mide temperatura" lo saca del riego y el historial muestra °C', async () => {
  const app = await open('/settings', { height: 5200 });
  const { page } = app;
  await page.locator('app-sensor-section ion-toggle[aria-label="Solo mide temperatura"]').click();
  await app.settle();
  const sensor = (await app.stored('settings')).soilSensor;
  assert.equal(sensor.tempOnly, true);
  assert.equal(sensor.enabled, false);
  const text = await app.text('app-sensor-section');
  assert.doesNotMatch(text, /Ahora está recién regado/); // sin calibración
  await page.getByText('Probar sensor').click();
  await app.settle();
  assert.match(await app.text('app-sensor-section .report'), /temperatura del suelo 25,4 °C/);

  await page.getByText('Ver historial').click();
  await app.settle();
  const history = await app.text('app-sensor-history');
  assert.match(history, /Ahora\s+\d+(,\d)? °C/);
  assert.match(history, /Mín °C/);
  assert.doesNotMatch(history, /toca regar/);
  await app.close();
});

test('novedades: se cuentan una vez al estrenar la versión y quedan en Ajustes', async () => {
  const data = seed();
  delete data.newsSeen;
  const app = await open('/dashboard', { data });
  const sheet = app.page.locator('ion-modal.show-modal');
  assert.match(await sheet.innerText(), /Novedades[\s\S]*Aprende a qué hora riegas/);
  assert.doesNotMatch(await sheet.innerText(), /Diseño nuevo/, 'solo lo último');
  await sheet.getByRole('button', { name: 'Entendido' }).click();
  await app.settle();
  assert.ok((await app.stored('newsSeen')) >= 7);
  await app.page.goto(`${origin}/#/settings`);
  await app.settle();
  await app.page.getByRole('button', { name: 'Novedades' }).click();
  await app.settle();
  assert.match(await sheet.innerText(), /Diseño nuevo/);
  await app.close();
});
