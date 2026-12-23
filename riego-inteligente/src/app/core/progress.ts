// Racha y logros: cuántos días seguidos lleva el pasto sin pasar sed y qué se ha conseguido cuidándolo. Se deduce del
// balance y de los registros, así que un riego anotado después arregla la racha. Funciones puras.
import { addDays, diffDays } from './dates';
import type { DayRecord, IrrigationEvent, ISODate, LawnCare, WaterState } from './models';

export interface Progress {
  /** Primer día del que se sabe cómo estaba el pasto. */
  from?: ISODate;
  /** Días en que pasó sed, en orden. */
  dry: ISODate[];
  /** Logros conseguidos y qué día. */
  earned: Partial<Record<AchievementId, ISODate>>;
}

export const NO_PROGRESS: Progress = { dry: [], earned: {} };

/**
 * Pasó sed si amaneció con más de una vez y media el déficit en que toca regar: uno o dos días de atraso no cortan la
 * racha.
 */
const DRY_RATIO = 1.5;
/** Días con sed que se recuerdan (más de un año). */
const MAX_DRY = 400;

export interface ProgressInput {
  history: DayRecord[];
  state: Pick<WaterState, 'deficitMm' | 'startMm'>;
  irrigations: IrrigationEvent[];
  care: LawnCare;
  /** Umbral normal del jardín (mm). */
  thresholdMm: number;
  today: ISODate;
}

/** Pone al día la racha y los logros. Los días que siguen en el historial se vuelven a juzgar: pudieron corregirse. */
export function updateProgress(saved: Progress, input: ProgressInput): Progress {
  const { history, state, thresholdMm, today } = input;
  const days = history
    .flatMap((d) => (d.startMm === undefined ? [] : [{ date: d.date, startMm: d.startMm }]))
    .concat({ date: today, startMm: state.startMm ?? state.deficitMm });
  const known = new Set(days.map((d) => d.date));
  const dry = saved.dry
    .filter((d) => !known.has(d) && d < today)
    .concat(days.filter((d) => d.startMm > thresholdMm * DRY_RATIO).map((d) => d.date))
    .sort()
    .slice(-MAX_DRY);
  const from = [saved.from, ...known].filter((d) => d !== undefined).sort()[0];
  const next: Progress = { from, dry, earned: { ...saved.earned } };
  for (const a of ACHIEVEMENTS) {
    if (!next.earned[a.id] && a.count(input, next) >= a.goal) next.earned[a.id] = today;
  }
  return next;
}

/** Días seguidos sin pasar sed, contando hoy, y la mejor racha. */
export function streakOf({ from, dry }: Progress, today: ISODate): { days: number; best: number } {
  if (!from) return { days: 0, best: 0 };
  let start = from;
  let best = 0;
  for (const d of dry) {
    best = Math.max(best, diffDays(d, start));
    start = addDays(d, 1);
  }
  const days = Math.max(0, diffDays(today, start) + 1);
  return { days, best: Math.max(best, days) };
}

// ───────────── Flores ─────────────

export type FlowerKind = 'daisy' | 'violet' | 'tulip' | 'poppy' | 'sunflower' | 'copihue';

/** Las flores que nacen en el jardín al cumplir días de racha. */
export const STREAK_FLOWERS: { kind: FlowerKind; days: number; born: string }[] = [
  { kind: 'violet', days: 3, born: 'nacen violetas' },
  { kind: 'tulip', days: 7, born: 'nacen tulipanes' },
  { kind: 'poppy', days: 14, born: 'nacen amapolas' },
  { kind: 'sunflower', days: 30, born: 'nacen girasoles' },
  { kind: 'copihue', days: 60, born: 'nace un copihue' },
];

export const flowersFor = (days: number): FlowerKind[] => STREAK_FLOWERS.filter((f) => days >= f.days).map((f) => f.kind);

// ───────────── Logros ─────────────

export type AchievementId = 'first' | 'timer' | 'week' | 'month' | 'season' | 'early' | 'ten' | 'fifty' | 'rain' | 'mow' | 'feed';

interface Achievement {
  id: AchievementId;
  icon: string;
  title: string;
  hint: string;
  goal: number;
  count: (input: ProgressInput, progress: Progress) => number;
}

const best = ({ today }: ProgressInput, progress: Progress) => streakOf(progress, today).best;
/** Riegos de madrugada o temprano, con su hora conocida. */
const isEarly = (e: IrrigationEvent) => {
  const hour = new Date(e.at).getHours();
  return !e.dayOnly && !e.guessed && hour >= 5 && hour < 9;
};

