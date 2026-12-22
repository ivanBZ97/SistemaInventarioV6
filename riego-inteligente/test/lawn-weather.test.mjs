// El clima visto desde el pasto: mejor hora para regar, heladas, calor extremo y hongos.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lw from '../src/app/core/lawn-weather.ts';
import { CHANNEL, planNotifications } from '../src/app/core/alerts.ts';
import { DEFAULT_SETTINGS } from '../src/app/core/irrigation-core.ts';
import { addDays, atTime } from '../src/app/core/dates.ts';
import { parseForecast } from '../src/app/core/open-meteo.ts';

process.env.TZ = 'America/Santiago';

const TODAY = '2026-01-13'; // martes
const D = (n) => addDays(TODAY, n);
const row = (f) => Array.from({ length: 24 }, (_, h) => f(h));
/** Mañana fresca y quieta; tarde con calor y viento. */
const hourly = (o = {}) => ({ tempC: row((h) => (h < 10 ? 14 : 27)), rhPct: row(() => 50), windKmh: row((h) => (h < 10 ? 4 : 18)), ...o });
const wx = (n, o = {}) => ({
  date: D(n),
  et0Mm: 4,
  precipitationMm: 0,
  precipitationProbMax: 0,
  tempMaxC: 28,
  tempMinC: 12,
  windMaxKmh: 10,
  hourly: hourly(),
  ...o,
});
const week = (o = {}) => Array.from({ length: 12 }, (_, i) => wx(i - 5, o[i - 5]));
const at = (hour, minute = 0) => atTime(TODAY, { hour, minute });

test('mejor hora: la más quieta y fresca, siempre de día', () => {
  assert.equal(lw.bestHour(wx(0)).hour, 6);
  // Con viento temprano, la hora en que afloja.
  assert.equal(lw.bestHour(wx(0, { hourly: hourly({ windKmh: row((h) => (h < 8 ? 25 : h === 8 ? 5 : 15)) }) })).hour, 8);
  // Helada: se espera a que la hoja se descongele.
  assert.equal(lw.bestHour(wx(0, { hourly: hourly({ tempC: row((h) => (h < 10 ? 0 : 12)), windKmh: row(() => 5) }) })).hour, 10);
  // Todo el día con temporal: ninguna.
  assert.equal(lw.bestHour(wx(0, { hourly: hourly({ windKmh: row(() => 40) }) })), null);
  // Sin el pronóstico por hora no se inventa.
  assert.equal(lw.bestHour(wx(0, { hourly: undefined })), null);
  const hours = lw.wateringHours(wx(0)).map((h) => h.hour);
  assert.deepEqual([hours[0], hours.at(-1)], [6, 18]);
});

test('hongos: modelo Smith-Kerns con el promedio de cinco días', () => {
  // logit = −11,4041 + 0,0894·80 + 0,1932·20 = −0,3881 → 40,4 %
  assert.ok(Math.abs(lw.dollarSpotPct(80, 20) - 40.42) < 0.05);
  assert.equal(lw.dollarSpotPct(95, 9), 0);
  assert.equal(lw.dollarSpotPct(95, 36), 0);
  const humid = hourly({ tempC: row(() => 20), rhPct: row(() => 80) });
  const wet = week(Object.fromEntries([-5, -4, -3, -2, -1].map((n) => [n, { hourly: humid }])));
  assert.ok(Math.abs(lw.fungusPct(wet, TODAY) - 40.42) < 0.05);
  // Con menos de tres días guardados no hay promedio que valga.
  assert.equal(lw.fungusPct(wet.slice(3), TODAY), null);
  assert.equal(lw.lawnWeatherView(wet, TODAY, at(9).getTime()).fungus.level, 'high');
});

