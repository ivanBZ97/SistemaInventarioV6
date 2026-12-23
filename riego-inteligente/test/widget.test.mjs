// Widget de la pantalla de inicio: qué muestra cada día (con el motor real) y su arte para Android.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DAWN_FROM, NIGHT_FROM } from '../src/app/ui/sky-backdrop/sky-theme.ts';
import * as c from '../src/app/core/irrigation-core.ts';
import { CHANNEL, TIMER_ALERT_ID } from '../src/app/core/alerts.ts';
import { RUNNER_KV } from '../src/app/core/runner-protocol.ts';
import { STORAGE } from '../src/app/core/storage-keys.ts';
import { MAX_PARTS } from '../src/app/core/watering-timer.ts';
import * as w from '../src/app/core/widget.ts';
import * as art from '../src/app/ui/mascot/android-art.ts';
import { MASCOT_BOX, layoutHair } from '../src/app/ui/mascot/mascot-art.ts';
import { DOG_COATS } from '../src/app/core/dog.ts';
import { DOG_REACTIONS } from '../src/app/ui/dog/dog-motion.ts';
import * as motion from '../src/app/ui/mascot/widget-motion.ts';
import { FRONT_BOX, RAINFALL_BOX, RAIN_FALL, SCENES } from '../src/app/ui/mascot/widget-scene.ts';

process.env.TZ = 'America/Santiago';

// Jueves 26 de noviembre de 2026: Kc 0,8 y ET0 5 → el pasto consume 4 mm al día. Umbral 8 mm, aspersor 0,6 mm/min.
const TODAY = '2026-11-26';
const wx = (date, o = {}) => ({ date, et0Mm: 5, precipitationMm: 0, precipitationProbMax: 0, tempMaxC: 28, windMaxKmh: 10, ...o });
const days = (n, o = () => ({})) => Array.from({ length: n }, (_, i) => wx(c.addDays(TODAY, i), o(i)));
const S = { ...c.DEFAULT_SETTINGS, userName: 'Camila' };
const st = (o = {}) => ({ deficitMm: 2, asOf: TODAY, source: 'model', ...o });
const at = (hour) => new Date(`${TODAY}T${String(hour).padStart(2, '0')}:00:00`);

/** Lo que recibe el widget, calculado con el motor real (como en la app y el worker). */
function data(state, weather, { hour = 8, settings = S, irrigations = [] } = {}) {
  return w.widgetData({
    evaluation: c.evaluate(state, weather, settings, TODAY),
    next: c.forecastNextIrrigation(state, weather, settings, TODAY),
    state,
    irrigations,
    settings,
    today: TODAY,
    now: at(hour),
  });
}

// ───────────── Qué muestra ─────────────

test('hay que regar: fondo rojo, gota con aviso, los minutos y el pasto con sed; por la tarde, "Tic tac"', () => {
  const morning = data(st({ deficitMm: 9.6 }), days(7));
  const [today, tomorrow] = morning.frames;
  assert.deepEqual(
    { date: today.date, tone: today.tone, icon: today.icon, value: today.value, unit: today.unit, mascot: today.mascot },
    { date: TODAY, tone: 'water', icon: 'drop', value: '16', unit: 'min', mascot: 'thirsty' },
  );
  assert.ok(['Hoy me toca agua, Camila.', '¿Me riegas hoy, Camila?', 'Tengo sed, Camila.'].includes(today.phrase), today.phrase);
  assert.equal(today.label, 'Hoy toca regar: 16 minutos.');
  // La frase es la misma todo el día (el widget se redibuja cada rato) y cambia de un día a otro.
  assert.equal(data(st({ deficitMm: 9.6 }), days(7), { hour: 11 }).frames[0].phrase, today.phrase);
  // Mañana, si no se riega, sigue la sed con el consumo de hoy encima: 13,6 mm → 23 min.
  assert.deepEqual([tomorrow.date, tomorrow.tone, tomorrow.value], ['2026-11-27', 'water', '23']);

  const late = data(st({ deficitMm: 9.6 }), days(7), { hour: 15 }).frames[0];
  assert.equal(late.phrase, 'Tic tac, Camila.');
  const anon = data(st({ deficitMm: 9.6 }), days(7), { hour: 15, settings: { ...S, userName: '  ' } }).frames[0];
  assert.equal(anon.phrase, 'Tic tac.');
});

