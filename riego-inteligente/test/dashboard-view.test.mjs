import test from 'node:test';
import assert from 'node:assert/strict';
import * as soil from '../src/app/core/soil-status.ts';
import * as v from '../src/app/pages/dashboard/dashboard.view.ts';

process.env.TZ = 'America/Santiago';

const NOW = Date.parse('2026-11-09T10:00:00-03:00');
const MIN = 60_000;

const evaluation = (o = {}) => ({
  date: '2026-11-09',
  status: 'irrigate',
  deficitMm: 8.4,
  minutes: 9,
  etcYesterdayMm: 3.6,
  kc: 0.8,
  tempMaxC: 27,
  rainProbPct: 5,
  rainForecastMm: 0,
  rainForecastLeftMm: null,
  rainMeasuredMm: null,
  rainingNow: false,
  rainBlockReason: null,
  rainTomorrowMm: 0,
  rainTomorrowProbPct: 0,
  overseed: null,
  thresholdMm: 8,
  effectiveRainTodayMm: 0,
  etcTodayMm: 3.7,
  etcLeftMm: 3.2,
  projectedDeficitMm: 12.1,
  windMaxKmh: 14,
  windWarning: false,
  rainBlock: false,
  humidityPct: 44,
  ...o,
});

const snapshot = (o = {}) => ({
  settings: {
    thresholdMm: 8,
    sprinklerRateMmMin: 0.93,
    lawnAreaM2: 24,
    latitude: -33.73,
    longitude: -70.77,
    useGps: false,
    locationSet: true,
    placeName: 'Buin, Región Metropolitana',
  },
  state: { deficitMm: 8.4, asOf: '2026-11-09', source: 'model' },
  today: '2026-11-09',
  evaluation: evaluation(),
  next: null,
  rainOverrides: {},
  chart: [],
  irrigations: [],
  month: { days: 0, irrigations: 0, irrigationMm: 0, rainMm: 0, etcMm: 0, liters: null },
  overseedDaysLeft: 0,
  staleWeather: false,
  elevationM: 458,
  rainSource: null,
  et0Source: null,
  et0Ratio: null,
  liveRain: null,
  station: null,
  backup: null,
  sensor: null,
  sensorError: null,
  error: null,
  ...o,
});

// ───────────── La respuesta del día ─────────────

/** Un día del pronóstico de riego. */
const day = (date, o = {}) => ({
  date,
  deficitMm: 4,
  etcMm: 3.5,
  rainMm: 0,
  effectiveRainMm: 0,
  rainProbPct: 5,
  usefulRainPct: null,
  tempMaxC: 28,
  rainBlock: false,
  waitForRain: false,
  irrigate: false,
  ...o,
});
const nextIn = (daysAhead, date, o = {}) => ({
  date,
  daysAhead,
  minutes: 11,
  deficitMm: 10.1,
  beyondForecast: false,
  delayedByRain: null,
  timeline: [],
  ...o,
});

test('hoy toca regar: los minutos en grande, con los litros y la hora', () => {
  assert.deepEqual(v.headline(snapshot()), {
    tone: 'water',
    kicker: 'Hoy toca regar',
    value: '9',
    unit: 'min',
    sub: '≈ 202 litros · entre 06:30 y 08:30',
    notes: [],
    short: 'Hoy: 9 min de riego',
  });
  // Sin la superficie del jardín no se saben los litros: van los mm.
  const noArea = v.headline(snapshot({ settings: { ...snapshot().settings, lawnAreaM2: undefined } }));
  assert.equal(noArea.sub, '8,4 mm · entre 06:30 y 08:30');
  const windy = v.headline(snapshot({ evaluation: evaluation({ windWarning: true, windMaxKmh: 31.6 }) }));
  assert.deepEqual(windy.notes, [{ icon: 'wind-outline', text: 'Viento de 32 km/h: riega temprano' }]);
});

