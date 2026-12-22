// Cronómetro «Regar ahora»: cuenta, pausa, partes, avisos y el riego que queda anotado.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as t from '../src/app/core/watering-timer.ts';

process.env.TZ = 'America/Santiago';

const MIN = 60_000;
const T0 = Date.parse('2026-11-09T07:00:00-03:00');
const full = t.startTimer(T0, { targetMin: 11, mm: 10.2, parts: 1 });

test('cuenta hacia atrás y termina a su hora', () => {
  assert.equal(t.endsAt(full), T0 + 11 * MIN);
  assert.deepEqual(t.timerView(full, T0), { left: '11:00', pct: 0, paused: false, detail: 'Termina a las 07:11', part: null });
  const v = t.timerView(full, T0 + 5.5 * MIN);
  assert.equal(v.left, '05:30');
  assert.equal(v.pct, 50);
  assert.equal(t.isDone(full, T0 + 11 * MIN - 1), false);
  assert.equal(t.isDone(full, T0 + 11 * MIN), true);
});

test('al completarse se anota el agua recomendada y la hora en que terminó, aunque la app se abra después', () => {
  const later = T0 + 3 * 60 * MIN;
  assert.deepEqual(t.wateredSoFar(full, later), { date: '2026-11-09', at: T0 + 11 * MIN, minutes: 11, mm: 10.2, source: 'timer' });
  // Con minutos elegidos a mano, el agua sale de los minutos (la calcula el motor).
  const custom = t.startTimer(T0, { targetMin: 5, parts: 1 });
  assert.deepEqual(t.wateredSoFar(custom, later), { date: '2026-11-09', at: T0 + 5 * MIN, minutes: 5, source: 'timer' });
});

test('terminar antes anota lo regado; un toque por error, nada', () => {
  assert.deepEqual(t.wateredSoFar(full, T0 + 4.5 * MIN), {
    date: '2026-11-09',
    at: T0 + 4.5 * MIN,
    minutes: 4.5,
    source: 'timer',
  });
  assert.equal(t.wateredSoFar(full, T0 + 20_000), null);
});

test('pausar corre el final y no cuenta el tiempo detenido', () => {
  const paused = t.pauseTimer(full, T0 + 4 * MIN);
  assert.equal(t.endsAt(paused), null);
  assert.equal(t.timerView(paused, T0 + 30 * MIN).left, '07:00');
  assert.equal(t.timerView(paused, T0 + 30 * MIN).detail, 'En pausa · van 4 min');
  assert.deepEqual(t.wateringAlerts(paused, T0 + 4 * MIN), []);
  const resumed = t.resumeTimer(paused, T0 + 10 * MIN);
  assert.equal(t.endsAt(resumed), T0 + 17 * MIN);
  assert.equal(t.elapsedOf(resumed, T0 + 12 * MIN), 6 * MIN);
  // Pausar o seguir dos veces no cambia nada.
  assert.equal(t.pauseTimer(paused, T0 + 5 * MIN), paused);
  assert.equal(t.resumeTimer(resumed, T0 + 11 * MIN), resumed);
});

test('una pausa olvidada se da por terminada a las dos horas, con lo que se alcanzó a regar', () => {
  const paused = t.pauseTimer(full, T0 + 4 * MIN);
  assert.equal(t.isDone(paused, T0 + 60 * MIN), false);
  assert.equal(t.isDone(paused, T0 + 124 * MIN), true);
  assert.deepEqual(t.wateredSoFar(paused, T0 + 200 * MIN), {
    date: '2026-11-09',
    at: T0 + 4 * MIN,
    minutes: 4,
    source: 'timer',
  });
});