test('muy seco: el pasto marchito pide agua; pospuesto: naranjo con reloj', () => {
  const dry = data(st({ deficitMm: 13 }), days(7)).frames[0];
  assert.equal(dry.mascot, 'wilted');
  assert.ok(['¡Agua, por favor, Camila!', 'Me estoy secando, Camila.'].includes(dry.phrase), dry.phrase);

  const snoozed = data(st({ deficitMm: 9.6, snoozedDate: TODAY }), days(7)).frames;
  assert.deepEqual(
    [snoozed[0].tone, snoozed[0].icon, snoozed[0].value, snoozed[0].phrase],
    ['soon', 'clock', '16', 'Mañana sin falta, Camila.'],
  );
  // Pospuesto hoy: el próximo riego es mañana.
  assert.deepEqual([snoozed[1].tone, snoozed[1].icon], ['water', 'drop']);
});

test('todo bien: azul, los días que faltan y "Hasta el sábado"; un día antes, naranjo', () => {
  const { frames } = data(st(), days(7));
  // 2 mm hoy, 6 mañana, 10 el sábado (≥ 8): se riega el sábado 28.
  assert.deepEqual(
    { tone: frames[0].tone, icon: frames[0].icon, value: frames[0].value, unit: frames[0].unit, phrase: frames[0].phrase },
    { tone: 'ok', icon: 'calendar', value: '2', unit: 'días', phrase: 'Hasta el sábado, Camila.' },
  );
  assert.equal(frames[0].mascot, 'happy');
  assert.equal(frames[0].label, 'Próximo riego en 2 días, el sábado.');
  // Mañana (viernes) ya falta un día.
  assert.deepEqual([frames[1].date, frames[1].tone, frames[1].value, frames[1].unit], ['2026-11-27', 'soon', '1', 'día']);
  assert.ok(['Mañana me toca, Camila.', 'Mañana tendré sed, Camila.'].includes(frames[1].phrase));
  assert.equal(frames[1].label, 'Próximo riego: mañana.');
});

test('recién regado, el pasto agradece', () => {
  const today = data(st({ deficitMm: 0 }), days(7), { irrigations: [{ date: TODAY }] }).frames[0];
  assert.equal(today.tone, 'ok');
  assert.ok(['¡Qué rico, Camila!', '¡Gracias por el agua, Camila!'].includes(today.phrase), today.phrase);
});

test('lluvia: probabilidad de hoy o de mañana, o los mm ya caídos', () => {
  const members = (wet, mm = 9) => [...Array(100 - wet).fill(0), ...Array(wet).fill(mm)];
  const forecast = data(
    st({ deficitMm: 9.6 }),
    days(7, (i) => (i === 0 ? { precipitationMm: 6, precipitationProbMax: 90, rainMembers: members(60) } : {})),
  ).frames[0];
  assert.deepEqual([forecast.tone, forecast.icon, forecast.value, forecast.unit], ['rain', 'rain', '60', '%']);
  assert.ok(['Hoy riega el cielo, Camila.', 'Viene lluvia, Camila.'].includes(forecast.phrase));
  assert.equal(forecast.label, 'Riego en pausa: 60 % de probabilidad de lluvia hoy.');

  const tomorrow = data(
    st({ deficitMm: 8.5 }),
    // Día fresco (2,4 mm de consumo): mañana empieza con 10,9 mm y hacen falta 8,6 mm de lluvia; el 80 % de los
    // escenarios da 14.
    days(7, (i) =>
      i === 0 ? { et0Mm: 3 } : i === 1 ? { precipitationMm: 14, precipitationProbMax: 90, rainMembers: members(80, 14) } : {},
    ),
  ).frames[0];
  assert.deepEqual([tomorrow.tone, tomorrow.value, tomorrow.unit], ['rain', '80', '%']);
  assert.equal(tomorrow.label, 'Hoy no riegues: mañana llueve, con 80 % de probabilidad de que alcance.');
  assert.ok(['Mañana llueve, Camila.', 'Esperemos la lluvia, Camila.'].includes(tomorrow.phrase));

  const live = {
    date: TODAY,
    mm: 12.4,
    sinceMs: at(0).getTime(),
    lastAtMs: at(7).getTime(),
    lastHourMm: 0,
    rainingNow: false,
    hourly: [],
    steps: [],
  };
  const measured = data(
    st({ deficitMm: 18 }),
    days(7, (i) => (i === 0 ? { live } : {})),
  ).frames[0];
  assert.deepEqual([measured.tone, measured.value, measured.unit], ['rain', '12', 'mm']);
  assert.equal(measured.label, 'Riego en pausa: hoy ya llovieron 12 milímetros.');
});

