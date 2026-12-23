// Registro de riegos: qué se propone al anotar uno (hoy u otro día) y la lista por mes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as log from '../src/app/core/irrigation-log.ts';

process.env.TZ = 'America/Santiago';

// Lunes 9 de noviembre de 2026. Riego a mano: 0,93 mm/min en 24 m².
const settings = { sprinklerRateMmMin: 0.93, lawnAreaM2: 24, waterPriceM3: 1200 };
const event = (date, mm, o = {}) => ({ date, at: `${date}T10:00:00.000Z`, mm, source: 'manual', ...o });
const snap = (o = {}) => ({
  settings,
  today: '2026-11-09',
  state: { deficitMm: 8.4 },
  evaluation: { deficitMm: 8.4 },
  history: [
    { date: '2026-11-07', startMm: 2, etcMm: 3, effectiveRainMm: 0 },
    { date: '2026-11-08', startMm: 5, etcMm: 3.4, effectiveRainMm: 0 },
  ],
  irrigations: [],
  ...o,
});

test('opciones de minutos: lo recomendado primero y sin repetirlo; otro día, lo que faltaba', () => {
  assert.deepEqual(
    log.irrigationOptions(10).map((o) => o.label),
    ['Lo recomendado (10 min)', '5 min', '15 min', '20 min'],
  );
  assert.equal(log.irrigationOptions(10)[0].full, true);
  assert.equal(log.irrigationOptions(5, false)[0].label, 'Lo que faltaba (5 min)');
  assert.equal(log.irrigationOptions(null).length, 4);
  assert.equal(log.maxMinutesFor(12), 40);
  assert.equal(log.maxMinutesFor(44), 50); // lo recomendado siempre cabe
});

test('lo recomendado: hoy, el déficit actual; otro día, el que tenía ese día', () => {
  assert.equal(log.recommendedMinutes(snap(), '2026-11-09'), 9);
  assert.equal(log.recommendedMinutes(snap(), '2026-11-08'), 5); // 5 / 0,93
  assert.equal(log.recommendedMinutes(snap(), '2026-10-01'), null); // no se sabe
  assert.equal(log.recommendedMinutes(null, '2026-11-09'), null);
  // Lo que ya se anotó ese día no se vuelve a proponer.
  assert.equal(log.recommendedMinutes(snap({ irrigations: [event('2026-11-08', 5)] }), '2026-11-08'), null);
});

test('un riego de otro día sin hora toma la habitual, y se nota en la lista', () => {
  const now = new Date(2026, 10, 9, 9);
  const night = event('2026-11-05', 8, { at: new Date(2026, 10, 5, 22).toISOString() });
  const e = log.eventFrom({ date: '2026-11-08', mm: 8, source: 'notification' }, 1, now, [night]);
  assert.deepEqual([new Date(e.at).getHours(), e.guessed, e.dayOnly], [22, true, undefined]);
  assert.equal(log.usualClock([night, e]), '22:00');
  const none = log.eventFrom({ date: '2026-11-08', mm: 8 }, 1, now, []);
  assert.deepEqual([none.guessed, none.dayOnly], [undefined, true]);
  assert.equal(log.usualClock([none]), null);
});

test('la hora del riego: lo que faltaba a esa hora y por qué', () => {
  // Hoy a las 21:00: amaneció con 8,4 mm y ya gastó los 4 del día.
  const night = snap({ evaluation: { deficitMm: 12.4, etcTodayMm: 4, etcLeftMm: 0 } });
  const missing = (date, time) => log.missingOn(night, date, log.instantOf(date, time));
  assert.equal(log.missingOn(night, '2026-11-09'), 12.4);
  assert.ok(Math.abs(missing('2026-11-09', '06:00') - 8.4) < 1e-9);
  assert.equal(missing('2026-11-08', '06:00'), 5);
  assert.ok(Math.abs(missing('2026-11-08', '22:00') - 8.4) < 1e-9);
  assert.equal(log.recommendedMinutes(night, '2026-11-08', log.instantOf('2026-11-08', '22:00')), 9);
  const note = (date, time) => log.consumedNote(night, date, log.instantOf(date, time));
  assert.match(note('2026-11-08', '22:00'), /ya había gastado toda el agua de ese día \(3,4 mm\)/);
  assert.match(note('2026-11-09', '07:00'), /aún no gastaba agua: el consumo de hoy se descuenta después/);
  assert.match(note('2026-11-08', '13:00'), /ya había gastado 1,\d de los 3,4 mm/);
  assert.equal(note('2026-10-01', '13:00'), null);
});

