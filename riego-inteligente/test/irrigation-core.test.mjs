import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../src/app/core/irrigation-core.ts';

const wx = (date, o = {}) => ({
  date,
  et0Mm: 4,
  precipitationMm: 0,
  precipitationProbMax: 0,
  tempMaxC: 28,
  windMaxKmh: 10,
  ...o,
});
const state = (o = {}) => ({ deficitMm: 0, asOf: '2026-01-10', source: 'model', ...o });
const S = c.DEFAULT_SETTINGS;

test('Kc por estación (hemisferio sur)', () => {
  assert.equal(c.kcForDate('2026-10-05'), 0.8);
  assert.equal(c.kcForDate('2026-12-01'), 0.85);
  assert.equal(c.kcForDate('2026-02-01'), 0.85);
  assert.equal(c.kcForDate('2026-04-01'), 0.7);
  assert.equal(c.kcForDate('2026-07-01'), 0.55);
});

test('lluvia efectiva: 80 % solo si > 2 mm', () => {
  assert.equal(c.effectiveRain(2), 0);
  assert.equal(c.effectiveRain(1.5), 0);
  assert.equal(c.effectiveRain(10), 8);
});

test('evaluación: riega con déficit ≥ umbral y calcula minutos', () => {
  const w = ['10', '11', '12', '13'].map((d) => wx(`2026-01-${d}`));
  const ev = c.evaluate(state({ deficitMm: 0 }), w, S, '2026-01-13');
  assert.ok(Math.abs(ev.deficitMm - 10.2) < 1e-9);
  assert.equal(ev.status, 'irrigate');
  assert.equal(ev.minutes, 17); // 10.2 / 0.6
  assert.equal(c.minutesFor(9, 0.6), 15);
});

test('bloqueo por lluvia (prob ≥ 50 % o ≥ 4 mm) y aviso de viento', () => {
  const base = ['10', '11', '12', '13'].map((d) => wx(`2026-01-${d}`));
  const prob = [...base.slice(0, 3), wx('2026-01-13', { precipitationProbMax: 50 })];
  assert.equal(c.evaluate(state(), prob, S, '2026-01-13').status, 'paused_rain');
  const mm = [...base.slice(0, 3), wx('2026-01-13', { precipitationMm: 4 })];
  assert.equal(c.evaluate(state(), mm, S, '2026-01-13').status, 'paused_rain');
  const wind = [...base.slice(0, 3), wx('2026-01-13', { windMaxKmh: 26 })];
  assert.equal(c.evaluate(state(), wind, S, '2026-01-13').windWarning, true);
  assert.equal(c.evaluate(state({ deficitMm: 0 }), base.slice(0, 2), S, '2026-01-11').status, 'ok');
});

test('proyección de mañana descuenta la lluvia prevista de hoy', () => {
  const w = [wx('2026-01-12'), wx('2026-01-13', { precipitationMm: 10 })];
  const ev = c.evaluate(state({ asOf: '2026-01-13', deficitMm: 6 }), w, S, '2026-01-13');
  assert.equal(ev.deficitMm, 6); // hoy aún no cuenta la lluvia de hoy
  assert.equal(ev.effectiveRainTodayMm, 8);
  assert.ok(Math.abs(ev.projectedDeficitMm - (6 + 3.4 - 8)) < 1e-9);
  const small = c.evaluate(state({ asOf: '2026-01-13', deficitMm: 6 }), [wx('2026-01-13', { precipitationMm: 1.5 })], S, '2026-01-13');
  assert.equal(small.effectiveRainTodayMm, 0); // < 2 mm no cuenta
});

test('humedad útil: 0 mm → 100 %, 12 mm → 20 %', () => {
  assert.equal(c.humidityPct(0), 100);
  assert.equal(Math.round(c.humidityPct(12)), 20);
  assert.equal(c.humidityPct(40), 0); // nunca bajo cero
  assert.equal(c.humidityPct(9, 22.5), 60); // con el suelo elegido, sobre el agua que guarda
});

test('modo resiembra: dura 10 días', () => {
  const st = c.startOverseed(state({ asOf: '2026-01-13' }), '2026-01-13');
  assert.equal(st.overseedUntil, '2026-01-22');
  assert.equal(c.overseedDaysLeft(st, '2026-01-13'), 10);
  assert.equal(c.overseedDaysLeft(st, '2026-01-23'), 0);
});

test('distanceKm: Santiago ↔ Valparaíso ≈ 100 km; mismo punto = 0', () => {
  assert.equal(c.distanceKm(-33.59, -70.7, -33.59, -70.7), 0);
  const d = c.distanceKm(-33.45, -70.66, -33.05, -71.62);
  assert.ok(d > 95 && d < 115, String(d));
});

import * as lm from '../src/app/core/lawn-mood.ts';

test('pasto mascota: ánimo según lo cerca que esté de su umbral y la decisión', () => {
  // Con el umbral normal de 8 mm (humedades de 100, 70, 50, 46 y 20 %).
  assert.equal(lm.lawnMood(0, 8, 'ok'), 'happy');
  assert.equal(lm.lawnMood(4.5, 8, 'ok'), 'content');
  assert.equal(lm.lawnMood(7.5, 8, 'ok'), 'thirsty');
  assert.equal(lm.lawnMood(8.1, 8, 'irrigate'), 'thirsty');
  assert.equal(lm.lawnMood(8.1, 8, 'paused_rain'), 'thirsty');
  assert.equal(lm.lawnMood(12, 8, 'irrigate'), 'wilted');
  // El mismo déficit en un suelo que guarda poco es más grave.
  assert.equal(lm.lawnMood(4.5, 3.2, 'irrigate'), 'wilted');
  assert.deepEqual(
    [5, 8, 10].map((mm) => lm.drynessLevel(mm, 8)),
    ['good', 'warn', 'bad'],
  );
});

