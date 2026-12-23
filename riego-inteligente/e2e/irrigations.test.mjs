// Riegos: anotar el de otro día, el cronómetro, la lista por mes y los días sin abrir la app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOW, TODAY, day, seed } from './fixtures.mjs';
import { open, origin } from './harness.mjs';

const MINUTE = 60_000;

/** Ayer partió con 5 mm de déficit y hoy con 8,4: toca regar 14 min. Nadie anotó un riego en esos días. */
function dryLawn() {
  const data = seed();
  data.history = [
    { date: day(-2), startMm: 1.6, etcMm: 3.4, effectiveRainMm: 0 },
    { date: day(-1), startMm: 5, etcMm: 3.4, effectiveRainMm: 0 },
  ];
  data.state = { deficitMm: 8.4, startMm: 8.4, asOf: TODAY };
  return data;
}

test('anotar el riego de ayer rehace el cálculo desde ese día y se puede deshacer', async () => {
  const app = await open('/dashboard', { data: dryLawn() });
  const { page, data } = app;
  await page.getByText('Registrar riego').click();
  await app.settle();
  await page.getByRole('radio', { name: 'Ayer', exact: true }).click();
  await app.settle();
  assert.match(await app.text('ion-modal ion-content'), /8 min\s+≈ 5 mm de agua · 120 L[\s\S]*Lo que faltaba \(8 min\)/);
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await app.settle();
  const last = (await app.stored('irrigations')).at(-1);
  assert.deepEqual([last.date, last.mm, last.minutes], [day(-1), 5, 8]);
  const left = (await app.stored('state')).deficitMm;
  assert.ok(left > 3.39 && left <= 3.4, String(left)); // solo lo que se consumió después de ese riego
  assert.match(await app.text(), /Hoy no hace falta regar/);

  await app.undo();
  assert.deepEqual(await app.stored('irrigations'), data.irrigations);
  assert.equal((await app.stored('state')).deficitMm, 8.4);
  await app.close();
});

test('anotar un riego de anoche: repone también lo que el pasto gastó ese día y hoy no se descuenta', async () => {
  const app = await open('/dashboard', { data: dryLawn() });
  const { page } = app;
  await page.getByText('Registrar riego').click();
  await app.settle();
  const sheet = page.locator('ion-modal.show-modal');
  // Son las 10:00: hoy solo se ofrecen las horas que ya pasaron.
  assert.equal(await sheet.getByRole('radio', { name: 'Noche' }).count(), 0);
  await sheet.getByRole('radio', { name: 'Ayer', exact: true }).click();
  await sheet.getByRole('radio', { name: 'Noche' }).click();
  await app.settle();
  const text = await sheet.innerText();
  assert.match(text, /ya había gastado toda el agua de ese día/);
  assert.match(text, /14 min\s+≈ 8,4 mm de agua/);
  await sheet.getByRole('button', { name: 'Registrar', exact: true }).click();
  await app.settle();
  const last = (await app.stored('irrigations')).at(-1);
  assert.deepEqual([last.date, last.mm, last.dayOnly, new Date(last.at).getTime()], [day(-1), 8.4, undefined, NOW - 12 * 60 * MINUTE]);
  assert.equal((await app.stored('state')).deficitMm, 0);

  // Una hora de hoy que todavía no llega no se puede anotar.
  await page.getByText('Registrar riego').click();
  await app.settle();
  await sheet.getByLabel('Hora exacta').fill('23:00');
  await sheet.getByLabel('Hora exacta').dispatchEvent('change');
  assert.match(await sheet.innerText(), /Esa hora todavía no llega/);
  assert.equal(await sheet.locator('ion-button[disabled], ion-button.button-disabled').count(), 1);
  await app.close();
});

