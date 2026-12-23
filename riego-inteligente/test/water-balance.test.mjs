// Balance hídrico día a día: lo que se corrige de un día pasado (lluvia, riegos, ajustes) rehace los siguientes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as b from '../src/app/core/water-balance.ts';
import { DEFAULT_SETTINGS, evaluate, forecastNextIrrigation } from '../src/app/core/irrigation-core.ts';
import { addDays, atTime } from '../src/app/core/dates.ts';
import { forecastIsFresh, forecastUrl } from '../src/app/core/open-meteo.ts';
import { addMeasured, measuredFor } from '../src/app/core/measured-days.ts';
import { deficitCap, usefulWaterMm } from '../src/app/core/soil-water.ts';

process.env.TZ = 'America/Santiago';

// Viernes 20 de noviembre de 2026: Kc 0,8 y ET0 5 → el pasto consume 4 mm al día. Suelo franco: caben 22,5 mm.
const TODAY = '2026-11-20';
const D = (n) => addDays(TODAY, n);
const at = (n, hour = 8) => atTime(D(n), { hour, minute: 0 }).getTime();
const near = (a, e, msg) => assert.ok(Math.abs(a - e) < 1e-9, `${msg ?? ''} ${a} ≠ ${e}`);

const wx = (n, o = {}) => ({
  date: D(n),
  et0Mm: 5,
  precipitationMm: 0,
  precipitationProbMax: 0,
  tempMaxC: 27,
  windMaxKmh: 10,
  ...o,
});
/** Clima desde `from` hasta el pronóstico; `rain`: mm de lluvia por día (contando desde hoy). */
const weather = (from, rain = {}) => Array.from({ length: 7 - from }, (_, i) => wx(from + i, { precipitationMm: rain[from + i] ?? 0 }));
// Sin hora: antes de que salga el sol, cuando el pasto aún no gasta agua.
const watered = (n, mm, hour = 6) => ({ date: D(n), at: new Date(at(n, hour)).toISOString(), mm, source: 'manual' });
/** Balance de hace `-n` días, recién empezado ese día con `mm` de déficit. */
const start = (n, mm, o = {}) => ({
  state: { deficitMm: mm, startMm: mm, asOf: D(n), source: 'model', ...o },
  history: [],
  irrigations: [],
});
const settle = (ledger, o = {}) =>
  b.settleBalance({ ...ledger, weather: weather(-10), today: TODAY, factor: 1, capMm: 22.5, weatherFrom: TODAY, ...o });

// ───────────── Días que pasan ─────────────

test('cada día suma el consumo y resta la lluvia útil, sin bajar de 0', () => {
  const dry = settle(start(-2, 0));
  near(dry.state.deficitMm, 8);
  assert.equal(dry.state.asOf, TODAY);
  assert.deepEqual(
    dry.history.map((h) => [h.date, h.startMm, h.etcMm, h.effectiveRainMm]),
    [
      [D(-2), 0, 4, 0],
      [D(-1), 4, 4, 0],
    ],
  );
  assert.equal(settle(start(-2, 0), { weather: weather(-10, { [-1]: 30 }) }).state.deficitMm, 0);
  // El mismo día no cambia nada (ni se vuelve a guardar el historial).
  assert.equal(settle(dry).changed, false);
});

test('la lluvia que cayó sin abrir la app se descuenta: se pide el clima desde el último cálculo', () => {
  const ledger = start(-7, 3);
  const from = b.weatherNeededFrom(ledger.state, ledger.history);
  assert.equal(from, D(-7));
  assert.equal(b.pastDaysFor(from, TODAY), 7);
  assert.match(forecastUrl(-33.73, -70.77, 7), /&past_days=7&/);
  // Un pronóstico reciente que solo trae los dos últimos días ya no sirve.
  const hourly = { tempC: [], rhPct: [], windKmh: [] };
  const saved = (days) => ({ days: days.map((d) => ({ ...d, hourly })), elevationM: 450, fetchedAt: new Date(at(0)).toISOString() });
  assert.equal(forecastIsFresh(saved(weather(-2)), from, at(0, 9)), false);
  assert.equal(forecastIsFresh(saved(weather(-7)), from, at(0, 9)), true);
  assert.equal(forecastIsFresh(saved(weather(-7)), from, at(0, 12)), false); // más de 3 h
  // Guardado por una versión anterior, sin el clima por hora: se vuelve a pedir.
  assert.equal(forecastIsFresh({ ...saved([]), days: weather(-7) }, from, at(0, 9)), false);
  // 3 → 15 mm en tres días; hace cuatro llovieron 15 mm (12 útiles) → 7; y tres días más → 19.
  near(settle(ledger, { weather: weather(-7, { [-4]: 15 }) }).state.deficitMm, 19);
  // Con lo normal (abierta ayer) se piden cinco días (los del riesgo de hongos); tras meses, un mes.
  assert.equal(b.pastDaysFor(D(-1), TODAY), 5);
  assert.equal(b.pastDaysFor(D(-90), TODAY), 30);
  assert.equal(forecastIsFresh(saved(weather(-30)), D(-90), at(0, 9)), true);
});

