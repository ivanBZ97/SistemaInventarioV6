// Worker en segundo plano: el archivo real (runner/background.ts) con el almacén y la red simulados.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, atTime, toISODate } from '../src/app/core/dates.ts';
import { ACTION_TYPE_ID, CHANNEL, LEGACY_ALERT_IDS, alertId } from '../src/app/core/alerts.ts';
import { RUNNER_EVENT, RUNNER_KV } from '../src/app/core/runner-protocol.ts';
import { DEFAULT_SETTINGS } from '../src/app/core/irrigation-core.ts';

process.env.TZ = 'America/Santiago';

// ───────────── El entorno del worker ─────────────

const kv = new Map();
const handlers = {};
globalThis.CapacitorKV = {
  get: (key) => (kv.has(key) ? { value: kv.get(key) } : null),
  set: (key, value) => void kv.set(key, value),
};
globalThis.addEventListener = (name, cb) => void (handlers[name] = cb);
await import('../runner/background.ts');

const dispatch = (event, args = {}) => new Promise((resolve, reject) => handlers[event](resolve, reject, args));
const stored = (key) => (kv.has(key) ? JSON.parse(kv.get(key)) : null);

// Viernes 20 de noviembre de 2026, 05:00. Kc 0,8 y ET0 5 → 4 mm de consumo al día; umbral 8 mm.
const TODAY = '2026-11-20';
const D = (n) => addDays(TODAY, n);
const NOW = atTime(TODAY, { hour: 5, minute: 0 }).getTime();

/** Open-Meteo con los días pasados que se le pidan; `rain`: mm por día. Sin `daily`, el servicio falla. */
function network({ rain = {}, offline = false } = {}) {
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (offline || !url.startsWith('https://api.open-meteo.com/')) throw new Error('sin red');
    const past = Number(/past_days=(\d+)/.exec(url)[1]);
    const today = toISODate(new Date());
    const time = Array.from({ length: past + 7 }, (_, i) => addDays(today, i - past));
    const row = (value) => time.map(value);
    const daily = {
      time,
      et0_fao_evapotranspiration: row(() => 5),
      precipitation_sum: row((d) => rain[d] ?? 0),
      precipitation_probability_max: row(() => 0),
      temperature_2m_max: row(() => 27),
      wind_speed_10m_max: row(() => 10),
    };
    const hourly = {
      time: time.map((d) => `${d}T08:00`),
      temperature_2m: row(() => 15),
      relative_humidity_2m: row(() => 60),
      wind_speed_10m: row(() => 5),
    };
    return { ok: true, status: 200, json: async () => ({ elevation: 450, daily, hourly }) };
  };
  return calls;
}

const snapshot = (o = {}) => ({
  settings: { ...DEFAULT_SETTINGS, locationSet: true },
  state: { deficitMm: 5, startMm: 5, asOf: TODAY, source: 'model' },
  rainOverrides: {},
  history: [],
  irrigations: [],
  care: {},
  ...o,
});

/** Un almacén nuevo con el estado que entrega la app, a las 05:00. */
async function fresh(snap, now = NOW) {
  kv.clear();
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now });
  if (snap) await dispatch(RUNNER_EVENT.syncState, snap);
}

const alertsFor = (date) => stored(RUNNER_KV.alerts).notifications.find((n) => n.id === alertId('morning', date));

// ───────────── Pruebas ─────────────

test('sin haber abierto nunca la app, lo dice y no hace nada', async () => {
  await fresh(null);
  const calls = network();
  await dispatch(RUNNER_EVENT.refresh);
  assert.equal(calls.length, 0);
  assert.match((await dispatch(RUNNER_EVENT.getStatus)).error, /ábrela una vez/);
});

test('deja los avisos de la semana para que los programe Android, con su hora local, canal y botones', async () => {
  await fresh(snapshot());
  network();
  await dispatch(RUNNER_EVENT.refresh);
  const alerts = stored(RUNNER_KV.alerts);
  assert.equal(alerts.at, NOW);
  // Hoy 5 mm; mañana 9: toca regar.
  const [today, tomorrow] = [alertsFor(TODAY), alertsFor(D(1))];
  assert.equal(today.at, atTime(TODAY, { hour: 6, minute: 30 }).getTime()); // 06:30 de Chile, no 3 h después
  assert.match(today.title, /no hace falta regar/);
  assert.equal(today.actionTypeId, null);
  assert.match(tomorrow.title, /toca regar el pasto \(15 min\)/);
  assert.equal(tomorrow.at, atTime(D(1), { hour: 6, minute: 30 }).getTime());
  assert.equal(tomorrow.channelId, CHANNEL.morning);
  assert.equal(tomorrow.actionTypeId, ACTION_TYPE_ID);
  assert.deepEqual(tomorrow.extra, { date: D(1), mm: 9 });
  assert.ok(alerts.notifications.some((n) => n.channelId === CHANNEL.reminder));
  assert.ok(LEGACY_ALERT_IDS.every((id) => alerts.cancel.includes(id)));
  assert.equal((await dispatch(RUNNER_EVENT.getStatus)).ok, true);
  // Y el widget al día.
  assert.equal(stored(RUNNER_KV.widget).frames[0].value, '1');
});

