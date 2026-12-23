// Avisos: qué se deja programado para los próximos días y qué se quita.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as a from '../src/app/core/alerts.ts';
import { DEFAULT_SETTINGS, evaluate, startOverseed } from '../src/app/core/irrigation-core.ts';
import { usualTime } from '../src/app/core/usual-time.ts';
import { addDays, atTime } from '../src/app/core/dates.ts';

process.env.TZ = 'America/Santiago';

// Martes 13 de enero de 2026: Kc 0,85 y ET0 4 → el pasto consume 3,4 mm al día. Umbral 8 mm, aspersor 0,6 mm/min.
const TODAY = '2026-01-13';
const D = (n) => addDays(TODAY, n);
const wx = (n, o = {}) => ({ date: D(n), et0Mm: 4, precipitationMm: 0, precipitationProbMax: 0, tempMaxC: 28, windMaxKmh: 10, ...o });
const week = Array.from({ length: 9 }, (_, i) => wx(i - 1));
const S = DEFAULT_SETTINGS;
const st = (o = {}) => ({ deficitMm: 0, asOf: TODAY, source: 'model', ...o });
const at = (hour, minute = 0) => atTime(TODAY, { hour, minute });
const plan = (o = {}) => a.planNotifications({ state: st(), weather: week, settings: S, now: at(5), ...o });
const mornings = (p) => p.notifications.filter((n) => n.channelId === a.CHANNEL.morning || n.channelId === a.CHANNEL.info);
const hhmm = (d) => [d.getHours(), d.getMinutes()];

test('aviso de la mañana: los textos pedidos', () => {
  const ev = evaluate(st({ deficitMm: 10.2 }), week, S, TODAY);
  const n = a.morningNotification(ev, atTime(TODAY, a.MORNING));
  assert.equal(n.title, '💧 Hoy toca regar el pasto (17 min)');
  assert.equal(n.body, 'Déficit acumulado: 10.2 mm | ETc ayer: 3.4 mm | Temp máx hoy: 28°C.');
  assert.equal(n.actions, true);
  // El aviso lleva su día y su agua: "Ya regué" anota ese riego aunque se toque después.
  assert.equal(n.date, TODAY);
  assert.equal(n.mm, 10.2);
});

test('nunca se avisa de regar fuera de 06:30–08:30', () => {
  assert.deepEqual(hhmm(a.clampToIrrigationWindow(at(22))), [8, 30]);
  assert.deepEqual(hhmm(a.clampToIrrigationWindow(at(3))), [6, 30]);
  assert.deepEqual(a.morningTimeOf({}), { hour: 6, minute: 30 });
  assert.deepEqual(a.morningTimeOf({ morningTime: '07:15' }), { hour: 7, minute: 15 });
  assert.deepEqual(a.morningTimeOf({ morningTime: '05:00' }), { hour: 6, minute: 30 }); // nunca antes
  assert.deepEqual(a.morningTimeOf({ morningTime: '21:00' }), { hour: 8, minute: 30 }); // nunca de noche
  assert.deepEqual(a.morningTimeOf({ morningTime: 'basura' }), { hour: 6, minute: 30 });
});

test('quedan programados siete días: si Android no deja trabajar a la app, siguen llegando', () => {
  const p = plan();
  const list = mornings(p);
  assert.deepEqual(
    list.map((n) => n.date),
    [0, 1, 2, 3, 4, 5, 6].map(D),
  );
  assert.equal(p.morningUntil, D(6));
  assert.ok(list.every((n) => hhmm(n.at).join() === '6,30' && n.at.toDateString() === atTime(n.date, a.MORNING).toDateString()));
  // Un id por día de la semana, sin repetir: programar los de mañana no borra el de hoy.
  assert.equal(new Set(p.notifications.map((n) => n.id)).size, p.notifications.length);
  // 0 → 3,4 → 6,8 → 10,2 el viernes: toca regar; sin riego, los días siguientes también.
  assert.deepEqual(
    list.map((n) => /toca regar/.test(n.title)),
    [false, false, false, true, true, true, true],
  );
  assert.match(list[0].body, /Próximo riego estimado: viernes\./);
  // Los de más adelante cuentan de cuándo es el cálculo.
  assert.doesNotMatch(list[1].body, /Calculado/);
  assert.match(list[2].body, /Calculado el martes: abre la app para actualizarlo\.$/);
  // Con menos pronóstico, menos avisos.
  assert.equal(mornings(plan({ weather: week.slice(0, 4) })).length, 3);
});