test('lloviendo ahora: fondo de lluvia aunque no haga falta regar', () => {
  const live = {
    date: TODAY,
    mm: 3.2,
    sinceMs: at(0).getTime(),
    lastAtMs: at(7).getTime(),
    lastHourMm: 1.5,
    rainingNow: true,
    hourly: [],
    steps: [],
  };
  const f = data(
    st(),
    days(7, (i) => (i === 0 ? { live } : {})),
  ).frames[0];
  assert.deepEqual([f.tone, f.value, f.unit], ['rain', '3,2', 'mm']);
  assert.ok(['¡Qué rica la lluvia, Camila!', 'Está lloviendo, Camila.'].includes(f.phrase));
});

test('sin clima: el pasto duerme y pide abrir la app; el cuadro de reserva sirve cualquier día', () => {
  const d = w.widgetData({ evaluation: null, next: null, state: st(), settings: S, today: TODAY, now: at(9) });
  assert.equal(d.frames.length, 1);
  assert.deepEqual([d.frames[0].date, d.frames[0].tone, d.frames[0].mascot, d.frames[0].value], [TODAY, 'idle', 'sleep', 'Zzz']);
  assert.equal(d.frames[0].phrase, 'Toca para despertarme, Camila.');
  assert.equal(d.idle.date, '');
  assert.equal(d.v, w.WIDGET_DATA_VERSION);
  assert.equal(d.at, at(9).getTime());
});

test('el nombre se limpia y se acorta', () => {
  assert.equal(w.widgetName({ userName: '  Ana   María ' }), 'Ana María');
  assert.equal(w.widgetName({ userName: 'Maximiliano Andrés' }), 'Maximiliano Andr');
  assert.equal(w.widgetName({}), '');
  // Escrito todo en mayúsculas no grita; las iniciales quedan igual.
  assert.equal(w.widgetName({ userName: 'ÁNGELA PÍA' }), 'Ángela Pía');
  assert.equal(w.widgetName({ userName: 'JP' }), 'JP');
  assert.equal(w.widgetName({ userName: 'McKenna' }), 'McKenna');
});

test('el agua del suelo: la misma de la app hoy, y la que quedaría mañana', () => {
  // Sin suelo elegido, el 100 % son 15 mm: con 9,6 de déficit queda 36 %; mañana, con 13,6, queda 9 %.
  const dry = data(st({ deficitMm: 9.6 }), days(7)).frames;
  assert.deepEqual([dry[0].soil, dry[1].soil], [36, 9]);
  // Todo bien: 2 mm hoy (87 %) y 6 mañana (60 %).
  const ok = data(st(), days(7)).frames;
  assert.deepEqual([ok[0].soil, ok[1].soil], [87, 60]);
  // Con el riego de mañana ya decidido (pospuesto) también se sabe.
  assert.equal(data(st({ deficitMm: 9.6, snoozedDate: TODAY }), days(7)).frames[1].soil, 9);
  // Sin clima no se inventa.
  const none = w.widgetData({ evaluation: null, next: null, state: st(), irrigations: [], settings: S, today: TODAY, now: at(9) });
  assert.equal(none.frames[0].soil, undefined);
  assert.equal(none.idle.soil, undefined);
});