test('cronómetro: al completarse, el riego se anota solo', async () => {
  const app = await open('/dashboard', { data: dryLawn() });
  const { page, data } = app;
  await page.getByText('Registrar riego').click();
  await app.settle();
  await page.getByRole('tab', { name: 'Regar ahora' }).click();
  await page.getByRole('button', { name: 'Empezar' }).click();
  await app.settle();
  assert.match(await app.text('app-watering-bar'), /^14:5\d\s+Termina a las 10:15\s+Terminar/);
  assert.match(await app.text(), /Regando ahora\s+15\s+min\s+para cerrar la llave/);

  await page.getByRole('button', { name: 'Pausar' }).click();
  const paused = await app.text('[role="timer"]');
  await app.skip(5 * MINUTE);
  assert.equal(await app.text('[role="timer"]'), paused); // en pausa no corre
  await page.getByRole('button', { name: 'Seguir regando' }).click();
  await app.skip(15 * MINUTE);
  assert.equal(await page.getByRole('timer').count(), 0);
  const irrigations = await app.stored('irrigations');
  assert.equal(irrigations.length, data.irrigations.length + 1);
  assert.equal(irrigations.at(-1).minutes, 15);
  const left = (await app.stored('state')).deficitMm;
  assert.ok(left < 0.3, String(left)); // apenas lo gastado mientras se regaba
  assert.equal(await app.stored('timer'), null);
  await app.close();
});

test('cronómetro: si Android cierra la app, el riego se anota al volver a abrirla; terminar antes anota lo regado', async () => {
  const data = dryLawn();
  // Empezó a las 09:40 un riego de 14 min.
  data.timer = { startedAt: NOW - 20 * MINUTE, targetMin: 14, mm: 8.4, parts: 1, elapsedMs: 0, runningSince: NOW - 20 * MINUTE };
  const app = await open('/dashboard', { data });
  const last = (await app.stored('irrigations')).at(-1);
  assert.deepEqual([last.date, last.minutes], [TODAY, 14]);
  assert.equal(await app.stored('timer'), null);
  await app.undo();
  assert.equal((await app.stored('state')).deficitMm, 8.4);

  const { page } = app;
  await page.getByText('Registrar riego').click();
  await app.settle();
  await page.getByRole('tab', { name: 'Regar ahora' }).click();
  await page.getByRole('button', { name: 'Empezar' }).click();
  await app.settle();
  await app.skip(5 * MINUTE);
  await page.getByRole('button', { name: 'Terminar' }).click();
  await app.settle();
  assert.equal((await app.stored('irrigations')).at(-1).minutes, 5);
  await app.close();
});

test('lista de riegos: agua y costo por mes; borrar uno se puede deshacer', async () => {
  const data = seed();
  data.settings.waterPriceM3 = 1200;
  const app = await open('/riegos', { data, height: 1600 });
  const list = await app.text();
  assert.match(list, /Noviembre 2026\s+2 riegos · 26 min\s+16 mm · 384 L · \$ 461/);
  assert.match(list, /Octubre 2026\s+1 riego · 13 min\s+8 mm · 192 L · \$ 230/);

  await app.page.getByRole('button', { name: 'Borrar el riego: Viernes 6' }).click();
  await app.settle();
  assert.deepEqual(
    (await app.stored('irrigations')).map((e) => e.date),
    [day(-10), day(-6)],
  );
  await app.undo();
  assert.equal((await app.stored('irrigations')).length, 3);

  // El que faltaba se anota aquí mismo; el cronómetro solo está en el panel.
  await app.page.getByRole('button', { name: 'Anotar un riego' }).click();
  await app.page.getByRole('radio', { name: 'Ayer', exact: true }).click();
  await app.settle();
  assert.equal(await app.page.getByRole('tab', { name: 'Regar ahora' }).count(), 0);
  await app.page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await app.settle();
  assert.equal((await app.stored('irrigations')).at(-1).date, day(-1));
  await app.close();
});