test('riego pospuesto, sin clima o cargando: se dice con palabras, sin un número inventado', () => {
  const snoozed = v.headline(snapshot({ state: { deficitMm: 8.4, asOf: '2026-11-09', source: 'model', snoozedDate: '2026-11-09' } }));
  assert.deepEqual([snoozed.tone, snoozed.kicker, snoozed.value, snoozed.unit], ['wait', 'Riego pospuesto para', 'Mañana', '']);
  const offline = v.headline(snapshot({ evaluation: null, error: 'Sin conexión' }));
  assert.deepEqual([offline.tone, offline.kicker, offline.value, offline.sub], ['none', 'Sin datos del clima', '', 'Sin conexión']);
  assert.equal(v.headline(null).kicker, 'Un momento…');
});

test('pausa por lluvia: cada motivo se explica distinto y con su cifra', () => {
  const paused = (o) =>
    v.headline(
      snapshot({
        evaluation: evaluation({ status: 'paused_rain', rainBlock: true, ...o }),
        settings: { ...snapshot().settings, dmc: { code: '1', name: 'El Milagro', distanceKm: 4 } },
      }),
    );
  const text = (h) => `${h.kicker} | ${h.value} ${h.unit} | ${h.sub}`;
  assert.equal(
    text(paused({ rainBlockReason: 'tomorrow', rainTomorrowMm: 12, rainTomorrowProbPct: 80 })),
    'Espera la lluvia de mañana | 12 mm | previstos, con 80 % de probabilidad. Si no llueve, se riega mañana',
  );
  assert.match(
    paused({ rainBlockReason: 'tomorrow', rainTomorrowMm: 12, rainTomorrowCoverProbPct: 72 }).sub,
    /72 % de probabilidad de que basten/,
  );
  assert.equal(
    text(paused({ rainBlockReason: 'raining', rainMeasuredMm: 1.2 })),
    'Está lloviendo en tu sector | 1,2 mm | hoy en El Milagro. Espera a que pare',
  );
  assert.equal(
    text(paused({ rainBlockReason: 'measured', rainMeasuredMm: 5 })),
    'Riego en pausa por lluvia | 5 mm | ya cayeron hoy en El Milagro',
  );
  assert.equal(
    text(paused({ rainBlockReason: 'forecast', rainProbPct: 70, rainForecastMm: 6 })),
    'Riego en pausa por lluvia | 70 % | de probabilidad de lluvia · 6 mm previstos hoy',
  );
  assert.equal(
    text(paused({ rainBlockReason: 'forecast', rainProbPct: 90, rainUsefulProbPct: 60, rainForecastMm: 6, rainForecastLeftMm: 2.5 })),
    'Riego en pausa por lluvia | 60 % | de probabilidad de 4 mm o más · 2,5 mm previstos para lo que queda de hoy',
  );
});

test('hoy no hace falta: cuánto falta para el próximo riego y la lluvia que ya cayó', () => {
  const ok = (o = {}, ev = {}) => v.headline(snapshot({ evaluation: evaluation({ status: 'ok', deficitMm: 3, ...ev }), ...o }));
  const soon = ok({ next: nextIn(3, '2026-11-12') }, { rainMeasuredMm: 0.6 });
  assert.deepEqual(
    [soon.kicker, soon.value, soon.unit, soon.sub],
    ['Hoy no hace falta regar', '3', 'días', 'Próximo riego: jueves 12, unos 11 min'],
  );
  assert.deepEqual(soon.notes, [{ icon: 'rainy-outline', text: 'Hoy ya llovieron 0,6 mm en la estación' }]);
  assert.equal(soon.short, 'Próximo riego: jueves 12');
  const tomorrow = ok({ next: nextIn(1, '2026-11-10') });
  assert.deepEqual([tomorrow.value, tomorrow.unit, tomorrow.sub], ['Mañana', '', 'toca regar: unos 11 min, entre 06:30 y 08:30']);
  // De otro mes: con el nombre del mes, para que no se confunda.
  assert.equal(ok({ next: nextIn(23, '2026-12-02') }).sub, 'Próximo riego: miércoles 2 de diciembre, unos 11 min');
  assert.equal(ok().sub, 'El suelo tiene humedad suficiente');
});