test('vista previa: agua en mm y litros, y cómo queda el suelo', () => {
  const full = log.irrigationPreview(snap(), '2026-11-09', 9, true);
  assert.equal(full.water, '≈ 8,4 mm de agua · 202 L'); // el déficit exacto, no los minutos redondeados
  assert.equal(full.left, 'Repone todo el déficit: el suelo queda en capacidad de campo.');
  assert.deepEqual(log.irrigationPreview(snap(), '2026-11-09', 5, false), {
    water: '≈ 4,7 mm de agua · 112 L',
    left: 'El déficit queda en 3,8 mm.',
  });
  assert.equal(log.irrigationPreview(snap(), '2026-11-08', 5, true).left, 'El cálculo se rehace desde ayer.');
  assert.equal(log.irrigationPreview(snap(), '2026-11-07', 5, true).left, 'El cálculo se rehace desde anteayer.');
  assert.match(log.irrigationPreview(snap(), '2026-10-01', 5, false).left, /no hay datos para corregir el cálculo/);
});

test('avisa si ese día ya hay un riego anotado', () => {
  const s = snap({ irrigations: [event('2026-11-08', 5, { minutes: 5 }), event('2026-11-09', 2, { minutes: 2 })] });
  assert.equal(log.alreadyWatered(s, '2026-11-08'), 'Ese día ya hay un riego anotado (5 min).');
  assert.equal(log.alreadyWatered(s, '2026-11-09'), 'Hoy ya hay un riego anotado (2 min).');
  assert.equal(log.alreadyWatered(s, '2026-11-07'), null);
});

test('lo que dice el pasto del último riego: hoy, ayer o hace cuántos días', () => {
  const said = (...dates) => log.lastWateredText(snap({ irrigations: dates.map((d) => event(d, 8)) }));
  assert.equal(said(), 'Aún no anotas ningún riego 🌱');
  assert.equal(said('2026-11-03', '2026-11-09'), 'Hoy ya me regaste 💧');
  assert.equal(said('2026-11-08'), 'Me regaste ayer 💧');
  assert.equal(said('2026-10-30'), 'Me regaste hace 10 días 💧');
  assert.equal(log.lastWateredText(null), 'Aún no anotas ningún riego 🌱');
});

test('nombres de los días', () => {
  assert.deepEqual(
    log.logDayOptions('2026-11-01').map((d) => d.date),
    ['2026-11-01', '2026-10-31', '2026-10-30'],
  );
  assert.equal(log.shortDay('2026-11-03'), 'Mar 3/11');
  assert.equal(log.ofDay('2026-11-09', '2026-11-09'), 'de hoy');
  assert.equal(log.ofDay('2026-11-08', '2026-11-09'), 'de ayer');
  assert.equal(log.ofDay('2026-11-02', '2026-11-09'), 'del lunes 2');
});

test('lista por mes: del más nuevo al más antiguo, con minutos, litros y costo', () => {
  const events = [
    event('2026-10-30', 9.3),
    event('2026-11-02', 10, { minutes: 11, source: 'timer' }),
    event('2026-11-08', 8, { minutes: 9, dayOnly: true }),
    event('2026-11-09', 4, { minutes: 4, source: 'notification' }),
  ];
  const [november, october] = log.irrigationMonths(events, settings, '2026-11-09');
  assert.equal(november.label, 'Noviembre 2026');
  assert.equal(november.summary, '3 riegos · 24 min');
  assert.equal(november.water, '22 mm · 528 L · $ 634'); // 0,528 m³ × 1.200
  assert.deepEqual(
    november.rows.map((r) => [r.day, r.minutes, r.water, r.detail]),
    [
      ['Hoy', 4, '4 mm · 96 L', '07:00 h · desde el aviso'],
      ['Ayer', 9, '8 mm · 192 L', 'anotado después'],
      ['Lunes 2', 11, '10 mm · 240 L', '07:00 h · con el cronómetro'],
    ],
  );
  // Los registros antiguos no guardaban los minutos: salen del agua.
  assert.deepEqual([october.label, october.summary, october.rows[0].minutes], ['Octubre 2026', '1 riego · 10 min', 10]);
  // Sin superficie o sin precio, solo lo que se sabe.
  assert.equal(log.waterText(22, { sprinklerRateMmMin: 1 }), '22 mm');
  assert.equal(log.waterText(22, { sprinklerRateMmMin: 1, lawnAreaM2: 24 }), '22 mm · 528 L');
  assert.equal(log.waterText(22, { sprinklerRateMmMin: 1, waterPriceM3: 900 }), '22 mm');
  assert.deepEqual(log.irrigationMonths([], settings, '2026-11-09'), []);
});

test('CSV: con punto y coma y coma decimal, como lo abre Excel en español', () => {
  const csv = log.irrigationsCsv(
    [event('2026-11-02', 10.2, { minutes: 11, source: 'timer' }), event('2026-11-08', 8, { dayOnly: true })],
    settings,
  );
  assert.equal(
    csv,
    'fecha;hora;minutos;mm;litros;origen\n2026-11-02;07:00;11;10,2;245;con el cronómetro\n2026-11-08;;9;8;192;anotado después\n',
  );
});