test('tras una semana sin abrir la app se cuenta la lluvia que cayó y el déficit no pasa de lo que guarda el suelo', async () => {
  /** La app se abrió por última vez hace 7 días, con 4 mm de déficit. */
  const away = (rainMm) => {
    const data = seed();
    Object.assign(data.settings, { thresholdAuto: true, soil: { texture: 'loam', awcPct: 15, source: 'manual' } });
    Object.assign(data, { history: [], irrigations: [], state: { deficitMm: 4, startMm: 4, asOf: day(-7) } });
    const past = (n) => ({
      date: day(n),
      et0Mm: 6.5,
      precipitationMm: n === -4 ? rainMm : 0,
      precipitationProbMax: 0,
      tempMaxC: 29,
      windMaxKmh: 12,
    });
    const recent = data.weatherCache.modelDays.filter((d) => d.date >= day(-2));
    data.weatherCache.modelDays = [-8, -7, -6, -5, -4, -3].map(past).concat(recent);
    return data;
  };
  const rained = await open('/dashboard', { data: away(30) });
  const { deficitMm } = await rained.stored('state');
  assert.ok(deficitMm > 12 && deficitMm < 13, `con la lluvia de hace 4 días el déficit es ${deficitMm} mm`);
  await rained.close();

  const app = await open('/dashboard', { data: away(0) });
  assert.equal((await app.stored('state')).deficitMm, 22.5); // sin lluvia, seco del todo: no sigue subiendo
  await app.close();
});

test('regar desde el widget: la app retoma lo que él guardó y anota lo que terminó con ella cerrada', async () => {
  const data = dryLawn();
  const timer = (startedAt, targetMin) => ({ startedAt, targetMin, parts: 1, elapsedMs: 0, runningSince: startedAt });
  data.timersDone = [timer(NOW - 90 * MINUTE, 5)];
  data.timer = timer(NOW - 2 * MINUTE, 6);
  const app = await open('/dashboard', { data });
  assert.match(await app.text('app-watering-bar'), /^0[34]:\d\d\s+Termina a las 10:04/);
  assert.equal((await app.stored('irrigations')).at(-1).minutes, 5);
  assert.deepEqual(await app.stored('timersDone'), []);
  await app.skip(5 * MINUTE);
  assert.deepEqual(
    (await app.stored('irrigations')).slice(-2).map((e) => e.minutes),
    [5, 6],
  );
  assert.equal(await app.stored('timer'), null);
  await app.close();
});

test('zonas: se eligen en Ajustes, cada una con sus minutos, y el cronómetro las sigue', async () => {
  const app = await open('/settings', { data: dryLawn(), height: 5200 });
  await app.page.getByRole('radio', { name: 'Distinto por zonas' }).click();
  await app.settle();
  const zone = app.page.getByRole('group', { name: 'Zona 2' });
  await zone.getByRole('textbox', { name: 'Zona 2' }).fill('Patio');
  await zone.getByLabel('Tamaño').fill('8');
  await app.settle();
  assert.match(
    await app.text('[data-test=zones]'),
    /Suman 20 m² y tu pasto tiene 24: se usa la proporción\. En un riego normal: Sol \d+ min · Patio \d+ min\./,
  );
  await app.page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  assert.deepEqual((await app.stored('settings')).zones, [
    { name: 'Sol', exposure: 'sun', areaM2: 12 },
    { name: 'Patio', exposure: 'shade', areaM2: 8 },
  ]);

  await app.page.goto(`${origin}/#/dashboard`);
  await app.settle();
  assert.match(await app.text('.answer'), /Sol \d+ min · Patio \d+ min/);
  await app.page
    .getByRole('button', { name: /^Regar ahora|^Empezar/ })
    .first()
    .click();
  await app.settle();
  assert.match(await app.text('ion-modal ion-content'), /Sol \d+ min · Patio \d+ min/);
  await app.page.getByRole('button', { name: 'Empezar', exact: true }).click();
  await app.settle();
  assert.match(await app.text('app-watering-bar'), /Sol \(1 de 2\)/);
  await app.close();
});
