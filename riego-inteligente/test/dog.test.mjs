// El perrito del jardín: ajustes, frases, y su dibujo y movimientos en el widget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as d from '../src/app/core/dog.ts';
import { widgetData } from '../src/app/core/widget.ts';
import { DEFAULT_SETTINGS } from '../src/app/core/irrigation-core.ts';
import { DOG_BOX, dogTree } from '../src/app/ui/dog/dog-art.ts';
import * as m from '../src/app/ui/dog/dog-motion.ts';
import { LOOP_MS } from '../src/app/ui/mascot/widget-motion.ts';

test('el perrito sale solo (bulldog francés y sin nombre), se puede quitar y aguanta datos raros', () => {
  assert.deepEqual(d.dogOf({}), { name: '', coat: 'bulldog' });
  assert.equal(d.dogOf({ dog: { hidden: true, name: 'Luna' } }), null);
  assert.deepEqual(d.dogOf({ dog: { name: '  Don   Peludo el Grande', coat: 'black' } }), { name: 'Don Peludo e', coat: 'black' });
  assert.equal(d.dogOf({ dog: { coat: 'verde' } }).coat, 'bulldog');
  assert.ok(d.dogLines({ name: 'Luna' }, 'happy').includes('¡Soy Luna!'));
  // Caben en una línea del widget.
  for (const name of ['', 'Maximilianoo'])
    for (const mood of ['happy', 'sad']) for (const t of d.dogLines({ name }, mood)) assert.ok(t.length <= 22, t);
});

test('el widget recibe al perrito en todos sus cuadros; dormido no contesta', () => {
  const input = {
    evaluation: null,
    next: null,
    state: {},
    irrigations: [],
    settings: { ...DEFAULT_SETTINGS, dog: { name: 'Luna', coat: 'golden' } },
    today: '2026-12-01',
    now: new Date(2026, 11, 1, 9),
  };
  const data = widgetData(input);
  assert.deepEqual(data.idle.dog, { coat: 'golden', sad: false, touch: [] });
  for (const f of Object.values(data.timer))
    assert.deepEqual(f.dog, { coat: 'golden', sad: false, touch: d.dogLines({ name: 'Luna' }, 'happy') });
  const none = widgetData({ ...input, settings: { ...DEFAULT_SETTINGS, dog: { hidden: true } } });
  assert.ok(![...none.frames, none.idle, ...Object.values(none.timer)].some((f) => 'dog' in f));
});

test('el perrito acompaña al pasto: con sed está triste, y no salta ni habla de jugar', () => {
  assert.deepEqual(['happy', 'content', 'thirsty', 'wilted', 'sleep'].map(d.dogMood), ['happy', 'happy', 'sad', 'sad', 'sleep']);
  assert.deepEqual(d.dogLines({ name: 'Luna' }, 'sleep'), []);
  const names = (node) => [node.name, ...(node.children ?? []).flatMap(names)];
  for (const { value } of d.DOG_COATS) {
    // Sin lengua afuera ni corazones.
    assert.ok(names(dogTree(value)).includes('tongue'));
    assert.ok(!names(dogTree(value, { mood: 'sad' })).some((n) => n === 'tongue' || n?.startsWith('heart')));
  }
  assert.ok(![...m.dogSadMoves(), ...m.dogSadTouchMoves()].some((x) => x.target === 'walk' || x.target === 'act'));
  for (const x of m.dogSadTouchMoves()) if (!x.loop) assert.ok((x.at ?? 0) + x.ms < LOOP_MS);
});

test('su paseo parte y termina en su puesto, dentro de la franja, y toda reacción acaba antes de volver a la calma', () => {
  const moves = m.dogIdleMoves();
  const points = (target, prop) =>
    [...moves.find((x) => x.target === target && x.prop === prop).path.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((p) => [+p[1], +p[2]]);
  for (const move of moves.filter((x) => x.path)) {
    const list = points(move.target, move.prop);
    // Lo que exige PathInterpolator: de (0,0) a (1,1) y sin retroceder.
    assert.deepEqual(
      [list[0], list.at(-1)],
      [
        [0, 0],
        [1, 1],
      ],
      move.target,
    );
    list.forEach(([t], i) => assert.ok(!i || t >= list[i - 1][0], `${move.target} retrocede en ${t}`));
  }
  const walk = points('walk', 'translateX');
  assert.equal(walk.at(-2)[1], 0);
  for (const [, x] of walk) assert.ok(m.DOG_HOME.x + x >= 0 && m.DOG_HOME.x + x + DOG_BOX.w <= m.DOG_LANE.w, `x = ${x}`);
  // Al quedarse quieto, las patas vuelven a su lugar.
  for (const i of [0, 1, 2, 3]) assert.equal(points(`leg${i}`, 'rotation').at(-2)[1], 0);
  for (const r of m.DOG_REACTIONS) for (const x of m.dogReactionMoves(r)) if (!x.loop) assert.ok((x.at ?? 0) + x.ms < LOOP_MS, x.target);
});

test('cada color tiene su dibujo, y el widget nativo conoce todos', () => {
  const java = readFileSync(join(process.cwd(), 'android/app/src/main/java/cl/riego/inteligente/widget/WidgetMotion.java'), 'utf8');
  for (const { value } of d.DOG_COATS) {
    assert.ok(dogTree(value).children.length);
    for (const res of [
      `layout.widget_live_dog_${value};`,
      `layout.widget_live_dog_${value}_sleep;`,
      `layout.widget_live_dog_${value}_sad;`,
      `layout.widget_live_dog_${value}_sad_touch;`,
      `drawable.widget_dog_${value};`,
    ])
      assert.ok(java.includes(`R.${res}`), res);
    for (const r of m.DOG_REACTIONS) assert.ok(java.includes(`R.layout.widget_live_dog_${value}_${r}`), `${value} ${r}`);
  }
  const num = (name) => Number(new RegExp(` ${name} = ([\\d.]+)`).exec(java)[1]);
  assert.deepEqual([num('LANE_W'), num('LANE_H')], [m.DOG_LANE.w, m.DOG_LANE.h]);
});