test('nunca devuelve el estado a la app: un riego anotado mientras esperaba la red no se pierde', async () => {
  await fresh(snapshot({ state: { deficitMm: 9, startMm: 9, asOf: TODAY, source: 'model' } }));
  network();
  const get = globalThis.fetch;
  const watered = snapshot({
    state: { deficitMm: 0, startMm: 9, asOf: TODAY, source: 'model' },
    irrigations: [{ date: TODAY, at: new Date(NOW).toISOString(), mm: 9, minutes: 15, source: 'manual' }],
  });
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('https://api.open-meteo.com/')) await dispatch(RUNNER_EVENT.syncState, watered);
    return get(url);
  };
  await dispatch(RUNNER_EVENT.refresh);
  assert.deepEqual(stored(RUNNER_KV.snapshot).irrigations, watered.irrigations);
  // Los avisos ya cuentan ese riego: hoy no toca y no se pregunta en la noche.
  assert.match(alertsFor(TODAY).title, /no hace falta regar/);
  assert.ok(!stored(RUNNER_KV.alerts).notifications.some((n) => n.id === alertId('reminder', TODAY)));
});

test('días sin abrir la app: pide el clima desde el último cálculo y descuenta la lluvia que cayó', async () => {
  const old = snapshot({ state: { deficitMm: 3, startMm: 3, asOf: D(-7), source: 'model' } });
  await fresh(old);
  const calls = network({ rain: { [D(-4)]: 15 } });
  await dispatch(RUNNER_EVENT.refresh);
  assert.match(
    calls.find((u) => u.startsWith('https://api.open-meteo.com/')),
    /past_days=7/,
  );
  // 3 + 16 − 12 + 12 = 19 mm → 32 min. Sin esa lluvia serían 22,5 (el techo): 38 min.
  assert.match(alertsFor(TODAY).title, /\(32 min\)/);
  await fresh(old);
  network();
  await dispatch(RUNNER_EVENT.refresh);
  assert.match(alertsFor(TODAY).title, /\(38 min\)/);
});

test('pide el pronóstico cada 3 h; sin red usa el guardado y no se rinde', async () => {
  await fresh(snapshot());
  const calls = network();
  const forecasts = () => calls.filter((u) => u.startsWith('https://api.open-meteo.com/')).length;
  await dispatch(RUNNER_EVENT.refresh);
  mock.timers.setTime(NOW + 2 * 3_600_000);
  await dispatch(RUNNER_EVENT.refresh);
  assert.equal(forecasts(), 1);
  mock.timers.setTime(NOW + 3 * 3_600_000 + 1);
  await dispatch(RUNNER_EVENT.refresh);
  assert.equal(forecasts(), 2);
  mock.timers.setTime(NOW + 7 * 3_600_000);
  network({ offline: true });
  await dispatch(RUNNER_EVENT.refresh);
  assert.equal((await dispatch(RUNNER_EVENT.getStatus)).ok, true);
  assert.equal(alertsFor(D(1)).at, atTime(D(1), { hour: 6, minute: 30 }).getTime());
});

test('sin red ni nada guardado informa el error y no toca los avisos que había', async () => {
  await fresh(snapshot());
  network({ offline: true });
  await assert.rejects(dispatch(RUNNER_EVENT.refresh));
  assert.equal(stored(RUNNER_KV.alerts), null);
  assert.equal((await dispatch(RUNNER_EVENT.getStatus)).ok, false);
});

test('dentro de la ventana de la mañana avisa enseguida una sola vez', async () => {
  const at0700 = atTime(TODAY, { hour: 7, minute: 0 }).getTime();
  await fresh(snapshot(), at0700);
  network();
  await dispatch(RUNNER_EVENT.refresh);
  assert.equal(alertsFor(TODAY).at, at0700 + 5000);
  // En la revisión siguiente ya salió: queda en pantalla, no se repite ni se quita.
  mock.timers.setTime(at0700 + 15 * 60_000);
  await dispatch(RUNNER_EVENT.refresh);
  assert.equal(alertsFor(TODAY), undefined);
  assert.ok(!stored(RUNNER_KV.alerts).cancel.includes(alertId('morning', TODAY)));
});

test('corte y abono: también se recuerdan con la app cerrada', async () => {
  await fresh(snapshot({ care: { mow: { done: [D(-6)] } } }));
  network();
  await dispatch(RUNNER_EVENT.refresh);
  assert.doesNotMatch(alertsFor(TODAY).body, /cortar/);
  assert.match(alertsFor(D(1)).body, /✂️ Toca cortar el pasto\./);
});