test('pasto mascota: escena del clima y frases', () => {
  const ev = { rainProbPct: 0, rainForecastMm: 0, windWarning: false, tempMaxC: 25 };
  assert.equal(lm.lawnScene(ev), 'sun');
  assert.equal(lm.lawnScene({ ...ev, rainProbPct: 60 }), 'rain');
  assert.equal(lm.lawnScene({ ...ev, rainForecastMm: 1 }), 'rain');
  assert.equal(lm.lawnScene({ ...ev, windWarning: true }), 'wind');
  assert.equal(lm.lawnScene({ ...ev, tempMaxC: 10 }), 'cloud');
  assert.ok(lm.lawnMessages('thirsty', 'sun', { minutes: 15, rainForecastMm: 0, windMaxKmh: 0 })[0].includes('15 min'));
  // Si viene lluvia, es lo primero que comenta; si hoy toca regar igual, primero pide agua.
  const rain = { minutes: 15, rainForecastMm: 12, windMaxKmh: 0 };
  assert.match(lm.lawnMessages('happy', 'rain', { ...rain, status: 'ok' })[0], /Viene lluvia \(12 mm\)/);
  assert.match(lm.lawnMessages('thirsty', 'rain', { ...rain, status: 'irrigate' })[0], /15 min/);
});

test('próximo riego: primer día con déficit ≥ umbral y sin lluvia', () => {
  // ETc = 4 × 0,85 = 3,4 mm/día (enero). Hoy 13 con 2 mm → 5,4 → 8,8 el día 15.
  const w = ['13', '14', '15', '16', '17'].map((d) => wx(`2026-01-${d}`));
  const n = c.forecastNextIrrigation(state({ asOf: '2026-01-13', deficitMm: 2 }), w, S, '2026-01-13');
  assert.equal(n.date, '2026-01-15');
  assert.equal(n.daysAhead, 2);
  assert.equal(n.minutes, 15); // 8,8 / 0,6
  assert.equal(n.beyondForecast, false);
  assert.equal(n.timeline.filter((d) => d.irrigate).length, 1);
});

test('próximo riego: la lluvia lo retrasa y el bloqueo lo salta', () => {
  const w = [wx('2026-01-13'), wx('2026-01-14', { precipitationMm: 10 }), wx('2026-01-15'), wx('2026-01-16'), wx('2026-01-17')];
  const n = c.forecastNextIrrigation(state({ asOf: '2026-01-13', deficitMm: 6 }), w, S, '2026-01-13');
  // 13: 6 ; 14: 9,4 pero llueve 10 (bloqueo) ; 15: 9,4+3,4−8 = 4,8 ; 16: 8,2 → riego
  assert.equal(n.date, '2026-01-16');
  assert.equal(n.delayedByRain, '2026-01-14');
  assert.equal(n.timeline[1].rainBlock, true);
});

test('próximo riego: hoy si ya toca; extrapola fuera del pronóstico', () => {
  const w = ['13', '14'].map((d) => wx(`2026-01-${d}`));
  assert.equal(c.forecastNextIrrigation(state({ asOf: '2026-01-13', deficitMm: 9 }), w, S, '2026-01-13').daysAhead, 0);
  const far = c.forecastNextIrrigation(state({ asOf: '2026-01-13', deficitMm: 0 }), w, S, '2026-01-13');
  assert.equal(far.beyondForecast, true);
  assert.equal(far.date, '2026-01-16'); // 0 → 3,4 → 6,8 → 10,2 al empezar el 16
  assert.equal(far.daysAhead, 3);
  assert.equal(far.minutes, 17);
  assert.equal(c.weekdayEs('2026-10-22'), 'jueves');
  assert.equal(c.longDateEs('2026-10-22'), 'jueves 22 de octubre');
});

test('el pasto no pide riego si la recomendación es no regar', () => {
  const ok = lm.lawnMessages('thirsty', 'sun', { minutes: 13, rainForecastMm: 0, windMaxKmh: 0, status: 'ok' });
  assert.ok(!ok.some((m) => m.includes('13 min')));
  const irrigate = lm.lawnMessages('thirsty', 'sun', { minutes: 13, rainForecastMm: 0, windMaxKmh: 0, status: 'irrigate' });
  assert.ok(irrigate[0].includes('13 min'));
});

test('lluvia corregida por el usuario: reemplaza a la de los días pasados, no a la de hoy', () => {
  const days = c.applyRainOverrides(
    [wx('2026-10-24', { precipitationMm: 3 }), wx('2026-10-25', { precipitationMm: 3 })],
    { '2026-10-24': 0, '2026-10-25': 0 },
    '2026-10-25',
  );
  assert.deepEqual(
    days.map((d) => d.precipitationMm),
    [0, 3],
  );
});

test('sin consumo (o con el suelo lleno todo el invierno) no se inventa una fecha de riego', () => {
  const w = [wx('2026-07-13', { et0Mm: 0 })];
  assert.equal(c.forecastNextIrrigation(state({ asOf: '2026-07-13' }), w, S, '2026-07-13'), null);
});