test('botón «Regar»: solo si toca regar, con el mismo riego que propone la app', () => {
  const { frames, timer } = data(st({ deficitMm: 9.6 }), days(7), { settings: { ...S, waterByParts: true } });
  const { start } = frames[0];
  assert.deepEqual([start.timer.targetMin, start.timer.mm, start.timer.parts, start.timer.alerts.length], [16, 9.6, 4, 4]);
  assert.equal(start.cancel.length, 1); // el «¿Regaste hoy?» de esta noche
  assert.equal(frames[1].start.timer.targetMin, 23);
  assert.deepEqual(
    [timer.running.phrase, timer.paused.phrase, timer.done.value],
    ['¡Qué rica el agua, Camila!', '¿Seguimos, Camila?', '¡Listo!'],
  );

  assert.equal(data(st(), days(7)).frames[0].start, undefined);
  assert.equal(data(st({ deficitMm: 9.6, snoozedDate: TODAY }), days(7)).frames[0].start, undefined);
  // Los plazos y claves del widget nativo son los de la app.
  const java = readFileSync(join(process.cwd(), 'android/app/src/main/java/cl/riego/inteligente/widget/WidgetTimer.java'), 'utf8');
  for (const part of [`KEY = "${STORAGE.timer}"`, `KEY_DONE = "${STORAGE.timersDone}"`, `RUNNER_KEY = "${RUNNER_KV.timers}"`])
    assert.ok(java.includes(part), part);
  assert.ok(java.includes(`ALERT_ID = ${TIMER_ALERT_ID};`) && java.includes(`MAX_PARTS = ${MAX_PARTS};`));
  assert.ok(java.includes(`CHANNEL = "${CHANNEL.timer}"`));
});

// ───────────── Arte ─────────────

const RES = join(process.cwd(), 'android/app/src/main/res');

test('los dibujos de Android están al día con el generador (npm run android:art)', () => {
  const files = art.androidDrawables();
  // Lo animado: cielo, pasto y su vista por color; mascota tranquila y sus dos reacciones; nubes, lluvia y estrellas; y al regar.
  const live = art.WIDGET_TONES.length * 3 + (art.WIDGET_MASCOTS.length + motion.TOUCH_MOODS.length * motion.REACTIONS.length) * 2 + 3 + 2;
  // El perrito, en cada color: contento, triste y dormido, y con su vista: paseando, triste (y su reacción), dormido y sus reacciones.
  const dogs = DOG_COATS.length * (3 + 2 * (4 + DOG_REACTIONS.length));
  // El widget (cielo y capas del paisaje por color), y además el fondo, la mascota y la silueta del ícono, y la pantalla de inicio.
  assert.equal(
    Object.keys(files).length,
    art.WIDGET_TONES.length * 6 + art.WIDGET_ICONS.length + art.WIDGET_MASCOTS.length + 4 + live + dogs,
  );
  for (const [file, xml] of Object.entries(files)) {
    let current = null;
    try {
      current = readFileSync(join(RES, file), 'utf8');
    } catch {
      /* falta el archivo */
    }
    assert.equal(current, xml, `${file} está desactualizado: corre npm run android:art`);
    // Solo comandos y números que el PathParser de Android acepta (sin notación exponencial).
    for (const [, d] of xml.matchAll(/android:pathData="([^"]+)"/g)) assert.match(d, /^[MLHVCSQTAZmlhvcsqtaz\d\s.,-]+$/, file);
    for (const [, color] of xml.matchAll(/(?:Color|:color)="([^"]+)"/g)) assert.match(color, /^#([\da-f]{6}|[\da-f]{8})$/, file);
    assert.ok(!/NaN|undefined|\de-\d/.test(xml), file);
  }
});

test('la mascota del widget: el mismo recorte para todos los ánimos, sin cortar la melena', () => {
  const v = art.MASCOT_VIEW;
  // Simétrico respecto del centro del cuerpo y cortado un poco más arriba de donde se apoya.
  assert.equal(v.x + v.w / 2, MASCOT_BOX.cx);
  assert.ok(v.y + v.h > 216 && v.y + v.h < MASCOT_BOX.ground, JSON.stringify(v));
  for (const mood of art.WIDGET_MASCOTS) {
    assert.match(art.mascotVector(mood), new RegExp(`android:viewportWidth="${v.w}"\\s+android:viewportHeight="${v.h}"`));
    // El SVG de la maqueta usa la misma geometría.
    assert.match(art.mascotSvg(mood), new RegExp(`viewBox="${v.x} ${v.y} ${v.w} ${v.h}"`));
    for (const { blades } of layoutHair(mood)) {
      for (const b of blades) {
        // La punta: el sexto punto de la hoja, acortada como en el widget y girada alrededor de su base.
        const n = b.d.match(/-?\d*\.?\d+/g).map(Number);
        const [tx, ty, rad] = [n[6], n[7] * art.WIDGET_HAIR, (b.rot * Math.PI) / 180];
        const x = b.x + tx * Math.cos(rad) - ty * Math.sin(rad);
        const y = b.y + tx * Math.sin(rad) + ty * Math.cos(rad);
        assert.ok(x >= v.x && x <= v.x + v.w && y >= v.y, `${mood}: la punta (${x.toFixed(0)}, ${y.toFixed(0)}) queda fuera`);
      }
    }
  }
});

