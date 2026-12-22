// Corte y abono: cuándo toca de nuevo y qué se recuerda.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as care from '../src/app/core/lawn-care.ts';

test('corte según la estación: 7 días en primavera, 10 en verano, 14 en otoño y 21 en invierno', () => {
  const next = (date) => care.nextCare('mow', { done: [date] });
  assert.equal(next('2026-10-05'), '2026-10-12');
  assert.equal(next('2026-12-20'), '2026-12-30');
  assert.equal(next('2026-04-01'), '2026-04-15');
  assert.equal(next('2026-07-01'), '2026-07-22');
  assert.equal(care.nextCare('mow', { done: ['2026-10-05'], everyDays: 14 }), '2026-10-19'); // elegido a mano
  assert.equal(care.nextCare('mow', undefined), null);
  assert.equal(care.nextCare('mow', { done: [] }), null);
});

test('abono: cada 8 semanas en primavera y otoño; el calor del verano y el invierno se saltan', () => {
  const next = (date) => care.nextCare('feed', { done: [date] });
  assert.equal(next('2026-09-10'), '2026-11-05');
  assert.equal(next('2026-10-20'), '2027-03-01'); // caería el 15 de diciembre
  assert.equal(next('2026-12-10'), '2027-03-01'); // y el 4 de febrero
  assert.equal(next('2026-03-05'), '2026-04-30');
  assert.equal(next('2026-05-01'), '2026-09-01'); // y el 26 de junio
  assert.equal(care.nextCare('feed', { done: ['2026-10-20'], everyDays: 42 }), '2026-12-01');
});

test('anotar y borrar: en orden, sin repetir y sin perder los ajustes', () => {
  let task = care.markDone(undefined, '2026-11-09');
  task = care.markDone({ ...task, everyDays: 7, remind: false }, '2026-11-02');
  task = care.markDone(task, '2026-11-09');
  assert.deepEqual(task, { done: ['2026-11-02', '2026-11-09'], everyDays: 7, remind: false });
  assert.deepEqual(care.unmarkDone(task, '2026-11-09').done, ['2026-11-02']);
  assert.deepEqual(care.unmarkDone(undefined, '2026-11-09'), { done: [] });
});

test('recordatorio: el día que toca y después cada dos días (corte) o cada semana (abono), hasta anotarlo', () => {
  const lawn = { mow: { done: ['2026-11-02'] }, feed: { done: ['2026-09-14'] } }; // tocan el 9
  const on = (date, o = lawn, seeding = false) => care.careReminder(o, date, seeding);
  assert.equal(on('2026-11-08'), '');
  assert.equal(on('2026-11-09'), ' ✂️ Toca cortar el pasto. 🌿 Toca abonar el pasto (y regar después).');
  assert.equal(on('2026-11-10'), '');
  assert.equal(on('2026-11-11'), ' ✂️ Toca cortar el pasto.');
  assert.match(on('2026-11-16'), /abonar/);
  assert.equal(on('2026-11-11', { mow: { done: ['2026-11-02'], remind: false } }), '');
  assert.equal(on('2026-11-11', lawn, true), ''); // pasto recién sembrado: no se corta
  assert.equal(care.careReminder(undefined, '2026-11-11', false), ''); // sin anotar ninguno no se recuerda nada
});

test('textos del panel', () => {
  const view = (kind, done, today, seeding = false) => care.careView(kind, { [kind]: { done } }, today, seeding);
  assert.deepEqual(view('mow', ['2026-11-02'], '2026-11-04'), {
    kind: 'mow',
    title: 'Cortar el pasto',
    detail: 'Último corte: hace 2 días. El próximo, el lunes 9.',
    due: false,
  });
  assert.equal(view('mow', ['2026-11-02'], '2026-11-08').detail, 'Último corte: hace 6 días. El próximo, mañana.');
  assert.deepEqual(
    [view('mow', ['2026-11-02'], '2026-11-09').due, view('mow', ['2026-11-02'], '2026-11-12').detail],
    [true, 'Toca cortar: el último corte fue hace 10 días.'],
  );
  assert.equal(view('feed', ['2026-11-08'], '2026-11-09').detail, 'Último abono: ayer. El próximo, en marzo.');
  assert.equal(view('feed', ['2026-09-14'], '2026-11-10').detail, 'Toca abonar: el último abono fue hace 8 semanas.');
  assert.equal(view('mow', [], '2026-11-09').detail, 'Anota el último corte y te aviso cuándo toca el siguiente.');
  assert.match(view('mow', ['2026-10-01'], '2026-11-09', true).detail, /En resiembra: córtalo cuando el pasto nuevo mida unos 8 cm/);
});