test('hora del aviso: hoy si aún no pasa; dentro de la ventana sale enseguida solo si no había uno programado', () => {
  const s = { ...S, morningTime: '07:45' };
  const early = mornings(plan({ settings: s, now: at(7) }))[0];
  assert.deepEqual([early.date, ...hhmm(early.at)], [TODAY, 7, 45]);
  // 07:50, recién instalada: en unos segundos.
  const late = mornings(plan({ settings: s, now: at(7, 50) }))[0];
  assert.deepEqual([late.date, late.at.getTime() - at(7, 50).getTime()], [TODAY, 5000]);
  // Ya salió (estaba programado): el siguiente es mañana y el de hoy no se quita de la pantalla.
  const planned = plan({ settings: s, now: at(7, 50), state: st({ lastMorningScheduledFor: D(6) }) });
  assert.equal(mornings(planned)[0].date, D(1));
  assert.ok(!planned.cancel.includes(a.alertId('morning', TODAY)));
  assert.equal(mornings(plan({ settings: s, now: at(15) }))[0].date, D(1));
});

test('pospuesto o ya regado: se quitan los avisos de hoy', () => {
  const snoozed = plan({ state: st({ deficitMm: 9, snoozedDate: TODAY }) });
  assert.ok(snoozed.notifications.every((n) => n.date !== TODAY));
  const ids = a.alertIdsOf(TODAY);
  assert.ok(ids.every((id) => snoozed.cancel.includes(id)));

  // A las 09:00 el de la mañana está en pantalla: se queda, salvo que ya se haya regado.
  const thirsty = { state: st({ deficitMm: 9 }), now: at(9) };
  assert.ok(!plan(thirsty).cancel.includes(a.alertId('morning', TODAY)));
  const done = plan({ ...thirsty, state: st({ deficitMm: 0 }), irrigations: [{ date: TODAY }] });
  assert.ok(done.cancel.includes(a.alertId('morning', TODAY)));
  // Siempre se quitan los de versiones anteriores, que tenían un id fijo.
  assert.ok(a.LEGACY_ALERT_IDS.every((id) => done.cancel.includes(id)));
  // Nada queda a la vez programado y cancelado.
  for (const p of [snoozed, done]) assert.ok(p.notifications.every((n) => !p.cancel.includes(n.id)));
});

test('"¿Regaste hoy?" a las 20:30, solo si tocaba regar y no se anotó nada', () => {
  const reminders = (o) => plan(o).notifications.filter((n) => n.channelId === a.CHANNEL.reminder);
  const thirsty = { state: st({ deficitMm: 9 }), now: at(12) };
  const [today] = reminders(thirsty);
  assert.deepEqual([today.date, ...hhmm(today.at), today.mm, today.actions], [TODAY, 20, 30, 9, true]);
  assert.match(today.body, /Tocaba regar 15 min y no hay ningún riego anotado/);
  const isToday = (n) => n.date === TODAY;
  assert.ok(!reminders({ ...thirsty, irrigations: [{ date: TODAY }] }).some(isToday)); // ya se anotó
  assert.ok(!reminders({ ...thirsty, state: st({ deficitMm: 9, snoozedDate: TODAY }) }).some(isToday)); // pospuesto
  assert.ok(!reminders({ ...thirsty, now: at(21) }).some(isToday)); // tarde para preguntar
  assert.equal(reminders({ state: st(), weather: week.slice(0, 3) }).length, 0); // no tocaba
  assert.equal(reminders({ ...thirsty, settings: { ...S, logReminder: false } }).length, 0); // apagado en Ajustes
});