test('el déficit tiene techo: el suelo no pierde más agua de la que guarda', () => {
  const settings = { thresholdMm: 8 };
  near(deficitCap(settings), 22.5); // franco, raíces de 15 cm
  near(settle(start(-10, 0), { capMm: deficitCap(settings) }).state.deficitMm, 22.5);
  // Tras el techo, la lluvia se nota desde el primer milímetro útil: 22,5 + 4 − 8 = 18,5.
  near(settle(start(-10, 0), { weather: weather(-10, { [-1]: 10 }) }).state.deficitMm, 18.5);
  // Un suelo que guarda poco: el techo no queda bajo el umbral fijado a mano (si no, nunca tocaría regar).
  const sand = { texture: 'sand', awcPct: 8, source: 'manual' };
  assert.equal(deficitCap({ thresholdMm: 12, soil: sand, lawnStage: 'young' }), 12);
  near(deficitCap({ thresholdMm: 12, thresholdAuto: true, soil: sand, lawnStage: 'young' }), 8);
  // La humedad útil: sobre 15 mm, como siempre, mientras no se elija el suelo.
  assert.equal(usefulWaterMm(settings), 15);
  near(usefulWaterMm({ thresholdMm: 8, thresholdAuto: true }), 22.5);
});

// ───────────── Riegos ─────────────

test('un riego de otro día rehace el balance desde ese día, y borrarlo lo deja como estaba', () => {
  const before = settle(start(-3, 6));
  near(before.state.deficitMm, 18);
  near(b.pastDeficit(before.history, [], D(-2)), 10); // lo que faltaba ese día
  assert.equal(b.pastDeficit(before.history, [], D(-20)), null);

  const event = watered(-2, 10);
  const after = settle({ ...before, irrigations: [event] });
  near(after.state.deficitMm, 8); // quedó en 0 y pasaron dos días
  assert.equal(after.changed, true);
  assert.equal(b.pastDeficit(after.history, [event], D(-2)), 0);
  assert.equal(after.state.resetDate, D(-2));

  near(settle({ ...after, irrigations: [] }).state.deficitMm, 18);
  // Regar menos de lo que faltaba deja el resto; más de lo que cabe no queda a favor.
  near(settle({ ...before, irrigations: [watered(-2, 6)] }).state.deficitMm, 12);
  near(settle({ ...before, irrigations: [watered(-2, 40)] }).state.deficitMm, 8);
});

test('los riegos de hoy descuentan uno tras otro; un resto de redondeo cuenta como repuesto', () => {
  const ledger = start(0, 8.04);
  assert.equal(settle({ ...ledger, irrigations: [watered(0, 8)] }).state.deficitMm, 0);
  near(settle({ ...ledger, irrigations: [watered(0, 3, 5), watered(0, 2.04)] }).state.deficitMm, 3);
});

// ───────────── La hora del riego ─────────────

test('el pasto gasta agua con el sol: nada antes de amanecer, la mitad a mediodía y todo al anochecer', () => {
  const share = (date, hour, minute = 0) => b.consumedShare(date, atTime(date, { hour, minute }).getTime());
  assert.deepEqual([share(TODAY, 0), share(TODAY, 6), share(TODAY, 22), share(TODAY, 23, 59)], [0, 0, 1, 1]);
  assert.ok(share(TODAY, 8) < 0.05 && share(TODAY, 10) < 0.2 && share(TODAY, 18) > 0.85);
  near(Math.round(share(TODAY, 13, 43) * 100), 50); // mediodía solar
  // En invierno el día es más corto y va una hora antes en el reloj.
  assert.equal(share('2026-06-21', 18), 1);
  assert.ok(share('2026-12-21', 18) < 0.92);
  assert.equal(b.consumedShare(TODAY, at(-1, 22)), 0);
  assert.equal(b.consumedShare(TODAY, at(1, 7)), 1);
});