test('por partes: avisa cuándo pasar a la siguiente zona y cuándo cerrar la llave', () => {
  const parts = t.startTimer(T0, { targetMin: 11, parts: t.HAND_PARTS });
  const alerts = t.wateringAlerts(parts, T0);
  assert.deepEqual(
    alerts.map((x) => [x.part, (x.at - T0) / MIN]),
    [
      [2, 2.75],
      [3, 5.5],
      [4, 8.25],
      [null, 11],
    ],
  );
  assert.equal(alerts[0].title, '🔄 Cambia de parte: 2 de 4');
  assert.match(alerts[0].body, /2 min 45 s cada una/);
  assert.equal(alerts[3].title, '✅ Riego listo: cierra la llave');
  assert.equal(t.timerView(parts, T0 + 6 * MIN).part, 'Parte 3 de 4');
  assert.equal(t.timerView(parts, T0 + 11 * MIN).part, 'Parte 4 de 4');
  // Tras una pausa solo quedan los que faltan, corridos.
  const resumed = t.resumeTimer(t.pauseTimer(parts, T0 + 6 * MIN), T0 + 10 * MIN);
  assert.deepEqual(
    t.wateringAlerts(resumed, T0 + 10 * MIN).map((x) => [x.part, (x.at - T0) / MIN]),
    [
      [4, 12.25],
      [null, 15],
    ],
  );
  assert.equal(t.durationText(2), '2 min');
  assert.equal(t.durationText(0.5), '30 s');
});

test('mientras se riega, los avisos lo dan por hecho', () => {
  assert.deepEqual(t.wateringUnderway(full, T0 + MIN), { date: '2026-11-09', at: T0 + 11 * MIN, minutes: 11, mm: 10.2, source: 'timer' });
  const paused = t.pauseTimer(full, T0 + 4 * MIN);
  assert.equal(t.wateringUnderway(paused, T0 + 5 * MIN).minutes, 4);
  assert.equal(t.wateringUnderway(t.pauseTimer(full, T0 + 10_000), T0 + MIN), null);
});

test('los avisos van en el propio cronómetro, para que el widget los programe sin abrir la app', () => {
  const parts = t.startTimer(T0, { targetMin: 8, mm: 5, parts: 2 });
  assert.deepEqual(
    parts.alerts.map((a) => [a.part, a.afterMs / MIN]),
    [
      [2, 4],
      [null, 8],
    ],
  );
  // Uno guardado por una versión anterior no los trae: se calculan igual.
  const { alerts, ...old } = parts;
  assert.equal(alerts.length, 2);
  assert.deepEqual(t.wateringAlerts(old, T0), t.wateringAlerts(parts, T0));
});

test('riegos empezados desde el widget: el worker los cuenta hasta que la app los anota', () => {
  const rate = 0.6;
  const events = t.withTimers([], [full], rate, T0 + MIN);
  assert.deepEqual(events, [{ date: '2026-11-09', at: new Date(T0 + 11 * MIN).toISOString(), mm: 10.2, minutes: 11, source: 'timer' }]);
  // La app ya había entregado ese riego como si se completara; luego se pausó desde el widget: vale lo regado.
  const paused = t.pauseTimer(full, T0 + 5 * MIN);
  const [only, ...rest] = t.withTimers(events, [paused], rate, T0 + 6 * MIN);
  assert.deepEqual([only.minutes, only.mm, rest.length], [5, 3, 0]);
  // Cancelado (la pausa «de hace mucho» que deja el widget): no cuenta.
  assert.deepEqual(t.withTimers(events, [{ ...t.pauseTimer(full, T0 + 5_000), pausedAt: 0 }], rate, T0 + 6 * MIN), []);
  // Dos sin anotar, y los de antes quedan.
  const before = { date: '2026-11-05', at: new Date(T0 - 96 * 60 * MIN).toISOString(), mm: 8, minutes: 13, source: 'timer' };
  const second = t.startTimer(T0 + 60 * MIN, { targetMin: 5, parts: 1 });
  assert.equal(t.withTimers([before], [full, second], rate, T0 + 90 * MIN).length, 3);
});
