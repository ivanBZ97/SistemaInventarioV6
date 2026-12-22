// El pasto mascota: su melena, su cara y cómo reacciona al tocarlo.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../src/app/ui/mascot/mascot-art.ts';

const MOODS = ['happy', 'content', 'thirsty', 'wilted', 'sleep'];

test('la melena se mece por mechones, cada uno con su ritmo: no se mueven todos a la vez', () => {
  const locks = m.layoutHair('happy');
  assert.equal(locks.length, 7);
  assert.equal(
    locks.reduce((n, l) => n + l.blades.length, 0),
    22,
  );
  assert.ok(new Set(locks.map((l) => l.delay)).size >= 5, 'desfases distintos');
  assert.ok(new Set(locks.map((l) => l.dur)).size >= 3, 'duraciones distintas');
  assert.ok(locks.every((l) => l.delay <= 0 && l.dur >= 2.4 && l.dur <= 4.4));
  // Las hojas largas de atrás se mecen más que el flequillo.
  assert.ok(locks[0].k > locks.at(-1).k);
});

test('la caída de las hojas sigue al ánimo: tiesas, a medias o caídas hacia los lados', () => {
  const tilt = (mood) => m.layoutHair(mood).flatMap((l) => l.blades.map((b) => Math.abs(b.rot)));
  const max = (mood) => Math.max(...tilt(mood));
  assert.ok(max('happy') < max('thirsty') && max('thirsty') < max('wilted'));
  // Cada lado cae hacia afuera: la primera hoja de atrás a la izquierda y la última a la derecha.
  const back = m
    .layoutHair('wilted')
    .filter((l) => l.row === 0)
    .flatMap((l) => l.blades);
  assert.ok(back[0].rot < -45 && back.at(-1).rot > 45, `${back[0].rot} ${back.at(-1).rot}`);
  assert.ok(back[0].x < m.MASCOT_BOX.cx && back.at(-1).x > m.MASCOT_BOX.cx);
});

test('cada ánimo tiene su cara: con sed suda, feliz se ríe y dormido cierra los ojos', () => {
  const parts = (mood) => new Set(m.faceOf(mood).map((f) => f.part));
  for (const mood of MOODS) assert.ok(parts(mood).has('eye') && parts(mood).has('mouth'), mood);
  assert.ok(parts('thirsty').has('sweat') && !parts('content').has('sweat'));
  assert.ok(parts('happy').has('tongue') && !parts('happy').has('glint'));
  assert.ok(!parts('sleep').has('glint'));
  // Ningún trazado con números rotos.
  for (const mood of MOODS) {
    for (const d of [...m.faceOf(mood).map((f) => f.d), ...m.layoutHair(mood).flatMap((l) => l.blades.map((b) => b.d))]) {
      assert.match(d, /^[MLHVCSQTAZmlhvcsqtaz\d\s.,-]+$/, `${mood}: ${d}`);
    }
  }
});

test('de noche los colores se apagan hacia el azul; de día son los del ánimo', () => {
  assert.equal(m.paletteOf('happy'), m.PALETTES.happy);
  assert.equal(m.mix('#000000', '#ffffff', 0.5), '#808080');
  const night = m.paletteOf('happy', true);
  assert.notEqual(night.body[0], m.PALETTES.happy.body[0]);
  assert.equal(night.body[0], m.mix(m.PALETTES.happy.body[0], '#12275a', 0.3));
});

test('al tocarlo suelta un efecto según el ánimo y no se repite en el mismo lugar', () => {
  assert.equal(m.puffFor('thirsty', 3), '💧');
  assert.equal(m.puffFor('happy', 0), '💚');
  assert.ok(['💚', '✨'].includes(m.puffFor('happy', 7)));
  assert.equal(m.puffFor('sleep', 2), '💤');
  const xs = [1, 2, 3, 4, 5].map(m.puffX);
  assert.equal(new Set(xs).size, 5);
  assert.ok(
    xs.every((x) => x >= 30 && x <= 70),
    String(xs),
  );
});