test('regar a las 22:00 repone también lo que gastó ese día: al otro día amanece lleno', () => {
  // Ayer amaneció con 6 mm menos y gastó 4: a las 22:00 le faltaban 10.
  const night = settle({ ...start(-1, 6), irrigations: [watered(-1, 10, 22)] });
  assert.equal(night.state.deficitMm, 0);
  // Con la misma agua al amanecer, 4 mm no cabían y después gastó los 4 del día.
  near(settle({ ...start(-1, 6), irrigations: [watered(-1, 10)] }).state.deficitMm, 4);
  // Si no sobra agua, la hora no cambia nada.
  near(settle({ ...start(-1, 6), irrigations: [watered(-1, 5, 22)] }).state.deficitMm, 5);
  near(settle({ ...start(-1, 6), irrigations: [watered(-1, 5)] }).state.deficitMm, 5);
  // Lo que faltaba, según la hora.
  const { history } = settle(start(-1, 6));
  near(b.pastDeficit(history, [], D(-1), at(-1, 6)), 6);
  near(b.pastDeficit(history, [], D(-1), at(-1, 22)), 10);
  // Anotado sin hora: como al amanecer.
  near(settle({ ...start(-1, 6), irrigations: [{ ...watered(-1, 10, 22), dayOnly: true }] }).state.deficitMm, 4);
});

test('la evaluación de ahora suma lo gastado hoy, pero no adelanta el día de riego', () => {
  const settings = { ...DEFAULT_SETTINGS, thresholdMm: 8, sprinklerRateMmMin: 1 };
  const ev = (ledger, hour) => evaluate(ledger.state, weather(-1), settings, TODAY, hour === undefined ? undefined : new Date(at(0, hour)));
  const dry = settle(start(0, 6));
  assert.deepEqual([ev(dry, 6).deficitMm, ev(dry, 22).deficitMm, ev(dry, 22).minutes], [6, 10, 10]);
  assert.deepEqual([ev(dry, 22).status, ev(dry, 22).dawnDeficitMm], ['ok', 6]);
  near(ev(dry, 22).projectedDeficitMm, ev(dry).projectedDeficitMm);
  assert.equal(ev(dry, 22).etcLeftMm, 0);
  // Regado del todo a las 22:00: mañana amanece lleno; a las 6:00, con lo de un día.
  const night = settle({ ...start(0, 6), irrigations: [watered(0, 10, 22)] });
  assert.deepEqual([ev(night, 23).deficitMm, ev(night, 23).projectedDeficitMm, ev(night, 23).status], [0, 0, 'ok']);
  near(ev(settle({ ...start(0, 6), irrigations: [watered(0, 6)] }), 23).projectedDeficitMm, 4);
  const nextOf = (l) => forecastNextIrrigation(l.state, weather(-1), settings, TODAY);
  assert.equal(nextOf(night).daysAhead - nextOf(settle({ ...start(0, 6), irrigations: [watered(0, 6)] })).daysAhead, 1);
  // Un riego corto de noche no hace que toque regar esa misma noche.
  const short = settle({ ...start(0, 6), irrigations: [watered(0, 1, 22)] });
  assert.deepEqual([ev(short, 23).deficitMm, ev(short, 23).status], [9, 'ok']);
  assert.equal(nextOf(short).daysAhead, 1);
});

// ───────────── Correcciones ─────────────

test('corregir la lluvia de un día pasado: lo que dijo el modelo deja de contar por completo', () => {
  // 1 mm + 4 de consumo y 20 mm de lluvia según el modelo: el suelo queda lleno. En realidad no llovió: 5 mm.
  const model = settle(start(-1, 1), { weather: weather(-2, { [-1]: 20 }) });
  assert.equal(model.state.deficitMm, 0);
  near(settle(model, { rainOverrides: { [D(-1)]: 0 } }).state.deficitMm, 5);
  // La estación también corrige días ya cerrados; la corrección del usuario manda sobre ella.
  near(settle(model, { observedRain: { [D(-1)]: 5 } }).state.deficitMm, 1);
  near(settle(model, { observedRain: { [D(-1)]: 5 }, rainOverrides: { [D(-1)]: 0 } }).state.deficitMm, 5);
  // Antes de un riego que lo repuso todo, corregir la lluvia no cambia el déficit de hoy, pero sí el historial.
  const irrigated = settle({ ...start(-3, 5), irrigations: [watered(-1, 30)] });
  const fixed = settle(irrigated, { rainOverrides: { [D(-3)]: 10 } });
  near(fixed.state.deficitMm, irrigated.state.deficitMm);
  assert.equal(fixed.history[0].effectiveRainMm, 8);
});