test('resiembra: riego corto en todo el jardín, o el aviso de rociar los parches', () => {
  const full = v.headline(snapshot({ evaluation: evaluation({ overseed: 'full', minutes: 3 }) }));
  assert.equal(full.kicker, 'Hoy toca riego de siembra');
  assert.match(full.sub, /^Corto, para mantener húmeda la semilla/);
  const patches = v.headline(snapshot({ evaluation: evaluation({ status: 'ok', overseed: 'patches' }) }));
  assert.deepEqual(patches.notes, [{ icon: 'flower-outline', text: 'Rocía los parches sembrados unos 30 s' }]);
});

test('con el cronómetro en marcha, la respuesta es cuánto falta y el suelo se va llenando', () => {
  const start = NOW - 4 * MIN;
  const timer = { startedAt: start, runningSince: start, elapsedMs: 0, targetMin: 10, mm: 9.3 };
  const h = v.wateringHeadline(timer, NOW);
  assert.deepEqual([h.kicker, h.value, h.unit, h.short], ['Regando ahora', '6', 'min', 'Regando: quedan 6 min']);
  assert.equal(v.wateringHeadline({ ...timer, runningSince: null, elapsedMs: 4 * MIN }, NOW).kicker, 'Riego en pausa');
  assert.ok(Math.abs(v.deficitWhileWatering(8.4, timer, NOW, 0.93) - (8.4 - 0.4 * 9.3)) < 1e-9);
  assert.equal(v.deficitWhileWatering(2, timer, NOW, 0.93), 0); // nunca bajo cero
  assert.equal(v.deficitWhileWatering(8.4, null, NOW, 0.93), 8.4);
});

test('de dónde salen los datos: humedad ajustada a mano y mediciones que reemplazan al pronóstico', () => {
  assert.equal(v.humidityNote(snapshot()), null);
  assert.equal(v.humidityNote(snapshot({ state: { deficitMm: 3, asOf: '2026-11-09', source: 'manual' } })), 'ajustada por ti');
  assert.equal(v.dataSources(snapshot()), null);
  assert.equal(
    v.dataSources(snapshot({ rainSource: 'El Milagro', et0Source: 'Longovilo', et0Ratio: 1.08 })),
    'Lluvia medida en El Milagro · ET0 medida en Longovilo (pronóstico ×1,08)',
  );
});

test('etiqueta del sensor: en uso, sin calibrar, solo informativo o sin conexión', () => {
  const reading = (o = {}) => ({ name: 'S', at: NOW - 20 * MIN, soilPct: 92, tempC: 25, battery: 100, deficitMm: 1.3, ...o });
  const sensor = (enabled) => ({
    ...snapshot().settings,
    soilSensor: { region: 'us', accessId: 'a', accessSecret: 'b', deviceId: 'c', enabled },
  });
  assert.equal(v.sensorTag(snapshot({ sensor: reading(), settings: sensor(false) }), NOW), 'Sensor: 92 % (hace 20 min) · solo informativo');
  assert.equal(
    v.sensorTag(snapshot({ sensor: reading({ deficitMm: null }), settings: sensor(false) }), NOW),
    'Sensor: 92 % (hace 20 min) · sin calibrar',
  );
  assert.equal(
    v.sensorTag(
      snapshot({
        sensor: reading({ at: NOW - 200 * MIN }),
        state: { deficitMm: 1.3, asOf: '2026-11-09', source: 'sensor' },
        settings: sensor(true),
      }),
      NOW,
    ),
    'Sensor: 92 % (hace 3 h) · en uso',
  );
  assert.equal(v.sensorTag(snapshot({ sensorError: 'sin conexión con Tuya' }), NOW), 'Sensor de suelo sin conexión');
  assert.equal(v.sensorTag(snapshot(), NOW), null);
});

