// Copia de seguridad: qué se guarda (nunca las claves), qué archivos se aceptan y qué queda al restaurar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BackupError, backupFileName, createBackup, parseBackup, restoredData } from '../src/app/core/backup.ts';
import { DEFAULT_SETTINGS } from '../src/app/core/irrigation-core.ts';

process.env.TZ = 'America/Santiago';

const NOW = new Date('2026-11-09T22:30:00-03:00');

/** Un teléfono con todo configurado. */
const user = () => ({
  settings: {
    ...DEFAULT_SETTINGS,
    sprinklerRateMmMin: 0.93,
    lawnAreaM2: 24,
    userName: 'Camila',
    dog: { name: 'Luna', coat: 'black' },
    dmcAuth: { user: 'usuario-dmc', token: 'token-dmc' },
    dmcRain: { stationId: '330160', stationName: 'El Milagro', distanceKm: 3 },
    agromet: { apiKey: 'clave-inia', stationId: '7', stationName: 'Buin', distanceKm: 5, rainVariableId: '12' },
    soilSensor: {
      region: 'us',
      accessId: 'id-tuya',
      accessSecret: 'secreto-tuya',
      deviceId: 'aparato-tuya',
      wetPct: 80,
      dryPct: 35,
      enabled: false,
      tempOnly: true,
    },
  },
  state: { deficitMm: 6.4, asOf: '2026-11-09', startMm: 6.4, lastMorningScheduledFor: '2026-11-10' },
  history: [{ date: '2026-11-08', startMm: 3, etcMm: 3.4, effectiveRainMm: 0 }],
  irrigations: [{ date: '2026-11-07', at: '2026-11-07T10:00:00.000Z', mm: 9.3, source: 'manual' }],
  rainOverrides: { '2026-11-06': 2.4 },
  care: { mow: { done: ['2026-11-01'] } },
  progress: { from: '2026-10-01', dry: ['2026-10-20'], earned: { first: '2026-10-02' } },
});
const samples = [{ t: NOW.getTime() - 3_600_000, temp: 19 }];
const file = (change = (b) => b) => JSON.stringify(change(JSON.parse(JSON.stringify(createBackup(user(), samples, NOW)))));

test('la copia lleva todo menos las claves y los avisos de este teléfono', () => {
  assert.equal(backupFileName(NOW), 'riego-inteligente-2026-11-09.json'); // el día de Chile, no el de Londres
  const text = file();
  for (const secret of ['usuario-dmc', 'token-dmc', 'clave-inia', 'id-tuya', 'secreto-tuya', 'aparato-tuya']) {
    assert.ok(!text.includes(secret), secret);
  }
  assert.ok(!text.includes('lastMorningScheduledFor'));

  const { data, createdAt } = parseBackup(text);
  const { state, history, irrigations, rainOverrides, care, progress } = user();
  delete state.lastMorningScheduledFor;
  assert.equal(createdAt, NOW.toISOString());
  assert.deepEqual(
    { ...data, settings: null },
    { settings: null, state, history, irrigations, rainOverrides, care, progress, sensorHistory: samples },
  );
  assert.equal(data.settings.userName, 'Camila');
  assert.deepEqual(data.settings.dog, { name: 'Luna', coat: 'black' });
  assert.equal(data.settings.soilSensor.wetPct, 80);
  assert.equal(data.settings.dmcRain.stationName, 'El Milagro');
});

test('en el mismo teléfono, guardar y restaurar deja los ajustes iguales, con sus claves', () => {
  const { settings } = user();
  assert.deepEqual(restoredData(parseBackup(file()), settings, DEFAULT_SETTINGS).settings, settings);
});

test('en un teléfono nuevo llegan los datos y faltan solo las claves', () => {
  const restored = restoredData(parseBackup(file()), DEFAULT_SETTINGS, DEFAULT_SETTINGS);
  assert.equal(restored.state.deficitMm, 6.4);
  assert.equal(restored.irrigations.length, 1);
  assert.equal(restored.settings.sprinklerRateMmMin, 0.93);
  assert.equal(restored.settings.dmcAuth, undefined);
  assert.equal(restored.settings.agromet, undefined); // sin su clave no se puede consultar
  const { accessId, accessSecret, deviceId, tempOnly } = restored.settings.soilSensor;
  assert.deepEqual({ accessId, accessSecret, deviceId, tempOnly }, { accessId: '', accessSecret: '', deviceId: '', tempOnly: true });
});

test('una copia sin sensor ni estación no borra los de este teléfono', () => {
  const text = file((b) => {
    delete b.data.settings.soilSensor;
    delete b.data.settings.agromet;
    return b;
  });
  const { settings } = user();
  const restored = restoredData(parseBackup(text), settings, DEFAULT_SETTINGS).settings;
  assert.deepEqual(restored.soilSensor, settings.soilSensor);
  assert.deepEqual(restored.agromet, settings.agromet);
});

test('rechaza otros archivos y copias dañadas o de una versión más nueva', () => {
  const rejects = (text, message) =>
    assert.throws(
      () => parseBackup(text),
      (e) => e instanceof BackupError && message.test(e.message),
    );
  for (const other of ['', 'hola', '[]', 'null', '{"app":"otra"}']) rejects(other, /no es una copia/);
  rejects(
    file((b) => ({ ...b, version: 2 })),
    /más nueva/,
  );
  rejects(
    file((b) => ({ ...b, data: null })),
    /dañada/,
  );
  rejects(
    file((b) => ({ ...b, createdAt: 'ayer' })),
    /dañada/,
  );
  rejects(
    file((b) => ({ ...b, data: { ...b.data, state: { deficitMm: null, asOf: '2026-11-09' } } })),
    /dañada/,
  );
});

test('lo que venga malo en una lista se descarta sin perder el resto', () => {
  const { data } = parseBackup(
    file((b) => {
      Object.assign(b.data.settings, { sprinklerRateMmMin: 0, latitude: null, lawnAreaM2: -3 });
      b.data.irrigations.push({ date: 'ayer', mm: 3 }, null);
      b.data.history = 'nada';
      b.data.rainOverrides = { '2026-11-06': 2.4, siempre: 4, '2026-11-05': 'mucho' };
      b.data.care = { mow: { done: ['2026-11-01'] }, feed: { done: 'nunca' } };
      b.data.progress = { from: 'ayer', dry: 'nunca', earned: { first: '2026-10-02', week: 3 } };
      delete b.data.sensorHistory;
      return b;
    }),
  );
  assert.equal(data.irrigations.length, 1);
  assert.deepEqual(data.history, []);
  assert.deepEqual(data.rainOverrides, { '2026-11-06': 2.4 });
  assert.deepEqual(data.care, { mow: { done: ['2026-11-01'] } });
  assert.deepEqual(data.progress, { dry: [], earned: { first: '2026-10-02' } });
  assert.deepEqual(data.sensorHistory, []);
  // Un número inservible queda con su valor por defecto: la app siempre puede calcular.
  const { settings } = restoredData({ data }, DEFAULT_SETTINGS, DEFAULT_SETTINGS);
  assert.equal(settings.sprinklerRateMmMin, DEFAULT_SETTINGS.sprinklerRateMmMin);
  assert.equal(settings.latitude, DEFAULT_SETTINGS.latitude);
  assert.equal(settings.lawnAreaM2, DEFAULT_SETTINGS.lawnAreaM2);
});