test('a quien riega de noche se le avisa a su hora, con los minutos de ese momento', () => {
  const night = (n) => ({ date: D(n), at: atTime(D(n), { hour: 22, minute: 4 }).toISOString(), mm: 8, source: 'timer' });
  const thirsty = { state: st({ deficitMm: 9, startMm: 9 }), now: at(12), irrigations: [night(-7), night(-4)] };
  const reminders = (o) => plan({ ...thirsty, ...o }).notifications.filter((n) => n.channelId === a.CHANNEL.reminder);
  const [today] = reminders();
  assert.deepEqual([today.date, ...hhmm(today.at), today.actions], [TODAY, 22, 0, true]);
  assert.equal(today.title, '💧 Es tu hora de regar (21 min)'); // 9 mm y los 3,4 del día
  assert.ok(Math.abs(today.mm - 12.4) < 1e-9);
  // A las 21:00 sigue por salir; a las 22:30 puede estar en pantalla y no se quita.
  assert.equal(reminders({ now: at(21) })[0].date, TODAY);
  assert.ok(!plan({ ...thirsty, now: at(22, 30) }).cancel.includes(a.alertId('reminder', TODAY)));
  // Quien riega temprano recibe la pregunta de siempre.
  const early = { date: D(-2), at: atTime(D(-2), { hour: 7, minute: 0 }).toISOString(), mm: 8, source: 'manual' };
  assert.deepEqual(hhmm(reminders({ irrigations: [early] })[0].at), [20, 30]);
});

test('hora habitual: la que más se repite de las últimas, sin contar las que no se saben', () => {
  const e = (n, hour, minute = 0, o = {}) => ({
    date: D(n),
    at: atTime(D(n), { hour, minute }).toISOString(),
    mm: 5,
    source: 'manual',
    ...o,
  });
  assert.equal(usualTime([]), null);
  assert.equal(
    usualTime([e(-1, 22, 0, { dayOnly: true }), e(-2, 22, 0, { source: 'notification' }), e(-3, 22, 0, { guessed: true })]),
    null,
  );
  assert.deepEqual(usualTime([e(-1, 22, 10)]), { hour: 22, minute: 15 });
  assert.deepEqual(usualTime([e(-9, 21, 50), e(-6, 22, 20), e(-3, 7), e(-1, 22, 5)]), { hour: 22, minute: 0 });
  // Cambio de costumbre: manda lo reciente.
  const moved = [e(-20, 22), e(-18, 22), e(-16, 22), e(-6, 7), e(-4, 7, 10), e(-2, 7, 5), e(-1, 7)];
  assert.deepEqual(usualTime(moved), { hour: 7, minute: 0 });
  assert.deepEqual(usualTime([e(-1, 23, 59)]), { hour: 23, minute: 45 });
});

test('modo resiembra: aviso de las 13:00 solo con 20 °C o más, mientras dure', () => {
  const seeds = (o) => plan({ now: at(9), ...o }).notifications.filter((n) => n.channelId === a.CHANNEL.overseed);
  const state = startOverseed(st(), D(-7), 'patches'); // termina en dos días
  const list = seeds({ state });
  assert.deepEqual(
    list.map((n) => [n.date, ...hhmm(n.at)]),
    [0, 1, 2].map((n) => [D(n), 13, 0]),
  );
  assert.equal(list[0].body, a.OVERSEED_MESSAGE);
  assert.equal(seeds({ state, weather: week.map((w) => ({ ...w, tempMaxC: 15 })) }).length, 0);
  assert.equal(seeds({ state, now: at(14) })[0].date, D(1)); // hoy ya pasó
});

test('corte y abono: se suman al aviso de la mañana del día que toca', () => {
  // Enero: se corta cada 10 días. Último corte hace 9: toca mañana y se repite cada dos días.
  const care = { mow: { done: [D(-9)] } };
  const lines = mornings(plan({ care })).map((n) => /✂️ Toca cortar el pasto\./.test(n.body));
  assert.deepEqual(lines, [false, true, false, true, false, true, false]);
  const off = mornings(plan({ care: { mow: { ...care.mow, remind: false } } }));
  assert.ok(off.every((n) => !n.body.includes('✂️')));
  // Con la resiembra en curso no se manda a cortar.
  const seeding = mornings(plan({ care, state: startOverseed(st(), TODAY, 'patches') }));
  assert.ok(seeding.every((n) => !n.body.includes('✂️')));
});