test('lluvia en tu sector: con datos viejos explica qué pasó en la última consulta', () => {
  const hourly = new Array(24).fill(0);
  hourly[8] = 0.6;
  const liveRain = {
    date: '2026-11-09',
    mm: 0.6,
    sinceMs: NOW - 10 * 60 * MIN,
    lastAtMs: NOW - 30 * MIN,
    lastHourMm: 0,
    rainingNow: false,
    hourly,
    steps: [],
  };
  const settings = { ...snapshot().settings, dmc: { code: '330160', name: 'El Milagro', distanceKm: 4.2 } };
  const live = v.liveRainView(snapshot({ liveRain, settings }), NOW);
  assert.equal(live.chip, 'live');
  assert.equal(live.until, 'las 09:30');
  assert.equal(live.ago, 'hace 30 min');
  assert.equal(live.check, null);
  assert.equal(live.bars[8].pct, 60); // la escala llega al menos a 1 mm
  assert.equal(live.bars[11].future, true);
  assert.equal(v.hourDetail(live, 8), '08:00–09:00 · 0,6 mm');

  const stale = v.liveRainView(
    snapshot({
      liveRain: { ...liveRain, lastAtMs: NOW - 5 * 60 * MIN },
      settings,
      station: { attemptAt: NOW - 5 * MIN, ok: false, error: 'HTTP 503' },
    }),
    NOW,
  );
  assert.equal(stale.chip, 'stale');
  assert.equal(stale.lastHour, null);
  assert.equal(stale.check, 'Última consulta a las 09:55: la DMC respondió con error (HTTP 503). Mientras tanto se usa el pronóstico.');
  assert.equal(v.liveRainView(snapshot({ liveRain }), NOW), null); // sin estación configurada
});

test('humedad útil: sobre 15 mm o, si se eligió el suelo, sobre el agua que guarda', () => {
  const pct = (mm, settings = {}) => Math.round(soil.humidityOf(snapshot({ settings: { ...snapshot().settings, ...settings } }), mm));
  assert.equal(pct(8.4), 44);
  assert.equal(pct(15), 0);
  const loam = { thresholdAuto: true }; // franco, raíces de 15 cm: 22,5 mm
  assert.equal(pct(9, loam), 60);
  assert.equal(pct(15, loam), 33);
  const sand = { thresholdAuto: true, soil: { texture: 'sand', awcPct: 8, source: 'manual' } }; // 12 mm
  assert.equal(pct(9, sand), 25);
  assert.equal(soil.humidityOf(null, 3), 80);
});

test('ajustar a mano: el control llega hasta el suelo sin agua útil', () => {
  assert.equal(soil.adjustMax(snapshot()), 15); // 0 % de humedad útil
  assert.equal(soil.adjustMax(snapshot({ settings: { ...snapshot().settings, thresholdAuto: true } })), 22.5);
  assert.equal(soil.adjustMax(snapshot({ evaluation: evaluation({ deficitMm: 18.2 }) })), 18.5); // siempre cabe el actual
});

test('humedad y umbral sin clima: valen los últimos guardados', () => {
  assert.equal(soil.deficitOf(snapshot({ evaluation: null, state: { deficitMm: 5.2, asOf: '2026-11-09', source: 'model' } })), 5.2);
  assert.equal(soil.deficitOf(null), 0);
  assert.equal(soil.thresholdOf(snapshot({ evaluation: evaluation({ thresholdMm: 2, baseThresholdMm: 8 }) })), 2);
  assert.equal(soil.normalThresholdOf(snapshot({ evaluation: evaluation({ thresholdMm: 2, baseThresholdMm: 8 }) })), 8); // en siembra
  assert.equal(soil.thresholdOf(snapshot({ evaluation: null })), 8);
  // Con parte del día ya medida, el pronóstico es el de lo que queda.
  const rest = soil.evaluationNow(evaluation({ rainForecastMm: 9, rainProbPct: 80, rainForecastLeftMm: 0.4 }));
  assert.deepEqual([rest.rainForecastMm, rest.rainProbPct], [0.4, 0]);
  assert.equal(soil.evaluationNow(null), null);
});