test('helada y calor extremo se avisan la noche anterior, una vez por racha', () => {
  const plan = (weather, o = {}) =>
    planNotifications({
      state: { deficitMm: 0, asOf: TODAY, source: 'model' },
      weather,
      settings: { ...DEFAULT_SETTINGS, ...o },
      now: at(5),
    }).notifications.filter((n) => n.channelId === CHANNEL.weather);
  assert.deepEqual(plan(week()), []);

  const frost = plan(week({ 2: { tempMinC: -1 }, 3: { tempMinC: 2 }, 5: { tempMinC: 2.6 } }));
  assert.deepEqual(
    frost.map((n) => [n.date, n.at.getHours(), n.title]),
    [
      [D(1), 20, '❄️ Mañana hiela: mínima de -1°'],
      [D(4), 20, '❄️ Mañana puede helar: mínima de 3°'],
    ],
  );
  assert.match(frost[0].body, /No pises ni cortes/);

  const heat = plan(week({ 1: { tempMaxC: 36.4 } }));
  assert.deepEqual(
    heat.map((n) => [n.date, n.title]),
    [[TODAY, '🔥 Mañana, calor extremo: hasta 36°']],
  );
  assert.deepEqual(plan(week({ 1: { tempMaxC: 36.4 } }), { weatherAlerts: false }), []);
});

test('el aviso de regar con escarcha dice desde qué hora', () => {
  const cold = wx(0, { tempMinC: 1, hourly: hourly({ tempC: row((h) => (h < 9 ? 2 : 11)), windKmh: row(() => 5) }) });
  const morning = (state) =>
    planNotifications({ state, weather: week({ 0: cold }), settings: DEFAULT_SETTINGS, now: at(5) }).notifications.find(
      (n) => n.date === TODAY,
    );
  assert.match(morning({ deficitMm: 12, asOf: TODAY, source: 'model' }).body, /escarcha: riega desde las 09:00\./);
  assert.doesNotMatch(morning({ deficitMm: 0, asOf: TODAY, source: 'model' }).body, /escarcha/);
});

test('la tarjeta: hoy, y cuando ya no queda hora buena, mañana', () => {
  const early = lw.lawnWeatherView(week(), TODAY, at(5).getTime());
  assert.deepEqual([early.best.title, early.best.value], ['Mejor hora para regar hoy', '06:00']);
  assert.equal(early.risk.kind, null);
  const late = lw.lawnWeatherView(week(), TODAY, at(20).getTime());
  assert.equal(late.best.title, 'Mejor hora para regar mañana');
  assert.ok(late.hours.every((h) => !h.past));
  const hot = lw.lawnWeatherView(week({ 1: { tempMaxC: 36 }, 2: { tempMaxC: 35 } }), TODAY, at(5).getTime());
  assert.equal(hot.risk.title, 'Mañana y 1 día más: calor extremo');
  // Un pronóstico guardado por una versión anterior: sin tarjeta.
  assert.equal(lw.lawnWeatherView([wx(0, { hourly: undefined })], TODAY, at(5).getTime()), null);
});

test('el pronóstico por hora es el promedio de los modelos; lo que falta queda vacío', () => {
  const time = [`${TODAY}T06:00`, `${TODAY}T07:00`];
  const series = (name, a, b) => ({ [`${name}_ecmwf_ifs025`]: a, [`${name}_gfs_seamless`]: b });
  const days = parseForecast({
    daily: {
      time: [TODAY],
      et0_fao_evapotranspiration_gfs_seamless: [5],
      precipitation_sum_gfs_seamless: [0],
      temperature_2m_max_gfs_seamless: [30],
      temperature_2m_min_gfs_seamless: [10],
      temperature_2m_min_ecmwf_ifs025: [12],
      wind_speed_10m_max_gfs_seamless: [10],
    },
    hourly: {
      time,
      ...series('temperature_2m', [10, null], [12, null]),
      ...series('relative_humidity_2m', [60, 50], [70, null]),
      ...series('wind_speed_10m', [4, 6], [8, 10]),
    },
  });
  assert.equal(days[0].tempMinC, 11);
  assert.deepEqual([days[0].hourly.tempC[6], days[0].hourly.tempC[7], days[0].hourly.tempC[8]], [11, null, null]);
  assert.deepEqual([days[0].hourly.rhPct[6], days[0].hourly.rhPct[7], days[0].hourly.windKmh[7]], [65, 50, 8]);
});