const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', icon: 'water-outline', title: 'Primera gota', hint: 'Anota tu primer riego', goal: 1, count: (i) => i.irrigations.length },
  {
    id: 'timer',
    icon: 'time-outline',
    title: 'Al minuto',
    hint: 'Riega con el cronómetro',
    goal: 1,
    count: (i) => i.irrigations.filter((e) => e.source === 'timer').length,
  },
  { id: 'week', icon: 'leaf-outline', title: 'Semana verde', hint: '7 días seguidos sin pasar sed', goal: 7, count: best },
  {
    id: 'early',
    icon: 'sunny-outline',
    title: 'Madrugador',
    hint: '5 riegos antes de las 9:00',
    goal: 5,
    count: (i) => i.irrigations.filter(isEarly).length,
  },
  { id: 'ten', icon: 'water-outline', title: 'Buena mano', hint: '10 riegos anotados', goal: 10, count: (i) => i.irrigations.length },
  {
    id: 'rain',
    icon: 'rainy-outline',
    title: 'Regó la lluvia',
    hint: 'Un día de buena lluvia sin abrir la llave',
    goal: 1,
    count: (i) => i.history.filter((d) => d.effectiveRainMm >= 4 && !i.irrigations.some((e) => e.date === d.date)).length,
  },
  {
    id: 'mow',
    icon: 'cut-outline',
    title: 'Buen corte',
    hint: 'Anota 3 cortes de pasto',
    goal: 3,
    count: (i) => i.care.mow?.done.length ?? 0,
  },
  {
    id: 'feed',
    icon: 'flower-outline',
    title: 'Bien alimentado',
    hint: 'Anota un abono',
    goal: 1,
    count: (i) => i.care.feed?.done.length ?? 0,
  },
  { id: 'month', icon: 'leaf-outline', title: 'Mes verde', hint: '30 días seguidos sin pasar sed', goal: 30, count: best },
  {
    id: 'fifty',
    icon: 'trophy-outline',
    title: 'Jardín con historia',
    hint: '50 riegos anotados',
    goal: 50,
    count: (i) => i.irrigations.length,
  },
  { id: 'season', icon: 'trophy-outline', title: 'Temporada entera', hint: '90 días seguidos sin pasar sed', goal: 90, count: best },
];

// ───────────── Para mostrar ─────────────

export interface ProgressView {
  days: number;
  /** "12 días" */
  title: string;
  /** "seguidos sin pasar sed · récord: 30" */
  note: string;
  flowers: { kind: FlowerKind; days: number; open: boolean }[];
  /** "En 2 días nacen tulipanes"; al tener todas, qué se logró. */
  next: string;
  earned: number;
  achievements: { id: AchievementId; icon: string; title: string; hint: string; done: boolean; progress: string | null }[];
}

const plural = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

export function progressView(progress: Progress, input: ProgressInput): ProgressView {
  const { days, best: record } = streakOf(progress, input.today);
  const next = STREAK_FLOWERS.find((f) => days < f.days);
  const wait = next ? next.days - days : 0;
  return {
    days,
    title: plural(days),
    note:
      days === 0
        ? 'Hoy amaneció con sed: riégalo y parte de nuevo'
        : `${days === 1 ? 'sin' : 'seguidos sin'} pasar sed${record > days ? ` · récord: ${record}` : ''}`,
    flowers: STREAK_FLOWERS.map((f) => ({ kind: f.kind, days: f.days, open: days >= f.days })),
    next: next ? `${wait === 1 ? 'Mañana' : `En ${plural(wait)}`} ${next.born}` : 'Tu jardín tiene todas las flores 🌺',
    earned: ACHIEVEMENTS.filter((a) => progress.earned[a.id]).length,
    achievements: ACHIEVEMENTS.map(({ id, icon, title, hint, goal, count }) => {
      const done = !!progress.earned[id];
      return { id, icon, title, hint, done, progress: done || goal === 1 ? null : `${Math.min(goal, count(input, progress))} de ${goal}` };
    }),
  };
}

/** Lo que dice el pasto al conseguir logros nuevos; null si no hay. */
export function celebration(earned: Progress['earned'], celebrated: string[]): string | null {
  const fresh = ACHIEVEMENTS.filter((a) => earned[a.id] && !celebrated.includes(a.id));
  if (!fresh.length) return null;
  return fresh.length === 1
    ? `🏅 ¡Logro nuevo: ${fresh[0].title}!`
    : `🏅 ¡Ya tienes ${ACHIEVEMENTS.filter((a) => earned[a.id]).length} logros!`;
}