test('ajuste a mano: reemplaza lo de ese día; la lluvia y los riegos de antes ya están incluidos', () => {
  const live = {
    date: TODAY,
    mm: 6,
    sinceMs: at(0, 0),
    lastAtMs: at(0, 12),
    lastHourMm: 0,
    rainingNow: false,
    hourly: [],
    steps: [[at(0, 9), 6]],
  };
  const irrigations = [watered(0, 3, 7), watered(0, 2, 15)];
  const now = settle({ ...start(0, 9), irrigations: irrigations.slice(0, 1) });
  const state = b.fixDeficit(now.state, { date: TODAY, at: at(0, 12), mm: 7, source: 'manual' }, live);
  assert.deepEqual(state.fixed, { date: TODAY, at: at(0, 12), mm: 7, rainMm: 6 });
  // El riego de las 07:00 ya estaba en el ajuste; el de las 15:00 no.
  const adjusted = settle({ state, history: now.history, irrigations });
  const noon = b.consumedShare(TODAY, at(0, 12));
  const afternoon = b.consumedShare(TODAY, at(0, 15));
  near(adjusted.state.deficitMm, 5 + 4 * (afternoon - noon)); // y lo que gastó entre las 12:00 y las 15:00
  assert.equal(adjusted.state.source, 'manual');
  // Al cerrar el día llovieron 10 mm: 6 estaban incluidos y los otros 4 aportan 3,2. 5 + lo que gastó desde las 12:00 − 3,2.
  const tomorrow = b.settleBalance({
    ...adjusted,
    weather: [wx(0, { precipitationMm: 10 }), wx(1)],
    today: D(1),
    factor: 1,
    capMm: 22.5,
    weatherFrom: D(1),
  });
  near(tomorrow.state.deficitMm, 5 + 4 * (1 - noon) - 3.2);
  assert.equal(tomorrow.state.source, 'model'); // desde ahí vuelve a ser un cálculo
  assert.equal(tomorrow.state.fixed, undefined);
  assert.deepEqual(tomorrow.history.at(-1).fixed, { at: at(0, 12), mm: 7, rainMm: 6 });
  // Y corregir después un día anterior al ajuste ya no lo mueve.
  assert.equal(tomorrow.state.resetAt, at(0, 15));
});

test('ET0 medida: corrige el consumo de un día cerrado una vez; cambiar la exposición no reescribe el pasado', () => {
  const model = settle(start(-1, 2));
  const measured = settle(model, { observedEt0: { [D(-1)]: 4 } });
  near(measured.state.deficitMm, 5.2); // 2 + 4 × 0,8
  assert.equal(settle(measured, { observedEt0: { [D(-1)]: 4 } }).changed, false);
  near(settle(measured, { observedEt0: { [D(-1)]: 4 }, factor: 0.65 }).state.deficitMm, 5.2);
});

test('días cerrados con el pronóstico (sin conexión) quedan provisorios y se corrigen al volver', () => {
  // El último pronóstico es de hace 3 días: lo de antes ya había terminado; lo demás era futuro.
  const offline = settle(start(-4, 0), { weather: weather(-4, { [-1]: 10 }), weatherFrom: D(-3) });
  assert.deepEqual(
    offline.history.map((h) => !!h.provisional),
    [false, true, true, true],
  );
  near(offline.state.deficitMm, 8); // 16 − 8 de la lluvia pronosticada
  assert.equal(b.weatherNeededFrom(offline.state, offline.history), D(-3));
  // De vuelta: no llovió y hubo menos consumo.
  const online = settle(offline, { weather: [wx(-3), wx(-2), wx(-1, { et0Mm: 2.5 }), wx(0)] });
  near(online.state.deficitMm, 14);
  assert.ok(online.history.every((h) => !h.provisional));
  assert.equal(b.weatherNeededFrom(online.state, online.history), TODAY);
});

