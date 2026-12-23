// Cuidados del pasto (corte y abono), avisos opcionales y copia de seguridad.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { TODAY, day, seed } from './fixtures.mjs';
import { open } from './harness.mjs';

test('corte del pasto: «Hecho hoy» lo anota y dice cuándo toca de nuevo; se puede deshacer y elegir cada cuánto', async () => {
  const data = seed();
  data.care = { mow: { done: [day(-9)] } };
  const app = await open('/dashboard', { height: 3400, data });
  const { page } = app;
  assert.match(await app.text(), /Cortar el pasto\s+Toca cortar: el último corte fue hace 9 días\./);
  await page.getByRole('button', { name: 'Hecho hoy' }).first().click();
  await app.settle();
  assert.deepEqual((await app.stored('care')).mow.done, [day(-9), TODAY]);
  assert.doesNotMatch(await app.text(), /Toca cortar/);
  await app.undo();
  assert.deepEqual((await app.stored('care')).mow.done, [day(-9)]);

  await page.getByText('Cortar el pasto').click();
  await app.settle();
  await page.getByRole('radio', { name: '14 días' }).click();
  await page.locator('ion-toggle[aria-label="Recordármelo en el aviso de la mañana"]').click();
  await app.settle();
  const { everyDays, remind } = (await app.stored('care')).mow;
  assert.deepEqual({ everyDays, remind }, { everyDays: 14, remind: false });
  await app.close();
});

test('ajustes: el precio del agua y apagar la pregunta de las 20:30 se guardan', async () => {
  const app = await open('/settings', { height: 5600 });
  const { page } = app;
  await page.locator('ion-input[label="Precio del agua (opcional)"] input').fill('1200');
  await page.locator('ion-toggle[aria-label="Recordarme regar y anotarlo"]').click();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  const { waterPriceM3, logReminder } = await app.stored('settings');
  assert.deepEqual({ waterPriceM3, logReminder }, { waterPriceM3: 1200, logReminder: false });
  await app.close();
});

test('copia de seguridad: guarda sin claves, restaura tras confirmar y se puede deshacer', async () => {
  const app = await open('/settings', { height: 5600 });
  const { page, data } = app;
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText('Guardar una copia').click()]);
  assert.equal(download.suggestedFilename(), `riego-inteligente-${TODAY}.json`);
  const path = await download.path();
  const text = await readFile(path, 'utf8');
  assert.doesNotMatch(text, /demoaccessid|demosecret|demodevice/);
  await app.settle();

  // Otra hora de aviso, y vuelta a la copia: la hora vuelve y las claves del teléfono siguen.
  await page.getByRole('radio', { name: '07:30' }).click();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await app.settle();
  const changed = await app.stored('settings');
  assert.equal(changed.morningTime, '07:30');
  const choose = async (file) => {
    await page.getByTestId('backup-file').setInputFiles(file);
    await app.settle();
  };
  await choose(path);
  assert.match(await app.text('ion-alert'), /Es del lunes 9 de noviembre y trae 3 riegos anotados\./);
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click();
  await app.settle();
  assert.deepEqual(await app.stored('settings'), data.settings);
  await app.undo();
  assert.equal((await app.stored('settings')).morningTime, '07:30');

  // Otro archivo no cambia nada.
  await choose({ name: 'foto.json', mimeType: 'application/json', buffer: Buffer.from('{"foto":1}') });
  assert.equal(await page.getByText('Ese archivo no es una copia de Riego Inteligente.').count(), 1);
  assert.deepEqual(await app.stored('settings'), changed);
  await app.close();
});

test('racha: nacen flores, el pasto celebra los logros una vez y la tarjeta los muestra', async () => {
  const data = seed();
  Object.assign(data, { state: { ...data.state, deficitMm: 1 }, progress: { from: day(-12), dry: [], earned: {} } });
  const app = await open('/dashboard', { data });
  assert.match(await app.text('app-lawn-hero'), /¡Ya tienes \d logros!/);
  assert.match(await app.text('app-streak-card'), /13 días\s+seguidos sin pasar sed[\s\S]*Mañana nacen amapolas/);
  assert.equal(await app.page.locator('app-streak-card li.open').count(), 2);
  await app.page.locator('app-streak-card').getByRole('button').click();
  await app.settle();
  assert.match(await app.text('app-streak-card'), /Semana verde/);
  await app.page.reload();
  await app.settle();
  assert.doesNotMatch(await app.text('app-lawn-hero'), /logro/);
  await app.close();
});
