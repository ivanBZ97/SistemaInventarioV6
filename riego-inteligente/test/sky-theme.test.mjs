import test from 'node:test';
import assert from 'node:assert/strict';
import * as s from '../src/app/ui/sky-backdrop/sky-theme.ts';

test('momento del día: amanecer 6:30, día 8:00, atardecer 19:30 y noche 21:00', () => {
  assert.equal(s.dayPhase(3), 'night');
  assert.equal(s.dayPhase(6.49), 'night');
  assert.equal(s.dayPhase(6.5), 'dawn');
  assert.equal(s.dayPhase(8), 'day');
  assert.equal(s.dayPhase(14.2), 'day');
  assert.equal(s.dayPhase(19.5), 'dusk');
  assert.equal(s.dayPhase(21), 'night');
  assert.equal(s.dayPhase(23.9), 'night');
});

test('hora local con fracción', () => {
  assert.equal(s.hourOfDay(new Date(2026, 10, 9, 13, 30).getTime()), 13.5);
});

test('estrellas y sol solo con cielo despejado (o ventoso)', () => {
  assert.equal(s.skyTheme('sun', 23).stars, true);
  assert.equal(s.skyTheme('sun', 12).stars, false);
  assert.equal(s.skyTheme('rain', 23).stars, false);
  assert.equal(s.skyTheme('rain', 12).sun, null);
  assert.equal(s.skyTheme('cloud', 12).sun, null);
  assert.ok(s.skyTheme('wind', 12).sun);
});

test('el sol sale tras la cordillera, sube y pasa el día arriba a la derecha; al atardecer ya no se ve', () => {
  assert.equal(s.sunPosition(6.4), null);
  assert.equal(s.sunPosition(19.5), null);
  assert.equal(s.sunPosition(23), null);
  const [dawn, morning, noon, late] = [6.5, 9, 13, 19].map(s.sunPosition);
  assert.deepEqual(dawn, { x: 90, y: 37 });
  assert.ok(dawn.y > morning.y && morning.y > noon.y && noon.y < late.y, JSON.stringify([dawn, morning, noon, late]));
  // Nunca llega a los textos, que van a la izquierda.
  for (let h = 6.5; h < 19.5; h += 0.25) assert.ok(s.sunPosition(h).x >= 84, `a las ${h}`);
});

test('clases CSS del paisaje: momento del día y clima', () => {
  assert.equal(s.skyClasses(s.skyTheme('sun', 23)), 'land phase-night scene-sun');
  assert.equal(s.skyClasses(s.skyTheme('rain', 10)), 'land phase-day scene-rain');
});

test('la luna: su fase del día y la parte iluminada, como se ve desde Chile', () => {
  // Luna llena del 24 de noviembre de 2026 (14:53 UTC) y luna nueva del 9 de diciembre (00:52 UTC).
  assert.ok(Math.abs(s.moonPhase(Date.UTC(2026, 10, 24, 14, 53)) - 0.5) < 0.03);
  const dark = s.moonPhase(Date.UTC(2026, 11, 9, 0, 52));
  assert.ok(dark < 0.03 || dark > 0.97, String(dark));
  assert.equal(s.moonVisible(0.01), false);
  assert.equal(s.moonVisible(0.25), true);
  // En el hemisferio sur la creciente se ilumina por la izquierda (arco hacia ese lado: sentido 0) y la menguante al revés.
  assert.match(s.moonPath(0.25, 10), /^M0 -10A10 10 0 0 0 0 10A/);
  assert.match(s.moonPath(0.75, 10), /^M0 -10A10 10 0 0 1 0 10A/);
  // Llena: los dos bordes son el círculo entero.
  assert.equal(s.moonPath(0.5, 10), 'M0 -10A10 10 0 0 1 0 10A10 10 0 0 1 0 -10Z');
});