test('sin clima no se cierran días, pero los riegos y ajustes cuentan', () => {
  const ledger = settle({ ...start(-2, 9), irrigations: [watered(-1, 5)] }, { weather: [] });
  assert.equal(ledger.state.asOf, D(-2));
  near(ledger.state.deficitMm, 4);
  assert.equal(ledger.history.length, 0);
  // Al volver el clima, cada cosa en su día: 9 + 4 − 5 + 4 = 12.
  near(settle(ledger).state.deficitMm, 12);
});

test('el historial guarda 30 días', () => {
  const ledger = b.settleBalance({
    ...start(-45, 0),
    weather: weather(-45),
    today: TODAY,
    factor: 1,
    capMm: 22.5,
    weatherFrom: TODAY,
  });
  assert.equal(ledger.history.length, 30);
  assert.equal(ledger.history[0].date, D(-30));
});

// ───────────── Datos de la versión anterior ─────────────

test('al actualizar la app el déficit de hoy no cambia, y los días pasados se pueden corregir', () => {
  // Como lo guardaba la versión anterior: sin el déficit con que empezó cada día.
  const day = (n, rain = 0) => ({ date: D(n), etcMm: 4, effectiveRainMm: rain });
  const old = {
    state: { deficitMm: 9, asOf: TODAY, source: 'manual', resetDate: D(-3), resetAt: at(-3, 6) },
    history: [day(-5), day(-4), day(-3), day(-2, 3), day(-1)],
    irrigations: [watered(-3, 11)],
  };
  const now = settle(old);
  near(now.state.deficitMm, 9);
  assert.equal(now.state.source, 'model'); // el "manual" era un riego, no un ajuste
  // Hacia atrás: 9 ← 5 ← 4 ← (riego de 11) 11 ← 7 ← 3.
  assert.deepEqual(
    now.history.map((h) => h.startMm),
    [3, 7, 11, 4, 5],
  );
  // Borrar ese riego lo suma de nuevo; corregir la lluvia de hace dos días también cuenta.
  near(settle({ ...now, irrigations: [] }).state.deficitMm, 20);
  near(settle(now, { rainOverrides: { [D(-2)]: 0 } }).state.deficitMm, 12);
});

test('al actualizar: un ajuste a mano reciente se respeta y lo anterior a él no se inventa', () => {
  const day = (n) => ({ date: D(n), etcMm: 4, effectiveRainMm: 0 });
  const adjusted = settle({
    state: { deficitMm: 10, asOf: TODAY, source: 'manual', resetDate: D(-2), resetAt: at(-2, 18) },
    history: [day(-4), day(-3), day(-2), day(-1)],
    irrigations: [],
  });
  near(adjusted.state.deficitMm, 10);
  // 10 ← 6 ← lo que marcaba a las 18:00: esa tarde ya casi no gastó más.
  const mm = 6 - 4 * (1 - b.consumedShare(D(-2), at(-2, 18)));
  assert.ok(mm > 5.5 && mm < 6, String(mm));
  assert.deepEqual(
    adjusted.history.map((h) => h.startMm),
    [undefined, undefined, mm, 6],
  );
  assert.deepEqual(adjusted.history[2].fixed, { at: at(-2, 18), mm });
  // Un ajuste de hoy mismo.
  const today = settle({
    state: { deficitMm: 7, asOf: TODAY, source: 'manual', resetDate: TODAY, resetAt: at(0, 7) },
    history: [day(-1)],
    irrigations: [],
  });
  near(today.state.deficitMm, 7);
  assert.equal(today.state.source, 'manual');
  assert.deepEqual(today.state.fixed, { date: TODAY, at: at(0, 7), mm: 7 });
});

// ───────────── Días medidos por la estación ─────────────

test('días medidos: los junta el worker, valen para la estación elegida y se olvidan al mes', () => {
  const settings = { dmc: { code: '330160' } };
  let measured = measuredFor(null, settings);
  measured = addMeasured(measured, [[D(-1), 3.2]], new Map([[D(-1), 4.1]]), TODAY);
  measured = addMeasured(
    measured,
    [
      [D(-2), 0],
      [D(-40), 9],
      [TODAY, 5],
    ],
    [],
    TODAY,
  );
  assert.deepEqual(measured, { source: '330160', rain: { [D(-1)]: 3.2, [D(-2)]: 0 }, et0: { [D(-1)]: 4.1 } });
  assert.equal(measuredFor(measured, settings), measured);
  assert.deepEqual(measuredFor(measured, { dmc: { code: '330071' } }), { source: '330071', rain: {}, et0: {} });
});