test('al tocarlo contesta según su ánimo, corto y con el nombre; dormido no: un toque abre la app', () => {
  const dry = data(st({ deficitMm: 13 }), days(7)).frames;
  assert.ok(dry[0].touch.includes('Agua, Camila…'), dry[0].touch.join());
  assert.ok(data(st(), days(7)).frames[0].touch.includes('¡Yupi, Camila!'));
  assert.ok(data(st(), days(7), { settings: { ...S, userName: '' } }).frames[0].touch.includes('¡Yupi!'));
  for (const deficitMm of [0, 5, 9, 13])
    for (const f of data(st({ deficitMm }), days(7)).frames) for (const t of f.touch) assert.ok(t.length <= 22, t);
  const none = w.widgetData({ evaluation: null, next: null, state: st(), irrigations: [], settings: S, today: TODAY, now: at(9) });
  assert.equal(none.frames[0].touch, undefined);
});

test('de noche: cielo con luna y todos duermen; con sed sigue despierto y pide agua temprano', () => {
  const night = (deficitMm, extra) => data(st({ deficitMm }), days(7), extra).frames[0];
  const calm = { ...night(0), ...night(0).night };
  assert.deepEqual([calm.tone, calm.mascot, calm.touch, calm.dog.touch, calm.dog.sad], ['idle', 'sleep', [], [], false]);
  assert.match(calm.phrase, /^(Buenas noches|Dulces sueños), Camila\.$/);
  assert.equal(calm.value, night(0).value, 'el número es el mismo');
  const dry = night(13);
  assert.deepEqual(dry.night, { tone: 'idle', phrase: 'Riégame tempranito, Camila.' });
  const native = readFileSync(join(process.cwd(), 'android/app/src/main/java/cl/riego/inteligente/widget/WidgetFrames.java'), 'utf8');
  assert.match(native, new RegExp(`NIGHT_FROM = ${NIGHT_FROM}f`));
  assert.match(native, new RegExp(`NIGHT_TO = ${DAWN_FROM}f`));
});

test('las animaciones mueven piezas que existen y calzan con lo que supone el widget nativo', () => {
  const files = art.androidDrawables();
  const java = (name) => readFileSync(join(process.cwd(), `android/app/src/main/java/cl/riego/inteligente/widget/${name}.java`), 'utf8');
  let checked = 0;
  for (const [file, xml] of Object.entries(files)) {
    const drawable = /<animated-vector[^>]*android:drawable="@drawable\/(\w+)"/.exec(xml)?.[1];
    if (!drawable) continue;
    checked++;
    const target = files[`drawable/${drawable}.xml`];
    for (const [, name] of xml.matchAll(/<target android:name="(\w+)"/g)) {
      const kind = new RegExp(`<(group|path) android:name="${name}"|<(path)\\s+android:name="${name}"`).exec(target);
      assert.ok(kind, `${file}: ${drawable} no tiene ${name}`);
      const body = xml.slice(xml.indexOf(`<target android:name="${name}"`)).split('</target>')[0];
      for (const [, prop] of body.matchAll(/propertyName="(\w+)"/g))
        assert.equal(prop.endsWith('Alpha') ? 'path' : 'group', kind[1] ?? kind[2], `${file}: ${name}.${prop}`);
    }
  }
  assert.equal(checked, art.WIDGET_TONES.length + art.WIDGET_MASCOTS.length + 8 + DOG_COATS.length * (4 + DOG_REACTIONS.length));

  // Los vaivenes dan vueltas enteras en LOOP_MS y toda reacción termina antes: volver a la calma no se nota.
  for (const mood of art.WIDGET_MASCOTS)
    for (const m of motion.idleMoves(mood))
      assert.equal(motion.LOOP_MS % (m.loop === 'reverse' ? 2 * m.ms : m.ms), 0, `${mood}: ${m.target}`);
  for (const mood of motion.TOUCH_MOODS)
    for (const r of motion.REACTIONS)
      for (const m of motion.reactionMoves(mood, r)) if (!m.loop) assert.ok((m.at ?? 0) + m.ms < motion.LOOP_MS);

  const num = (src, name) => Number(new RegExp(` ${name} = ([\\d.]+)`).exec(src)[1]);
  const native = java('WidgetMotion');
  assert.deepEqual(
    ['LOOP_MS', 'VIEW_W', 'VIEW_H', 'GRASS_W', 'GRASS_H'].map((n) => num(native, n)),
    [motion.LOOP_MS, art.MASCOT_VIEW.w, art.MASCOT_VIEW.h, FRONT_BOX.w, FRONT_BOX.h],
  );
  // La lluvia baja justo un tramo por vuelta (en % de su dibujo).
  for (const name of ['far', 'near']) {
    const xml = readFileSync(join(RES, `anim/widget_rain_${name}_move.xml`), 'utf8');
    const pct = (axis) => parseFloat(new RegExp(`to${axis}Delta="([-\\d.]+)%"`).exec(xml)[1]);
    assert.ok(Math.abs((pct('X') / 100) * RAINFALL_BOX.w - RAIN_FALL.dx) < 0.01);
    assert.equal((pct('Y') / 100) * RAINFALL_BOX.h, RAIN_FALL.dy);
  }
});