// ───────────── Próximos 7 días ─────────────

test('próximos días: humedad con que amanece cada uno, lluvia y riego, con su explicación', () => {
  const snap = snapshot({
    next: nextIn(2, '2026-11-11', {
      delayedByRain: '2026-11-10',
      timeline: [
        day('2026-11-09', { deficitMm: 3 }),
        day('2026-11-10', { rainMm: 6, rainProbPct: 80, usefulRainPct: 72, rainBlock: true, tempMaxC: 19.6 }),
        day('2026-11-11', { deficitMm: 10.1, irrigate: true, rainMm: 0.3 }),
        ...[12, 13, 14, 15, 16].map((d) => day(`2026-11-${d}`)),
      ],
    }),
  });
  const days = v.forecastDays(snap);
  assert.deepEqual(
    days.map((d) => d.label),
    ['Hoy', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
  );
  assert.equal(days[0].level, 80); // 3 de 15 mm
  assert.deepEqual(
    days.slice(0, 3).map((d) => d.rain),
    ['', '6 mm', ''], // una llovizna de 0,3 mm no se anuncia
  );
  assert.deepEqual(v.forecastDetail(days[0], snap), {
    title: 'Hoy',
    what: 'Sin riego: el suelo amanece con 80 % de humedad',
    weather: 'Máxima de 28° · sin lluvia',
  });
  assert.deepEqual(v.forecastDetail(days[1], snap), {
    title: 'Martes 10 de noviembre',
    what: 'Sin riego, por la lluvia',
    weather: 'Máxima de 20° · lluvia de 6 mm (72 % de probabilidad de 4 mm o más)',
  });
  assert.equal(v.forecastDetail(days[2], snap).what, 'Toca regar unos 11 min (10,1 mm), entre 06:30 y 08:30');
  assert.equal(v.forecastDetail({ ...days[2], irrigate: false }, snap).what, 'Riego pospuesto');
  assert.equal(
    v.forecastDetail({ ...days[2], irrigate: false, waitForRain: true }, snap).what,
    'Sin riego: la lluvia del día siguiente alcanza',
  );
  assert.deepEqual(v.forecastNotes(snap), ['La lluvia prevista del martes retrasa el riego.']);
  assert.deepEqual(v.forecastDays(snapshot()), []);
});

test('próximo riego más allá de la semana: se avisa aparte, porque no se ve en las columnas', () => {
  const notes = (o) => v.forecastNotes(snapshot({ next: nextIn(9, '2026-11-18', o) }));
  assert.deepEqual(notes(), ['Próximo riego: miércoles 18 de noviembre, unos 11 min.']);
  assert.match(notes({ beyondForecast: true })[0], /^Próximo riego: cerca del miércoles 18 de noviembre\. Está más allá del pronóstico/);
  assert.equal(notes({ delayedByRain: '2026-11-09' }).at(-1), 'La lluvia de hoy retrasa el riego.');
  assert.deepEqual(v.forecastNotes(snapshot()), []);
});

// ───────────── Tarjetas ─────────────

test('hoy en el jardín: temperatura, lluvia, viento y consumo, con lo que falta del día si ya se midió', () => {
  const tiles = (o) => v.todayTiles(evaluation(o)).map((t) => `${t.label}: ${t.value} (${t.note})`);
  assert.deepEqual(tiles({ rainForecastMm: 1.2, rainUsefulProbPct: 10, exposureFactor: 0.65 }), [
    'Máxima: 27° (hoy)',
    'Lluvia prevista: 1,2 mm (10 % de prob. de 4 mm o más)',
    'Viento máximo: 14 km/h (normal)',
    'Consumo del pasto: 3,7 mm (ETc · Kc 0,8 · sombra ×0,65)',
  ]);
  assert.equal(tiles({ rainForecastMm: 5, rainForecastLeftMm: 2 })[1], 'Lluvia prevista: 2 mm (lo que falta de hoy (el día: 5 mm))');
  assert.equal(v.todayTiles(evaluation({ windWarning: true }))[2].tint, 'alert');
  assert.deepEqual(v.todayTiles(null), []);
  assert.equal(v.tomorrowView(evaluation()).value, '12,1 mm');
});

test('balance de 7 días: escala con números redondos y barras a su altura', () => {
  const bar = (date, etcMm, replenishedMm) => ({ date, etcMm, replenishedMm, rainMm: 0, irrigationMm: replenishedMm, estimated: false });
  const chart = v.weekChart([bar('2026-11-08', 3.5, 0), bar('2026-11-09', 4, 11.2)]);
  assert.deepEqual(
    chart.ticks.map((t) => t.label),
    ['4', '8', '12'],
  );
  assert.equal(chart.ticks.at(-1).at, 100);
  assert.deepEqual(
    chart.bars.map((b) => b.label),
    ['Dom', 'Lun'],
  );
  assert.equal(chart.bars[0].gain, 0); // sin agua, sin barra
  assert.ok(Math.abs(chart.bars[1].gain - (11.2 / 12) * 100) < 1e-9);
  // Con días tranquilos la escala no se achica hasta exagerarlos.
  assert.deepEqual(
    v.weekChart([bar('2026-11-09', 1, 0)]).ticks.map((t) => t.label),
    ['2', '4'],
  );
  const corrected = v.selectedDayView(bar('2026-11-08', 3.5, 0), snapshot({ rainOverrides: { '2026-11-08': 2 } }));
  assert.match(corrected.title, /^Domingo, 8 de noviembre$/);
  assert.match(corrected.detail, /lluvia medida: 2 mm$/);
  assert.equal(corrected.canCorrect, true);
  assert.equal(v.selectedDayView(bar('2026-11-09', 3.5, 0), snapshot()).canCorrect, false); // hoy aún no termina
});

test('últimos 30 días en cifras: riegos, agua, lluvia y consumo', () => {
  assert.equal(v.monthFigures(snapshot().month), null);
  const figures = v.monthFigures({ days: 12, irrigations: 1, irrigationMm: 8, rainMm: 0, etcMm: 41.6, liters: 192 });
  assert.deepEqual(
    figures.map((f) => `${f.label}: ${f.value} (${f.note})`),
    [
      'Riegos: 1 (vez)',
      'Agua de riego: 8 mm (≈ 192 litros)',
      'Lluvia útil: 0 mm (en 12 días registrados)',
      'Consumo del pasto: 42 mm (evapotranspiración (ETc))',
    ],
  );
});

test('sensor como termómetro: el panel muestra la temperatura del patio y no habla de humedad', () => {
  const settings = {
    ...snapshot().settings,
    soilSensor: { region: 'us', accessId: 'a', accessSecret: 'b', deviceId: 'c', enabled: false, tempOnly: true },
  };
  const reading = { name: 'S', at: NOW - 20 * MIN, soilPct: 100, tempC: 17.4, battery: 81, deficitMm: null };
  assert.equal(v.sensorTag(snapshot({ sensor: reading, settings }), NOW), 'Patio (sombra): 17,4 °C (hace 20 min)');
  assert.equal(v.sensorTag(snapshot({ sensor: { ...reading, tempC: null }, settings }), NOW), null);
});
