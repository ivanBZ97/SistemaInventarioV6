// Racha y logros: días seguidos sin que el pasto pase sed, flores y medallas.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as p from '../src/app/core/progress.ts';
import { addDays } from '../src/app/core/dates.ts';

process.env.TZ = 'America/Santiago';

const TODAY = '2026-12-22';
const D = (n, from = TODAY) => addDays(from, n);
/** Historial de `n` días hasta ayer; `dry`: los que amanecieron muy secos. Umbral 8 mm: con sed, sobre 12. */
const history = (n, dry = [], today = TODAY) =>
  Array.from({ length: n }, (_, i) => ({
    date: D(i - n, today),
    startMm: dry.includes(i - n) ? 13 : 9,
    etcMm: 4,
    effectiveRainMm: 0,
  }));
const input = (o = {}) => ({ history: history(5), state: { deficitMm: 4 }, irrigations: [], care: {}, thresholdMm: 8, today: TODAY, ...o });
const streak = (progress, today = TODAY) => p.streakOf(progress, today);

test('cuenta los días seguidos, con hoy; un atraso corto no la corta', () => {
  assert.deepEqual(streak(p.updateProgress(p.NO_PROGRESS, input())), { days: 6, best: 6 });
  // Hace 3 días pasó sed: van dos días y hoy.
  assert.deepEqual(streak(p.updateProgress(p.NO_PROGRESS, input({ history: history(9, [-3]) }))), { days: 3, best: 6 });
  // Hoy amaneció muy seco (aunque ya se haya regado).
  assert.equal(streak(p.updateProgress(p.NO_PROGRESS, input({ state: { deficitMm: 0, startMm: 14 } }))).days, 0);
  assert.deepEqual(streak(p.NO_PROGRESS), { days: 0, best: 0 });
});

test('sigue más allá de los 30 días del historial y recuerda las rachas pasadas', () => {
  let progress = p.updateProgress(p.NO_PROGRESS, input({ history: history(30, [-20]) }));
  assert.deepEqual(streak(progress), { days: 20, best: 20 });
  // Cuarenta días después, el día seco ya no está en el historial, pero se recuerda.
  const later = D(40);
  progress = p.updateProgress(progress, input({ history: history(30, [], later), today: later }));
  assert.deepEqual(progress.dry, [D(-20)]);
  assert.deepEqual(streak(progress, later), { days: 60, best: 60 });
});

test('anotar después un riego que faltó arregla la racha', () => {
  const broken = p.updateProgress(p.NO_PROGRESS, input({ history: history(9, [-2]) }));
  assert.equal(streak(broken).days, 2);
  const fixed = p.updateProgress(broken, input({ history: history(9) }));
  assert.deepEqual(fixed.dry, []);
  assert.equal(streak(fixed).days, 10);
});

test('cada flor nace a su tiempo', () => {
  assert.deepEqual(p.flowersFor(2), []);
  assert.deepEqual(p.flowersFor(7), ['violet', 'tulip']);
  assert.equal(p.flowersFor(60).length, 5);
  const view = (n) => {
    const i = input({ history: history(n - 1) });
    return p.progressView(p.updateProgress(p.NO_PROGRESS, i), i);
  };
  assert.equal(view(5).next, 'En 2 días nacen tulipanes');
  assert.equal(view(6).next, 'Mañana nacen tulipanes');
  assert.equal(view(5).note, 'seguidos sin pasar sed');
});

test('logros: se ganan con los registros y no se pierden', () => {
  const at = (n, hour) => ({ date: D(n), at: new Date(`${D(n)}T${hour}:00:00-03:00`).toISOString(), mm: 8, source: 'manual' });
  const irrigations = [at(-9, '07'), at(-7, '08'), at(-5, '06'), at(-3, '07'), { ...at(-1, '07'), dayOnly: true }];
  const first = p.updateProgress(p.NO_PROGRESS, input({ irrigations }));
  assert.deepEqual(Object.keys(first.earned), ['first']); // el anotado después no cuenta como temprano
  const rain = history(6).map((d, i) => ({ ...d, effectiveRainMm: i === 2 ? 6 : 0 }));
  const more = p.updateProgress(
    first,
    input({ history: rain, irrigations: [...irrigations, { ...at(0, '07'), source: 'timer' }], care: { mow: { done: ['a', 'b', 'c'] } } }),
  );
  assert.deepEqual(Object.keys(more.earned).sort(), ['early', 'first', 'mow', 'rain', 'timer', 'week']);
  assert.deepEqual(p.updateProgress(more, input()).earned, more.earned);
  const view = p.progressView(first, input({ irrigations }));
  assert.equal(view.earned, 1);
  assert.equal(view.achievements.find((a) => a.id === 'early').progress, '4 de 5');
  assert.equal(view.achievements.find((a) => a.id === 'feed').progress, null);
});

test('el pasto celebra cada logro una vez', () => {
  const earned = { first: TODAY, week: TODAY };
  assert.equal(p.celebration({}, []), null);
  assert.equal(p.celebration(earned, []), '🏅 ¡Ya tienes 2 logros!');
  assert.equal(p.celebration(earned, ['first']), '🏅 ¡Logro nuevo: Semana verde!');
  assert.equal(p.celebration(earned, ['first', 'week']), null);
});