test('los textos blancos del widget se leen sobre el cielo de cada color', () => {
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const tone of art.WIDGET_TONES) {
    const { top, mid } = SCENES[tone].sky;
    for (const color of [top, mid]) {
      const ratio = 1.05 / (luminance(color) + 0.05);
      assert.ok(ratio >= 4.5, `${tone} ${color}: ${ratio.toFixed(2)}`);
    }
    assert.match(art.backgroundShape(tone), new RegExp(`startColor="${top}" android:centerColor="${mid}"`));
  }
});

test('el widget nativo solo usa vistas permitidas y sus dibujos existen', () => {
  const allowed = ['FrameLayout', 'LinearLayout', 'TextView', 'ImageView', 'ProgressBar', 'Chronometer'];
  const source = (name) => readFileSync(join(process.cwd(), `android/app/src/main/java/cl/riego/inteligente/widget/${name}.java`), 'utf8');
  const java = source('RiegoWidget');
  const has = (name) => existsSync(join(RES, `drawable/${name}.xml`));
  for (const [, name] of source('WidgetMotion').matchAll(/R\.layout\.(\w+)/g)) assert.ok(existsSync(join(RES, `layout/${name}.xml`)), name);
  for (const [, name] of java.matchAll(/R\.drawable\.(\w+)/g)) assert.ok(has(name), name);
  for (const layout of ['widget_riego', 'widget_riego_wide']) {
    const xml = readFileSync(join(RES, `layout/${layout}.xml`), 'utf8');
    for (const [, tag] of xml.matchAll(/<([A-Z]\w+)/g)) assert.ok(allowed.includes(tag), `${layout}: ${tag}`);
    for (const [, name] of xml.matchAll(/@drawable\/(\w+)/g)) assert.ok(has(name), `${layout}: ${name}`);
    // Los dos tamaños tienen lo que RiegoWidget llena.
    for (const [, id] of java.matchAll(/[^.]R\.id\.(\w+)/g))
      if (id !== 'widget_text') assert.ok(xml.includes(`@+id/${id}"`), `${layout}: falta ${id}`);
  }
});

test('el ícono de la app y la pantalla de inicio usan los dibujos generados', () => {
  const read = (file) => readFileSync(join(RES, file), 'utf8');
  for (const file of ['mipmap-anydpi-v26/ic_launcher.xml', 'mipmap-anydpi-v26/ic_launcher_round.xml']) {
    for (const layer of ['background', 'foreground', 'monochrome'])
      assert.match(read(file), new RegExp(`<${layer} android:drawable="@drawable/ic_launcher_${layer}"`));
  }
  assert.match(read('values/styles.xml'), /windowSplashScreenAnimatedIcon">@drawable\/ic_splash</);
  // El cielo de la pantalla de inicio es el mismo que se ve mientras la página carga (de día y con el tema oscuro).
  const html = readFileSync(join(process.cwd(), 'src/index.html'), 'utf8');
  for (const file of ['values/colors.xml', 'values-night/colors.xml']) {
    const sky = /name="sky">(#[\da-f]{6})</.exec(read(file))?.[1];
    assert.ok(sky && html.includes(`background: ${sky};`), `${file}: ${sky}`);
  }
});
