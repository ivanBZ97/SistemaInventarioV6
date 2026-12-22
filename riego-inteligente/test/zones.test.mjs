// Zonas del pasto: cada parte recibe el agua que consume según su sol.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from '../src/app/core/zones.ts';
import { DEFAULT_SETTINGS, evaluate, litersFor, minutesFor } from '../src/app/core/irrigation-core.ts';
import { CHANNEL, planNotifications } from '../src/app/core/alerts.ts';
import { addDays, atTime } from '../src/app/core/dates.ts';
import { irrigationPreview, recommendedMinutes } from '../src/app/core/irrigation-log.ts';
import { partsOf, startTimer, timerView, wateredSoFar } from '../src/app/core/watering-timer.ts';
import { widgetData } from '../src/app/core/widget.ts';

process.env.TZ = 'America/Santiago';

const TODAY = '2026-01-13';
const NOW = atTime(TODAY, { hour: 7, minute: 0 });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
const zones = [
  { name: 'Sol', exposure: 'sun', areaM2: 12 },
  { name: 'Sombra', exposure: 'shade', areaM2: 12 },
];
// 24 m² a 0,5 mm/min: un caudal de 12 L/min.
const S = { ...DEFAULT_SETTINGS, sprinklerRateMmMin: 0.5, lawnAreaM2: 24, zones };

test('la sombra recibe 65 % del agua del sol, con el mismo caudal', () => {
  // 10 mm: 120 L al sol (10 min) y 78 L a la sombra (6,5 min).
  near(10 / z.wateringRate(S), 16.5);
  near(z.wateringArea(S) * 10, 198);
  const [sun, shade] = z.zoneShares(S);
  near(sun.share * 16.5, 10);
  near(shade.share * 16.5, 6.5);
  // El caudal no cambia: litros = minutos × 12.
  near((z.wateringArea(S) * 10) / (10 / z.wateringRate(S)), 12);
  assert.equal(z.zoneText(S, 17), 'Sol 10 min · Sombra 7 min');
});

test('el balance sigue a la zona que más consume', () => {
  assert.equal(z.exposureFactor(S), 1);
  assert.equal(z.exposureFactor({ exposure: 'sun', zones: [{ ...zones[1] }, { ...zones[1], exposure: 'partial' }] }), 0.8);
  // Todas iguales: lo mismo que regar todo el pasto con ese sol.
  const same = { ...S, zones: [zones[1], zones[1]] };
  near(z.wateringRate(same), 0.5);
  assert.equal(z.exposureFactor(same), 0.65);
});

test('una sola zona, o zonas sin tamaño, no cuentan: se riega todo por igual', () => {
  for (const bad of [undefined, [], [zones[0]], [zones[0], { ...zones[1], areaM2: 0 }], [zones[0], { ...zones[1], exposure: 'luna' }]]) {
    const s = { ...S, exposure: 'partial', zones: bad };
    assert.equal(z.exposureFactor(s), 0.8);
    assert.equal(z.wateringRate(s), 0.5);
    assert.equal(z.wateringArea(s), 24);
    assert.equal(z.zoneText(s, 10), null);
  }
  assert.equal(z.wateringArea({ zones }), undefined);
});

const weather = Array.from({ length: 9 }, (_, i) => ({
  date: addDays(TODAY, i - 1),
  et0Mm: 4,
  precipitationMm: 0,
  precipitationProbMax: 0,
  tempMaxC: 28,
  windMaxKmh: 10,
}));
const state = { deficitMm: 10, asOf: TODAY, source: 'model' };

test('la evaluación, el aviso y el registro usan los minutos por zona', () => {
  const ev = evaluate(state, weather, S, TODAY);
  assert.equal(ev.minutes, 17);
  assert.equal(ev.zones, 'Sol 10 min · Sombra 7 min');
  const [morning] = planNotifications({ state, weather, settings: S, now: atTime(TODAY, { hour: 5, minute: 0 }) }).notifications;
  assert.equal(morning.channelId, CHANNEL.morning);
  assert.match(morning.body, /Sol 10 min · Sombra 7 min\./);
  const snap = { settings: S, state, today: TODAY, evaluation: ev, history: [], irrigations: [] };
  assert.equal(recommendedMinutes(snap, TODAY), 17);
  assert.match(irrigationPreview(snap, TODAY, 17, true).water, /10 mm de agua · 198 L/);
  assert.equal(litersFor(10, z.wateringArea(S)), 198);
  // Sin zonas, todo como antes.
  const plain = evaluate(state, weather, { ...S, zones: undefined }, TODAY);
  assert.deepEqual([plain.minutes, plain.zones, minutesFor(10, 0.5)], [20, null, 20]);
});

test('el cronómetro pasa de zona cuando toca y dice cuál sigue', () => {
  const MIN = 60_000;
  const plan = { targetMin: 33, mm: 20, ...partsOf(S) };
  const t = startTimer(0, plan);
  // 33 min = 20 al sol + 13 a la sombra.
  assert.equal(t.parts, 2);
  assert.equal(Math.round(t.alerts[0].afterMs / MIN), 20);
  assert.deepEqual([t.alerts[0].title, t.alerts[0].body], ['🔄 Ahora riega: Sombra', '13 min en esta zona (2 de 2).']);
  assert.equal(t.alerts.at(-1).part, null);
  assert.equal(timerView(t, 19 * MIN).part, 'Sol (1 de 2)');
  assert.equal(timerView(t, 20 * MIN).part, 'Sombra (2 de 2)');
  assert.equal(wateredSoFar(t, 33 * MIN).mm, 20);
  // Con zonas no hace falta pedirlo; sin ellas, cuatro partes iguales si se riega a mano.
  assert.deepEqual(partsOf({ waterByParts: true }), { parts: 4 });
  assert.deepEqual(partsOf({}), { parts: 1 });
});

test('el botón del widget empieza el mismo riego por zonas', () => {
  const evaluation = evaluate(state, weather, S, TODAY);
  const { frames } = widgetData({ evaluation, next: null, state, irrigations: [], settings: S, today: TODAY, now: NOW });
  const { timer } = frames[0].start;
  assert.deepEqual([timer.targetMin, timer.parts, timer.zones.map((x) => x.name)], [17, 2, ['Sol', 'Sombra']]);
});
